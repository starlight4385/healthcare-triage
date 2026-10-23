import 'server-only';

import { z } from 'zod';
import { AiUnavailableError } from './aiErrors';
import { TRIAGE_COLOR_META, type TriageColorCode } from '@/lib/triageColor';
import {
  assertNonDiagnostic,
  scriptMatches,
  safeQuestion,
  structuredCaseSchema,
  PROMPT_VERSION,
  type AiCallMeta,
  type AiResult,
  type CaseInput,
  type ExtractionExplanation,
  type ReferralDraft,
  type StructuredCase,
  type StructuredReport,
} from './mistralService';

/**
 * ============================================================================
 * GROQ AI SERVICE (qwen/qwen3.8-27b)
 * ============================================================================
 *
 * Ultra-fast inference on Groq LPUs.
 * Handles:
 *  - Multilingual translation across Indian languages and English
 *  - Document OCR via Qwen3.8-27B Vision
 *  - Structured symptom and clinical data extraction
 *  - Clinical case summarization and referral drafting
 *  - Voice transcription via Groq Whisper (whisper-large-v3-turbo)
 */

const GROQ_BASE_URL = 'https://api.groq.com/openai/v1';

const CONFIG = {
  get apiKey(): string {
    return (process.env.GROQ_API_KEY ?? '').trim();
  },
  get chatModel(): string {
    return (process.env.GROQ_MODEL ?? 'qwen/qwen3.8-27b').trim();
  },
  get audioModel(): string {
    return (process.env.GROQ_AUDIO_MODEL ?? 'whisper-large-v3-turbo').trim();
  },
  requestTimeoutMs: 15_000,
  maxRetries: 1,
};

export function isGroqConfigured(): boolean {
  return CONFIG.apiKey.length > 0;
}

export function getGroqStatus(): {
  configured: boolean;
  chatModel: string;
  audioModel: string;
} {
  return {
    configured: isGroqConfigured(),
    chatModel: CONFIG.chatModel,
    audioModel: CONFIG.audioModel,
  };
}

export class GroqUnavailableError extends AiUnavailableError {
  constructor(code: string, message: string, status?: number) {
    super(code, message, status);
    this.name = 'GroqUnavailableError';
  }
}

function redact(message: string): string {
  const key = CONFIG.apiKey;
  if (!key) return message;
  return message.split(key).join('[redacted]');
}

interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content:
    | string
    | (
        | { type: 'text'; text: string }
        | { type: 'image_url'; image_url: { url: string } }
      )[];
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function groqFetch(
  path: string,
  init: RequestInit,
  attempt = 0,
): Promise<Response> {
  if (!isGroqConfigured()) {
    throw new GroqUnavailableError(
      'NOT_CONFIGURED',
      'GROQ_API_KEY is not set. Add it to .env to enable Groq AI features.',
    );
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), CONFIG.requestTimeoutMs);
  if (init.signal) {
    init.signal.addEventListener('abort', () => controller.abort(), { once: true });
  }

  let response: Response;
  try {
    response = await fetch(`${GROQ_BASE_URL}${path}`, {
      ...init,
      headers: {
        Authorization: `Bearer ${CONFIG.apiKey}`,
        ...(init.headers ?? {}),
      },
      signal: controller.signal,
      cache: 'no-store',
    });
  } catch (error) {
    clearTimeout(timeout);
    const isAbort = error instanceof Error && error.name === 'AbortError';
    if (isAbort) {
      throw new GroqUnavailableError('TIMEOUT', 'The Groq request timed out.');
    }
    throw new GroqUnavailableError(
      'NETWORK',
      `Could not reach the Groq API: ${redact(String(error))}`,
    );
  }
  clearTimeout(timeout);

  if (response.ok) return response;

  const retryable = response.status === 429 || response.status >= 500;
  if (retryable && attempt < CONFIG.maxRetries) {
    await sleep(500 * 2 ** attempt);
    return groqFetch(path, init, attempt + 1);
  }

  const body = await response.text().catch(() => '');
  const detail = redact(body.slice(0, 400));

  if (response.status === 401 || response.status === 403) {
    throw new GroqUnavailableError(
      'AUTH_FAILED',
      'Groq rejected the API key. Check GROQ_API_KEY in .env.',
      response.status,
    );
  }
  if (response.status === 429) {
    throw new GroqUnavailableError(
      'RATE_LIMITED',
      'Groq rate limit reached. Please try again shortly.',
      response.status,
    );
  }
  throw new GroqUnavailableError(
    'UPSTREAM_ERROR',
    `Groq returned ${response.status}: ${detail}`,
    response.status,
  );
}

