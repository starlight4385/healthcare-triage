import 'server-only';

import { GoogleGenAI } from '@google/genai';
import { assertNonDiagnostic } from './mistralService';
import type { CaseInput } from './mistralService';

/**
 * ============================================================================
 * GEMINI TRIAGE COLOR SERVICE
 * ============================================================================
 *
 * Evaluates patient cases against international emergency triage color standards
 * (Manchester Triage System / Emergency Severity Index) using Google Gemini.
 *
 * Triage Acuity Colors:
 *   🔴 RED:    Immediate (Resuscitation / Life-threatening emergency)
 *   🟠 ORANGE: Very Urgent (High-risk condition, severe distress, rapid deterioration)
 *   🟡 YELLOW: Urgent (Serious condition requiring prompt clinician review, stable vitals)
 *   🟢 GREEN:  Routine (Standard priority, mild or chronic symptoms)
 *   🔵 BLUE:   Referral (Non-emergent, elective, or specialist transfer)
 *
 * Model: gemini-3.8-flash (via @google/genai)
 */

import {
  TRIAGE_COLOR_META,
  type TriageColorCode,
  type TriageColorInfo,
} from '@/lib/triageColor';

export type { TriageColorCode };
export { TRIAGE_COLOR_META };

export type GeminiTriageColorResult = TriageColorInfo & {
  rationale: string;
  recommendedResponseTime: string;
  generatedAt: string;
  model: string;
  [key: string]: unknown;
};

const CONFIG = {
  get apiKey(): string {
    return (process.env.GEMINI_API_KEY ?? '').trim();
  },
  get model(): string {
    return (process.env.GEMINI_MODEL ?? 'gemini-3.8-flash').trim();
  },
};

export function isGeminiConfigured(): boolean {
  return CONFIG.apiKey.length > 0;
}

/**
 * Evaluate patient case information and suggest the triage color code using Gemini.
 */
