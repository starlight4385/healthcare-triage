import 'server-only';

import { prisma } from '@/lib/prisma';
import { canAccessCase, requireCapability } from '@/lib/auth';
import { auditAiUnavailable, auditUnauthorizedAccess, recordAudit } from '@/lib/audit';
import { transcribeAudio } from '@/services/speechService';
import { validateAudio } from '@/lib/uploads';
import { languageSchema } from '@/lib/validation';
import { AI_UNAVAILABLE_MESSAGE, AUDIT_ACTIONS } from '@/lib/constants';
import {
  ERROR_CODES,
  badRequest,
  failure,
  forbidden,
  notFound,
  ok,
  withApi,
  getClientIp,
  getUserAgent,
} from '@/lib/api';

/**
 * POST /api/ai/transcribe
 *
 * Multipart form: `audio` (the recording), optional `caseId`, optional `language`.
 *
 * With a `caseId` the transcript is attached to that case and audited. Without
 * one (the intake preview, where no case exists yet) it runs STATELESSLY: the
 * transcript is returned for the caller to hold in memory — nothing is
 * persisted, nothing is audited, and the case access check is skipped.
 *
 * The original recording is never stored or modified, and the transcript is
 * returned verbatim with the language the provider detected. Nothing about the
 * case is changed here — the caller decides what to do with the text, including
 * whether to translate it.
 *
 * If transcription is unavailable or fails, the route returns 503 with the
 * required message and NO transcript. Text is never invented.
 */
export const POST = withApi(async (request: Request) => {
  const user = await requireCapability('voice:transcribe');
  const actor = { id: user.id, name: user.fullName, role: user.roleKey };

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    throw badRequest(
      'Send the recording as multipart/form-data with an "audio" field, an optional "caseId" field and an optional "language" field.',
    );
  }

  const audio = form.get('audio');
  if (!(audio instanceof File)) {
    throw badRequest('Attach the recording in the "audio" field.');
  }

  const caseIdRaw = form.get('caseId');
  const caseId = typeof caseIdRaw === 'string' ? caseIdRaw.trim() : '';

  const languageRaw = form.get('language');
  const language =
    typeof languageRaw === 'string' && languageRaw.trim().length > 0
      ? languageSchema.parse(languageRaw.trim())
      : undefined;

  const { buffer, mimeType } = await validateAudio(audio);

  let caseRecord: {
    id: string;
    caseCode: string;
    facilityId: string;
    patient: { userId: string | null };
  } | null = null;

  if (caseId) {
    caseRecord = await prisma.case.findUnique({
      where: { id: caseId },
      select: {
        id: true,
        caseCode: true,
        facilityId: true,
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
        actor,
        `case ${caseRecord.caseCode}`,
        'Voice transcription requested from outside the caller’s facility scope.',
      );
      throw forbidden('This case belongs to another facility.');
    }
  }

  const outcome = await transcribeAudio(buffer, mimeType, {
    language,
    fileName: audio.name || undefined,
  });

  // "We heard nothing" is not an AI outage. A muted microphone, a very short
  // tap on the button, or room silence all produce a successful provider call
  // with an empty transcript — reporting that as "AI temporarily unavailable"
  // would point the patient (and the demo) at entirely the wrong problem.
  if (outcome.status === 'FAILED' && outcome.errorCode === 'EMPTY_TRANSCRIPT') {
    return ok({
      text: '',
      detectedLanguage: outcome.detectedLanguage ?? null,
      model: outcome.model ?? null,
      status: 'EMPTY',
      message:
        'No speech was recognised in the recording. Please try again a little closer to the microphone, or type instead.',
    });
  }

  if (outcome.status !== 'SUCCESS') {
    // No transcript exists. Report the required message rather than guessing.
    if (caseRecord) {
      await auditAiUnavailable(caseRecord.id, actor, {
        capability: 'voice:transcribe',
        code: outcome.errorCode ?? 'UNKNOWN',
      });
    }

    return failure(503, ERROR_CODES.AI_UNAVAILABLE, AI_UNAVAILABLE_MESSAGE, {
      details: {
        providerCode: outcome.errorCode ?? null,
        detail: outcome.errorMessage ?? null,
      },
    });
  }

  if (caseRecord) {
    await recordAudit({
      caseId: caseRecord.id,
      actor,
      action: AUDIT_ACTIONS.VOICE_TRANSCRIBED,
      entityType: 'Case',
      entityId: caseRecord.id,
      summary: `Voice input transcribed (${outcome.text.length} characters${
        outcome.detectedLanguage ? `, detected ${outcome.detectedLanguage}` : ''
      })`,
      metadata: {
        model: outcome.model ?? null,
        detectedLanguage: outcome.detectedLanguage ?? null,
        requestedLanguage: language ?? null,
        mimeType,
        sizeBytes: buffer.length,
      },
      ipAddress: getClientIp(request),
      userAgent: getUserAgent(request),
    });
  }

  return ok({
    text: outcome.text,
    detectedLanguage: outcome.detectedLanguage ?? null,
    model: outcome.model ?? null,
    status: outcome.status,
  });
});

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