function stripThinking(text: string): string {
  // Strip <think>...</think> tags if model emits thinking tokens
  return text.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
}

function extractJsonString(raw: string): string {
  let text = stripThinking(raw).trim();
  // Strip markdown code fences if present: ```json ... ``` or ``` ... ```
  if (text.startsWith('```')) {
    text = text.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();
  }
  const firstBrace = text.indexOf('{');
  const lastBrace = text.lastIndexOf('}');
  if (firstBrace !== -1 && lastBrace !== -1 && lastBrace > firstBrace) {
    return text.slice(firstBrace, lastBrace + 1);
  }
  return text;
}

async function chatJson<T>(
  schema: z.ZodType<T>,
  options: {
    system: string;
    user: string | ChatMessage['content'];
    model?: string;
    temperature?: number;
    maxTokens?: number;
    signal?: AbortSignal;
  },
): Promise<{ data: T; model: string; latencyMs: number; tokensUsed?: number }> {
  const started = Date.now();

  let systemContent = options.system;
  // Groq API requires the word 'json' in messages when response_format is json_object
  if (!systemContent.toLowerCase().includes('json')) {
    systemContent = `${systemContent}\n\nReturn the response as a valid JSON object.`;
  }

  const messages: ChatMessage[] = [
    { role: 'system', content: systemContent },
    { role: 'user', content: options.user },
  ];

  const body: Record<string, unknown> = {
    model: options.model ?? CONFIG.chatModel,
    messages,
    temperature: options.temperature ?? 0.15,
    response_format: { type: 'json_object' as const },
    reasoning_format: 'hidden',
  };
  if (options.maxTokens) {
    body.max_tokens = options.maxTokens;
  }

  const response = await groqFetch(
    '/chat/completions',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: options.signal,
    },
  );

  const payload = (await response.json()) as {
    choices?: { message?: { content?: string } }[];
    model?: string;
    usage?: { total_tokens?: number };
  };

  const rawContent = payload.choices?.[0]?.message?.content ?? '';
  const cleaned = extractJsonString(rawContent);

  let parsed: unknown;
  try {
    parsed = JSON.parse(cleaned);
  } catch {
    // Attempt extracting JSON object with regex if trailing garbage exists
    const match = cleaned.match(/\{[\s\S]*\}/);
    if (match) {
      try {
        parsed = JSON.parse(match[0]);
      } catch {
        throw new GroqUnavailableError(
          'INVALID_RESPONSE',
          'Could not parse JSON response from Groq.',
        );
      }
    } else {
      throw new GroqUnavailableError(
        'INVALID_RESPONSE',
        'Could not parse JSON response from Groq.',
      );
    }
  }

  const validated = schema.safeParse(parsed);
  if (!validated.success) {
    throw new GroqUnavailableError(
      'INVALID_RESPONSE',
      `Groq response did not match schema: ${validated.error.issues.map((i) => i.message).join('; ')}`,
    );
  }

  return {
    data: validated.data,
    model: payload.model ?? options.model ?? CONFIG.chatModel,
    latencyMs: Date.now() - started,
    tokensUsed: payload.usage?.total_tokens,
  };
}

// ------------------------------------------------------------- prompts & safety ---