export async function suggestTriageColor(
  input: CaseInput,
  options: { signal?: AbortSignal } = {},
): Promise<GeminiTriageColorResult | null> {
  if (!isGeminiConfigured()) {
    return null;
  }

  const ai = new GoogleGenAI({ apiKey: CONFIG.apiKey });

  const systemInstruction = `You are an expert clinical triage support engine evaluated under standard emergency hospital triage scales (Manchester Triage System / ESI).
Your task is to analyze the patient's reported symptoms, narrative, duration, observations, warning signs, and lab extracts, and assign an official TRIAGE COLOR CODE:

- RED: Immediate (Acuity 1) — Life-threatening emergency, severe respiratory distress, acute chest pain with cardiac features, altered consciousness, uncontrolled hemorrhage. Priority goal: < 5 min. Clinical routing: Emergency Unit.
- ORANGE: Very Urgent (Acuity 2) — Very urgent acute condition, severe pain, high-risk presentation, rapid progression potential, severe dehydration, acute neurological signs. Priority goal: < 15 min. Clinical routing: Emergency Unit.
- YELLOW: Urgent Review (Acuity 3) — Serious symptoms requiring prompt clinical evaluation (30–60 min) but physiologically stable, moderate pain, high fever without shock. Clinical routing: OPD Section (Dr. Anjali Menon).
- GREEN: Routine (Acuity 4) — Mild symptoms, chronic complaints without acute deterioration, walking wounded (within 4 hrs). Clinical routing: OPD Section (Dr. Anjali Menon).
- BLUE: Referral (Acuity 5) — Non-urgent, chronic condition suitable for elective outpatient follow-up or specialized tertiary transfer. Clinical routing: OPD Section (Dr. Anjali Menon).

CRITICAL SAFETY RULES:
- Do NOT diagnose any specific condition (e.g. do not say "patient has myocardial infarction").
- Do NOT prescribe or recommend medicines or dosages.
- Return ONLY valid JSON matching the requested schema.`;

  const promptContent = `CASE DETAILS:
Case Reference: ${input.caseCode ?? 'N/A'}
Age: ${input.ageYears !== null && input.ageYears !== undefined ? `${input.ageYears} years` : 'Unspecified'}
Gender: ${input.gender ?? 'Unspecified'}
Chief Complaint: ${input.chiefComplaint ?? 'None stated'}

PATIENT NARRATIVE:
"""
${input.narrative ?? 'None'}
"""

REPORTED SYMPTOMS:
${input.symptoms?.map((s) => `- ${s.name} (${s.duration ?? 'unknown duration'}) [Severity: ${s.severity ?? 'unknown'}]`).join('\n') || '(None)'}

WARNING SIGN SIGNALS DETECTED:
${input.urgencySignals?.map((u) => `- [${u.severity}] ${u.label}: ${u.detail ?? ''}`).join('\n') || '(None)'}

REPORTS EXTRACT:
${input.reports?.map((r) => `[${r.label}]: ${r.extractedText.slice(0, 1000)}`).join('\n') || '(None)'}

TASK:
Determine the Triage Color Code (RED, ORANGE, YELLOW, GREEN, or BLUE).
Return ONLY JSON in this format:
{
  "color": "RED" | "ORANGE" | "YELLOW" | "GREEN" | "BLUE",
  "rationale": "1-2 concise sentences explaining the clinical urgency strictly based on observed signs",
  "recommendedResponseTime": "e.g. < 5 min, < 15 min, 30–60 min, Within 4 hrs, Elective"
}`;

  try {
    const generatePromise = ai.models.generateContent({
      model: CONFIG.model,
      contents: promptContent,
      config: {
        systemInstruction,
        responseMimeType: 'application/json',
        temperature: 0.1,
      },
    });

    const timeoutPromise = new Promise<never>((_, reject) =>
      setTimeout(() => reject(new Error('Gemini call timed out')), 6000),
    );

    const response = await Promise.race([generatePromise, timeoutPromise]);

    const text = response.text?.trim();
    if (!text) return null;

    const parsed = JSON.parse(text) as {
      color: string;
      rationale: string;
      recommendedResponseTime?: string;
    };

    const colorKey = (parsed.color?.toUpperCase() ?? 'YELLOW') as TriageColorCode;
    const meta = TRIAGE_COLOR_META[colorKey] ?? TRIAGE_COLOR_META.YELLOW;

    const safety = assertNonDiagnostic(parsed.rationale || '');
    const cleanRationale = safety.sanitised || 'Triage urgency level determined from reported symptoms.';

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
      rationale: cleanRationale,
      recommendedResponseTime: parsed.recommendedResponseTime || meta.defaultResponseTime,
      generatedAt: new Date().toISOString(),
      model: CONFIG.model,
    };
  } catch (error) {
    console.error('Gemini triage color estimation failed:', error);
    return null;
  }
}

export interface GeminiOcrResult {
  text: string;
  model: string;
}

/**
 * Extract verbatim text and tables from documents (PDFs and images) using Gemini Multimodal OCR.
 */
export async function runGeminiDocumentOcr(
  buffer: Buffer,
  mimeType: string,
  options: { signal?: AbortSignal } = {},
): Promise<GeminiOcrResult | null> {
  if (!isGeminiConfigured()) {
    return null;
  }

  const ai = new GoogleGenAI({ apiKey: CONFIG.apiKey });
  const modelName = CONFIG.model || 'gemini-3.8-flash';
  const base64Data = buffer.toString('base64');
  const prompt =
    'Extract all text verbatim from this document as clean markdown. Preserve all test names, laboratory values, units, and reference intervals in tables. Do not omit any numbers or text. Do not provide diagnosis or treatment advice.';

  try {
    const generatePromise = ai.models.generateContent({
      model: modelName,
      contents: [
        {
          inlineData: {
            mimeType,
            data: base64Data,
          },
        },
        prompt,
      ],
    });

    const timeoutPromise = new Promise<never>((_, reject) =>
      setTimeout(() => reject(new Error('Gemini OCR timed out')), 25000),
    );

    const response = await Promise.race([generatePromise, timeoutPromise]);
    const text = response.text?.trim() ?? '';
    if (!text) return null;

    return {
      text,
      model: modelName,
    };
  } catch (error) {
    console.error('[geminiService] Document OCR failed:', error);
    return null;
  }
}

