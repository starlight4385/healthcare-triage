import 'server-only';

import {
  PROMPT_VERSION,
  MistralUnavailableError,
  assertNonDiagnostic,
  structuredCaseSchema,
  type AiCallMeta,
  type AiResult,
  type CaseInput,
  type StructuredCase,
} from './mistralService';

/**
 * ============================================================================
 * LOCAL AI SERVICE — offline replacement for the cloud chat model.
 * ============================================================================
 *
 * The triage app's core AI job (turn the patient's own words into structured
 * symptoms + an advisory urgency category) is served by a small local Python
 * engine — the trained symptom normalizer plus a port of the deterministic
 * warning-sign rules — over HTTP. No cloud key, no internet needed.
 *
 * What this service provides: the same `StructuredCase` payload the process
 * pipeline already consumes, so the swap is invisible to the rest of the app.
 *
 * What stays honest:
 *  - Free-form generation (timelines, prose summaries) is replaced by
 *    deterministic templates. Nothing is invented to look like a model wrote it.
 *  - Output remains advisory. The app's own deterministic rule engine
 *    (src/lib/triageRules.ts) still runs on the server and still owns the
 *    urgency decision via mergeCategory — the local engine can only RAISE.
 *  - If the local server is unreachable the pipeline degrades exactly like a
 *    cloud outage: deterministic triage runs, no AI rows are written, and the
 *    caller gets the standard "continue with manual review" message.
 */

const CONFIG = {
  get baseUrl(): string {
    return (process.env.LOCAL_AI_URL ?? 'http://127.0.0.1:8000').trim();
  },
  get enabled(): boolean {
    if (process.env.VERCEL) return false;
    return process.env.LOCAL_AI_ENABLED === 'true';
  },
  timeoutMs: 15_000,
};

export const LOCAL_AI_MODEL_NAME = 'local-symptom-normalizer';

export function isLocalAiConfigured(): boolean {
  return CONFIG.enabled && CONFIG.baseUrl.length > 0;
}

/** Extends the cloud error type so existing catch/audit paths work unchanged. */
export class LocalAiUnavailableError extends MistralUnavailableError {}

export function getLocalAiStatus(): { configured: boolean; baseUrl: string } {
  return { configured: isLocalAiConfigured(), baseUrl: CONFIG.baseUrl };
}

// ---------------------------------------------------------------- transport --

interface LocalAnalyzeResponse {
  symptoms: { name: string; confidence: number | null }[];
  urgencySignals: {
    label: string;
    detail: string | null;
    severity: 'CRITICAL' | 'HIGH' | 'MODERATE';
    matchedText: string | null;
  }[];
  suggestedCategory: string | null;
  isEmergency: boolean;
  statement: string;
  summary: string;
  rulesMatched: number;
}