const SAFETY_PREAMBLE = `You are an information-organisation assistant inside a healthcare TRIAGE-SUPPORT prototype used by trained health workers, nurses and doctors.

ABSOLUTE RULES — you must obey every one of these:
1. Do NOT diagnose disease — no condition is ever named as an explanation for symptoms.
2. Do NOT prescribe or recommend medicines, dosages or treatments.
3. Do NOT recommend treatment, procedures or investigations.
4. Do NOT replace qualified healthcare professionals. Every case is reviewed by a human.
5. You organize, translate, extract symptoms and timeline, list missing information, and draft follow-up questions.`;

const NO_MEDICATION_LINE = 'Never name or suggest a drug, medicine, injection, IV fluid or dosage.';

function metaFrom(
  result: { model: string; latencyMs: number; tokensUsed?: number },
  safety: { passed: boolean; violations: { reason: string; excerpt: string }[]; sanitised: string },
): AiCallMeta {
  return {
    model: result.model,
    promptVersion: PROMPT_VERSION,
    latencyMs: result.latencyMs,
    tokensUsed: result.tokensUsed,
    safety,
    generatedAt: new Date().toISOString(),
  };
}

// ------------------------------------------------------------- extraction & translation ---

export async function extractStructuredCase(
  input: CaseInput,
  options: { signal?: AbortSignal } = {},
): Promise<AiResult<StructuredCase>> {
  const targetLanguage = input.preferredLanguage ?? 'en';

  const system = `${SAFETY_PREAMBLE}

TASK: Organise the patient information you are given into structured JSON.
CRITICAL LIMIT: Generate at most 3 targeted, high-impact followUpQuestions initially.

Return ONLY a JSON object with this shape:
{
  "symptoms": [{ "name": string, "duration": string|null, "severity": "MILD"|"MODERATE"|"SEVERE"|"UNKNOWN"|null, "onset": string|null, "notes": string|null, "originalText": string|null, "confidence": number|null }],
  "duration": [string],
  "timeline": [{ "eventDate": string|null, "label": string, "description": string|null, "source": string|null }],
  "reportedObservations": [string],
  "missingInformation": [{ "label": string, "detail": string|null, "importance": "CRITICAL"|"IMPORTANT"|"OPTIONAL" }],
  "followUpQuestions": [{ "question": string, "questionEn": string|null, "rationale": string|null, "targetRole": "PATIENT"|"HEALTH_WORKER" }],
  "urgencySignals": [{ "label": string, "detail": string|null, "severity": "CRITICAL"|"HIGH"|"MODERATE", "matchedText": string|null }],
  "summary": string,
  "suggestedCategory": "ROUTINE"|"REVIEW"|"URGENT"|"REFERRAL"|null,
  "language": string|null
}

Rules:
- "followUpQuestions": Return EXACTLY 2 to 3 concise, plain-language questions to fill critical information gaps. ${NO_MEDICATION_LINE}${
    targetLanguage !== 'en'
      ? ` Write every question in language code "${targetLanguage}", with questionEn translated into English.`
      : ' questionEn is null for English questions.'
  }
- "summary": 2-3 neutral sentences for clinical staff without diagnoses or conclusions.`;

  const user = `PATIENT COMPLAINT:
Chief complaint: ${input.chiefComplaint ?? 'None'}
Narrative: """${input.narrative ?? 'None'}"""
Staff notes: """${input.structuredNote ?? 'None'}"""
Reports available: ${input.reports?.map((r) => `${r.label}: ${r.extractedText.slice(0, 2000)}`).join('\n') || 'None'}`;

  const result = await chatJson(structuredCaseSchema, { system, user, signal: options.signal });

  const summaryCheck = assertNonDiagnostic(result.data.summary ?? '');
  const data: StructuredCase = {
    ...result.data,
    summary: summaryCheck.sanitised,
    // Ensure capped at 3 questions
    followUpQuestions: (result.data.followUpQuestions ?? []).slice(0, 3).map((q) => {
      const checked = safeQuestion(q.question, q.questionEn, targetLanguage);
      return {
        ...q,
        question: checked.question,
        questionEn: checked.questionEn,
      };
    }),
  };

  return { data, meta: metaFrom(result, summaryCheck) };
}

