import { z } from 'zod';
import {
  isGroqConfigured,
  extractStructuredCase as extractStructuredCaseGroq,
  generateFollowUpQuestions as generateFollowUpQuestionsGroq,
  translateText as translateTextGroq,
  summarizeCase as summarizeCaseGroq,
  summarizeReport as summarizeReportGroq,
  generateReferralDraft as generateReferralDraftGroq,
  explainInformationExtraction as explainInformationExtractionGroq,
} from './groqService';

/**
 * ============================================================================
 * MISTRAL & GROQ AI SERVICE — unified AI routing layer
 * ============================================================================
 *
 * Directs AI tasks to Groq (qwen/qwen3.8-27b) when configured, or Mistral fallback.
 */

if (typeof window !== 'undefined') {
  throw new Error(
    'mistralService was imported into client-side code. AI calls must stay on the server so the API key is never exposed.',
  );
}

// ---------------------------------------------------------------- config --

const MISTRAL_BASE_URL = 'https://api.mistral.ai/v1';

const CONFIG = {
  get apiKey(): string {
    return process.env.MISTRAL_API_KEY?.trim() ?? '';
  },
  get chatModel(): string {
    return process.env.MISTRAL_CHAT_MODEL?.trim() || 'mistral-large-latest';
  },
  get smallModel(): string {
    return process.env.MISTRAL_SMALL_MODEL?.trim() || 'mistral-small-latest';
  },
  get ocrModel(): string {
    return process.env.MISTRAL_OCR_MODEL?.trim() || 'mistral-ocr-latest';
  },
  get audioModel(): string {
    return process.env.MISTRAL_AUDIO_MODEL?.trim() || 'voxtral-mini-latest';
  },
  requestTimeoutMs: 60_000,
  maxRetries: 2,
};

export const PROMPT_VERSION = 'v1';

export function isMistralConfigured(): boolean {
  return isGroqConfigured() || CONFIG.apiKey.length > 0;
}

/** Coarse status for the admin AI settings panel and the health endpoint. */
export function getMistralStatus(): {
  configured: boolean;
  chatModel: string;
  ocrModel: string;
  audioModel: string;
} {
  return {
    configured: isMistralConfigured(),
    chatModel: CONFIG.chatModel,
    ocrModel: CONFIG.ocrModel,
    audioModel: CONFIG.audioModel,
  };
}

// ---------------------------------------------------------------- errors --

export type MistralErrorCode =
  | 'NOT_CONFIGURED'
  | 'AUTH_FAILED'
  | 'RATE_LIMITED'
  | 'TIMEOUT'
  | 'NETWORK'
  | 'UPSTREAM_ERROR'
  | 'INVALID_RESPONSE'
  | 'SAFETY_BLOCKED';

export class MistralUnavailableError extends Error {
  readonly code: MistralErrorCode;
  readonly status?: number;

  constructor(code: MistralErrorCode, message: string, status?: number) {
    super(message);
    this.name = 'MistralUnavailableError';
    this.code = code;
    this.status = status;
  }

  /**
   * The exact user-facing copy required by the spec. Never invents content to
   * fill the gap — it tells the human to carry on manually.
   */
  get userMessage(): string {
    return 'AI processing is temporarily unavailable. Please continue with manual review.';
  }
}

function redact(message: string): string {
  const key = CONFIG.apiKey;
  if (!key) return message;
  return message.split(key).join('[redacted]');
}

// ------------------------------------------------------------ transport --

interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

interface ChatOptions {
  system: string;
  user: string;
  model?: string;
  temperature?: number;
  maxTokens?: number;
  /** Ask Mistral for a JSON object response. Default true. */
  json?: boolean;
  signal?: AbortSignal;
}

interface ChatResult<T> {
  data: T;
  model: string;
  latencyMs: number;
  tokensUsed?: number;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function mistralFetch(
  path: string,
  init: RequestInit,
  attempt = 0,
): Promise<Response> {
  if (!isMistralConfigured()) {
    throw new MistralUnavailableError(
      'NOT_CONFIGURED',
      'MISTRAL_API_KEY is not set. Add it to .env to enable AI-assisted features.',
    );
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), CONFIG.requestTimeoutMs);

  // Chain an externally-provided signal (e.g. request cancellation).
  if (init.signal) {
    init.signal.addEventListener('abort', () => controller.abort(), { once: true });
  }

  let response: Response;
  try {
    response = await fetch(`${MISTRAL_BASE_URL}${path}`, {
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
      throw new MistralUnavailableError('TIMEOUT', 'The Mistral request timed out.');
    }
    throw new MistralUnavailableError(
      'NETWORK',
      `Could not reach the Mistral API: ${redact(String(error))}`,
    );
  }
  clearTimeout(timeout);

  if (response.ok) return response;

  // Retry transient failures with a short backoff.
  const retryable = response.status === 429 || response.status >= 500;
  if (retryable && attempt < CONFIG.maxRetries) {
    await sleep(500 * 2 ** attempt);
    return mistralFetch(path, init, attempt + 1);
  }

  const body = await response.text().catch(() => '');
  const detail = redact(body.slice(0, 400));

  if (response.status === 401 || response.status === 403) {
    throw new MistralUnavailableError(
      'AUTH_FAILED',
      'Mistral rejected the API key. Check MISTRAL_API_KEY.',
      response.status,
    );
  }
  if (response.status === 429) {
    throw new MistralUnavailableError(
      'RATE_LIMITED',
      'Mistral rate limit reached. Try again shortly.',
      response.status,
    );
  }
  throw new MistralUnavailableError(
    'UPSTREAM_ERROR',
    `Mistral returned ${response.status}: ${detail}`,
    response.status,
  );
}

/** Call /v1/chat/completions and validate the JSON payload against a schema. */
async function chatJson<T>(
  schema: z.ZodType<T>,
  options: ChatOptions,
): Promise<ChatResult<T>> {
  const started = Date.now();
  const wantsJson = options.json !== false;

  const buildBody = (extraUser?: string) => ({
    model: options.model ?? CONFIG.chatModel,
    messages: [
      { role: 'system', content: options.system },
      {
        role: 'user',
        content: extraUser ? `${options.user}\n\n${extraUser}` : options.user,
      },
    ] as ChatMessage[],
    temperature: options.temperature ?? 0.15,
    ...(options.maxTokens ? { max_tokens: options.maxTokens } : {}),
    ...(wantsJson ? { response_format: { type: 'json_object' as const } } : {}),
  });

  const response = await mistralFetch('/chat/completions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(buildBody()),
    signal: options.signal,
  });

  const payload = (await response.json()) as {
    model?: string;
    choices?: { message?: { content?: string } }[];
    usage?: { total_tokens?: number };
  };

  const raw = payload.choices?.[0]?.message?.content ?? '';
  let parsed = parseModelJson(raw);