async function postLocal<T>(path: string, body: unknown, signal?: AbortSignal): Promise<T> {
  if (!isLocalAiConfigured()) {
    throw new LocalAiUnavailableError(
      'NOT_CONFIGURED',
      'LOCAL_AI_URL is not set, so the local AI engine is unavailable.',
    );
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), CONFIG.timeoutMs);
  if (signal) {
    signal.addEventListener('abort', () => controller.abort(), { once: true });
  }

  let response: Response;
  try {
    response = await fetch(`${CONFIG.baseUrl}${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: controller.signal,
      cache: 'no-store',
    });
  } catch (error) {
    clearTimeout(timeout);
    const isAbort = error instanceof Error && error.name === 'AbortError';
    throw new LocalAiUnavailableError(
      isAbort ? 'TIMEOUT' : 'NETWORK',
      `Could not reach the local AI engine at ${CONFIG.baseUrl}: ${String(error)}`,
    );
  }
  clearTimeout(timeout);

  if (!response.ok) {
    throw new LocalAiUnavailableError(
      'UPSTREAM_ERROR',
      `The local AI engine returned HTTP ${response.status}.`,
      response.status,
    );
  }

  return (await response.json()) as T;
}

// ------------------------------------------------- deterministic enrichment --

/** Durations the local engine cannot "understand" but can pattern-match. */
const DURATION_PATTERN =
  /\b(?:\d+\s*(?:day|week|month|hour|din|hafte|mahine|ghante)s?|since\s+(?:yesterday|this morning|last night)|कल से|आज सुबह से)\b/i;

function detectDurations(text: string): string[] {
  const found = text.match(new RegExp(DURATION_PATTERN.source, 'gi'));
  return found ? [...new Set(found.map((d) => d.trim()))] : [];
}

function buildMissingInformation(
  text: string,
  symptoms: { name: string }[],
): StructuredCase['missingInformation'] {
  const items: StructuredCase['missingInformation'] = [];
  if (!DURATION_PATTERN.test(text)) {
    items.push({
      label: 'Symptom duration not stated',
      detail: 'The report does not say how long the symptoms have lasted.',
      importance: 'IMPORTANT',
    });
  }
  if (symptoms.some((s) => s.name === 'fever') && !/\b\d{2,3}\s*(°|degree|f|c)\b/i.test(text)) {
    items.push({
      label: 'No temperature reading',
      detail: 'Fever was reported but no measured temperature was provided.',
      importance: 'IMPORTANT',
    });
  }
  if (!/\b(medicine|medication|dawai|दवा)\b/i.test(text)) {
    items.push({
      label: 'Current medication list not provided',
      detail: 'Whether the patient is taking any medication was not stated.',
      importance: 'OPTIONAL',
    });
  }
  return items.slice(0, 4);
}

/**
 * Question templates are cycled per symptom so four symptoms produce four
 * DIFFERENT questions (onset/trend, severity, aggravators, medication, prior
 * episodes) instead of the same sentence repeated. Every question asks the
 * patient to describe their own experience — none suggests a diagnosis or a
 * treatment. Each localized template pairs with its English rendering so the
 * UI can show the translation in brackets; the arrays pair up by index.
 */
const QUESTION_TEMPLATES: Record<string, ((symptom: string) => string)[]> = {
  en: [
    (s) => `When did the ${s} start, and is it getting better or worse?`,
    (s) => `How bad is the ${s} right now — mild, moderate, or severe?`,
    (s) => `Does anything make the ${s} worse — walking, eating, lying down, or anything else?`,
    (s) => `Are you taking any medicine for the ${s}? Did it help?`,
    (s) => `Have you had the ${s} like this before? What happened then?`,
  ],
  hi: [
    (s) => `${s} कब से शुरू हुआ है, और यह बढ़ रहा है या कम हो रहा है?`,
    (s) => `अभी ${s} कितना तेज़ है — हल्का, मध्यम या बहुत तेज़?`,
    (s) => `क्या कुछ ${s} को और बढ़ा देता है — चलना, खाना, लेटना, या कुछ और?`,
    (s) => `क्या आप ${s} के लिए कोई दवा ले रहे हैं? उससे आराम मिला क्या?`,
    (s) => `पहले कभी ऐसा ${s} हुआ था क्या? तब आपने क्या किया था?`,
  ],
  od: [
    (s) => `${s} କେତେବେଳେ ଆରମ୍ଭ ହେଲା, ଏହା ଭଲ ହେଉଛି କି ଖରାପ ହେଉଛି?`,
    (s) => `ଏବେ ${s} କେତେ ଦର୍ଦ୍ଦ — ଅଳ୍ପ, ମଧ୍ୟମ କି ପ୍ରବଳ?`,
    (s) => `କଣ ଏହି ${s} କୁ ଅଧିକ ଖରାପ କରେ — ଚାଲିବା, ଖାଇବା, ଶୋଇବା?`,
    (s) => `${s} ପାଇଁ ଆପଣ କୌଣସି ଔଷଧ ନେଉଛନ୍ତି କି? ସେଟା କାମ କଲା କି?`,
    (s) => `ପୂର୍ବେ ଏମିତି ${s} ହୋଇଥିଲା କି? ସେତେବେଳେ କଣ କରିଥିଲେ?`,
  ],
};

const QUESTION_TEMPLATES_EN = QUESTION_TEMPLATES.en;

const QUESTION_RATIONALES = [
  'Establish onset and trend.',
  'Establish current severity in the patient’s own words.',
  'Identify aggravating factors.',
  'Establish self-medication and its effect.',
  'Establish prior episodes and what helped then.',
];

const REPORT_QUESTION_TEMPLATES: Record<string, (label: string) => string> = {
  en: (label) => `You added the report "${label}". What did the doctor or the lab say about it?`,
  hi: (label) => `आपने रिपोर्ट "${label}" जोड़ी है। डॉक्टर या लैब ने इसके बारे में क्या कहा?`,
  od: (label) => `ଆପଣ ରିପୋର୍ଟ "${label}" ଯୋଗ କରିଛନ୍ତି। ଡାକ୍ତର କିମ୍ବା ଲାବ ଏହା ବିଷୟରେ କଣ କହିଲେ?`,
};

function buildFollowUpQuestions(
  symptoms: { name: string }[],
  language: string | null,
  reportLabels: string[],
): StructuredCase['followUpQuestions'] {
  const key = language?.toLowerCase() ?? '';
  const templates = QUESTION_TEMPLATES[key] ?? QUESTION_TEMPLATES.en;
  const reportTemplate = REPORT_QUESTION_TEMPLATES[key] ?? REPORT_QUESTION_TEMPLATES.en;
  const reportEn = REPORT_QUESTION_TEMPLATES.en;

  // One VARIED question per symptom (up to three), then up to two report
  // questions — the reports were added at the documents step and their
  // findings are exactly what a health worker will ask about. Labels include
  // reports whose OCR failed: the paper exists even when a machine cannot
  // read it, and the patient can say what the doctor told them.
  const questions = symptoms.slice(0, 3).map((s, index) => {
    const localized = templates[index % templates.length](s.name);
    const english = QUESTION_TEMPLATES_EN[index % QUESTION_TEMPLATES_EN.length](s.name);
    return {
      question: localized,
      questionEn: localized === english ? null : english,
      rationale: QUESTION_RATIONALES[index % QUESTION_RATIONALES.length],
      targetRole: 'PATIENT' as const,
    };
  });

  for (const label of reportLabels.slice(0, 2)) {
    const localized = reportTemplate(label);
    questions.push({
      question: localized,
      questionEn: localized === reportEn(label) ? null : reportEn(label),
      rationale: `The report "${label}" was added but its findings were not described.`,
      targetRole: 'PATIENT' as const,
    });
  }

  return questions;
}

// ------------------------------------------------------------- public API ---

export async function extractStructuredCaseLocal(
  input: CaseInput,
  options: { signal?: AbortSignal } = {},
): Promise<AiResult<StructuredCase>> {
  const started = Date.now();

  const text = [
    input.chiefComplaint,
    input.narrative,
    input.additionalInfo,
    input.structuredNote,
    ...(input.reports ?? []).map((r) => r.extractedText),
  ]
    .filter((part): part is string => Boolean(part && part.trim()))
    .join('\n');

  const result = await postLocal<LocalAnalyzeResponse>(
    '/analyze',
    {
      text,
      ageYears: input.ageYears ?? null,
      ageMonths: input.ageMonths ?? null,
      gender: input.gender ?? null,
    },
    options.signal,
  );

  const durations = detectDurations(text);
  const symptoms: StructuredCase['symptoms'] = result.symptoms.map((s) => ({
    name: s.name,
    duration: durations[0] ?? null,
    severity: null,
    onset: null,
    notes: null,
    originalText: input.narrative?.slice(0, 240) ?? null,
    confidence: s.confidence,
  }));

  const categories = ['ROUTINE', 'REVIEW', 'URGENT', 'REFERRAL'] as const;
  const suggestedCategory = categories.includes(
    (result.suggestedCategory ?? '') as (typeof categories)[number],
  )
    ? (result.suggestedCategory as (typeof categories)[number])
    : null;

  const summaryCheck = assertNonDiagnostic(result.summary);

  const data = structuredCaseSchema.parse({
    symptoms,
    duration: durations,
    timeline: [],
    reportedObservations: [],
    missingInformation: buildMissingInformation(text, result.symptoms),
    followUpQuestions: buildFollowUpQuestions(
      result.symptoms,
      input.preferredLanguage ?? null,
      [
        ...(input.reports ?? []).map((r) => r.label),
        ...(input.unreadableReportLabels ?? []),
      ],
    ),
    urgencySignals: result.urgencySignals.map((u) => ({
      label: u.label,
      detail: u.detail,
      severity: u.severity,
      matchedText: u.matchedText,
    })),
    summary: summaryCheck.sanitised,
    suggestedCategory,
    language: input.preferredLanguage ?? null,
  });

  const meta: AiCallMeta = {
    model: LOCAL_AI_MODEL_NAME,
    promptVersion: PROMPT_VERSION,
    latencyMs: Date.now() - started,
    tokensUsed: undefined,
    safety: summaryCheck,
    generatedAt: new Date().toISOString(),
  };

  return { data, meta };
}