export async function generateFollowUpQuestions(
  input: CaseInput,
  options: {
    language?: string;
    signal?: AbortSignal;
    avoidQuestions?: string[];
    existingAnswers?: { question: string; answer: string }[];
  } = {},
): Promise<AiResult<{ followUpQuestions: { question: string; questionEn: string | null; rationale: string | null; targetRole: 'PATIENT' | 'HEALTH_WORKER' }[] }>> {
  const targetLanguage = options.language ?? input.preferredLanguage ?? 'en';

  const avoidBlock = options.avoidQuestions && options.avoidQuestions.length > 0
    ? `\nPREVIOUSLY ASKED QUESTIONS (DO NOT REPEAT OR DUPLICATE THESE):\n${options.avoidQuestions.map((q) => `- ${q}`).join('\n')}\n`
    : '';

  const answersBlock = options.existingAnswers && options.existingAnswers.length > 0
    ? `\nANSWERS ALREADY PROVIDED:\n${options.existingAnswers.map((a) => `Q: ${a.question}\nA: ${a.answer}`).join('\n')}\n`
    : '';

  const system = `${SAFETY_PREAMBLE}

TASK: Generate 2 to 3 concise follow-up questions that clinical staff can ask to clarify remaining ambiguities in this case.
Rules:
- Generate ONLY 2 to 3 questions.
- Under 20 words each, everyday plain language.
- ${NO_MEDICATION_LINE}
- Do NOT repeat questions that have already been asked or answered. Focus on uncovering remaining clinical details (e.g., onset time, worsening triggers, prior conditions).
- Write questions in language code "${targetLanguage}". Provide English translation in "questionEn" if not English.${avoidBlock}${answersBlock}

Return ONLY a valid JSON object: {"followUpQuestions": [{"question": string, "questionEn": string|null, "rationale": string|null, "targetRole": "PATIENT"|"HEALTH_WORKER"}]}`;

  const user = `NARRATIVE: """${input.narrative ?? 'None'}"""
SYMPTOMS: ${input.symptoms?.map((s) => s.name).join(', ') || 'None'}`;

  const questionSchema = z.object({
    followUpQuestions: z.array(
      z.object({
        question: z.string(),
        questionEn: z.string().nullable().optional().default(null),
        rationale: z.string().nullable().optional().default(null),
        targetRole: z.enum(['PATIENT', 'HEALTH_WORKER']).default('PATIENT'),
      }),
    ),
  });

  const result = await chatJson(questionSchema, {
    system,
    user,
    maxTokens: 1024,
    signal: options.signal,
  });
  const safe = result.data.followUpQuestions.slice(0, 3).map((q) => {
    const checked = safeQuestion(q.question, q.questionEn, targetLanguage);
    return {
      ...q,
      question: checked.question,
      questionEn: checked.questionEn,
    };
  });

  return {
    data: { followUpQuestions: safe },
    meta: metaFrom(result, { passed: true, violations: [], sanitised: '' }),
  };
}

export const INDIAN_LANGUAGE_NAMES: Record<string, string> = {
  en: 'English',
  hi: 'Hindi',
  ta: 'Tamil',
  te: 'Telugu',
  bn: 'Bengali',
  mr: 'Marathi',
  gu: 'Gujarati',
  kn: 'Kannada',
  ml: 'Malayalam',
  pa: 'Punjabi',
  ur: 'Urdu',
  as: 'Assamese',
  or: 'Odia',
};

