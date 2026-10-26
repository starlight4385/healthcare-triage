import 'server-only';

import { GoogleGenAI } from '@google/genai';
import { assertNonDiagnostic } from './mistralService';
import type { CaseInput } from './mistralService';
import {
  isGroqConfigured,
  transcribeGroqAudio,
  processVoiceIntakeTurnWithGroq,
} from './groqService';

/**
 * ============================================================================
 * GEMINI TRIAGE COLOR SERVICE
 * ============================================================================
 *
 * Evaluates patient cases against international emergency triage color standards
 * (Manchester Triage System / Emergency Severity Index) using Google Gemini.
 *
 * Triage Acuity Colors:
 *   🔴 RED:    Immediate (Resuscitation / Life-threatening emergency / under 0 min)
 *   🟠 ORANGE: Very Urgent (High-risk condition, severe distress, rapid deterioration / under 5 min)
 *   🟡 YELLOW: Urgent (Serious condition requiring prompt clinician review, stable vitals / under 15 min)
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

- RED: Immediate (Acuity 1) — Life-threatening emergency, severe respiratory distress, acute chest pain with cardiac features, altered consciousness, uncontrolled hemorrhage. Priority goal: < 5 min. Clinical routing: Emergency Department (Direct Fast-Track, Bypasses OPD).
- ORANGE: Very Urgent (Acuity 2) — Very urgent acute condition, severe pain, high-risk presentation, rapid progression potential, severe dehydration, acute neurological signs. Priority goal: < 15 min. Clinical routing: Emergency Department (Direct Fast-Track, Bypasses OPD).
- YELLOW: Urgent Review (Acuity 3) — Serious symptoms requiring prompt clinical evaluation (30–60 min) but physiologically stable, moderate pain, high fever without shock. Clinical routing: OPD Queue Triage (Priority).
- GREEN: Routine (Acuity 4) — Mild symptoms, chronic complaints without acute deterioration, walking wounded (within 4 hrs). Clinical routing: OPD Queue Triage (Standard).
- BLUE: Referral (Acuity 5) — Non-urgent, chronic condition suitable for elective outpatient follow-up or specialized tertiary transfer. Clinical routing: OPD Queue Triage (Elective / Fast-Track).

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
      setTimeout(() => reject(new Error('Gemini call timed out')), 2500),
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
    console.warn('[geminiService] Gemini triage color estimation failed, using fast Groq fallback:', error);
    try {
      const { isGroqConfigured, suggestTriageColorGroq } = await import('./groqService');
      if (isGroqConfigured()) {
        return await suggestTriageColorGroq(input, options);
      }
    } catch (fallbackErr) {
      console.warn('[geminiService] Groq triage color fallback failed:', fallbackErr);
    }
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

  if (options.signal?.aborted) {
    throw new Error('Gemini OCR aborted');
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
      setTimeout(() => reject(new Error('Gemini OCR timed out')), 4500),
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
      setTimeout(() => reject(new Error('Gemini TTS timed out')), 6000),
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

// ============================================================================
// CONVERSATIONAL VOICE INTAKE AGENT (TRIAGE VOICE LOOP)
// ============================================================================

import fs from 'fs';
import path from 'path';

// In-memory cache for static opening greeting audio across languages.
// Prevents redundant TTS synthesis on every consultation start.
const GREETING_AUDIO_CACHE = new Map<string, GeminiSpeechResult>();

function loadCachedGreetingAudio(lang: string): GeminiSpeechResult | null {
  try {
    const file = path.join(process.cwd(), 'src', 'services', 'voice-cache', `greeting-${lang}.json`);
    if (fs.existsSync(file)) {
      const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
      if (parsed.audioBase64) {
        return {
          audioBase64: parsed.audioBase64,
          mimeType: parsed.mimeType || 'audio/wav',
          model: 'gemini-voice-cache',
        };
      }
    }
  } catch (err) {
    console.warn('Could not read cached greeting audio:', err);
  }
  return null;
}

export const VOICE_INTAKE_REQUIRED_FIELDS = [
  'chief_complaint',
  'symptom_onset',
  'symptom_duration',
  'severity',
  'prior_conditions',
  'current_medications',
  'allergies',
] as const;

export type VoiceIntakeField = (typeof VOICE_INTAKE_REQUIRED_FIELDS)[number];

export const VOICE_INTAKE_FIELD_LABELS: Record<VoiceIntakeField, string> = {
  chief_complaint: 'Chief Complaint',
  symptom_onset: 'Onset (When it started)',
  symptom_duration: 'Duration',
  severity: 'Severity / Pain scale',
  prior_conditions: 'Prior conditions',
  current_medications: 'Current medications',
  allergies: 'Allergies',
};

export interface VoiceIntakeTurnInput {
  action?: 'start' | 'turn';
  audioBuffer?: Buffer;
  audioMimeType?: string;
  patientText?: string;
  language?: string;
  collected?: Partial<Record<VoiceIntakeField, string>>;
  history?: Array<{ role: 'user' | 'assistant'; content: string }>;
  extractedFromDocs?: Record<string, string>;
  patientName?: string;
}

export interface VoiceIntakeTurnResult {
  patientText: string | null;
  agentText: string;
  audioBase64: string | null;
  mimeType: string;
  collected: Record<VoiceIntakeField, string>;
  missing: VoiceIntakeField[];
  complete: boolean;
  model: string;
}

/**
 * Executes one turn of the conversational voice intake agent.
 * Powered by Gemini 3.8 Flash for extraction & reasoning, and Gemini 3.8 Flash TTS for voice generation.
 */
