import 'server-only';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { AuthorizationError, canAccessCase, requireUser, type AuthUser } from '@/lib/auth';
import { auditUnauthorizedAccess, recordAudit, type AuditActor } from '@/lib/audit';
import { AUDIT_ACTIONS, DECISIONS } from '@/lib/constants';
import type { Capability } from '@/lib/permissions';
import { reviewSchema } from '@/lib/validation';
import { created, forbidden, getClientIp, getUserAgent, notFound, ok, parseBody, parseQuery, withApi } from '@/lib/api';

/**
 * GET  /api/reviews?caseId=…   — the review history, oldest first.
 * POST /api/reviews            — append a review or note.
 *
 * REVIEWS ARE APPEND-ONLY
 * Nothing in this file updates or deletes a Review row. A reviewer's note is a
 * clinical record: who wrote it, at which stage, and what they decided. The
 * history is read chronologically and corrections are added as addenda
 * (POST /api/reviews/[id] creates a new superseding row), so the original text
 * is always still there to be read.
 *
 * The capability required depends on the STAGE being recorded, not on the
 * caller's job title: a health worker recording a screening needs
 * `case:screening`, a doctor recording a review needs `case:doctor-review`.
 */

const STAGE_CAPABILITY: Record<string, Capability> = {
  HEALTH_WORKER: 'case:screening',
  NURSE: 'case:nurse-review',
  DOCTOR: 'case:doctor-review',
  MEDICAL_OFFICER: 'case:oversight',
};

const querySchema = z.object({
  caseId: z.string().trim().min(1, 'A case is required.'),
});

/** `caseId` travels with the review body; the rest is the shared schema. */
const createReviewSchema = reviewSchema.extend({
  caseId: z.string().trim().min(1, 'A case is required.'),
});

function auditActor(user: AuthUser): AuditActor {
  return { id: user.id, name: user.fullName, role: user.roleKey };
}

/** Resolve the case and prove the caller may work on it. */
async function loadAccessibleCase(caseId: string, user: AuthUser, purpose: string) {
  const caseRecord = await prisma.case.findUnique({
    where: { id: caseId },
    select: {
      id: true,
      caseCode: true,
      facilityId: true,
      workflowState: true,
      triageCategory: true,
      patient: { select: { userId: true } },
    },
  });
  if (!caseRecord) throw notFound('That case could not be found.');

  if (
    !canAccessCase(user, {
      facilityId: caseRecord.facilityId,
      patientUserId: caseRecord.patient?.userId ?? null,
    })
  ) {
    await auditUnauthorizedAccess(
      auditActor(user),
      `case:${caseRecord.caseCode}`,
      purpose,
    );
    throw forbidden(
      'This case belongs to another facility. You can only record reviews for cases you can access.',
    );
  }
  return caseRecord;
}

export const GET = withApi(async (request: Request) => {
  const user = await requireUser();
  const { caseId } = parseQuery(request, querySchema);

  await loadAccessibleCase(caseId, user, 'Attempted to read the review history of a case outside scope');

  const reviews = await prisma.review.findMany({
    where: { caseId },
    // Chronological: a review history reads from the first note to the latest.
    orderBy: { createdAt: 'asc' },
    include: {
      reviewer: { select: { id: true, fullName: true, roleKey: true, designation: true } },
    },
  });

  return ok({ reviews, count: reviews.length });
});

export const POST = withApi(async (request: Request) => {
  const user = await requireUser();
  const body = await parseBody(request, createReviewSchema);

  const requiredCapability = STAGE_CAPABILITY[body.stage];
  if (!requiredCapability || !user.capabilities.includes(requiredCapability)) {
    throw new AuthorizationError(
      'Your role does not permit this action.',
      requiredCapability ?? 'case:read:facility',
    );
  }

  const caseRecord = await loadAccessibleCase(
    body.caseId,
    user,
    'Attempted to record a review on a case outside scope',
  );

  const review = await prisma.review.create({
    data: {
      caseId: caseRecord.id,
      reviewerId: user.id,
      reviewerRole: user.roleKey,
      stage: body.stage,
      notes: body.notes ?? null,
      findings: body.findings ?? null,
      decision: body.decision,
      decisionNote: body.decisionNote ?? null,
      triageCategoryBefore: caseRecord.triageCategory,
      triageCategoryAfter: caseRecord.triageCategory,
      timeSpentSeconds: body.timeSpentSeconds ?? null,
      isAddendum: false,
    },
    include: {
      reviewer: { select: { id: true, fullName: true, roleKey: true, designation: true } },
    },
  });

  await prisma.case.update({
    where: { id: caseRecord.id },
    data: { lastActivityAt: new Date() },
  });

  // A note and a completed review are different events in the case history.
  const isNote = body.decision === DECISIONS.ACKNOWLEDGE;
  await recordAudit({
    caseId: caseRecord.id,
    actor: auditActor(user),
    action: isNote ? AUDIT_ACTIONS.NOTE_CREATED : AUDIT_ACTIONS.REVIEW_COMPLETED,
    entityType: 'Review',
    entityId: review.id,
    summary: isNote
      ? `${user.fullName} added a ${body.stage.replace(/_/g, ' ').toLowerCase()} note`
      : `${user.fullName} recorded a ${body.stage.replace(/_/g, ' ').toLowerCase()} review (${body.decision.replace(
          /_/g,
          ' ',
        )})`,
    newValue: {
      id: review.id,
      stage: review.stage,
      decision: review.decision,
      notes: review.notes,
      findings: review.findings,
      decisionNote: review.decisionNote,
    },
    metadata: {
      reviewerRole: user.roleKey,
      timeSpentSeconds: review.timeSpentSeconds,
      appendOnly: true,
    },
    ipAddress: getClientIp(request),
    userAgent: getUserAgent(request),
  });

  return created({ review });
});

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