export async function translateText(
  text: string,
  targetLanguage: string,
  options: { sourceLanguage?: string; signal?: AbortSignal } = {},
): Promise<AiResult<{ detectedLanguage: string | null; translatedText: string; notes: string | null }>> {
  const langKey = targetLanguage.toLowerCase().trim();
  const langName = INDIAN_LANGUAGE_NAMES[langKey] ?? targetLanguage;
  const sourceLangHint = options.sourceLanguage
    ? `Source language: ${INDIAN_LANGUAGE_NAMES[options.sourceLanguage.toLowerCase()] ?? options.sourceLanguage}`
    : 'Source language: unknown (detect it automatically)';

  const system = `${SAFETY_PREAMBLE}

TASK: Faithfully translate the patient text into ${langName} (${targetLanguage}).
${sourceLangHint}

Translation Guidelines:
- Keep lay vocabulary (e.g. "chest discomfort" instead of medicalized jargon).
- Preserve all numbers, durations, times, dates and clinical units exactly.
- Never add medical advice, diagnosis, medications or treatment plans.
- If translating into ${langName}, output the text in its natural native script (or standard English if target is en).

Return ONLY a valid JSON object with the following format:
{
  "detectedLanguage": "${options.sourceLanguage ?? 'en'}",
  "translatedText": "Translated narrative in ${langName}",
  "notes": null
}`;

  const user = `TEXT TO TRANSLATE:
"""
${text}
"""`;

  const schema = z.object({
    detectedLanguage: z.string().nullable().optional().default(null),
    translatedText: z.string().default(''),
    notes: z.string().nullable().optional().default(null),
  });

  const result = await chatJson(schema, {
    system,
    user,
    temperature: 0.1,
    maxTokens: 2048,
    signal: options.signal,
  });
  const check = assertNonDiagnostic(result.data.translatedText);
  return {
    data: { ...result.data, translatedText: check.sanitised },
    meta: metaFrom(result, check),
  };
}

export async function summarizeCase(
  input: CaseInput,
  options: { signal?: AbortSignal } = {},
): Promise<AiResult<{ summary: string }>> {
  const system = `${SAFETY_PREAMBLE}

TASK: Write a 2-4 sentence neutral summary for clinicians covering what was reported, duration, and key gaps.
Do NOT diagnose or recommend treatments.
Return ONLY a valid JSON object: {"summary": string}`;

  const user = `NARRATIVE: """${input.narrative ?? 'None'}"""
SYMPTOMS: ${input.symptoms?.map((s) => s.name).join(', ') || 'None'}
OBSERVATIONS: ${input.structuredNote ?? 'None'}`;

  const schema = z.object({ summary: z.string().default('') });
  const result = await chatJson(schema, {
    system,
    user,
    maxTokens: 1024,
    signal: options.signal,
  });
  const check = assertNonDiagnostic(result.data.summary);
  return {
    data: { summary: check.sanitised },
    meta: metaFrom(result, check),
  };
}