export async function processVoiceIntakeTurn(
  input: VoiceIntakeTurnInput,
): Promise<VoiceIntakeTurnResult | null> {
  if (!isGeminiConfigured()) return null;

  const ai = new GoogleGenAI({ apiKey: CONFIG.apiKey });
  const modelName = CONFIG.model || 'gemini-3.8-flash';
  const targetLanguage = input.language || 'en';

  const collected: Record<VoiceIntakeField, string> = {
    chief_complaint: '',
    symptom_onset: '',
    symptom_duration: '',
    severity: '',
    prior_conditions: '',
    current_medications: '',
    allergies: '',
    ...(input.collected || {}),
  };

  // Seed any pre-extracted fields from uploaded documents
  if (input.extractedFromDocs) {
    for (const key of VOICE_INTAKE_REQUIRED_FIELDS) {
      if (!collected[key] && input.extractedFromDocs[key]) {
        collected[key] = input.extractedFromDocs[key];
      }
    }
  }

  const getMissing = () =>
    VOICE_INTAKE_REQUIRED_FIELDS.filter((f) => !collected[f] || collected[f].trim() === '');

  // 1. Transcribe audio if provided
  let patientText = input.patientText?.trim() || null;
  if (!patientText && input.audioBuffer && input.audioBuffer.length > 0) {
    // Priority 1: Groq Whisper (ultra-fast 150-250ms LPU transcription)
    if (isGroqConfigured()) {
      try {
        const groqSTT = await transcribeGroqAudio(
          input.audioBuffer,
          input.audioMimeType || 'audio/webm',
          { language: targetLanguage },
        );
        if (groqSTT?.text && groqSTT.text.trim().length > 0) {
          patientText = groqSTT.text.trim();
        }
      } catch (sttErr) {
        console.warn('[geminiService] Groq audio transcription failed, trying Gemini:', sttErr);
      }
    }

    // Priority 2: Gemini Multimodal Audio transcription (fallback)
    if (!patientText) {
      try {
        const transcription = await transcribeGeminiAudio(
          input.audioBuffer,
          input.audioMimeType || 'audio/webm',
          { language: targetLanguage },
        );
        if (transcription?.text) {
          patientText = transcription.text.trim();
        }
      } catch (geminiSttErr) {
        console.warn('[geminiService] Gemini audio transcription failed:', geminiSttErr);
      }
    }
  }

  // Multilingual curated opening greetings for fail-safe instant start
  const DEFAULT_GREETINGS: Record<string, string> = {
    en: 'Hello, I am your Novum healthcare intake assistant. What main problem or symptoms brought you in today?',
    hi: 'नमस्ते। मैं नोवम हेल्थकेयर सहायक हूँ। आज आपको क्या परेशानी या मुख्य लक्षण महसूस हो रहे हैं?',
    or: 'ନମସ୍କାର, ମୁଁ ଆପଣଙ୍କର ନୋଭମ୍ ସ୍ୱାସ୍ଥ୍ୟ ସହାୟକ। ଆଜି ଆପଣଙ୍କୁ କେଉଁ ସମସ୍ୟା ବା ଲକ୍ଷଣ ଅସୁବିଧାରେ ପକାଉଛି?',
    bn: 'নমস্কার, আমি আপনার নভাম স্বাস্থ্য সহকারী। আজ আপনার কি সমস্যা বা লক্ষণ হচ্ছে?',
    te: 'నమస్కారం, నేను మీ నోవమ్ హెల్త్‌కేర్ సహాయకుడిని. ఈ రోజు మీకు ఏ సమస్య లేదా లక్షణాలు ఉన్నాయి?',
    ta: 'வணக்கம், நான் உங்கள் நோவம் சுகாதார உதவியாளர். இன்று உங்களுக்கு என்ன பிரச்சனை அல்லது அறிகுறிகள் உள்ளன?',
    es: 'Hola, soy su asistente de triaje de Novum. ¿Cuál es el problema principal o síntoma que lo trae hoy?',
  };

  // 2. Handle Opening Turn ('start') - ZERO LLM latency + Cached instant TTS audio
  if (input.action === 'start' || (!patientText && (!input.history || input.history.length === 0))) {
    const missing = getMissing();
    const agentText = DEFAULT_GREETINGS[targetLanguage] || DEFAULT_GREETINGS.en;

    let speech: GeminiSpeechResult | null = GREETING_AUDIO_CACHE.get(targetLanguage) || null;
    if (!speech) {
      speech = loadCachedGreetingAudio(targetLanguage);
      if (speech) {
        GREETING_AUDIO_CACHE.set(targetLanguage, speech);
      }
    }
    if (!speech) {
      try {
        speech = await generateGeminiSpeech(agentText, {
          voiceName: 'Aoede',
          language: targetLanguage,
        });
        if (speech) {
          GREETING_AUDIO_CACHE.set(targetLanguage, speech);
        }
      } catch (ttsErr) {
        console.warn('[geminiService] Gemini TTS generation failed:', ttsErr);
      }
    }

    return {
      patientText: null,
      agentText,
      audioBase64: speech?.audioBase64 || null,
      mimeType: speech?.mimeType || 'audio/wav',
      collected,
      missing,
      complete: missing.length === 0,
      model: 'instant-cached-greeting',
    };
  }

  // 3. Conversational Turn: Extract updates and formulate next question
  const currentMissing = getMissing();
  const historySnippet = (input.history || [])
    .slice(-6)
    .map((h) => `${h.role === 'user' ? 'Patient' : 'Assistant'}: ${h.content}`)
    .join('\n');

  const extractionPrompt = `You are an AI medical intake assistant conducting a conversational triage interview.
Language: "${targetLanguage}".
Current intake form fields:
${JSON.stringify(collected, null, 2)}

Fields still missing:
${currentMissing.length > 0 ? currentMissing.join(', ') : 'None'}

Conversation context:
${historySnippet || '(Beginning of conversation)'}

Patient's latest response:
"${patientText ?? ''}"

RULES:
1. Extract any newly answered information from the patient's reply that corresponds to the missing fields:
   - "chief_complaint": Primary symptom/issue (e.g. "Severe stomach pain and nausea etc.")
   - "symptom_onset": When it began (e.g. "Yesterday evening", "2 days ago", "From 2 hours ago")
   - "symptom_duration": How long it has lasted or frequency (e.g. "Continuous for 24 hours", "Intermittent")
   - "severity": Pain or distress intensity (e.g. "6 out of 10", "Mild", "Severe, cannot sleep")
   - "prior_conditions": Existing medical history like diabetes, BP, asthma (or "None")
   - "current_medications": Current pills/medicines taken (or "None")
   - "allergies": Known drug or food allergies (or "None known")
2. If the patient asked something unrelated, politely decline and gently steer back to their health intake.
3. Formulate the NEXT SINGLE question in "${targetLanguage}".
   - Ask about ONE of the remaining missing fields.
   - If ALL required fields are now collected, provide a warm completion closing statement acknowledging that all intake information is noted for the doctor.
   - Keep the question empathetic, clear, and under 25 words.
   - Do NOT diagnose and do NOT suggest medications or treatments.
4. Output ONLY valid JSON:
{
  "updates": {
    "field_name": "extracted concise string or null if not answered"
  },
  "nextQuestion": "The next concise question or closing statement in ${targetLanguage}"
}`;

  let parsed: { updates?: Record<string, string | null>; nextQuestion?: string } | null = null;
  let activeModel = modelName;

  // Priority 1: Groq LPU (qwen/qwen3.8-27b) - ULTRA FAST (<600ms)
  if (isGroqConfigured()) {
    try {
      parsed = await processVoiceIntakeTurnWithGroq(extractionPrompt);
      if (parsed) {
        activeModel = 'groq:qwen/qwen3.8-27b';
      }
    } catch (groqErr) {
      console.warn('[geminiService] Groq turn extraction fallback failed, trying Gemini:', groqErr);
    }
  }

  // Priority 2: Gemini 3.8 Flash (fallback with safe 7s timeout)
  if (!parsed) {
    try {
      const turnPromise = ai.models.generateContent({
        model: modelName,
        contents: extractionPrompt,
        config: {
          responseMimeType: 'application/json',
          temperature: 0.2,
        },
      });

      const timeoutPromise = new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error('Gemini turn timed out')), 7000),
      );

      const turnResp = await Promise.race([turnPromise, timeoutPromise]);

      if (turnResp.text?.trim()) {
        parsed = JSON.parse(turnResp.text.trim());
        activeModel = modelName;
      }
    } catch (geminiErr) {
      console.warn('[geminiService] Gemini turn extraction unavailable:', geminiErr);
    }
  }

  // Attempt 3: Deterministic fallback if both Gemini and Groq are temporarily unreachable
  if (!parsed) {
    const targetField = currentMissing[0] || 'chief_complaint';
    const label = VOICE_INTAKE_FIELD_LABELS[targetField];
    parsed = {
      updates: patientText && currentMissing[0] ? { [currentMissing[0]]: patientText } : {},
      nextQuestion:
        targetLanguage === 'hi'
          ? `कृपया मुझे बताएं: ${label}?`
          : `Could you please tell me about your ${label}?`,
    };
  }

  // Apply updates to collected intake fields
  if (parsed.updates) {
    for (const [key, val] of Object.entries(parsed.updates)) {
      if (
        VOICE_INTAKE_REQUIRED_FIELDS.includes(key as VoiceIntakeField) &&
        typeof val === 'string' &&
        val.trim().length > 0 &&
        val.toLowerCase() !== 'null'
      ) {
        collected[key as VoiceIntakeField] = val.trim();
      }
    }
  }

  const updatedMissing = getMissing();
  const isComplete = updatedMissing.length === 0;

  let agentText = parsed.nextQuestion?.trim() || '';
  if (!agentText) {
    if (isComplete) {
      agentText =
        targetLanguage === 'hi'
          ? 'धन्यवाद! आपकी प्राथमिक जानकारी दर्ज कर ली गई है। कृपया डॉक्टर की समीक्षा के लिए आगे बढ़ें।'
          : 'Thank you! All required intake details have been noted. Please proceed to review your symptoms.';
    } else {
      const nextTarget = updatedMissing[0];
      const label = VOICE_INTAKE_FIELD_LABELS[nextTarget];
      agentText =
        targetLanguage === 'hi'
          ? `कृपया मुझे बताएं: ${label}?`
          : `Could you please tell me about your ${label}?`;
    }
  }

  // Generate natural Gemini voice speech for the agent's turn
  let speech: GeminiSpeechResult | null = null;
  try {
    speech = await generateGeminiSpeech(agentText, {
      voiceName: 'Aoede',
      language: targetLanguage,
    });
  } catch (ttsErr) {
    console.warn('[geminiService] Gemini TTS generation failed:', ttsErr);
  }

  return {
    patientText,
    agentText,
    audioBase64: speech?.audioBase64 || null,
    mimeType: speech?.mimeType || 'audio/wav',
    collected,
    missing: updatedMissing,
    complete: isComplete,
    model: activeModel,
  };
}