// ============================================================================
// GEMINI AUDIO SPEECH-TO-TEXT (STT)
// ============================================================================

export interface GeminiTranscriptionResult {
  text: string;
  detectedLanguage?: string | null;
  model: string;
}

/**
 * Transcribe patient audio recording verbatim using Gemini Multimodal Audio.
 * Accurately transcribes English, Hindi, Odia, Bengali, and other regional languages.
 */
export async function transcribeGeminiAudio(
  buffer: Buffer,
  mimeType: string,
  options: { language?: string; signal?: AbortSignal } = {},
): Promise<GeminiTranscriptionResult | null> {
  if (!isGeminiConfigured()) return null;

  const ai = new GoogleGenAI({ apiKey: CONFIG.apiKey });
  const modelName = CONFIG.model || 'gemini-3.8-flash';
  const base64Audio = buffer.toString('base64');

  const langHint = options.language
    ? `The speaker is communicating in or around the language with ISO code "${options.language}".`
    : '';

  const prompt = `You are an expert clinical speech-to-text engine.
Transcribe this patient audio recording verbatim.
${langHint}

Rules:
1. Return ONLY the transcribed text in the original language spoken (e.g. Hindi, Odia, English, Bengali).
2. Do not include markdown code blocks, labels, timestamps, explanations, or disclaimers.
3. If no speech is present or only noise is detected, return an empty string.`;

  try {
    const generatePromise = ai.models.generateContent({
      model: modelName,
      contents: [
        {
          inlineData: {
            mimeType: mimeType || 'audio/webm',
            data: base64Audio,
          },
        },
        prompt,
      ],
    });

    const timeoutPromise = new Promise<never>((_, reject) =>
      setTimeout(() => reject(new Error('Gemini audio transcription timed out')), 25000),
    );

    const response = await Promise.race([generatePromise, timeoutPromise]);
    const text = response.text?.trim() ?? '';
    if (!text) return null;

    return {
      text,
      detectedLanguage: options.language ?? null,
      model: modelName,
    };
  } catch (error) {
    console.error('[geminiService] Audio transcription failed:', error);
    return null;
  }
}

// ============================================================================
// GEMINI TEXT-TO-SPEECH (TTS)
// ============================================================================

export interface GeminiSpeechResult {
  audioBase64: string;
  mimeType: string;
  model: string;
}

/**
 * Synthesize expressive natural speech audio from text using Gemini TTS.
 * Returns WAV audio data suitable for direct browser streaming and playback.
 */
export async function generateGeminiSpeech(
  text: string,
  options: { voiceName?: string; language?: string; signal?: AbortSignal } = {},
): Promise<GeminiSpeechResult | null> {
  if (!isGeminiConfigured() || !text.trim()) return null;

  const ai = new GoogleGenAI({ apiKey: CONFIG.apiKey });
  const ttsModel = 'gemini-3.8-flash-tts';
  const voice = options.voiceName || 'Aoede';

  try {
    const generatePromise = ai.models.generateContent({
      model: ttsModel,
      contents: [
        {
          role: 'user',
          parts: [{ text: text.trim() }],
        },
      ],
      config: {
        responseModalities: ['AUDIO'],
        speechConfig: {
          voiceConfig: {
            prebuiltVoiceConfig: {
              voiceName: voice,
            },
          },
        },
      },
    });

    const timeoutPromise = new Promise<never>((_, reject) =>
      setTimeout(() => reject(new Error('Gemini TTS timed out')), 20000),
    );

    const response = await Promise.race([generatePromise, timeoutPromise]);
    const candidate = response.candidates?.[0]?.content?.parts?.[0];
    const data = candidate?.inlineData?.data;
    const mimeType = candidate?.inlineData?.mimeType || 'audio/wav';

    if (!data) return null;

    return {
      audioBase64: data,
      mimeType,
      model: ttsModel,
    };
  } catch (error) {
    console.error('[geminiService] Speech generation failed:', error);
    return null;
  }
}