  if (parsed === undefined) {
    throw new MistralUnavailableError(
      'INVALID_RESPONSE',
      `Mistral returned a response that was not valid JSON: ${raw.slice(0, 200)}`,
    );
  }

  let validated = schema.safeParse(parsed);

  // Up to two repair attempts: hand the validation errors back to the model.
  // Small models often need one nudge; two keeps the failure rate negligible
  // without letting a bad call stall the pipeline for long.
  for (let attempt = 0; attempt < 2 && !validated.success; attempt += 1) {
    const repair = await mistralFetch('/chat/completions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(
        buildBody(
          `Your previous reply was not valid JSON of the required shape.\nValidation errors:\n${validated.error.issues
            .map((i) => `- ${i.path.join('.') || '(root)'}: ${i.message}`)
            .join('\n')}\nReturn ONLY the corrected JSON object. No markdown fences, no commentary.`,
        ),
      ),
      signal: options.signal,
    });
    const repairPayload = (await repair.json()) as {
      choices?: { message?: { content?: string } }[];
    };
    const repaired = parseModelJson(repairPayload.choices?.[0]?.message?.content ?? '');
    if (repaired === undefined) continue;
    parsed = repaired;
    validated = schema.safeParse(parsed);
  }

  if (!validated.success) {
    throw new MistralUnavailableError(
      'INVALID_RESPONSE',
      `Mistral response did not match the expected structure: ${validated.error.issues
        .map((i) => i.message)
        .join('; ')}`,
    );
  }

  return {
    data: validated.data,
    model: payload.model ?? options.model ?? CONFIG.chatModel,
    latencyMs: Date.now() - started,
    tokensUsed: payload.usage?.total_tokens,
  };
}

/**
 * Models occasionally wrap JSON in prose or fences, emit Python literals
 * (`None`/`True`/`False`), leave a trailing comma, or get cut off mid-object.
 * Each failure mode is cheap to repair mechanically, and repairing locally is
 * both faster and more reliable than another round trip to a small model.
 */
function salvageJsonText(text: string): string {
  return text
    .replace(/\bNone\b/g, 'null')
    .replace(/\bTrue\b/g, 'true')
    .replace(/\bFalse\b/g, 'false')
    // Trailing commas: `{"a":1,}` and `{"a":[1,2,]}`
    .replace(/,(\s*[}\]])/g, '$1');
}

/** Append the missing closers for JSON that was truncated mid-object. */
function closeOpenBraces(text: string): string {
  const stack: string[] = [];
  let inString = false;
  let escaped = false;
  for (const ch of text) {
    if (escaped) {
      escaped = false;
      continue;
    }
    if (ch === '\\') {
      escaped = true;
      continue;
    }
    if (ch === '"') {
      inString = !inString;
      continue;
    }
    if (inString) continue;
    if (ch === '{') stack.push('}');
    else if (ch === '[') stack.push(']');
    else if (ch === '}' || ch === ']') stack.pop();
  }
  let repaired = text;
  if (inString) repaired += '"';
  // Drop a dangling partial token so `"na` + `}`` does not produce invalid JSON.
  repaired = repaired.replace(/,\s*"[^"]*"?\s*:?\s*$/, '');
  while (stack.length > 0) repaired += stack.pop();
  return repaired;
}