export async function summarizeReport(
  ocrText: string,
  options: { reportLabel?: string; signal?: AbortSignal } = {},
): Promise<AiResult<StructuredReport>> {
  const system = `${SAFETY_PREAMBLE}

TASK: Extract and structure every laboratory test, diagnostic measurement, vital sign, and clinical finding from this medical report text into a structured JSON dataset.
INSTRUCTIONS:
1. Extract ALL test rows into the "measurements" array. For each measurement:
   - "name": Exact test or analyte name (e.g., "Hemoglobin", "Total Leukocyte Count (WBC)", "Platelet Count", "Serum Creatinine", "RBC Count", "PCV / Hematocrit").
   - "value": The numerical or qualitative result verbatim (e.g., "13.2", "14,500", "Negative").
   - "unit": The measurement unit (e.g., "g/dL", "/cumm", "mg/dL", "%").
   - "referenceRange": The biological reference interval if listed (e.g., "13.0 - 17.0", "4,000 - 11,000").
   - "flag": "HIGH" if value exceeds normal range, "LOW" if value is below normal range, "NORMAL" if within normal range, or "UNKNOWN".
2. "reportType": Specific type of report (e.g. "Complete Blood Count (CBC)", "Biochemistry Report", "Lipid Profile", "Liver Function Test", "Radiology Report").
3. "collectedDate": Date of specimen collection or test if present, else null.
4. "facilityName": Hospital, clinic, or laboratory name if visible, else null.
5. "observations": Significant clinical observations, pathologist comments, or abnormal findings verbatim.
6. "summary": Brief factual overview of findings and abnormal values without providing medical diagnoses.

Return ONLY a valid JSON object matching this schema.`;

  const user = `REPORT LABEL: ${options.reportLabel ?? 'Clinical Document'}
OCR TEXT:
"""
${ocrText.slice(0, 15000)}
"""`;

  const measurementSchema = z.object({
    name: z.string().default(''),
    value: z.string().nullable().optional().default(null),
    unit: z.string().nullable().optional().default(null),
    referenceRange: z.string().nullable().optional().default(null),
    flag: z.enum(['LOW', 'NORMAL', 'HIGH', 'UNKNOWN']).default('UNKNOWN'),
  });

  const schema = z.object({
    reportType: z.string().default('Lab Report'),
    collectedDate: z.string().nullable().optional().default(null),
    facilityName: z.string().nullable().optional().default(null),
    measurements: z.array(measurementSchema).default([]),
    observations: z.array(z.string()).default([]),
    summary: z.string().default(''),
    uncertainFields: z.array(z.string()).default([]),
  });

  const result = await chatJson(schema, {
    system,
    user,
    maxTokens: 2048,
    signal: options.signal,
  });
  const check = assertNonDiagnostic(result.data.summary);
  return {
    data: { ...result.data, summary: check.sanitised },
    meta: metaFrom(result, check),
  };
}

export async function generateReferralDraft(
  input: CaseInput & { toFacilityName: string; fromFacilityName: string; reason: string },
  options: { signal?: AbortSignal } = {},
): Promise<AiResult<ReferralDraft>> {
  const system = `${SAFETY_PREAMBLE}

TASK: Draft a professional referral transfer note.
Do NOT state a diagnosis. Describe observed problems and reasons for transfer.
Return ONLY a valid JSON object: {"reasonForReferral": string, "clinicalSummary": string, "reportedSymptoms": string, "timelineSummary": string, "relevantReportFindings": string, "urgencyStatement": string, "informationGaps": string, "draftNote": string}`;

  const user = `REFERRING FACILITY: ${input.fromFacilityName}
RECEIVING FACILITY: ${input.toFacilityName}
REASON: ${input.reason}
NARRATIVE: """${input.narrative ?? 'None'}"""
SYMPTOMS: ${input.symptoms?.map((s) => s.name).join(', ') || 'None'}`;

  const schema = z.object({
    reasonForReferral: z.string().default(''),
    clinicalSummary: z.string().default(''),
    reportedSymptoms: z.string().default(''),
    timelineSummary: z.string().default(''),
    relevantReportFindings: z.string().default(''),
    urgencyStatement: z.string().default(''),
    informationGaps: z.string().default(''),
    draftNote: z.string().default(''),
  });

  const result = await chatJson(schema, {
    system,
    user,
    maxTokens: 2048,
    signal: options.signal,
  });
  const check = assertNonDiagnostic(result.data.clinicalSummary);
  return {
    data: result.data,
    meta: metaFrom(result, check),
  };
}

export async function explainInformationExtraction(
  input: CaseInput,
  structured: Partial<StructuredCase>,
  options: { signal?: AbortSignal } = {},
): Promise<AiResult<ExtractionExplanation>> {
  const system = `${SAFETY_PREAMBLE}
Explain to a clinician how structured fields were derived from patient words and lab text without diagnosing.
Return ONLY a valid JSON object: {"explanation": string, "steps": [{"label": string, "detail": string}], "sourcesUsed": [string], "limitations": [string]}`;

  const user = `NARRATIVE: """${input.narrative ?? 'None'}"""
EXTRACTED SYMPTOMS: ${structured.symptoms?.map((s) => s.name).join(', ') || 'None'}`;

  const schema = z.object({
    explanation: z.string().default(''),
    steps: z.array(z.object({ label: z.string(), detail: z.string() })).default([]),
    sourcesUsed: z.array(z.string()).default([]),
    limitations: z.array(z.string()).default([]),
  });

  const result = await chatJson(schema, {
    system,
    user,
    maxTokens: 2048,
    signal: options.signal,
  });
  return {
    data: result.data,
    meta: metaFrom(result, { passed: true, violations: [], sanitised: '' }),
  };
}

