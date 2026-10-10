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
