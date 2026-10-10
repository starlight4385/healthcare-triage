import 'server-only';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { canAccessCase, requireCapability, type AuthUser } from '@/lib/auth';
import { auditUnauthorizedAccess, recordAudit, type AuditActor } from '@/lib/audit';
import { AUDIT_ACTIONS, CASE_STATUS } from '@/lib/constants';
import { applyTransition } from '@/lib/caseFlow';
import { completeFollowUpSchema } from '@/lib/validation';
import {
  conflict,
  forbidden,
  getClientIp,
  getUserAgent,
  notFound,
  ok,
  parseBody,
  withApi,
} from '@/lib/api';

/**
 * PATCH /api/followups/[id]
 *
 * Records the outcome of a scheduled follow-up: COMPLETED, MISSED or CANCELLED.
 *
 * Closing the case is offered, not forced. A completed follow-up does not by
 * itself mean the episode is over — a clinician decides that. When the caller
 * asks for closure (`closeCases: true`) AND the parent case is in FOLLOW_UP,
 * the case is closed through `applyTransition('CLOSE_CASE')`, which requires
 * the `case:close` capability. If the caller does not hold it, the follow-up is
 * still completed and the response says plainly that the case stayed open.
 */

const bodySchema = completeFollowUpSchema.extend({
  /** Optional, explicit request to also close the parent case. */
  closeCases: z.boolean().optional(),
});

function auditActor(user: AuthUser): AuditActor {
  return { id: user.id, name: user.fullName, role: user.roleKey };
}

export const PATCH = withApi(
  async (request: Request, { params }: { params: Promise<{ id: string }> }) => {
    const user = await requireCapability('case:follow-up');
    const { id } = await params;
    const body = await parseBody(request, bodySchema);

    const followUp = await prisma.followUp.findUnique({
      where: { id },
      include: {
        case: {
          select: {
            id: true,
            caseCode: true,
            facilityId: true,
            status: true,
            workflowState: true,
            patient: { select: { userId: true, fullName: true } },
          },
        },
      },
    });
    if (!followUp) throw notFound('That follow-up could not be found.');

    if (
      !canAccessCase(user, {
        facilityId: followUp.case.facilityId,
        patientUserId: followUp.case.patient?.userId ?? null,
      })
    ) {
      await auditUnauthorizedAccess(
        auditActor(user),
        `followUp:${followUp.id}`,
        'Attempted to update a follow-up outside the caller’s scope',
      );
      throw forbidden(
        'This follow-up belongs to another facility. You can only update follow-ups you can access.',
      );
    }

    const terminal = ['COMPLETED', 'MISSED', 'CANCELLED'];
    if (terminal.includes(followUp.status)) {
      if (followUp.status === body.status) {
        return ok({ followUp, alreadyFinal: true, caseClosed: false });
      }
      throw conflict(
        `This follow-up is already recorded as ${followUp.status.toLowerCase()} and cannot be changed.`,
      );
    }

    const now = new Date();
    const updated = await prisma.followUp.update({
      where: { id: followUp.id },
      data: {
        status: body.status,
        completionNote: body.completionNote ?? null,
        // Only a real completion records who completed it and when. A missed or
        // cancelled task records the outcome and the note, not a completion.
        completedById: body.status === 'COMPLETED' ? user.id : null,
        completedAt: body.status === 'COMPLETED' ? now : null,
      },
      include: {
        case: { select: { id: true, caseCode: true } },
        assignedTo: { select: { id: true, fullName: true } },
        completedBy: { select: { id: true, fullName: true } },
      },
    });

    await recordAudit({
      caseId: followUp.caseId,
      actor: auditActor(user),
      action: AUDIT_ACTIONS.FOLLOWUP_COMPLETED,
      entityType: 'FollowUp',
      entityId: followUp.id,
      summary: `${user.fullName} marked a follow-up as ${body.status.toLowerCase()} for ${followUp.case.caseCode}`,
      previousValue: {
        status: followUp.status,
        completionNote: followUp.completionNote,
        completedById: followUp.completedById,
        completedAt: followUp.completedAt,
      },
      newValue: {
        status: updated.status,
        completionNote: updated.completionNote,
        completedById: updated.completedById,
        completedAt: updated.completedAt ? now.toISOString() : null,
      },
      metadata: { caseId: followUp.caseId, outcome: body.status },
      ipAddress: getClientIp(request),
      userAgent: getUserAgent(request),
    });

    // ------------------------------------------------------- optional closure --
    let caseClosed = false;
    let closure: { requested: boolean; closed: boolean; reason: string | null } = {
      requested: Boolean(body.closeCases),
      closed: false,
      reason: null,
    };

    const wantsClosure = body.closeCases === true && body.status === 'COMPLETED';
    if (wantsClosure) {
      if (followUp.case.status !== CASE_STATUS.FOLLOW_UP) {
        closure.reason = `Only a case in follow-up can be closed here (this case is ${followUp.case.status
          .replace(/_/g, ' ')
          .toLowerCase()}).`;
      } else if (!user.capabilities.includes('case:close')) {
        closure.reason =
          'Your role does not permit closing a case, so the case remains in follow-up for a colleague to close.';
      } else {
        await applyTransition({
          caseId: followUp.caseId,
          transitionId: 'CLOSE_CASE',
          actor: user,
          reason:
            body.completionNote?.trim() ||
            `Follow-up completed by ${user.fullName}; the case is closed.`,
          decisionNote: body.completionNote ?? null,
          ipAddress: getClientIp(request),
          userAgent: getUserAgent(request),
        });
        caseClosed = true;
        closure = { requested: true, closed: true, reason: null };
      }
    }

    return ok({
      followUp: updated,
      caseClosed,
      closure,
      // Closing the case is a separate audited action (applyTransition writes
      // CASE_CLOSED); this response never implies a closure that did not happen.
      note: caseClosed
        ? 'Follow-up recorded and the case was closed.'
        : 'Follow-up recorded. The case remains open.',
    });
  },
);

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
