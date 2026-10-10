import 'server-only';
import { prisma } from '@/lib/prisma';
import { canAccessCase, requireCapability, type AuthUser } from '@/lib/auth';
import { auditUnauthorizedAccess, recordAudit, type AuditActor } from '@/lib/audit';
import { AUDIT_ACTIONS } from '@/lib/constants';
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
 * POST /api/referrals/[id]/approve
 *
 * A qualified professional takes responsibility for the referral text.
 *
 * HARD PRECONDITION: there must be human-approved text. If `finalText` is
 * missing or blank the request is refused with 422 — an AI draft alone can
 * never be approved, because the platform must not send machine-written
 * clinical content that no professional has adopted as their own.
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
            patient: { select: { userId: true, fullName: true } },
          },
        },
        toFacility: { select: { name: true } },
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
        'Attempted to approve a referral outside the caller’s scope',
      );
      throw forbidden('This referral belongs to another facility.');
    }

    // Idempotent: approving twice changes nothing and is not an error.
    if (referral.status === 'APPROVED') {
      return ok({ referral, alreadyApproved: true });
    }
    if (referral.status === 'SENT' || referral.status === 'ACKNOWLEDGED') {
      throw invalidTransition('This referral has already been sent.');
    }
    if (referral.status === 'CANCELLED') {
      throw invalidTransition('This referral was cancelled and cannot be approved.');
    }

    if (!referral.finalText || referral.finalText.trim().length === 0) {
      throw new ApiError(
        422,
        ERROR_CODES.VALIDATION_FAILED,
        'The referral must have human-approved text before approval. Edit the referral to add or confirm the text, then approve it.',
        { fieldErrors: { finalText: ['Add the text that will be sent before approving.'] } },
      );
    }

    const now = new Date();
    const updated = await prisma.referral.update({
      where: { id: referral.id },
      data: {
        status: 'APPROVED',
        approvedById: user.id,
        approvedAt: now,
        // Approval is the human sign-off on the text that will be sent.
        humanReviewed: true,
      },
      include: {
        case: { select: { id: true, caseCode: true } },
        approvedBy: { select: { id: true, fullName: true, roleKey: true } },
      },
    });

    await prisma.case.update({
      where: { id: referral.caseId },
      data: { lastActivityAt: now },
    });

    await recordAudit({
      caseId: referral.caseId,
      actor: auditActor(user),
      action: AUDIT_ACTIONS.REFERRAL_APPROVED,
      entityType: 'Referral',
      entityId: referral.id,
      summary: `${user.fullName} approved referral ${referral.referralCode} for ${referral.case.patient.fullName}`,
      previousValue: {
        status: referral.status,
        humanReviewed: referral.humanReviewed,
        approvedById: referral.approvedById,
        approvedAt: referral.approvedAt,
      },
      newValue: {
        status: updated.status,
        humanReviewed: updated.humanReviewed,
        approvedById: user.id,
        approvedAt: now.toISOString(),
      },
      metadata: {
        destination: referral.toFacility?.name ?? referral.toFacilityName ?? null,
        aiAssistedDraft: referral.aiAssisted,
        // The AI draft is still stored untouched beside the approved text.
        draftPreserved: Boolean(referral.draftText),
      },
      ipAddress: getClientIp(request),
      userAgent: getUserAgent(request),
    });

    return ok({ referral: updated });
  },
);

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
