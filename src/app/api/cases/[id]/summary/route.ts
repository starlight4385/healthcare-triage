import 'server-only';

import { prisma } from '@/lib/prisma';
import { canAccessCase, requireCapability, type AuthUser } from '@/lib/auth';
import { auditAiUnavailable, auditUnauthorizedAccess, recordAudit } from '@/lib/audit';
import { summarizeCase, MistralUnavailableError, type CaseInput } from '@/services/mistralService';
import { extractStructuredCaseLocal, isLocalAiConfigured } from '@/services/localAiService';
import { acceptSummarySchema, aiActionSchema } from '@/lib/validation';
import { parseJsonObject } from '@/lib/json';
import { AUDIT_ACTIONS, languageLabel } from '@/lib/constants';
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
 * POST  /api/cases/[id]/summary — (re)generate the AI-assisted case summary.
 * PATCH /api/cases/[id]/summary — accept or edit the current summary.
 *
 * History is append-only:
 *  - Regeneration supersedes the previous summary row (isCurrent:false,
 *    status SUPERSEDED); the row itself is never deleted.
 *  - An edit stores the reviewer's text in `summaryText` and moves the original
 *    model output into `contentJson.originalSummaryText`, so the AI's own words
 *    are never lost.
 *
 * If Mistral is unavailable the route returns the required 503 message and
 * writes nothing — no summary is ever invented.
 */

