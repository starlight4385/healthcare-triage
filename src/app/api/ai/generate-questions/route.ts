import 'server-only';
import { randomUUID } from 'crypto';
import { z } from 'zod';

import { ok, withApi } from '@/lib/api';
import { enforceRateLimit } from '@/lib/rateLimit';
import {
  generateFollowUpQuestions,
  isMistralConfigured,
  MistralUnavailableError,
  type CaseInput,
} from '@/services/mistralService';
import { isLocalAiConfigured } from '@/services/localAiService';
import {
  isGeminiConfigured,
  generateGeminiFollowUpQuestions,
} from '@/services/geminiService';

const generateQuestionsSchema = z.object({
  narrative: z.string().default(''),
  chiefComplaint: z.string().optional().default(''),
  preferredLanguage: z.string().default('en'),
  existingQuestions: z.array(z.string()).default([]),
  existingAnswers: z
    .array(
      z.object({
        question: z.string(),
        answer: z.string(),
      }),
    )
    .default([]),
});

export const POST = withApi(async (request: Request) => {
  enforceRateLimit(
    request,
    { bucketName: 'ai-generate-questions', windowMs: 60 * 1000, maxRequests: 30 },
    'Too many question generation requests. Please wait a moment.',
  );

  const raw = await request.json().catch(() => ({}));
  const body = generateQuestionsSchema.parse(raw);

  if (!isGeminiConfigured() && !isLocalAiConfigured() && !isMistralConfigured()) {
    throw new MistralUnavailableError(
      'NOT_CONFIGURED',
      'AI-assisted question generation is currently unavailable.',
    );
  }

  const caseInput: CaseInput = {
    caseCode: 'INTAKE-PREVIEW',
    narrative: body.narrative,
    structuredNote: null,
    ageYears: null,
    ageMonths: null,
    gender: null,
    preferredLanguage: body.preferredLanguage,
    chiefComplaint: body.chiefComplaint || null,
    symptoms: [],
    timeline: [],
    reports: [],
    reviewerNotes: [],
    urgencySignals: [],
  };

  const existingSet = new Set(body.existingQuestions.map((q) => q.trim().toLowerCase()));

  // 1. Prefer Gemini question generation
  if (isGeminiConfigured()) {
    try {
      const geminiRes = await generateGeminiFollowUpQuestions(caseInput, {
        language: body.preferredLanguage,
        avoidQuestions: body.existingQuestions,
        existingAnswers: body.existingAnswers,
      });

      if (geminiRes && geminiRes.questions.length > 0) {
        const fresh = geminiRes.questions
          .filter((q) => {
            const trimmed = q.question.trim();
            return trimmed.length > 0 && !existingSet.has(trimmed.toLowerCase());
          })
          .slice(0, 3)
          .map((q) => ({
            id: randomUUID(),
            question: q.question,
            questionEn: q.questionEn ?? null,
            language: body.preferredLanguage,
            targetRole: q.targetRole ?? 'PATIENT',
            status: 'PENDING',
            answer: null,
          }));

        if (fresh.length > 0) {
          return ok({ questions: fresh, model: geminiRes.model });
        }
      }
    } catch (error) {
      console.warn('[generate-questions] Gemini question generation failed, falling back:', error);
    }
  }

  // 2. Mistral fallback
  const result = await generateFollowUpQuestions(caseInput, {
    language: body.preferredLanguage,
    avoidQuestions: body.existingQuestions,
    existingAnswers: body.existingAnswers,
  });

  const fresh = result.data.followUpQuestions
    .filter((q) => {
      const trimmed = q.question.trim();
      return trimmed.length > 0 && !existingSet.has(trimmed.toLowerCase());
    })
    .slice(0, 3)
    .map((q) => ({
      id: randomUUID(),
      question: q.question,
      questionEn: q.questionEn ?? null,
      language: body.preferredLanguage,
      targetRole: q.targetRole ?? 'PATIENT',
      status: 'PENDING',
      answer: null,
    }));

  return ok({ questions: fresh });
});

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