// ------------------------------------------------------------- Vision OCR with qwen3.8-27b ---

export async function runGroqVisionOcr(
  buffer: Buffer,
  mimeType: string,
  options: { signal?: AbortSignal } = {},
): Promise<{ text: string; pageCount: number; model: string }> {
  const base64Data = buffer.toString('base64');
  const dataUri = `data:${mimeType};base64,${base64Data}`;

  const system = `You are a high-precision medical document OCR system.
Your sole job is to transcribe the visible text, test results, lab values, reference ranges, dates, and doctor notes from this document image.
Output the transcribed content in clean, organized markdown.
Copy all numbers, units, and flags accurately. Do not invent or extrapolate missing parts.`;

  const userContent: ChatMessage['content'] = [
    {
      type: 'image_url',
      image_url: { url: dataUri },
    },
    {
      type: 'text',
      text: 'Transcribe this document image completely and faithfully into markdown format.',
    },
  ];

  const response = await groqFetch(
    '/chat/completions',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: CONFIG.chatModel,
        messages: [
          { role: 'system', content: system },
          { role: 'user', content: userContent },
        ],
        temperature: 0.1,
      }),
      signal: options.signal,
    },
  );

  const payload = (await response.json()) as {
    choices?: { message?: { content?: string } }[];
    model?: string;
  };

  const text = stripThinking(payload.choices?.[0]?.message?.content ?? '').trim();
  return {
    text,
    pageCount: 1,
    model: payload.model ?? CONFIG.chatModel,
  };
}

// ------------------------------------------------------------- Groq Whisper STT ---

export async function transcribeGroqAudio(
  buffer: Buffer,
  mimeType: string,
  options: { language?: string; fileName?: string; signal?: AbortSignal } = {},
): Promise<{ text: string; model: string; detectedLanguage: string | null }> {
  const form = new FormData();
  const ext = mimeType.includes('webm') ? 'webm' : mimeType.includes('ogg') ? 'ogg' : 'wav';
  const fileName = options.fileName ?? `voice-recording.${ext}`;

  form.append('file', new Blob([new Uint8Array(buffer)], { type: mimeType }), fileName);
  form.append('model', CONFIG.audioModel);
  if (options.language) form.append('language', options.language);

  const response = await groqFetch(
    '/audio/transcriptions',
    {
      method: 'POST',
      body: form,
      signal: options.signal,
    },
  );

  const payload = (await response.json()) as {
    text?: string;
    language?: string | null;
  };

  const text = (payload.text ?? '').trim();
  return {
    text,
    model: CONFIG.audioModel,
    detectedLanguage: payload.language ?? null,
  };
}

/**
 * Fast Groq LPU fallback for voice intake extraction and next question generation.
 */
export async function processVoiceIntakeTurnWithGroq(
  prompt: string,
): Promise<{ updates?: Record<string, string | null>; nextQuestion?: string } | null> {
  if (!isGroqConfigured()) return null;

  try {
    const response = await groqFetch('/chat/completions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: CONFIG.chatModel,
        messages: [{ role: 'user', content: prompt }],
        response_format: { type: 'json_object' },
        temperature: 0.1,
      }),
    });

    if (!response.ok) {
      return null;
    }

    const json = (await response.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };

    const content = json.choices?.[0]?.message?.content;
    if (!content) return null;

    return JSON.parse(content) as {
      updates?: Record<string, string | null>;
      nextQuestion?: string;
    };
  } catch (error) {
    console.warn('[groqService] Voice intake turn fallback failed:', error);
    return null;
  }
}

