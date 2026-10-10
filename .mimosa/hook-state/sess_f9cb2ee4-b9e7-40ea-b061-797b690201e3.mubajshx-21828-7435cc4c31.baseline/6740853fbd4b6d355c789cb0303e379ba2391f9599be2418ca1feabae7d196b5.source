import 'server-only';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { AuthorizationError, requireUser, type AuthUser } from '@/lib/auth';
import { auditUnauthorizedAccess, recordAudit, type AuditActor } from '@/lib/audit';
import { AUDIT_ACTIONS } from '@/lib/constants';
import { canAny } from '@/lib/permissions';
import {
  forbidden,
  getClientIp,
  getUserAgent,
  invalidTransition,
  notFound,
  ok,
  parseBody,
  withApi,
} from '@/lib/api';

/**
 * POST /api/referrals/[id]/acknowledge
 *
 * The receiving clinician confirms the referral has arrived and has been taken
 * on. The referring doctor is notified, which closes the loop — a referral that
 * disappears into an inbox is a safety problem.
 *
 * Who may acknowledge: a clinician at the receiving facility (the facility the
 * case was referred TO), or an oversight role that can already read every case.
 * A facility without a receiving facility recorded (referral outside the
 * network) can only be acknowledged by an oversight role.
 */

const bodySchema = z.object({
  note: z.string().trim().max(1000).optional(),
});

function auditActor(user: AuthUser): AuditActor {
  return { id: user.id, name: user.fullName, role: user.roleKey };
}

export const POST = withApi(
  async (request: Request, { params }: { params: Promise<{ id: string }> }) => {
    const user = await requireUser();
    const { id } = await params;
    const body = await parseBody(request, bodySchema);

    if (!canAny(user.capabilities, ['case:doctor-review', 'case:oversight', 'case:read:all'])) {
      throw new AuthorizationError('Your role does not permit this action.', 'case:doctor-review');
    }

    const referral = await prisma.referral.findUnique({
      where: { id },
      include: {
        case: {
          select: {
            id: true,
            caseCode: true,
            facilityId: true,
            patient: { select: { userId: true, fullName: true } },
          },
        },
        toFacility: { select: { id: true, name: true } },
        createdBy: { select: { id: true, fullName: true, roleKey: true } },
      },
    });
    if (!referral) throw notFound('That referral could not be found.');

    const isReceivingFacility = Boolean(referral.toFacilityId) && referral.toFacilityId === user.facilityId;
    /**
     * An acknowledgement is a statement by the RECEIVING side that the patient
     * has arrived and been taken on. So it is limited to:
     *   - a clinician at the facility the case was referred TO, and
     *   - an oversight role (`case:read:all`), which is also the only way to
     *     record an acknowledgement for a referral sent outside the network
     *     (no `toFacilityId` exists to match against).
     * The referring facility's own staff deliberately cannot acknowledge their
     * own referral — that would put a receipt in the record that never happened.
     */
    const canAcknowledge = isReceivingFacility || user.capabilities.includes('case:read:all');

    if (!canAcknowledge) {
      await auditUnauthorizedAccess(
        auditActor(user),
        `referral:${referral.referralCode}`,
        'Attempted to acknowledge a referral the caller’s facility did not receive',
      );
      throw forbidden(
        'Only the receiving facility or an oversight role can acknowledge this referral.',
      );
    }

    if (referral.status === 'ACKNOWLEDGED') {
      return ok({ referral, alreadyAcknowledged: true });
    }
    if (referral.status !== 'SENT') {
      throw invalidTransition(
        'Only a referral that has been sent can be acknowledged.',
      );
    }

    const now = new Date();
    const updated = await prisma.referral.update({
      where: { id: referral.id },
      data: {
        status: 'ACKNOWLEDGED',
        acknowledgedAt: now,
        acknowledgementNote: body.note ?? null,
      },
      include: {
        case: { select: { id: true, caseCode: true } },
        toFacility: { select: { id: true, name: true } },
      },
    });

    // Close the loop with the clinician who referred the patient.
    if (referral.createdBy.id !== user.id) {
      await prisma.notification.create({
        data: {
          userId: referral.createdBy.id,
          caseId: referral.caseId,
          title: `Referral ${referral.referralCode} acknowledged`,
          message: `${user.fullName}${user.facilityName ? ` (${user.facilityName})` : ''} acknowledged receipt of ${referral.case.patient.fullName}.`,
          type: 'INFO',
          severity: 'NORMAL',
          link: `/referrals/${referral.id}`,
        },
      });
    }

    await recordAudit({
      caseId: referral.caseId,
      actor: auditActor(user),
      action: AUDIT_ACTIONS.REFERRAL_ACKNOWLEDGED,
      entityType: 'Referral',
      entityId: referral.id,
      summary: `${user.fullName} acknowledged referral ${referral.referralCode}`,
      previousValue: {
        status: referral.status,
        acknowledgedAt: referral.acknowledgedAt,
        acknowledgementNote: referral.acknowledgementNote,
      },
      newValue: {
        status: updated.status,
        acknowledgedAt: now.toISOString(),
        acknowledgementNote: updated.acknowledgementNote,
      },
      metadata: {
        receivingFacility: referral.toFacility?.name ?? referral.toFacilityName ?? null,
        acknowledgedByFacility: user.facilityName,
        notifiedReferringDoctor: referral.createdBy.id !== user.id,
      },
      ipAddress: getClientIp(request),
      userAgent: getUserAgent(request),
    });

    return ok({ referral: updated });
  },
);

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
