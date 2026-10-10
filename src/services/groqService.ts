import 'server-only';

import { z } from 'zod';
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
  requestTimeoutMs: 60_000,
  maxRetries: 2,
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

export class GroqUnavailableError extends Error {
  readonly code: string;
  readonly status?: number;

  constructor(code: string, message: string, status?: number) {
    super(message);
    this.name = 'GroqUnavailableError';
    this.code = code;
    this.status = status;
  }

  get userMessage(): string {
    return 'AI processing is temporarily unavailable. Please continue with manual review.';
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

async function chatJson<T>(
  schema: z.ZodType<T>,
  options: {
    system: string;
    user: string | ChatMessage['content'];
    model?: string;
    temperature?: number;
    signal?: AbortSignal;
  },
): Promise<{ data: T; model: string; latencyMs: number; tokensUsed?: number }> {
  const started = Date.now();

  const messages: ChatMessage[] = [
    { role: 'system', content: options.system },
    { role: 'user', content: options.user },
  ];

  const body = {
    model: options.model ?? CONFIG.chatModel,
    messages,
    temperature: options.temperature ?? 0.15,
    response_format: { type: 'json_object' as const },
    reasoning_format: 'hidden',
  };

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
  const cleaned = stripThinking(rawContent);

  let parsed: unknown;
  try {
    parsed = JSON.parse(cleaned);
  } catch {
    // Attempt extracting JSON object from markdown if model wrapped it
    const match = cleaned.match(/\{[\s\S]*\}/);
    if (match) {
      parsed = JSON.parse(match[0]);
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

Return ONLY: {"followUpQuestions": [{"question": string, "questionEn": string|null, "rationale": string|null, "targetRole": "PATIENT"|"HEALTH_WORKER"}]}`;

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

  const result = await chatJson(questionSchema, { system, user, signal: options.signal });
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

export async function translateText(
  text: string,
  targetLanguage: string,
  options: { sourceLanguage?: string; signal?: AbortSignal } = {},
): Promise<AiResult<{ detectedLanguage: string | null; translatedText: string; notes: string | null }>> {
  const system = `${SAFETY_PREAMBLE}

TASK: Translate the patient's text faithfully into ${targetLanguage}.
- Keep lay vocabulary (e.g. "chest discomfort" instead of medicalized jargon).
- Preserve all numbers, durations, times, and units exactly.
- Never add advice or diagnosis.

Return ONLY: {"detectedLanguage": string|null, "translatedText": string, "notes": string|null}`;

  const user = `TEXT TO TRANSLATE:
"""
${text}
"""`;

  const schema = z.object({
    detectedLanguage: z.string().nullable().optional().default(null),
    translatedText: z.string().default(''),
    notes: z.string().nullable().optional().default(null),
  });

  const result = await chatJson(schema, { system, user, signal: options.signal });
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
Return ONLY: {"summary": string}`;

  const user = `NARRATIVE: """${input.narrative ?? 'None'}"""
SYMPTOMS: ${input.symptoms?.map((s) => s.name).join(', ') || 'None'}
OBSERVATIONS: ${input.structuredNote ?? 'None'}`;

  const schema = z.object({ summary: z.string().default('') });
  const result = await chatJson(schema, { system, user, signal: options.signal });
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

TASK: Structure lab/medical report text into JSON.
Copy values, units and reference ranges exactly.
Do NOT diagnose or interpret clinical meaning.

Return ONLY: {"reportType": string, "collectedDate": string|null, "facilityName": string|null, "measurements": [{"name": string, "value": string|null, "unit": string|null, "referenceRange": string|null, "flag": "LOW"|"NORMAL"|"HIGH"|"UNKNOWN"}], "observations": [string], "summary": string, "uncertainFields": [string]}`;

  const user = `OCR TEXT:
"""
${ocrText.slice(0, 10000)}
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

  const result = await chatJson(schema, { system, user, signal: options.signal });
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
Return ONLY: {"reasonForReferral": string, "clinicalSummary": string, "reportedSymptoms": string, "timelineSummary": string, "relevantReportFindings": string, "urgencyStatement": string, "informationGaps": string, "draftNote": string}`;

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

  const result = await chatJson(schema, { system, user, signal: options.signal });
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
Return ONLY: {"explanation": string, "steps": [{"label": string, "detail": string}], "sourcesUsed": [string], "limitations": [string]}`;

  const user = `NARRATIVE: """${input.narrative ?? 'None'}"""
EXTRACTED SYMPTOMS: ${structured.symptoms?.map((s) => s.name).join(', ') || 'None'}`;

  const schema = z.object({
    explanation: z.string().default(''),
    steps: z.array(z.object({ label: z.string(), detail: z.string() })).default([]),
    sourcesUsed: z.array(z.string()).default([]),
    limitations: z.array(z.string()).default([]),
  });

  const result = await chatJson(schema, { system, user, signal: options.signal });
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
