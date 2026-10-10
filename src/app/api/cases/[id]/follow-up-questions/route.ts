import 'server-only';
import { z } from 'zod';

import { prisma } from '@/lib/prisma';
import { canAccessCase, requireCapability, type AuthUser } from '@/lib/auth';
import { auditAiUnavailable, auditUnauthorizedAccess, recordAudit } from '@/lib/audit';
import {
  MistralUnavailableError,
  generateFollowUpQuestions,
  type CaseInput,
} from '@/services/mistralService';
import { extractStructuredCaseLocal, isLocalAiConfigured } from '@/services/localAiService';
import { languageSchema } from '@/lib/validation';
import { AUDIT_ACTIONS } from '@/lib/constants';
import {
  forbidden,
  notFound,
  ok,
  parseBody,
  withApi,
  getClientIp,
  getUserAgent,
} from '@/lib/api';

/**
 * POST /api/cases/[id]/follow-up-questions
 *
 * Regenerates AI-assisted follow-up questions for the gaps in the case.
 *
 * Additive by design: questions a human has already asked, answered or
 * dismissed are NEVER deleted, and a question whose exact text already exists
 * on the case is not duplicated. If Mistral is unavailable the route returns
 * the required 503 and writes nothing.
 */

const regenerateSchema = z.object({
  language: languageSchema.optional(),
});

async function loadCase(user: AuthUser, caseId: string) {
  const caseRecord = await prisma.case.findUnique({
    where: { id: caseId },
    include: {
      patient: true,
      symptoms: { where: { isActive: true }, orderBy: { createdAt: 'asc' } },
      timeline: { orderBy: [{ orderIndex: 'asc' }, { createdAt: 'asc' }] },
      reports: { include: { ocrResult: true } },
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
      'Follow-up question generation requested from outside the caller’s facility scope.',
    );
    throw forbidden('This case belongs to another facility.');
  }

  return caseRecord;
}

export const POST = withApi(
  async (request: Request, { params }: { params: Promise<{ id: string }> }) => {
    const { id } = await params;
    const user = await requireCapability('ai:process');
    const body = await parseBody(request, regenerateSchema);
    const actor = { id: user.id, name: user.fullName, role: user.roleKey };

    const caseRecord = await loadCase(user, id);

    const rawAge = caseRecord.patient.age;
    const monthsBased = caseRecord.patient.ageUnit === 'months';
    const caseInput: CaseInput = {
      caseCode: caseRecord.caseCode,
      narrative: caseRecord.patientNarrative,
      structuredNote: caseRecord.structuredNote,
      ageYears: rawAge === null ? null : monthsBased ? Math.floor(rawAge / 12) : rawAge,
      ageMonths: rawAge === null ? null : monthsBased ? rawAge : rawAge * 12,
      gender: caseRecord.patient.gender,
      preferredLanguage: caseRecord.preferredLanguage,
      chiefComplaint: caseRecord.chiefComplaint,
      symptoms: caseRecord.symptoms.map((s) => ({
        name: s.name,
        duration: s.duration,
        severity: s.severity,
      })),
      timeline: caseRecord.timeline.map((t) => ({
        eventDate: t.eventDate,
        label: t.label,
        description: t.description,
      })),
      reports: caseRecord.reports
        .filter((r) => r.ocrResult?.status === 'SUCCESS' && r.ocrResult.rawText.trim().length > 0)
        .map((r) => ({
          label: r.label ?? r.originalName,
          extractedText: r.ocrResult?.rawText ?? '',
        })),
    };

    const language = body.language ?? caseRecord.preferredLanguage;

    try {
      const result = isLocalAiConfigured()
        ? await extractStructuredCaseLocal({
            ...caseInput,
            preferredLanguage: language ?? null,
          })
        : await generateFollowUpQuestions(caseInput, { language });
      const followUpQuestions = result.data.followUpQuestions;

      const existing = await prisma.followUpQuestion.findMany({
        where: { caseId: id },
        select: { question: true },
      });
      const known = new Set(existing.map((q) => q.question.trim()));

      const fresh = followUpQuestions.filter((q) => {
        const key = q.question.trim();
        if (!key || known.has(key)) return false;
        known.add(key);
        return true;
      });

      const created = fresh.length
        ? await prisma.$transaction(
            fresh.map((q) =>
              prisma.followUpQuestion.create({
                data: {
                  caseId: id,
                  question: q.question,
                  rationale: q.rationale ?? null,
                  targetRole: q.targetRole,
                  language,
                  source: 'AI_ASSISTED',
                  status: 'PENDING',
                },
              }),
            ),
          )
        : [];

      await recordAudit({
        caseId: id,
        actor,
        action: AUDIT_ACTIONS.AI_EXTRACTION,
        entityType: 'FollowUpQuestion',
        entityId: id,
        summary: `AI generated ${created.length} new follow-up question(s) in ${language}${
          followUpQuestions.length - created.length > 0
            ? ` (${followUpQuestions.length - created.length} already on the case)`
            : ''
        }`,
        newValue: { questions: created.map((q) => q.question) },
        metadata: {
          kind: 'FOLLOW_UP_QUESTIONS',
          model: result.meta.model ?? null,
          promptVersion: result.meta.promptVersion,
          language,
          skippedAsDuplicates: followUpQuestions.length - created.length,
        },
        ipAddress: getClientIp(request),
        userAgent: getUserAgent(request),
      });

      return ok({
        caseId: id,
        language,
        questions: created,
        skippedAsDuplicates: followUpQuestions.length - created.length,
      });
    } catch (error) {
      if (error instanceof MistralUnavailableError) {
        await auditAiUnavailable(id, actor, { capability: 'ai:process', code: error.code });
      }
      throw error;
    }
  },
);

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