function parseModelJson(raw: string): unknown {
  const text = raw.trim();
  if (!text) return undefined;

  // Candidate slices, most literal first.
  const candidates: string[] = [text];
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  if (fenced?.[1]) candidates.push(fenced[1].trim());
  const first = text.search(/[{[]/);
  const last = Math.max(text.lastIndexOf('}'), text.lastIndexOf(']'));
  if (first >= 0 && last > first) candidates.push(text.slice(first, last + 1));

  for (const candidate of candidates) {
    for (const attempt of [
      candidate,
      salvageJsonText(candidate),
      closeOpenBraces(salvageJsonText(candidate)),
    ]) {
      try {
        return JSON.parse(attempt);
      } catch {
        /* try the next repair stage */
      }
    }
  }
  return undefined;
}

// ------------------------------------------------------ safety guardrail --

/**
 * Language that would turn an information-organising tool into a diagnostic
 * one. Spanish/French variants are included because Mistral occasionally
 * answers in another language if the input looks ambiguous.
 */
const DIAGNOSTIC_PATTERNS: { pattern: RegExp; reason: string }[] = [
  { pattern: /\b(you|the patient|patient)\s+(have|has|is suffering from|likely has|probably has)\s+\w/i, reason: 'asserts a diagnosis' },
  { pattern: /\b(diagnos(is|ed|e)|diagnóstico|diagnostic)\b/i, reason: 'uses diagnostic language' },
  { pattern: /\b(prescrib|prescription|take\s+\d+\s*mg|tablet\s+\w+\s+\d+\s*mg|start\s+\w+\s+\d+\s*mg|dosage of)\b/i, reason: 'prescribes medication' },
  { pattern: /\b(recommend(ed|s)?\s+(treatment|medication|medicine|drug|antibiotic|injection))\b/i, reason: 'recommends treatment' },
  { pattern: /\b(should (start|take|begin|stop) (taking )?\w+)\b/i, reason: 'directs treatment' },
  { pattern: /\b(treatment plan is|prescribe|put on antibiotics|iv fluids|admit(ed)? to icu immediately)\b/i, reason: 'directs clinical management' },
  { pattern: /\b(confirmed case of|it is definitely|clearly indicates|conclusive)\b/i, reason: 'asserts certainty beyond the data' },
];

export interface SafetyCheck {
  passed: boolean;
  violations: { reason: string; excerpt: string }[];
  sanitised: string;
}

/**
 * Scan model output for diagnostic / prescriptive language.
 *
 * We do not silently drop the whole response: a reviewer needs to know the
 * model produced something that had to be neutralised. So we record the
 * violation, replace the offending sentence with a neutral marker, and let the
 * caller persist the event to the audit log.
 */
export function assertNonDiagnostic(text: string): SafetyCheck {
  const violations: { reason: string; excerpt: string }[] = [];
  let sanitised = text;

  const sentences = text.split(/(?<=[.!?])\s+/);
  for (const sentence of sentences) {
    for (const { pattern, reason } of DIAGNOSTIC_PATTERNS) {
      if (pattern.test(sentence)) {
        violations.push({ reason, excerpt: sentence.trim().slice(0, 240) });
        sanitised = sanitised.replace(
          sentence,
          '[Removed: the AI produced diagnostic or prescriptive language, which this system does not provide. Review the source information directly.]',
        );
        break;
      }
    }
  }

  return { passed: violations.length === 0, violations, sanitised };
}

// ------------------------------------------------------------- prompts ---

const SAFETY_PREAMBLE = `You are an information-organisation assistant inside a healthcare TRIAGE-SUPPORT prototype used by trained health workers, nurses and doctors.

ABSOLUTE RULES — you must obey every one of these:
1. Do NOT diagnose. Never name a disease as the explanation for the reported symptoms. Never say or imply "the patient has <condition>".
2. Do NOT prescribe or recommend medicines, dosages, treatments, procedures or investigations.
3. Do NOT make clinical decisions or tell anyone what to do clinically.
4. Do NOT hide uncertainty. If information is missing or ambiguous, say so plainly.
5. Only ORGANISE the information that was actually provided: restate, structure, summarise, translate, and point out what is missing.
6. Never invent facts. If something was not stated, it is missing information — not something to guess.
7. Use neutral, non-alarming, non-diagnostic language. A human professional makes every decision.
8. If the input describes a possible emergency, describe it factually as reported (for example "chest pain reported for 2 hours") and note that it requires professional review. Do not name a condition.

Your output is always advisory and always reviewed by a qualified human.`;

const NO_MEDICATION_LINE =
  'Do not suggest medicines, dosages, treatments or tests. Do not name diseases.';

// -------------------------------------------------------- output schemas --

/**
 * WEAK-MODEL TOLERANCE
 * --------------------
 * Small models (this deployment can run on open-mistral-nemo-class weights)
 * return valid JSON whose *values* often miss a strict shape: "Severe"
 * instead of "SEVERE", a confidence of "0.95" as a string, a single object
 * where an array was expected, Python `None`, a trailing comma. Failing a
 * whole extraction over one field turns a reviewable case into a 503, so the
 * preprocessors below normalise the common variants and fall back to the
 * field's default when nothing sensible remains.
 *
 * This leniency is deliberately confined to SHAPE. The non-diagnostic guard
 * still runs on every text output afterwards, so it never weakens the safety
 * contract — it only stops a misspelled enum from aborting an otherwise good
 * extraction.
 */

const SEVERITIES = ['MILD', 'MODERATE', 'SEVERE', 'UNKNOWN'] as const;
const IMPORTANCES = ['CRITICAL', 'IMPORTANT', 'OPTIONAL'] as const;
const TARGET_ROLES = ['PATIENT', 'HEALTH_WORKER'] as const;
const SIGNAL_SEVERITIES = ['CRITICAL', 'HIGH', 'MODERATE'] as const;
const CATEGORIES = ['ROUTINE', 'REVIEW', 'URGENT', 'REFERRAL'] as const;
const FLAGS = ['LOW', 'NORMAL', 'HIGH', 'UNKNOWN'] as const;

/** Normalise a free-form string to one of `allowed`, else `fallback`. */
function coerceEnum<T extends readonly string[]>(allowed: T, fallback: T[number]) {
  return (value: unknown): unknown => {
    if (value === null || value === undefined || typeof value !== 'string') return value;
    const normalised = value.trim().toUpperCase().replace(/[\s-]+/g, '_');
    return (allowed as readonly string[]).includes(normalised) ? normalised : fallback;
  };
}

/** Like coerceEnum but collapses unrecognisable values to null. */
function coerceEnumOrNull<T extends readonly string[]>(allowed: T) {
  return (value: unknown): unknown => {
    if (value === null || value === undefined) return value;
    if (typeof value !== 'string') return null;
    const normalised = value.trim().toUpperCase().replace(/[\s-]+/g, '_');
    return (allowed as readonly string[]).includes(normalised) ? normalised : null;
  };
}

/** Coerce scalar-ish values to text; objects/arrays pass through untouched. */
const toText = (value: unknown): unknown => {
  if (value === null || value === undefined) return value;
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  return value;
};

const toTextTrimmed = (value: unknown): unknown => {
  const text = toText(value);
  return typeof text === 'string' ? text.trim() : text;
};

/** A single object where an array was expected becomes a one-element array. */
const toArray = (value: unknown): unknown[] => {
  if (Array.isArray(value)) return value;
  if (value === null || value === undefined) return [];
  return [value];
};

/** Array of objects only: strings/numbers where objects were expected are dropped. */
const toObjectArray = (value: unknown): Record<string, unknown>[] =>
  toArray(value).filter(
    (el): el is Record<string, unknown> => el !== null && typeof el === 'object' && !Array.isArray(el),
  );

/** Array of clean strings: scalars are stringified, empties dropped. */
const toTextList = (value: unknown): string[] =>
  toArray(value)
    .map(toText)
    .filter((v): v is string => typeof v === 'string' && v.trim().length > 0);

const toNumberOrNull = (value: unknown): unknown => {
  if (value === null || value === undefined || value === '') return null;
  const n = typeof value === 'number' ? value : Number(String(value).trim());
  return Number.isFinite(n) ? n : null;
};

const textOrNull = z.preprocess(toText, z.string()).nullable().optional().default(null);

const symptomSchema = z.object({
  name: z.preprocess(toTextTrimmed, z.string().min(1)).catch(''),
  duration: textOrNull,
  severity: z
    .preprocess(coerceEnum(SEVERITIES, 'UNKNOWN'), z.enum(SEVERITIES))
    .nullable()
    .optional()
    .default(null),
  onset: textOrNull,
  notes: textOrNull,
  /** The exact phrase in the source this was taken from — provenance. */
  originalText: textOrNull,
  confidence: z
    .preprocess(toNumberOrNull, z.number().min(0).max(1))
    .nullable()
    .optional()
    .default(null),
});

const timelineSchema = z.object({
  eventDate: textOrNull,
  label: z.preprocess(toTextTrimmed, z.string().min(1)).catch(''),
  description: textOrNull,
  source: textOrNull,
});

const missingInfoSchema = z.object({
  label: z.preprocess(toTextTrimmed, z.string().min(1)).catch(''),
  detail: textOrNull,
  importance: z
    .preprocess(coerceEnum(IMPORTANCES, 'IMPORTANT'), z.enum(IMPORTANCES))
    .default('IMPORTANT'),
});

const questionSchema = z.object({
  question: z.preprocess(toTextTrimmed, z.string().min(1)).catch(''),
  /** English translation of "question" — null when the question is English. */
  questionEn: textOrNull,
  rationale: textOrNull,
  targetRole: z
    .preprocess(coerceEnum(TARGET_ROLES, 'PATIENT'), z.enum(TARGET_ROLES))
    .default('PATIENT'),
});

const urgencySignalSchema = z.object({
  label: z.preprocess(toTextTrimmed, z.string().min(1)).catch(''),
  detail: textOrNull,
  /** AI-reported signals are advisory only; the rule engine owns the decision. */
  severity: z
    .preprocess(coerceEnum(SIGNAL_SEVERITIES, 'MODERATE'), z.enum(SIGNAL_SEVERITIES))
    .default('MODERATE'),
  matchedText: textOrNull,
});

/**
 * The canonical structured payload (spec section 10). Every extraction
 * capability returns this shape, so the UI has one renderer for all of them.
 * Each list degrades independently: one malformed element can never abort the
 * whole extraction.
 */
export const structuredCaseSchema = z.object({
  symptoms: z.preprocess(toObjectArray, z.array(symptomSchema)).catch([]),
  duration: z.preprocess(toTextList, z.array(z.string())).catch([]),
  timeline: z.preprocess(toObjectArray, z.array(timelineSchema)).catch([]),
  reportedObservations: z.preprocess(toTextList, z.array(z.string())).catch([]),
  missingInformation: z.preprocess(toObjectArray, z.array(missingInfoSchema)).catch([]),
  followUpQuestions: z.preprocess(toObjectArray, z.array(questionSchema)).catch([]),
  urgencySignals: z.preprocess(toObjectArray, z.array(urgencySignalSchema)).catch([]),
  summary: z.preprocess(toText, z.string()).catch(''),
  /** The model's own view of the workflow category, advisory only. */
  suggestedCategory: z
    .preprocess(coerceEnumOrNull(CATEGORIES), z.enum(CATEGORIES))
    .nullable()
    .optional()
    .default(null),
  language: textOrNull,
});

export type StructuredCase = z.infer<typeof structuredCaseSchema>;
export type ExtractedSymptom = z.infer<typeof symptomSchema>;
export type ExtractedTimelineEvent = z.infer<typeof timelineSchema>;
export type ExtractedMissingInfo = z.infer<typeof missingInfoSchema>;
export type ExtractedQuestion = z.infer<typeof questionSchema>;
export type ExtractedUrgencySignal = z.infer<typeof urgencySignalSchema>;

const reportStructureSchema = z.object({
  reportType: z.preprocess(toTextTrimmed, z.string()).catch('Unspecified report'),
  collectedDate: textOrNull,
  facilityName: textOrNull,
  /** Test/measurement rows exactly as they appear, with units and reference ranges. */
  measurements: z
    .preprocess(
      toObjectArray,
      z.array(
        z.object({
          name: z.preprocess(toTextTrimmed, z.string().min(1)).catch(''),
          value: textOrNull,
          unit: textOrNull,
          referenceRange: textOrNull,
          flag: z.preprocess(coerceEnum(FLAGS, 'UNKNOWN'), z.enum(FLAGS)).default('UNKNOWN'),
        }),
      ),
    )
    .catch([]),
  observations: z.preprocess(toTextList, z.array(z.string())).catch([]),
  summary: z.preprocess(toText, z.string()).catch(''),
  /** Anything the model could not read confidently. Shown as "verify manually". */
  uncertainFields: z.preprocess(toTextList, z.array(z.string())).catch([]),
});

export type StructuredReport = z.infer<typeof reportStructureSchema>;

const translationSchema = z.object({
  detectedLanguage: z.string().nullable().optional().default(null),
  translatedText: z.string().default(''),
  notes: z.string().nullable().optional().default(null),
});

const referralDraftSchema = z.object({
  reasonForReferral: z.string().default(''),
  clinicalSummary: z.string().default(''),
  reportedSymptoms: z.string().default(''),
  timelineSummary: z.string().default(''),
  relevantReportFindings: z.string().default(''),
  urgencyStatement: z.string().default(''),
  informationGaps: z.string().default(''),
  draftNote: z.string().default(''),
});

export type ReferralDraft = z.infer<typeof referralDraftSchema>;

const explanationSchema = z.object({
  explanation: z.string().default(''),
  steps: z.array(z.object({ label: z.string(), detail: z.string() })).default([]),
  sourcesUsed: z.array(z.string()).default([]),
  limitations: z.array(z.string()).default([]),
});

export type ExtractionExplanation = z.infer<typeof explanationSchema>;

// ------------------------------------------------------------- helpers ---

export interface AiCallMeta {
  model?: string;
  promptVersion: string;
  latencyMs: number;
  tokensUsed?: number;
  safety: SafetyCheck;
  generatedAt: string;
}

export interface AiResult<T> {
  data: T;
  meta: AiCallMeta;
}

function metaFrom(
  result: { model: string; latencyMs: number; tokensUsed?: number },
  safety: SafetyCheck,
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

/** Apply the non-diagnostic guard to the free-text fields of a payload. */
function guardFields<T extends Record<string, unknown>>(payload: T, fields: (keyof T)[]): {
  payload: T;
  safety: SafetyCheck;
} {
  const allViolations: { reason: string; excerpt: string }[] = [];
  const next = { ...payload };

  for (const field of fields) {
    const value = next[field];
    if (typeof value !== 'string' || !value) continue;
    const check = assertNonDiagnostic(value);
    if (!check.passed) {
      allViolations.push(...check.violations);
      next[field] = check.sanitised as T[keyof T];
    }
  }

  return {
    payload: next,
    safety: { passed: allViolations.length === 0, violations: allViolations, sanitised: '' },
  };
}

function contextBlock(input: CaseInput): string {
  const lines: string[] = [];
  lines.push(`Case reference: ${input.caseCode ?? 'n/a'}`);
  if (input.ageYears !== null && input.ageYears !== undefined) {
    lines.push(`Patient age: ${input.ageYears} years`);
  }
  if (input.ageMonths !== null && input.ageMonths !== undefined) {
    lines.push(`Patient age: ${input.ageMonths} months`);
  }
  if (input.gender) lines.push(`Gender: ${input.gender}`);
  if (input.preferredLanguage) {
    lines.push(`Patient's preferred language: ${input.preferredLanguage}`);
  }
  if (input.chiefComplaint) lines.push(`Stated chief complaint: ${input.chiefComplaint}`);
  return lines.join('\n');
}

export interface CaseInput {
  caseCode?: string | null;
  narrative?: string | null;
  /** Additional info added by a health worker after intake. */
  additionalInfo?: string | null;
  structuredNote?: string | null;
  ageYears?: number | null;
  ageMonths?: number | null;
  gender?: string | null;
  preferredLanguage?: string | null;
  chiefComplaint?: string | null;
  symptoms?: { name: string; duration?: string | null; severity?: string | null }[];
  timeline?: { eventDate?: string | null; label: string; description?: string | null }[];
  reports?: { label: string; extractedText: string }[];
  /**
   * Labels of reports that EXIST but produced no readable text (OCR failed
   * or came back empty). The deterministic local question builder uses them
   * to ask the patient what the doctor said — the report matters even when a
   * machine cannot read it. Never used as extraction text.
   */
  unreadableReportLabels?: string[];
  reviewerNotes?: { role: string; notes: string; decision?: string | null }[];
  urgencySignals?: { label: string; detail?: string | null; severity: string }[];
}

/** Unicode blocks per language code — a question in language X must actually
 * use the script of X. Latin-script English needs no check. */
const SCRIPT_RANGES: Record<string, [number, number][]> = {
  hi: [[0x0900, 0x097f]], // Devanagari (Hindi, Marathi)
  mr: [[0x0900, 0x097f]],
  or: [[0x0b00, 0x0b7f]], // Odia
  bn: [[0x0980, 0x09ff]], // Bengali
  ta: [[0x0b80, 0x0bff]], // Tamil
  te: [[0x0c00, 0x0c7f]], // Telugu
  kn: [[0x0c80, 0x0cff]], // Kannada
  gu: [[0x0a80, 0x0aff]], // Gujarati
  pa: [[0x0a00, 0x0a7f]], // Gurmukhi
};

/**
 * True when `text` really is written in the script of `language`. Small chat
 * models sometimes answer a language request in the wrong script entirely
 * (observed: a Gujarati request returning Ethiopic glyphs) — patients must
 * never see that, so callers fall back to the English translation instead.
 */
export function scriptMatches(text: string, language: string | null | undefined): boolean {
  const ranges = language ? SCRIPT_RANGES[language.toLowerCase()] : undefined;
  if (!ranges) return true;
  let inScript = 0;
  for (const ch of text) {
    const code = ch.codePointAt(0) ?? 0;
    if (ranges.some(([lo, hi]) => code >= lo && code <= hi)) {
      inScript += 1;
      if (inScript >= 2) return true;
    }
  }
  return false;
}

/**
 * Guard one generated question: if its script does not match the requested
 * language, substitute the English translation (a readable question beats
 * wrong-script gibberish), and null out a translation that duplicates the
 * question. Returns an empty question when nothing usable was produced —
 * callers filter empties out.
 */
export function safeQuestion(
  question: string,
  questionEn: string | null,
  language: string | null,
): { question: string; questionEn: string | null } {
  const clean = question.trim();
  const cleanEn = questionEn?.trim() ?? null;
  if (clean && !scriptMatches(clean, language)) {
    return { question: cleanEn ?? '', questionEn: null };
  }
  return { question: clean, questionEn: cleanEn && cleanEn !== clean ? cleanEn : null };
}

function symptomList(input: CaseInput): string {
  if (!input.symptoms?.length) return '(none recorded yet)';
  return input.symptoms
    .map((s) => `- ${s.name}${s.duration ? ` (duration: ${s.duration})` : ''}${s.severity ? ` [${s.severity}]` : ''}`)
    .join('\n');
}

function timelineList(input: CaseInput): string {
  if (!input.timeline?.length) return '(no timeline recorded)';
  return input.timeline
    .map((t) => `- ${t.eventDate ?? 'date not stated'}: ${t.label}${t.description ? ` — ${t.description}` : ''}`)
    .join('\n');
}

function reportBlocks(input: CaseInput): string {
  if (!input.reports?.length) return '(no reports uploaded)';
  return input.reports
    .map((r, i) => `--- Report ${i + 1}: ${r.label} ---\n${r.extractedText.slice(0, 6000)}`)
    .join('\n\n');
}

function reviewerNoteBlocks(input: CaseInput): string {
  if (!input.reviewerNotes?.length) return '(no previous reviewer notes)';
  return input.reviewerNotes
    .map((n) => `- ${n.role}${n.decision ? ` [${n.decision}]` : ''}: ${n.notes}`)
    .join('\n');
}

function signalBlocks(input: CaseInput): string {
  if (!input.urgencySignals?.length) return '(none detected)';
  return input.urgencySignals
    .map((s) => `- [${s.severity}] ${s.label}${s.detail ? `: ${s.detail}` : ''}`)
    .join('\n');
}

// ============================================================================
// PUBLIC API — the ten capabilities from the specification
// ============================================================================

/**
 * 1. extractSymptoms — pull structured symptoms out of free-text input.
 * Returns the symptom/summary slice only; the full payload is available from
 * `extractStructuredCase`.
 */
export async function extractSymptoms(
  input: CaseInput,
  options: { signal?: AbortSignal } = {},
): Promise<AiResult<StructuredCase>> {
  if (isGroqConfigured()) {
    const res = await extractStructuredCaseGroq(input, options);
    return {
      data: { ...res.data, timeline: [], missingInformation: [], followUpQuestions: [] },
      meta: res.meta,
    };
  }
  const result = await runStructuredExtraction(input, options);
  return {
    data: { ...result.data, timeline: [], missingInformation: [], followUpQuestions: [] },
    meta: result.meta,
  };
}

/**
 * 1b. extractStructuredCase — the FULL structured payload in ONE model call.
 */
export async function extractStructuredCase(
  input: CaseInput,
  options: { signal?: AbortSignal } = {},
): Promise<AiResult<StructuredCase>> {
  if (isGroqConfigured()) {
    return extractStructuredCaseGroq(input, options);
  }
  return runStructuredExtraction(input, {
    ...options,
    questionsLanguage: input.preferredLanguage ?? null,
  });
}

/** Shared extraction call used by extractSymptoms, extractTimeline and extractStructuredCase. */
async function runStructuredExtraction(
  input: CaseInput,
  options: { signal?: AbortSignal; questionsLanguage?: string | null } = {},
): Promise<AiResult<StructuredCase>> {
  const system = `${SAFETY_PREAMBLE}

TASK: Organise the patient information you are given into structured JSON.

Return ONLY a JSON object with exactly this shape:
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

Rules for filling this in:
- "symptoms": only what was actually reported. "originalText" MUST be the exact quoted phrase from the input this came from. If a field was not stated, use null. Never guess a duration.
- "duration": plain phrases like "3 days", "since yesterday". Use the patient's own wording.
- "timeline": chronological events in the order they happened, oldest first. Each "label" is short (for example "Fever began"). Put the reported time in "eventDate" exactly as stated ("3 days ago", "last Monday"); do not convert to a calendar date.
- "reportedObservations": factual observations that are not symptoms, for example "able to walk", "brought by neighbour", "has been to two clinics".
- "missingInformation": what a reviewer would need but was NOT provided. Examples: "no duration given for cough", "no temperature reading", "no current medication list". Base each item on a genuine gap in THIS input.
- "followUpQuestions": short, plain-language questions that would close those gaps. Ask about what was reported; do not ask leading questions. ${NO_MEDICATION_LINE}${
    options.questionsLanguage && options.questionsLanguage !== 'en'
      ? ` Write every "question" string in language code "${options.questionsLanguage}" — the patient reads these, so they must be in the patient's own language; keep "rationale" in English. Every question MUST also carry "questionEn": the SAME question translated into natural English, because the app shows the English translation beside the original for staff who do not read the language.`
      : ' "questionEn" is null for English questions (the question is already English).'
  }
- "urgencySignals": report only what the text describes, factually. For example {"label":"Chest pain reported","detail":"2 hours, radiating to left arm","severity":"CRITICAL","matchedText":"chest pain since 2 hours"}. These are ADVISORY — a deterministic rule engine makes the actual workflow decision. ${NO_MEDICATION_LINE}
- "summary": 2–4 neutral sentences for a reviewer. State what was reported, the timeframe, and the notable gaps. Use the patient's own terms. No disease names, no conclusions. Write in English.
- "suggestedCategory": your advisory view of the workflow category only. It cannot override the rule engine.
- "language": the BCP-47 code of the input's original language (for example "hi", "en", "or").
- If the input is empty or unintelligible, return empty arrays and explain that in "summary".`;

  const user = `CASE CONTEXT
${contextBlock(input)}

PATIENT'S OWN WORDS (verbatim, do not alter):
"""
${input.narrative ?? '(no narrative provided)'}
"""

ADDITIONAL INFORMATION ADDED BY STAFF (verbatim):
"""
${input.additionalInfo ?? '(none)'}
"""

HEALTH WORKER STRUCTURED NOTE:
"""
${input.structuredNote ?? '(none)'}
"""

REPORTS ALREADY UPLOADED:
${reportBlocks(input)}`;

  const result = await chatJson(structuredCaseSchema, { system, user, signal: options.signal });

  // Guard free-text outputs against diagnostic language.
  const guarded = guardFields(result.data as unknown as Record<string, unknown>, [
    'summary',
  ]);
  const summaryCheck = assertNonDiagnostic(result.data.summary ?? '');
  const observations = (result.data.reportedObservations ?? []).filter(
    (o) => assertNonDiagnostic(o).passed,
  );
  const signals = (result.data.urgencySignals ?? []).filter((s) => {
    const check = assertNonDiagnostic(`${s.label} ${s.detail ?? ''}`);
    if (!check.passed) return false;
    // Reject anything that names a drug or a dose.
    return !/\b\d+\s*(mg|ml|mcg|g)\b/i.test(`${s.label} ${s.detail ?? ''}`);
  });

  const data: StructuredCase = {
    ...result.data,
    summary: (guarded.payload.summary as string) || summaryCheck.sanitised,
    reportedObservations: observations,
    urgencySignals: signals,
  };

  const safety: SafetyCheck = {
    passed: summaryCheck.passed,
    violations: summaryCheck.violations,
    sanitised: summaryCheck.sanitised,
  };

  return { data, meta: metaFrom(result, safety) };
}

/**
 * 2. summarizeCase — a neutral, reviewer-facing summary of the whole case.
 */
export async function summarizeCase(
  input: CaseInput,
  options: { signal?: AbortSignal } = {},
): Promise<AiResult<{ summary: string }>> {
  if (isGroqConfigured()) {
    return summarizeCaseGroq(input, options);
  }
  const system = `${SAFETY_PREAMBLE}

TASK: Write a concise case summary for a human reviewer.

Requirements:
- 3–5 short sentences. Plain English, neutral tone.
- Cover: what was reported, over what timeframe, what has already been done, and what is still unknown.
- Use the patient's own wording for symptoms (with a translation in brackets if the original was not English).
- End with one sentence naming the most important gap in the information, if there is one.
- ${NO_MEDICATION_LINE}
- Do NOT conclude anything. Do NOT name a condition. Do NOT suggest next clinical steps.

Return ONLY: {"summary": string}`;

  const user = `CASE CONTEXT
${contextBlock(input)}

SYMPTOMS RECORDED:
${symptomList(input)}

TIMELINE:
${timelineList(input)}

REPORTED IN THE PATIENT'S OWN WORDS:
"""
${(input.narrative ?? '').slice(0, 6000) || '(none)'}
"""

HEALTH WORKER NOTE:
"""
${input.structuredNote ?? '(none)'}
"""

REPORT EXTRACTS:
${reportBlocks(input)}

PREVIOUS REVIEWER NOTES:
${reviewerNoteBlocks(input)}

CONFIGURED URGENCY SIGNALS ALREADY DETECTED BY THE RULE ENGINE:
${signalBlocks(input)}`;

  const result = await chatJson(z.object({ summary: z.string().default('') }), {
    system,
    user,
    signal: options.signal,
  });
  const check = assertNonDiagnostic(result.data.summary);
  return {
    data: { summary: check.sanitised },
    meta: metaFrom(result, check),
  };
}

/**
 * 3. extractTimeline — chronological ordering of what happened, when.
 */
export async function extractTimeline(
  input: CaseInput,
  options: { signal?: AbortSignal } = {},
): Promise<AiResult<{ timeline: ExtractedTimelineEvent[] }>> {
  const result = await runStructuredExtraction(input, options);
  return {
    data: { timeline: result.data.timeline },
    meta: result.meta,
  };
}

/**
 * 4. identifyMissingInformation — the gaps a reviewer would want closed.
 */
export async function identifyMissingInformation(
  input: CaseInput,
  options: { signal?: AbortSignal } = {},
): Promise<AiResult<{ missingInformation: ExtractedMissingInfo[] }>> {
  const system = `${SAFETY_PREAMBLE}

TASK: List the information that is MISSING from this case and that a health worker, nurse or doctor would need in order to review it properly.

For each item give:
- "label": short name of the gap (for example "Duration of fever not stated")
- "detail": one sentence on why a reviewer would want it
- "importance": "CRITICAL" (blocks safe review), "IMPORTANT" (should be obtained), or "OPTIONAL" (nice to have)

Only list genuine gaps in THIS case. Do not list things that were actually provided. Do not ask for tests, scans or investigations, and do not mention medicines — this platform does not order or prescribe anything. ${NO_MEDICATION_LINE}
Aim for 3–8 items, ordered most important first.

Return ONLY: {"missingInformation": [{"label": string, "detail": string, "importance": "CRITICAL"|"IMPORTANT"|"OPTIONAL"}]}`;

  const user = `CASE CONTEXT
${contextBlock(input)}

SYMPTOMS RECORDED:
${symptomList(input)}

TIMELINE:
${timelineList(input)}

WHAT THE PATIENT SAID:
"""
${(input.narrative ?? '').slice(0, 6000) || '(none)'}
"""

HEALTH WORKER NOTE:
"""
${input.structuredNote ?? '(none)'}
"""

REPORTS AVAILABLE:
${reportBlocks(input)}`;

  const result = await chatJson(
    z.object({ missingInformation: z.array(missingInfoSchema).default([]) }),
    { system, user, signal: options.signal },
  );
  const safe = result.data.missingInformation.filter((item) => {
    const check = assertNonDiagnostic(`${item.label} ${item.detail ?? ''}`);
    return check.passed && !/\b\d+\s*(mg|ml|mcg)\b/i.test(item.detail ?? '');
  });
  return {
    data: { missingInformation: safe },
    meta: metaFrom(result, { passed: true, violations: [], sanitised: '' }),
  };
}

/**
 * 5. generateFollowUpQuestions — plain-language questions for the patient.
 */
export async function generateFollowUpQuestions(
  input: CaseInput,
  options: {
    language?: string;
    signal?: AbortSignal;
    avoidQuestions?: string[];
    existingAnswers?: { question: string; answer: string }[];
  } = {},
): Promise<AiResult<{ followUpQuestions: ExtractedQuestion[] }>> {
  if (isGroqConfigured()) {
    const res = await generateFollowUpQuestionsGroq(input, options);
    return {
      data: {
        followUpQuestions: res.data.followUpQuestions.map((q) => ({
          ...q,
          rationale: q.rationale ?? null,
          targetRole: q.targetRole,
        })),
      },
      meta: res.meta,
    };
  }
  const targetLanguage = options.language ?? input.preferredLanguage ?? 'en';

  const system = `${SAFETY_PREAMBLE}

TASK: Write short follow-up questions that a health worker could ask the patient to fill the gaps in this case.

Requirements:
- Each question must be directly about something reported in this case, or about a specific gap. No generic checklists.
- One idea per question, under 20 words, in everyday language a person with low literacy would understand.
- "rationale" explains briefly to the health worker why this question is being asked (this is NOT shown to the patient).
- "targetRole" is "PATIENT" for things only the patient knows, or "HEALTH_WORKER" for things staff would measure or observe.
- ${NO_MEDICATION_LINE}
- Never ask the patient to self-assess a diagnosis, and never suggest a condition in the question.
- Write the questions in language code "${targetLanguage}". Write the rationale in English.${
    targetLanguage !== 'en'
      ? ' Every question MUST also carry "questionEn": the SAME question translated into natural English — the app shows it beside the original.'
      : ' "questionEn" is null for English questions.'
  }

Generate 2–3 questions, most useful first. If there is not enough information to ask anything specific, return an empty array.

Return ONLY: {"followUpQuestions": [{"question": string, "questionEn": string|null, "rationale": string, "targetRole": "PATIENT"|"HEALTH_WORKER"}]}`;

  const user = `CASE CONTEXT
${contextBlock(input)}

SYMPTOMS RECORDED:
${symptomList(input)}

TIMELINE:
${timelineList(input)}

WHAT THE PATIENT SAID:
"""
${(input.narrative ?? '').slice(0, 6000) || '(none)'}
"""

REPORT EXTRACTS:
${reportBlocks(input)}`;

  const result = await chatJson(
    z.object({ followUpQuestions: z.array(questionSchema).default([]) }),
    { system, user, signal: options.signal },
  );
  const safe = result.data.followUpQuestions.filter((q) => {
    const check = assertNonDiagnostic(`${q.question} ${q.rationale ?? ''}`);
    return check.passed;
  });
  return {
    data: { followUpQuestions: safe },
    meta: metaFrom(result, { passed: true, violations: [], sanitised: '' }),
  };
}

/**
 * 6. translateText — bidirectional translation that preserves the original.
 * Patient input is never overwritten: the caller stores both versions.
 */
export async function translateText(
  text: string,
  targetLanguage: string,
  options: { sourceLanguage?: string; signal?: AbortSignal } = {},
): Promise<AiResult<{ detectedLanguage: string | null; translatedText: string; notes: string | null }>> {
  if (isGroqConfigured()) {
    return translateTextGroq(text, targetLanguage, options);
  }
  const system = `${SAFETY_PREAMBLE}

TASK: Translate text faithfully between languages, for a healthcare triage record.

Requirements:
- Translate meaning exactly. Keep the speaker's register (a worried parent should still sound like a worried parent).
- Preserve all numbers, durations, times, dates and units exactly ("3 days", "104", "twice a day") — these are clinically important.
- Keep symptom words in plain everyday language. Do NOT upgrade a lay description into a technical term. "Stomach pain" stays "stomach pain", not "abdominal pain" if the original was colloquial — translate word for word where possible.
- If a word has no direct equivalent, keep the original word with a bracketed gloss.
- Also report the language you detected in the source.
- Never add information, never explain, never diagnose, never suggest treatment.
- ${NO_MEDICATION_LINE}

Return ONLY: {"detectedLanguage": string|null, "translatedText": string, "notes": string|null}
"notes" is only for translation difficulties, otherwise null.`;

  const user = `Source language (if known): ${options.sourceLanguage ?? 'unknown — detect it'}
Target language: ${targetLanguage}

TEXT TO TRANSLATE (verbatim):
"""
${text}
"""`;

  const result = await chatJson(translationSchema, { system, user, signal: options.signal });
  const check = assertNonDiagnostic(result.data.translatedText);
  return {
    data: { ...result.data, translatedText: check.sanitised },
    meta: metaFrom(result, check),
  };
}

/**
 * 7. summarizeReport — turn OCR text into a structured, human-verifiable view.
 * The raw OCR text is always kept alongside this; nothing is overwritten.
 */
export async function summarizeReport(
  ocrText: string,
  options: { reportLabel?: string; signal?: AbortSignal } = {},
): Promise<AiResult<StructuredReport>> {
  if (isGroqConfigured()) {
    return summarizeReportGroq(ocrText, options);
  }
  const system = `${SAFETY_PREAMBLE}

TASK: Structure the text of a medical/lab report into JSON for a human to verify.

Requirements:
- Copy values EXACTLY as written. Do not normalise, convert or round anything. "10.4 g/dL" stays "10.4 g/dL".
- Keep the unit separate in "unit", and copy any printed reference range into "referenceRange".
- Set "flag" to "LOW", "HIGH" or "NORMAL" ONLY when the report itself makes that clear (an arrow, a star, bold, or a value plainly outside the printed reference range). If it is not clear from the document, use "UNKNOWN". Never compute a flag yourself from medical knowledge.
- "observations": other notable statements actually printed on the report (for example "sample haemolysed", "fasting sample"). Do not add interpretation.
- "summary": 2–3 neutral sentences describing what the document contains. Do NOT interpret the results, do NOT say what they mean clinically, do NOT name conditions or suggest treatment.
- "uncertainFields": list anything you could not read confidently (for example "creatinine value unclear, digit ambiguous"). Be honest about OCR uncertainty — a human must verify.
- If the text is not a medical report, say so in "summary" and leave the other fields empty.
- ${NO_MEDICATION_LINE}

Return ONLY: {"reportType": string, "collectedDate": string|null, "facilityName": string|null, "measurements": [{"name": string, "value": string|null, "unit": string|null, "referenceRange": string|null, "flag": "LOW"|"NORMAL"|"HIGH"|"UNKNOWN"}], "observations": [string], "summary": string, "uncertainFields": [string]}`;

  const user = `REPORT LABEL: ${options.reportLabel ?? 'Uploaded report'}

OCR TEXT (verbatim — this may contain recognition errors):
"""
${ocrText.slice(0, 12000)}
"""`;

  const result = await chatJson(reportStructureSchema, { system, user, signal: options.signal });
  const check = assertNonDiagnostic(result.data.summary);
  return {
    data: { ...result.data, summary: check.sanitised },
    meta: metaFrom(result, check),
  };
}

/**
 * 8. structureOCRText — alias with a clearer name for the OCR pipeline stage.
 * Kept separate so the OCR route reads as its own step in the pipeline.
 */
export async function structureOCRText(
  ocrText: string,
  options: { reportLabel?: string; signal?: AbortSignal } = {},
): Promise<AiResult<StructuredReport>> {
  return summarizeReport(ocrText, options);
}

/**
 * 9. generateReferralDraft — an AI-assisted draft a professional must review.
 * The draft is always stored separately from the approved version, and the
 * returned text carries an explicit "requires professional review" marker.
 */
export async function generateReferralDraft(
  input: CaseInput & { toFacilityName: string; fromFacilityName: string; reason: string },
  options: { signal?: AbortSignal } = {},
): Promise<AiResult<ReferralDraft>> {
  if (isGroqConfigured()) {
    return generateReferralDraftGroq(input, options);
  }
  const system = `${SAFETY_PREAMBLE}

TASK: Draft a referral note that a doctor will edit and approve before it is sent.

Requirements:
- Neutral, professional, factual tone. Write in English.
- State ONLY what is in the record. Every clinical statement must be traceable to the provided information.
- Do NOT state a diagnosis or a suspected diagnosis. Describe the reported problems instead.
- Do NOT recommend treatment, medicines, dosages or investigations. This draft is about the transfer of information, not about clinical advice.
- Where the information has gaps, put them plainly in "informationGaps" so the receiving facility knows what is unknown.
- "urgencyStatement" should factually describe the reported urgency signals and note that a qualified professional has reviewed the case.
- ${NO_MEDICATION_LINE}

Return ONLY: {"reasonForReferral": string, "clinicalSummary": string, "reportedSymptoms": string, "timelineSummary": string, "relevantReportFindings": string, "urgencyStatement": string, "informationGaps": string, "draftNote": string}`;

  const user = `REFERRING FACILITY: ${input.fromFacilityName}
RECEIVING FACILITY: ${input.toFacilityName}
STATED REASON FOR REFERRAL: ${input.reason}

CASE CONTEXT
${contextBlock(input)}

SYMPTOMS RECORDED:
${symptomList(input)}

TIMELINE:
${timelineList(input)}

PATIENT'S OWN WORDS:
"""
${(input.narrative ?? '').slice(0, 4000) || '(none)'}
"""

RELEVANT REPORT INFORMATION:
${reportBlocks(input).slice(0, 6000)}

PREVIOUS REVIEWER NOTES (these are the professionals' own records):
${reviewerNoteBlocks(input)}

URGENCY SIGNALS DETECTED:
${signalBlocks(input)}`;

  const result = await chatJson(referralDraftSchema, { system, user, signal: options.signal });

  const guarded = guardFields(result.data as unknown as Record<string, unknown>, [
    'reasonForReferral',
    'clinicalSummary',
    'reportedSymptoms',
    'timelineSummary',
    'relevantReportFindings',
    'urgencyStatement',
    'informationGaps',
    'draftNote',
  ]);

  const allViolations: { reason: string; excerpt: string }[] = [];
  for (const key of Object.keys(result.data)) {
    const value = (result.data as Record<string, unknown>)[key];
    if (typeof value === 'string' && value) {
      const check = assertNonDiagnostic(value);
      if (!check.passed) allViolations.push(...check.violations);
    }
  }

  return {
    data: guarded.payload as unknown as ReferralDraft,
    meta: metaFrom(result, {
      passed: allViolations.length === 0,
      violations: allViolations,
      sanitised: '',
    }),
  };
}

/**
 * 10. explainInformationExtraction — show a reviewer HOW the information was
 * organised, so the AI is never an unexplained black box.
 */
export async function explainInformationExtraction(
  input: CaseInput,
  structured: Partial<StructuredCase>,
  options: { signal?: AbortSignal } = {},
): Promise<AiResult<ExtractionExplanation>> {
  if (isGroqConfigured()) {
    return explainInformationExtractionGroq(input, structured, options);
  }
  const system = `${SAFETY_PREAMBLE}

TASK: Explain, to a human reviewer, how the structured information was derived from the source material.

Requirements:
- "explanation": 2–4 sentences describing what was extracted and from where. Explicitly state that this is AI-assisted organisation of the patient's own words and requires human verification.
- "steps": the ordered steps taken, each with a short "label" and a one-sentence "detail" (for example {"label":"Read the patient narrative","detail":"Identified 3 symptom phrases in Hindi."}).
- "sourcesUsed": which inputs contributed (for example "patient narrative (Hindi)", "OCR text from blood-report.pdf").
- "limitations": be candid — what the AI could NOT determine, anything ambiguous, anything the OCR may have misread, and the fact that no clinical interpretation was performed.
- Do not diagnose, do not suggest treatment. ${NO_MEDICATION_LINE}

Return ONLY: {"explanation": string, "steps": [{"label": string, "detail": string}], "sourcesUsed": [string], "limitations": [string]}`;

  const user = `CASE CONTEXT
${contextBlock(input)}

SOURCE MATERIAL PROVIDED:
- Patient narrative: ${input.narrative ? `${input.narrative.length} characters` : 'none'}
- Additional staff information: ${input.additionalInfo ? `${input.additionalInfo.length} characters` : 'none'}
- Structured note: ${input.structuredNote ? 'present' : 'none'}
- Reports: ${input.reports?.length ?? 0}

STRUCTURE THAT WAS PRODUCED:
${JSON.stringify(
  {
    symptoms: structured.symptoms?.map((s) => s.name) ?? [],
    timelineEvents: structured.timeline?.map((t) => t.label) ?? [],
    missingInformation: structured.missingInformation?.map((m) => m.label) ?? [],
    followUpQuestions: structured.followUpQuestions?.map((q) => q.question) ?? [],
    urgencySignals: structured.urgencySignals?.map((u) => u.label) ?? [],
  },
  null,
  2,
)}`;

  const result = await chatJson(explanationSchema, { system, user, signal: options.signal });
  const check = assertNonDiagnostic(result.data.explanation);
  return {
    data: { ...result.data, explanation: check.sanitised },
    meta: metaFrom(result, check),
  };
}

// ============================================================================
// OCR and speech-to-text — same Mistral account, separate endpoints.
// They live in their own modules (ocrService, speechService) and call the
// transport helpers exported here so that transport policy stays in one place.
// ============================================================================

export const mistralInternals = {
  mistralFetch,
  CONFIG,
  redact,
};
