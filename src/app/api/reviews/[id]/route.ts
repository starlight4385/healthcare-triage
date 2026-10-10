import 'server-only';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { AuthorizationError, canAccessCase, requireUser, type AuthUser } from '@/lib/auth';
import { auditUnauthorizedAccess, recordAudit, type AuditActor } from '@/lib/audit';
import { AUDIT_ACTIONS } from '@/lib/constants';
import type { Capability } from '@/lib/permissions';
import { created, forbidden, getClientIp, getUserAgent, notFound, parseBody, withApi } from '@/lib/api';

/**
 * PATCH /api/reviews/[id]
 *
 * WHY THIS ROUTE NEVER UPDATES THE REVIEW IN PLACE
 * ------------------------------------------------
 * A Review row is part of the clinical record: it says who reviewed the case,
 * at which stage, with what findings, and what decision they reached. An
 * in-place edit would destroy the evidence of what the professional actually
 * wrote at that moment — the single most valuable property of a clinical note
 * ("what did the record say at the time?").
 *
 * So a correction or a later observation is recorded as an ADDENDUM: a new row
 * flagged `isAddendum` that points at the row it supersedes. The original stays
 * byte-for-byte untouched and remains readable in the chronological history,
 * while the addendum carries its own author, its own timestamp and its own
 * audit entry. This mirrors how paper records and medico-legal systems handle
 * late entries — nothing is erased, everything is attributable.
 *
 * The addendum copies `stage`, `reviewerRole` and `decision` from the original
 * so the record keeps its place in the workflow, and points `supersedesId` at
 * the row it follows.
 */

const addendumSchema = z
  .object({
    notes: z.string().trim().max(8000).optional(),
    findings: z.string().trim().max(4000).optional(),
    decisionNote: z.string().trim().max(1000).optional(),
  })
  .refine((value) => Object.values(value).some((v) => (v ?? '').length > 0), {
    message: 'Provide a note, findings or decision note for the addendum.',
  });

const STAGE_CAPABILITY: Record<string, Capability> = {
  HEALTH_WORKER: 'case:screening',
  NURSE: 'case:nurse-review',
  DOCTOR: 'case:doctor-review',
  MEDICAL_OFFICER: 'case:oversight',
};

function auditActor(user: AuthUser): AuditActor {
  return { id: user.id, name: user.fullName, role: user.roleKey };
}

export const PATCH = withApi(
  async (request: Request, { params }: { params: Promise<{ id: string }> }) => {
    const user = await requireUser();
    const { id } = await params;
    const body = await parseBody(request, addendumSchema);

    const original = await prisma.review.findUnique({
      where: { id },
      include: {
        case: {
          select: {
            id: true,
            caseCode: true,
            facilityId: true,
            patient: { select: { userId: true } },
          },
        },
        reviewer: { select: { id: true, fullName: true, roleKey: true } },
      },
    });
    if (!original) throw notFound('That review could not be found.');

    // The addendum stays at the same stage, so it needs the same capability the
    // original stage requires.
    const requiredCapability = STAGE_CAPABILITY[original.stage] ?? 'case:read:facility';
    if (!user.capabilities.includes(requiredCapability)) {
      throw new AuthorizationError('Your role does not permit this action.', requiredCapability);
    }

    if (
      !canAccessCase(user, {
        facilityId: original.case.facilityId,
        patientUserId: original.case.patient?.userId ?? null,
      })
    ) {
      await auditUnauthorizedAccess(
        auditActor(user),
        `review:${original.id}`,
        'Attempted to append an addendum to a review outside the caller’s scope',
      );
      throw forbidden(
        'This review belongs to another facility. You can only add notes to cases you can access.',
      );
    }

    const addendum = await prisma.review.create({
      data: {
        caseId: original.caseId,
        // Attribution stays honest: the new row names the person who wrote the
        // addendum, while `stage`/`reviewerRole`/`decision` are inherited so the
        // record keeps its workflow context.
        reviewerId: user.id,
        reviewerRole: original.reviewerRole,
        stage: original.stage,
        decision: original.decision,
        notes: body.notes ?? null,
        findings: body.findings ?? null,
        decisionNote: body.decisionNote ?? null,
        triageCategoryBefore: original.triageCategoryBefore,
        triageCategoryAfter: original.triageCategoryAfter,
        timeSpentSeconds: null,
        isAddendum: true,
        supersedesId: original.id,
      },
      include: {
        reviewer: { select: { id: true, fullName: true, roleKey: true, designation: true } },
      },
    });

    await prisma.case.update({
      where: { id: original.caseId },
      data: { lastActivityAt: new Date() },
    });

    await recordAudit({
      caseId: original.caseId,
      actor: auditActor(user),
      action: AUDIT_ACTIONS.NOTE_CREATED,
      entityType: 'Review',
      entityId: addendum.id,
      summary: `${user.fullName} added an addendum to a ${original.stage
        .replace(/_/g, ' ')
        .toLowerCase()} review`,
      previousValue: {
        id: original.id,
        reviewer: original.reviewer.fullName,
        stage: original.stage,
        decision: original.decision,
        notes: original.notes,
        findings: original.findings,
        decisionNote: original.decisionNote,
        isAddendum: original.isAddendum,
      },
      newValue: {
        id: addendum.id,
        supersedesId: original.id,
        reviewer: user.fullName,
        notes: addendum.notes,
        findings: addendum.findings,
        decisionNote: addendum.decisionNote,
        isAddendum: true,
      },
      metadata: { appendOnly: true, originalUntouched: true },
      ipAddress: getClientIp(request),
      userAgent: getUserAgent(request),
    });

    return created({
      review: addendum,
      supersedesId: original.id,
      note: 'Reviews are append-only. The addendum supersedes the original without modifying it.',
    });
  },
);

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
