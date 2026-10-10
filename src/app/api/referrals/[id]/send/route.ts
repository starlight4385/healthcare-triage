import 'server-only';
import { prisma } from '@/lib/prisma';
import { canAccessCase, requireCapability, type AuthUser } from '@/lib/auth';
import { auditUnauthorizedAccess, recordAudit, type AuditActor } from '@/lib/audit';
import { AUDIT_ACTIONS, CASE_STATUS, FINAL_ACTIONS, ROLES, workflowState } from '@/lib/constants';
import { applyTransition } from '@/lib/caseFlow';
import type { TransitionResult } from '@/lib/caseFlow';
import { getTransition, isWorkflowState } from '@/lib/workflow';
import {
  ApiError,
  ERROR_CODES,
  forbidden,
  getClientIp,
  getUserAgent,
  invalidTransition,
  notFound,
  ok,
  withApi,
} from '@/lib/api';

/**
 * POST /api/referrals/[id]/send
 *
 * Sends an APPROVED referral: the document is dispatched and the case moves to
 * the REFERRED final state.
 *
 * Precondition: the referral must be approved (which itself required
 * human-approved text). A draft can never be sent.
 *
 * Case movement goes through `applyTransition` (PREPARE_REFERRAL) whenever the
 * case is still at a review stage, so the state machine, the review row, the
 * assignment and the audit entry are produced by the one code path allowed to
 * change workflow state. If the case has already left review, only its
 * operational status is updated — this route never hand-edits `workflowState`.
 *
 * The receiving facility's doctors are notified, so an incoming patient is
 * never waiting on an inbox nobody watches.
 */

function auditActor(user: AuthUser): AuditActor {
  return { id: user.id, name: user.fullName, role: user.roleKey };
}

export const POST = withApi(
  async (request: Request, { params }: { params: Promise<{ id: string }> }) => {
    const user = await requireCapability('case:approve-referral');
    const { id } = await params;

    const referral = await prisma.referral.findUnique({
      where: { id },
      include: {
        case: {
          select: {
            id: true,
            caseCode: true,
            facilityId: true,
            workflowState: true,
            status: true,
            triageCategory: true,
            patient: { select: { userId: true, fullName: true } },
          },
        },
        toFacility: { select: { id: true, name: true } },
        fromFacility: { select: { id: true, name: true } },
      },
    });
    if (!referral) throw notFound('That referral could not be found.');

    if (
      !canAccessCase(user, {
        facilityId: referral.case.facilityId,
        patientUserId: referral.case.patient?.userId ?? null,
      })
    ) {
      await auditUnauthorizedAccess(
        auditActor(user),
        `referral:${referral.referralCode}`,
        'Attempted to send a referral outside the caller’s scope',
      );
      throw forbidden('This referral belongs to another facility.');
    }

    if (referral.status === 'SENT') {
      return ok({ referral, alreadySent: true });
    }
    if (referral.status === 'ACKNOWLEDGED') {
      throw invalidTransition('This referral has already been sent and acknowledged.');
    }
    if (referral.status === 'CANCELLED') {
      throw invalidTransition('This referral was cancelled and cannot be sent.');
    }
    if (referral.status !== 'APPROVED') {
      throw new ApiError(
        422,
        ERROR_CODES.VALIDATION_FAILED,
        'The referral must be approved by a qualified professional before it is sent.',
        { fieldErrors: { status: ['Approve the referral first.'] } },
      );
    }
    if (!referral.finalText || referral.finalText.trim().length === 0) {
      throw new ApiError(
        422,
        ERROR_CODES.VALIDATION_FAILED,
        'The referral has no human-approved text to send.',
      );
    }

    const now = new Date();
    const destination = referral.toFacility?.name ?? referral.toFacilityName ?? 'the receiving facility';

    const sent = await prisma.referral.update({
      where: { id: referral.id },
      data: { status: 'SENT', sentAt: now },
      include: {
        case: { select: { id: true, caseCode: true, status: true, workflowState: true } },
        toFacility: { select: { id: true, name: true } },
      },
    });

    // ------------------------------------------------------- case movement --
    const transitionDef = getTransition('PREPARE_REFERRAL');
    const currentState = referral.case.workflowState;
    const canTransition =
      isWorkflowState(currentState) && (transitionDef?.from.includes(currentState) ?? false);

    let transition: TransitionResult | null = null;
    if (canTransition) {
      transition = await applyTransition({
        caseId: referral.caseId,
        transitionId: 'PREPARE_REFERRAL',
        actor: user,
        reason: `Referral ${referral.referralCode} sent to ${destination}`,
        notes: `Referral ${referral.referralCode} has been approved and sent.`,
        ipAddress: getClientIp(request),
        userAgent: getUserAgent(request),
      });
    } else {
      // The case is already past review (for example it was reopened or is in
      // another final action). Record the referral outcome on the operational
      // status only; `workflowState` stays under applyTransition's control.
      await prisma.case.update({
        where: { id: referral.caseId },
        data: {
          status: CASE_STATUS.REFERRED,
          finalAction: FINAL_ACTIONS.REFERRAL,
          finalActionNote: `Referral ${referral.referralCode} sent to ${destination}`,
          lastActivityAt: now,
        },
      });
    }

    // ----------------------------------------------------- notify receivers --
    let notified = 0;
    if (referral.toFacilityId) {
      const receivers = await prisma.user.findMany({
        where: {
          facilityId: referral.toFacilityId,
          isActive: true,
          roleKey: { in: [ROLES.DOCTOR, ROLES.MEDICAL_OFFICER] },
        },
        select: { id: true },
      });

      if (receivers.length > 0) {
        await prisma.notification.createMany({
          data: receivers.map((receiver) => ({
            userId: receiver.id,
            facilityId: referral.toFacilityId,
            caseId: referral.caseId,
            title: `Incoming referral ${referral.referralCode}`,
            message: `${referral.case.patient.fullName} referred from ${referral.fromFacility.name}. Urgency: ${referral.urgency.toLowerCase()}.`,
            type: 'ACTION_REQUIRED',
            severity:
              referral.urgency === 'EMERGENCY'
                ? 'CRITICAL'
                : referral.urgency === 'URGENT'
                  ? 'HIGH'
                  : 'NORMAL',
            link: `/referrals/${referral.id}`,
          })),
        });
        notified = receivers.length;
      }
    }

    await recordAudit({
      caseId: referral.caseId,
      actor: auditActor(user),
      action: AUDIT_ACTIONS.REFERRAL_SENT,
      entityType: 'Referral',
      entityId: referral.id,
      summary: `Referral ${referral.referralCode} sent to ${destination}`,
      previousValue: { status: referral.status, sentAt: referral.sentAt },
      newValue: {
        status: sent.status,
        sentAt: now.toISOString(),
        caseStatus: CASE_STATUS.REFERRED,
      },
      metadata: {
        toFacilityId: referral.toFacilityId,
        toFacilityName: destination,
        urgency: referral.urgency,
        workflowTransition: transition?.transition.id ?? null,
        notifiedReceivers: notified,
      },
      ipAddress: getClientIp(request),
      userAgent: getUserAgent(request),
    });

    return ok({
      referral: sent,
      case: {
        id: referral.caseId,
        status: transition?.toStatus ?? CASE_STATUS.REFERRED,
        workflowState: transition?.toState ?? workflowState.FINAL_ACTION,
      },
      transitionId: transition?.transition.id ?? null,
      notifiedReceivers: notified,
    });
  },
);

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
