import 'server-only';
import { prisma } from '@/lib/prisma';
import { canAccessCase, requireCapability, requireUser, type AuthUser } from '@/lib/auth';
import { auditUnauthorizedAccess, recordAudit, type AuditActor } from '@/lib/audit';
import { AUDIT_ACTIONS } from '@/lib/constants';
import { updateReferralSchema } from '@/lib/validation';
import {
  ApiError,
  ERROR_CODES,
  forbidden,
  getClientIp,
  getUserAgent,
  notFound,
  ok,
  parseBody,
  withApi,
} from '@/lib/api';

/**
 * GET   /api/referrals/[id]   — one referral with its case and facilities.
 * PATCH /api/referrals/[id]   — a human edits the draft.
 *
 * WHY `draftText` IS NOT TOUCHED HERE
 * The AI draft and the human-approved version are two separate facts, and both
 * must stay readable: one shows what the assistant proposed, the other shows
 * what a professional took responsibility for. So an edit is written to
 * `finalText` and `humanReviewed` flips to true — the draft is never
 * overwritten. Approval (`/approve`) refuses to run until `finalText` exists.
 *
 * Status transitions with their own workflow meaning (APPROVED, SENT,
 * ACKNOWLEDGED) are NOT settable here: each has a dedicated endpoint with its
 * own preconditions, so an approval can never be short-circuited by a PATCH.
 */

const CLINICAL_STATUSES = ['DRAFT', 'AI_DRAFTED', 'PENDING_REVIEW', 'CANCELLED'] as const;

function auditActor(user: AuthUser): AuditActor {
  return { id: user.id, name: user.fullName, role: user.roleKey };
}

async function loadReferral(id: string) {
  const referral = await prisma.referral.findUnique({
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
      fromFacility: { select: { id: true, name: true, type: true } },
      toFacility: { select: { id: true, name: true, type: true, district: true } },
      createdBy: { select: { id: true, fullName: true, roleKey: true } },
      approvedBy: { select: { id: true, fullName: true } },
    },
  });
  if (!referral) throw notFound('That referral could not be found.');
  return referral;
}

type ReferralRecord = Awaited<ReturnType<typeof loadReferral>>;

/**
 * Read access follows the case, plus the receiving facility: doctors at the
 * facility a patient was referred TO must be able to read the referral that is
 * about to arrive.
 */
function canReadReferral(user: AuthUser, referral: ReferralRecord): boolean {
  if (
    canAccessCase(user, {
      facilityId: referral.case.facilityId,
      patientUserId: referral.case.patient?.userId ?? null,
    })
  ) {
    return true;
  }
  return Boolean(referral.toFacilityId) && referral.toFacilityId === user.facilityId;
}

export const GET = withApi(
  async (_request: Request, { params }: { params: Promise<{ id: string }> }) => {
    const user = await requireUser();
    const { id } = await params;

    const referral = await loadReferral(id);

    if (!canReadReferral(user, referral)) {
      await auditUnauthorizedAccess(
        auditActor(user),
        `referral:${referral.referralCode}`,
        'Attempted to read a referral outside the caller’s scope',
      );
      throw forbidden('This referral belongs to another facility.');
    }

    return ok({
      referral,
      // Explicit provenance so the UI never has to guess which text is which.
      provenance: {
        draftTextIsAiAssisted: referral.aiAssisted && Boolean(referral.draftText),
        finalTextIsHumanApproved: referral.humanReviewed && Boolean(referral.finalText),
      },
    });
  },
);

export const PATCH = withApi(
  async (request: Request, { params }: { params: Promise<{ id: string }> }) => {
    const user = await requireCapability('case:refer');
    const { id } = await params;
    const body = await parseBody(request, updateReferralSchema);

    const referral = await loadReferral(id);

    // Editing a referral is a referring-side action: it follows case access,
    // not the read-through-to-receiving-facility allowance used by GET.
    if (
      !canAccessCase(user, {
        facilityId: referral.case.facilityId,
        patientUserId: referral.case.patient?.userId ?? null,
      })
    ) {
      await auditUnauthorizedAccess(
        auditActor(user),
        `referral:${referral.referralCode}`,
        'Attempted to edit a referral outside the caller’s scope',
      );
      throw forbidden(
        'This referral belongs to another facility. You can only edit referrals you prepared.',
      );
    }

    if (
      body.status !== undefined &&
      !(CLINICAL_STATUSES as readonly string[]).includes(body.status)
    ) {
      throw new ApiError(
        422,
        ERROR_CODES.VALIDATION_FAILED,
        'That status is set by its own action: approve, send or acknowledge the referral instead.',
        { fieldErrors: { status: [`Cannot set status to ${body.status} from here.`] } },
      );
    }

    const previous = {
      finalText: referral.finalText,
      reason: referral.reason,
      urgency: referral.urgency,
      status: referral.status,
      humanReviewed: referral.humanReviewed,
    };

    const data: Record<string, unknown> = {};
    const changedFields: string[] = [];

    if (body.reason !== undefined && body.reason !== referral.reason) {
      data.reason = body.reason;
      changedFields.push('reason');
    }
    if (body.urgency !== undefined && body.urgency !== referral.urgency) {
      data.urgency = body.urgency;
      changedFields.push('urgency');
    }
    if (body.status !== undefined && body.status !== referral.status) {
      data.status = body.status;
      changedFields.push('status');
    }

    const textChanged = body.finalText !== undefined && body.finalText !== referral.finalText;
    if (textChanged) {
      // The human's version lives in its own column; draftText is untouched.
      data.finalText = body.finalText;
      data.humanReviewed = true;
      changedFields.push('finalText');
    }

    if (changedFields.length === 0) {
      throw new ApiError(
        422,
        ERROR_CODES.VALIDATION_FAILED,
        'Nothing changed. Edit the referral text, reason, urgency or status.',
      );
    }

    const updated = await prisma.referral.update({
      where: { id: referral.id },
      data,
      include: {
        case: { select: { id: true, caseCode: true } },
        toFacility: { select: { id: true, name: true } },
      },
    });

    await recordAudit({
      caseId: referral.caseId,
      actor: auditActor(user),
      action: textChanged ? AUDIT_ACTIONS.INFORMATION_CORRECTED : AUDIT_ACTIONS.STATUS_CHANGED,
      entityType: 'Referral',
      entityId: referral.id,
      summary: textChanged
        ? `${user.fullName} edited the referral text of ${referral.referralCode} (AI draft preserved separately)`
        : `${user.fullName} updated ${referral.referralCode} (${changedFields.join(', ')})`,
      previousValue: previous,
      newValue: {
        finalText: updated.finalText,
        reason: updated.reason,
        urgency: updated.urgency,
        status: updated.status,
        humanReviewed: updated.humanReviewed,
      },
      metadata: {
        changedFields,
        draftTextUntouched: true,
      },
      ipAddress: getClientIp(request),
      userAgent: getUserAgent(request),
    });

    return ok({ referral: updated, changedFields, draftTextUntouched: true });
  },
);

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