async function requireAccessibleCase(user: AuthUser, caseId: string) {
  const caseRecord = await prisma.case.findUnique({
    where: { id: caseId },
    select: {
      id: true,
      caseCode: true,
      facilityId: true,
      patientNarrative: true,
      structuredNote: true,
      chiefComplaint: true,
      preferredLanguage: true,
      triageCategory: true,
      patient: { select: { userId: true, age: true, ageUnit: true, gender: true } },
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
      'Summary requested from outside the caller’s facility scope.',
    );
    throw forbidden('This case belongs to another facility.');
  }

  return caseRecord;
}

/** Everything the model is allowed to see about the case. */
async function buildCaseInput(caseId: string, guidance: string | null): Promise<CaseInput> {
  const caseRecord = await prisma.case.findUniqueOrThrow({
    where: { id: caseId },
    include: {
      patient: true,
      symptoms: { where: { isActive: true }, orderBy: { createdAt: 'asc' } },
      timeline: { orderBy: [{ orderIndex: 'asc' }, { createdAt: 'asc' }] },
      reports: { include: { ocrResult: true } },
      reviews: { orderBy: { createdAt: 'asc' } },
      urgencyFlags: { orderBy: { createdAt: 'asc' } },
    },
  });

  const rawAge = caseRecord.patient.age;
  const monthsBased = caseRecord.patient.ageUnit === 'months';

  return {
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
    reviewerNotes: caseRecord.reviews.map((r) => ({
      role: r.reviewerRole,
      notes: r.notes ?? '',
      decision: r.decision,
    })),
    urgencySignals: caseRecord.urgencyFlags.map((f) => ({
      label: f.label,
      detail: f.detail,
      severity: f.severity,
    })),
    // Reviewer guidance is an INSTRUCTION about how to write, not a fact about
    // the patient — it is labelled as such so the model never treats it as
    // case information.
    additionalInfo: guidance,
  };
}

export const POST = withApi(
  async (request: Request, { params }: { params: Promise<{ id: string }> }) => {
    const { id } = await params;
    const user = await requireCapability('ai:process');
    const body = await parseBody(request, aiActionSchema);
    const actor = { id: user.id, name: user.fullName, role: user.roleKey };
    const caseRecord = await requireAccessibleCase(user, id);

    const guidanceParts: string[] = [];
    if (body.guidance) guidanceParts.push(body.guidance);
    if (body.language) {
      guidanceParts.push(`Write the summary in ${languageLabel(body.language)}.`);
    }
    const guidance =
      guidanceParts.length > 0
        ? `REVIEWER GUIDANCE FOR THIS REGENERATION (an instruction about how to write the summary — it is NOT patient-reported information and must never be treated as a fact about the patient):\n${guidanceParts.join('\n')}`
        : null;

    const caseInput = await buildCaseInput(id, guidance);

    try {
      const result = isLocalAiConfigured()
        ? await extractStructuredCaseLocal(caseInput)
        : await summarizeCase(caseInput);

      const [, summary] = await prisma.$transaction([
        prisma.aISummary.updateMany({
          where: { caseId: id, kind: 'CASE_SUMMARY', isCurrent: true },
          data: { isCurrent: false, status: 'SUPERSEDED' },
        }),
        prisma.aISummary.create({
          data: {
            caseId: id,
            kind: 'CASE_SUMMARY',
            model: result.meta.model ?? null,
            promptVersion: result.meta.promptVersion,
            summaryText: result.data.summary,
            contentJson: JSON.stringify(result.data),
            status: 'GENERATED',
            isCurrent: true,
            aiAssisted: true,
            humanReviewed: false,
            tokensUsed: result.meta.tokensUsed ?? null,
            latencyMs: result.meta.latencyMs,
          },
        }),
      ]);

      await recordAudit({
        caseId: id,
        actor,
        action: AUDIT_ACTIONS.AI_SUMMARY_GENERATED,
        entityType: 'AISummary',
        entityId: summary.id,
        summary: `AI summary regenerated for case ${caseRecord.caseCode}${
          body.guidance ? ' with reviewer guidance' : ''
        }`,
        previousValue: { supersededCurrentSummary: true },
        newValue: { summaryId: summary.id, summaryText: summary.summaryText },
        metadata: {
          model: result.meta.model ?? null,
          promptVersion: result.meta.promptVersion,
          guidance: body.guidance ?? null,
          language: body.language ?? null,
          safetyViolations: result.meta.safety.violations,
        },
        ipAddress: getClientIp(request),
        userAgent: getUserAgent(request),
      });

      return ok({
        caseId: id,
        summary: {
          id: summary.id,
          summaryText: summary.summaryText,
          model: summary.model,
          promptVersion: summary.promptVersion,
          status: summary.status,
          isCurrent: summary.isCurrent,
          content: result.data,
          safetyViolations: result.meta.safety.violations,
        },
      });
    } catch (error) {
      if (error instanceof MistralUnavailableError) {
        await auditAiUnavailable(id, actor, { capability: 'ai:process', code: error.code });
      }
      throw error;
    }
  },
);

export const PATCH = withApi(
  async (request: Request, { params }: { params: Promise<{ id: string }> }) => {
    const { id } = await params;
    const user = await requireCapability('ai:accept');
    const body = await parseBody(request, acceptSummarySchema);
    const actor = { id: user.id, name: user.fullName, role: user.roleKey };
    const caseRecord = await requireAccessibleCase(user, id);

    const summary = await prisma.aISummary.findFirst({
      where: { caseId: id, kind: 'CASE_SUMMARY', isCurrent: true },
      orderBy: { createdAt: 'desc' },
    });
    if (!summary) {
      throw notFound('There is no AI-generated summary to review yet.');
    }

    const ipAddress = getClientIp(request);
    const userAgent = getUserAgent(request);
    const editedText = body.editedText?.trim();
    const isEdit = Boolean(editedText) && editedText !== summary.summaryText;

    if (isEdit) {
      // Preserve the model's own output inside contentJson. On a second edit we
      // keep the ORIGINAL original rather than overwriting it with the first
      // human edit.
      const content = parseJsonObject<Record<string, unknown>>(summary.contentJson);
      const contentJson = JSON.stringify({
        ...content,
        originalSummaryText:
          typeof content.originalSummaryText === 'string'
            ? content.originalSummaryText
            : summary.summaryText,
      });

      const updated = await prisma.aISummary.update({
        where: { id: summary.id },
        data: {
          summaryText: editedText as string,
          contentJson,
          status: 'EDITED',
          editedById: user.id,
          editedAt: new Date(),
          editedReason: body.editReason ?? null,
          humanReviewed: true,
        },
      });

      await recordAudit({
        caseId: id,
        actor,
        action: AUDIT_ACTIONS.AI_SUMMARY_EDITED,
        entityType: 'AISummary',
        entityId: summary.id,
        summary: `${user.fullName} edited the AI summary for case ${caseRecord.caseCode}`,
        previousValue: { summaryText: summary.summaryText },
        newValue: { summaryText: updated.summaryText },
        metadata: {
          editReason: body.editReason ?? null,
          originalPreservedInContentJson: true,
        },
        ipAddress,
        userAgent,
      });

      return ok({ summary: updated, edited: true });
    }

    const updated = await prisma.aISummary.update({
      where: { id: summary.id },
      data: {
        status: 'ACCEPTED',
        acceptedById: user.id,
        acceptedAt: new Date(),
        humanReviewed: true,
      },
    });

    await recordAudit({
      caseId: id,
      actor,
      action: AUDIT_ACTIONS.AI_SUMMARY_ACCEPTED,
      entityType: 'AISummary',
      entityId: summary.id,
      summary: `${user.fullName} accepted the AI summary for case ${caseRecord.caseCode} as accurate to the record`,
      previousValue: { status: summary.status, humanReviewed: summary.humanReviewed },
      newValue: { status: 'ACCEPTED', humanReviewed: true },
      metadata: { summaryText: updated.summaryText },
      ipAddress,
      userAgent,
    });

    return ok({ summary: updated, edited: false });
  },
);

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
