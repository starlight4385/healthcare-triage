import 'server-only';
import { z } from 'zod';

import { prisma } from '@/lib/prisma';
import { canAccessCase, requireCapability, type AuthUser } from '@/lib/auth';
import { auditAiUnavailable, auditUnauthorizedAccess, recordAudit } from '@/lib/audit';
import {
  AiUnavailableError,
  MistralUnavailableError,
  translateText,
} from '@/services/mistralService';
import { languageSchema } from '@/lib/validation';
import { AUDIT_ACTIONS, LANGUAGE_CODES } from '@/lib/constants';
import {
  badRequest,
  forbidden,
  notFound,
  ok,
  parseBody,
  withApi,
  getClientIp,
  getUserAgent,
} from '@/lib/api';

/**
 * POST /api/cases/[id]/translate
 *
 * Translates the patient's own words (or a supplied excerpt) and keeps BOTH
 * versions on the case.
 *
 * `patientNarrative` is immutable: it is never overwritten, and the translation
 * is stored beside it in `translatedText`. If Mistral is unavailable the route
 * returns the required 503 message and the case is left untouched — a
 * translation is never invented.
 */

const translateSchema = z.object({
  /** Omit to translate the case's patient narrative. */
  text: z.string().trim().min(1, 'There is no text to translate.').max(20000).optional(),
  targetLanguage: languageSchema,
});

async function loadCase(user: AuthUser, caseId: string) {
  const caseRecord = await prisma.case.findUnique({
    where: { id: caseId },
    select: {
      id: true,
      caseCode: true,
      facilityId: true,
      patientNarrative: true,
      originalLanguage: true,
      translatedText: true,
      patient: { select: { userId: true } },
    },
  });
  if (!caseRecord) throw notFound('That case could not be found.');

  if (
    !canAccessCase(user, {
      facilityId: caseRecord.facilityId,
      patientUserId: caseRecord.patient.userId,
    })
  ) {
    await auditUnauthorizedAccess(
      { id: user.id, name: user.fullName, role: user.roleKey },
      `case ${caseRecord.caseCode}`,
      'Translation requested from outside the caller’s facility scope.',
    );
    throw forbidden('This case belongs to another facility.');
  }

  return caseRecord;
}

/** BCP-47 codes we accept for the detected source language. */
function normaliseLanguageCode(value: string | null | undefined): string | null {
  if (typeof value !== 'string') return null;
  const code = value.trim().toLowerCase().slice(0, 2);
  return (LANGUAGE_CODES as readonly string[]).includes(code) ? code : null;
}

export const POST = withApi(
  async (request: Request, { params }: { params: Promise<{ id: string }> }) => {
    const { id } = await params;
    const user = await requireCapability('ai:process');
    const body = await parseBody(request, translateSchema);
    const actor = { id: user.id, name: user.fullName, role: user.roleKey };
    const caseRecord = await loadCase(user, id);

    const sourceText = body.text ?? caseRecord.patientNarrative?.trim();
    if (!sourceText) {
      throw badRequest(
        'This case has no patient narrative to translate. Provide the text you want translated.',
      );
    }

    try {
      const result = await translateText(sourceText, body.targetLanguage, {
        sourceLanguage: caseRecord.originalLanguage,
      });

      // Patient input is never overwritten — the translation lives alongside it.
      const data: {
        translatedText: string;
        translationModel: string | null;
        originalLanguage?: string;
      } = {
        translatedText: result.data.translatedText,
        translationModel: result.meta.model ?? null,
      };

      const detected = normaliseLanguageCode(result.data.detectedLanguage);
      if (detected && (!caseRecord.originalLanguage || caseRecord.originalLanguage === 'en')) {
        data.originalLanguage = detected;
      }

      const updated = await prisma.case.update({
        where: { id },
        data,
        select: { id: true, originalLanguage: true, translatedText: true, translationModel: true },
      });

      await recordAudit({
        caseId: id,
        actor,
        action: AUDIT_ACTIONS.TRANSLATION_COMPLETED,
        entityType: 'Case',
        entityId: id,
        summary: `Translated ${body.text ? 'supplied text' : 'the patient narrative'} into ${
          body.targetLanguage
        } for case ${caseRecord.caseCode}`,
        previousValue: { translatedText: caseRecord.translatedText },
        newValue: { translatedText: updated.translatedText },
        metadata: {
          targetLanguage: body.targetLanguage,
          detectedLanguage: result.data.detectedLanguage ?? null,
          model: result.meta.model ?? null,
          sourceWasNarrative: !body.text,
          translationNotes: result.data.notes ?? null,
        },
        ipAddress: getClientIp(request),
        userAgent: getUserAgent(request),
      });

      return ok({
        caseId: id,
        originalText: sourceText,
        originalLanguage: updated.originalLanguage,
        targetLanguage: body.targetLanguage,
        translatedText: updated.translatedText,
        detectedLanguage: result.data.detectedLanguage ?? null,
        model: result.meta.model ?? null,
        notes: result.data.notes ?? null,
      });
    } catch (error) {
      if (error instanceof AiUnavailableError || error instanceof MistralUnavailableError) {
        await auditAiUnavailable(id, actor, { capability: 'ai:process', code: (error as any).code });
      }
      throw error;
    }
  },
);

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