// ============================================================================
// GEMINI CLINICAL FOLLOW-UP QUESTIONS GENERATOR
// ============================================================================

export interface GeminiFollowUpQuestion {
  question: string;
  questionEn: string | null;
  targetRole?: string;
}

export interface GeminiFollowUpResult {
  questions: GeminiFollowUpQuestion[];
  model: string;
}

/**
 * Generate 2 to 3 targeted, clinically-grounded follow-up triage questions
 * based on patient symptoms, chief complaint, and preferred language.
 */
export async function generateGeminiFollowUpQuestions(
  input: CaseInput,
  options: {
    language?: string;
    avoidQuestions?: string[];
    existingAnswers?: Array<{ question: string; answer: string }>;
    signal?: AbortSignal;
  } = {},
): Promise<GeminiFollowUpResult | null> {
  if (!isGeminiConfigured()) return null;

  const ai = new GoogleGenAI({ apiKey: CONFIG.apiKey });
  const modelName = CONFIG.model || 'gemini-3.8-flash';
  const targetLanguage = options.language || input.preferredLanguage || 'en';

  const avoidList = (options.avoidQuestions ?? []).filter((q) => q.trim().length > 0);
  const avoidClause =
    avoidList.length > 0
      ? `DO NOT repeat or ask any of these existing questions:\n${avoidList.map((q) => `- ${q}`).join('\n')}`
      : '';

  const answersClause =
    (options.existingAnswers ?? []).length > 0
      ? `The patient has already answered:\n${options.existingAnswers
          ?.map((a) => `Q: ${a.question}\nA: ${a.answer}`)
          .join('\n')}`
      : '';

  const prompt = `You are a clinical decision-support assistant helping during medical triage intake.
Analyze the patient case below and formulate 2 to 3 targeted, concise follow-up questions to clarify clinical urgency and missing critical information.

PATIENT CASE:
- Age: ${input.ageYears !== null && input.ageYears !== undefined ? `${input.ageYears} years` : 'Unspecified'}
- Gender: ${input.gender ?? 'Unspecified'}
- Chief Complaint: ${input.chiefComplaint ?? 'None stated'}
- Narrative: ${input.narrative ?? 'None'}
- Symptoms: ${input.symptoms?.map((s) => `${s.name} (${s.duration || 'unknown duration'})`).join(', ') || 'None'}

${answersClause}
${avoidClause}

CRITICAL CLINICAL RULES:
1. Focus on red-flag warning signs (e.g. onset, difficulty breathing, chest pain, hydration/fluid intake, high fever duration, ability to speak in full sentences).
2. Write each question in language "${targetLanguage}" (e.g. Hindi if hi, Odia if or, Bengali if bn, English if en).
3. Also provide "questionEn" with the English translation if the primary question is not in English.
4. Keep questions empathetic, gentle, simple, and under 25 words each.
5. Return ONLY a JSON object with this format:
{
  "questions": [
    {
      "question": "Question in target language",
      "questionEn": "Question in English"
    }
  ]
}`;

  try {
    const generatePromise = ai.models.generateContent({
      model: modelName,
      contents: prompt,
      config: {
        responseMimeType: 'application/json',
        temperature: 0.2,
      },
    });

    const timeoutPromise = new Promise<never>((_, reject) =>
      setTimeout(() => reject(new Error('Gemini questions timed out')), 15000),
    );

    const response = await Promise.race([generatePromise, timeoutPromise]);
    const text = response.text?.trim();
    if (!text) return null;

    const parsed = JSON.parse(text) as {
      questions?: Array<{ question?: string; questionEn?: string }>;
    };

    const questions: GeminiFollowUpQuestion[] = (parsed.questions || [])
      .filter((q) => typeof q.question === 'string' && q.question.trim().length > 0)
      .map((q) => ({
        question: q.question!.trim(),
        questionEn: q.questionEn?.trim() || null,
        targetRole: 'PATIENT',
      }));

    return {
      questions,
      model: modelName,
    };
  } catch (error) {
    console.error('[geminiService] Follow-up question generation failed:', error);
    return null;
  }
}