/**
 * Fast Groq LPU fallback for clinical triage color code determination.
 */
export async function suggestTriageColorGroq(
  input: CaseInput,
  options: { signal?: AbortSignal } = {},
): Promise<any | null> {
  if (!isGroqConfigured()) return null;

  const system = `${SAFETY_PREAMBLE}
TASK: Analyze the patient case details and assign an official TRIAGE COLOR CODE (RED, ORANGE, YELLOW, GREEN, or BLUE) under standard emergency triage scales (Manchester / ESI).
- RED: Immediate (Acuity 1) - Life-threatening emergency, severe respiratory distress, acute chest pain, altered consciousness. Priority goal: < 5 min. Routing: Emergency Department.
- ORANGE: Very Urgent (Acuity 2) - Severe pain, high-risk presentation, rapid progression potential, acute neurological signs. Priority goal: < 15 min. Routing: Emergency Department.
- YELLOW: Urgent Review (Acuity 3) - Serious symptoms requiring prompt clinical evaluation (30-60 min) but physiologically stable. Routing: OPD Queue Triage.
- GREEN: Routine (Acuity 4) - Mild symptoms, walking wounded (within 4 hrs). Routing: OPD Queue Triage.
- BLUE: Referral (Acuity 5) - Non-urgent, chronic condition suitable for elective follow-up. Routing: OPD Queue Triage.

CRITICAL RULES:
- Do NOT diagnose any specific medical disease.
- Do NOT prescribe or recommend medicines or dosages.
- Return ONLY valid JSON with keys "color", "rationale", and "recommendedResponseTime".`;

  const user = `Case Reference: ${input.caseCode ?? 'N/A'}
Chief Complaint: ${input.chiefComplaint ?? '(None)'}
Patient Narrative: ${input.narrative ?? '(None)'}
Patient Demographics: Age ${input.ageYears ?? 'unknown'} yrs, Gender ${input.gender ?? 'unknown'}
Symptoms: ${input.symptoms?.map((s) => `${s.name} (${s.severity ?? 'unspecified'})`).join(', ') || '(None)'}
Urgency Signals: ${input.urgencySignals?.map((u) => `${u.label}: ${u.detail}`).join('; ') || '(None)'}
Reports & Labs: ${input.reports?.map((r) => `[${r.label}]: ${r.extractedText.slice(0, 1000)}`).join('\n') || '(None)'}`;

  const schema = z.object({
    color: z.enum(['RED', 'ORANGE', 'YELLOW', 'GREEN', 'BLUE']),
    rationale: z.string(),
    recommendedResponseTime: z.string().optional(),
  });

  try {
    const result = await chatJson(schema, {
      system,
      user,
      temperature: 0.1,
      signal: options.signal,
    });

    const colorKey = result.data.color as TriageColorCode;
    const meta = TRIAGE_COLOR_META[colorKey] ?? TRIAGE_COLOR_META.YELLOW;

    return {
      color: colorKey,
      colorLabel: meta.label,
      urgencyLevel: meta.level,
      colorHex: meta.hex,
      badgeClass: meta.badgeClass,
      dotClass: meta.dotClass,
      borderClass: meta.borderClass,
      defaultResponseTime: meta.defaultResponseTime,
      targetUnit: meta.targetUnit,
      assignedDoctor: meta.assignedDoctor,
      isEmergency: meta.isEmergency,
      routingTrack: meta.routingTrack,
      rationale: result.data.rationale,
      recommendedResponseTime: result.data.recommendedResponseTime || meta.defaultResponseTime,
      generatedAt: new Date().toISOString(),
      model: result.model,
    };
  } catch (err) {
    console.warn('[groqService] suggestTriageColorGroq error:', err);
    return null;
  }
}

