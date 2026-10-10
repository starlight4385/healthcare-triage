import 'server-only';
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import {
  AuthorizationError,
  canAccessCase,
  requireCapability,
  requireUser,
  type AuthUser,
} from '@/lib/auth';
import { canAny } from '@/lib/permissions';
import { auditAiUnavailable, auditUnauthorizedAccess, recordAudit, type AuditActor } from '@/lib/audit';
import { AUDIT_ACTIONS, AI_UNAVAILABLE_MESSAGE } from '@/lib/constants';
import { stringifyJson } from '@/lib/json';
import { createReferralSchema } from '@/lib/validation';
import { listReferrals } from '@/server/queries';
import {
  ApiError,
  ERROR_CODES,
  created,
  forbidden,
  getClientIp,
  getUserAgent,
  notFound,
  ok,
  parseBody,
  withApi,
} from '@/lib/api';
import {
  generateReferralDraft,
  isMistralConfigured,
  MistralUnavailableError,
  type CaseInput,
  type ReferralDraft,
} from '@/services/mistralService';

/**
 * GET  /api/referrals   — referrals visible to the caller (facility scoped).
 * POST /api/referrals   — create a referral, optionally with an AI-assisted draft.
 *
 * THE AI DRAFT IS A DRAFT
 * `draftText` is written once, by the model, and is never modified afterwards.
 * A human edits and approves a SEPARATE column (`finalText`, see
 * PATCH /api/referrals/[id]) so the case history always shows both what the AI
 * proposed and what the professional actually sent. Approval is refused until
 * human-approved text exists (`POST /api/referrals/[id]/approve`).
 *
 * CREATING A REFERRAL IS A HUMAN ACTION
 * If Mistral is unavailable the referral is still created — the professional
 * decided to refer — with no draft text, and the response carries the exact
 * required message. Nothing is invented to fill the gap.
 */

function auditActor(user: AuthUser): AuditActor {
  return { id: user.id, name: user.fullName, role: user.roleKey };
}

/** Human-readable rendering of the structured draft, stored as `draftText`. */
function renderDraftText(draft: ReferralDraft): string {
  const sections: [string, string][] = [
    ['Reason for referral', draft.reasonForReferral],
    ['Clinical summary', draft.clinicalSummary],
    ['Reported symptoms', draft.reportedSymptoms],
    ['Timeline', draft.timelineSummary],
    ['Relevant report findings', draft.relevantReportFindings],
    ['Urgency', draft.urgencyStatement],
    ['Information gaps', draft.informationGaps],
    ['Draft note', draft.draftNote],
  ];

  const body = sections
    .filter(([, value]) => value && value.trim().length > 0)
    .map(([label, value]) => `${label}\n${value.trim()}`)
    .join('\n\n');

  return [
    'AI-GENERATED DRAFT — REQUIRES REVIEW AND APPROVAL BY A QUALIFIED PROFESSIONAL BEFORE IT IS SENT.',
    'This text was drafted by an AI assistant from the recorded information. It contains no diagnosis and no treatment recommendation.',
    '',
    body || '(The assistant returned no draft content.)',
  ].join('\n');
}

/** Referral codes are `REF-<year>-<4-digit sequence>`, allocated per year. */
async function nextReferralCode(): Promise<string> {
  const year = new Date().getFullYear();
  const prefix = `REF-${year}-`;
  const last = await prisma.referral.findFirst({
    where: { referralCode: { startsWith: prefix } },
    orderBy: { referralCode: 'desc' },
    select: { referralCode: true },
  });
  const parsed = last ? Number.parseInt(last.referralCode.slice(prefix.length), 10) : 0;
  const next = Number.isFinite(parsed) && parsed > 0 ? parsed + 1 : 1;
  return `${prefix}${String(next).padStart(4, '0')}`;
}

export const GET = withApi(async (request: Request) => {
  const user = await requireUser();

  // Reading the referral worklist needs case-read access, not the capability to
  // prepare one: oversight and admin roles hold `case:read:all` and must be able
  // to see what has been referred even though they never create a referral.
  if (!canAny(user.capabilities, ['case:read:facility', 'case:read:all'])) {
    throw new AuthorizationError('Your role does not permit this action.', 'case:read:facility');
  }

  // `?status=DRAFT,SENT` or repeated `?status=DRAFT&status=SENT`.
  const statuses = new URL(request.url).searchParams
    .getAll('status')
    .flatMap((value) => value.split(','))
    .map((value) => value.trim())
    .filter(Boolean);

  const referrals = await listReferrals(user, statuses.length ? statuses : undefined);
  return ok({ referrals, count: referrals.length });
});

export const POST = withApi(async (request: Request) => {
  const user = await requireCapability('case:refer');
  const body = await parseBody(request, createReferralSchema);

  const caseRecord = await prisma.case.findUnique({
    where: { id: body.caseId },
    include: {
      patient: true,
      facility: { select: { id: true, name: true, type: true } },
      symptoms: { where: { isActive: true }, orderBy: { createdAt: 'asc' } },
      timeline: { orderBy: [{ orderIndex: 'asc' }, { createdAt: 'asc' }] },
      reports: { include: { ocrResult: true }, orderBy: { createdAt: 'asc' } },
      reviews: { orderBy: { createdAt: 'asc' } },
      urgencyFlags: { orderBy: [{ severity: 'asc' }, { createdAt: 'asc' }] },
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
      auditActor(user),
      `case:${caseRecord.caseCode}`,
      'Attempted to prepare a referral for a case outside the caller’s scope',
    );
    throw forbidden(
      'This case belongs to another facility. You can only refer cases you can access.',
    );
  }

  // ---------------------------------------------------------------- receiving facility --
  let toFacility: { id: string; name: string } | null = null;
  if (body.toFacilityId) {
    const facility = await prisma.facility.findUnique({
      where: { id: body.toFacilityId },
      select: { id: true, name: true, isActive: true },
    });
    if (!facility) {
      throw new ApiError(422, ERROR_CODES.VALIDATION_FAILED, 'Select a valid receiving facility.', {
        fieldErrors: { toFacilityId: ['That facility does not exist.'] },
      });
    }
    if (facility.id === caseRecord.facilityId) {
      throw new ApiError(
        422,
        ERROR_CODES.VALIDATION_FAILED,
        'A referral must go to a different facility.',
        { fieldErrors: { toFacilityId: ['Select a facility other than the referring one.'] } },
      );
    }
    toFacility = facility;
  }
  const toFacilityName =
    toFacility?.name?.trim() ||
    body.toFacilityName?.trim() ||
    'Receiving facility (to be confirmed)';

  // ------------------------------------------------------------------ AI draft --
  let draft: { data: ReferralDraft; model: string; promptVersion: string; generatedAt: string } | null =
    null;
  let aiUnavailable = false;
  let aiUnavailableCode: string | null = null;

  if (body.generateDraft) {
    const caseInput: CaseInput = {
      caseCode: caseRecord.caseCode,
      narrative: caseRecord.patientNarrative,
      additionalInfo: null,
      structuredNote: caseRecord.structuredNote,
      ageYears: caseRecord.patient.ageUnit === 'months' ? null : caseRecord.patient.age,
      ageMonths: caseRecord.patient.ageUnit === 'months' ? caseRecord.patient.age : null,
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
      // Only text that actually exists is offered to the model. A report with
      // no OCR text contributes nothing rather than an empty placeholder.
      reports: caseRecord.reports
        .filter((r) => (r.ocrResult?.rawText ?? '').trim().length > 0)
        .map((r) => ({
          label: r.label ?? r.originalName,
          extractedText: r.ocrResult?.rawText ?? '',
        })),
      reviewerNotes: caseRecord.reviews
        .map((r) => ({
          role: r.reviewerRole,
          notes: r.notes ?? r.findings ?? r.decisionNote ?? '',
          decision: r.decision,
        }))
        .filter((r) => r.notes.trim().length > 0),
      urgencySignals: caseRecord.urgencyFlags.map((f) => ({
        label: f.label,
        detail: f.detail,
        severity: f.severity,
      })),
    };

    if (!isMistralConfigured()) {
      aiUnavailable = true;
      aiUnavailableCode = 'NOT_CONFIGURED';
    } else {
      try {
        const result = await generateReferralDraft({
          ...caseInput,
          toFacilityName,
          fromFacilityName: caseRecord.facility.name,
          reason: body.reason,
        });
        draft = {
          data: result.data,
          model: result.meta.model ?? '',
          promptVersion: result.meta.promptVersion,
          generatedAt: result.meta.generatedAt,
        };
      } catch (error) {
        if (!(error instanceof MistralUnavailableError)) throw error;
        aiUnavailable = true;
        aiUnavailableCode = error.code;
      }
    }

    if (aiUnavailable) {
      // The attempt is recorded, then the human path continues unchanged.
      await auditAiUnavailable(caseRecord.id, auditActor(user), {
        capability: 'case:refer',
        code: aiUnavailableCode ?? 'NOT_CONFIGURED',
      });
    }
  }

  // ------------------------------------------------------------------- persist --
  const referralData = {
    caseId: caseRecord.id,
    fromFacilityId: caseRecord.facilityId,
    toFacilityId: toFacility?.id ?? null,
    toFacilityName: toFacility ? null : toFacilityName,
    reason: body.reason,
    clinicalSummary: draft?.data.clinicalSummary ?? null,
    urgency: body.urgency,
    status: draft ? 'AI_DRAFTED' : 'DRAFT',
    draftText: draft ? renderDraftText(draft.data) : null,
    draftJson: draft
      ? stringifyJson({
          ...draft.data,
          meta: {
            model: draft.model,
            promptVersion: draft.promptVersion,
            generatedAt: draft.generatedAt,
            aiAssisted: true,
            requiresHumanReview: true,
          },
        })
      : '{}',
    // Provenance is never fabricated: `aiAssisted` is true only when an AI
    // draft actually exists on this referral.
    aiAssisted: draft !== null,
    humanReviewed: false,
    createdById: user.id,
  };

  let referral = null;
  for (let attempt = 0; attempt < 5 && !referral; attempt += 1) {
    try {
      referral = await prisma.referral.create({
        data: { ...referralData, referralCode: await nextReferralCode() },
      });
    } catch (error) {
      const isCodeCollision =
        error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';
      if (!isCodeCollision) throw error;
    }
  }
  if (!referral) {
    throw new ApiError(
      409,
      ERROR_CODES.CONFLICT,
      'Could not allocate a referral reference number. Please try again.',
    );
  }

  await prisma.case.update({
    where: { id: caseRecord.id },
    data: { lastActivityAt: new Date() },
  });

  if (draft) {
    await recordAudit({
      caseId: caseRecord.id,
      actor: auditActor(user),
      action: AUDIT_ACTIONS.REFERRAL_DRAFT_GENERATED,
      entityType: 'Referral',
      entityId: referral.id,
      summary: `AI-assisted referral draft generated for ${caseRecord.caseCode} — awaiting professional review`,
      newValue: { status: referral.status, generatedDraft: true, model: draft.model },
      metadata: {
        promptVersion: draft.promptVersion,
        toFacility: toFacilityName,
        // The draft is stored, not sent: human review is mandatory next.
        requiresHumanReview: true,
      },
      ipAddress: getClientIp(request),
      userAgent: getUserAgent(request),
    });
  }

  await recordAudit({
    caseId: caseRecord.id,
    actor: auditActor(user),
    action: AUDIT_ACTIONS.REFERRAL_CREATED,
    entityType: 'Referral',
    entityId: referral.id,
    summary: `${user.fullName} prepared referral ${referral.referralCode} to ${toFacilityName}`,
    previousValue: null,
    newValue: {
      id: referral.id,
      referralCode: referral.referralCode,
      status: referral.status,
      urgency: referral.urgency,
      reason: referral.reason,
      toFacilityId: referral.toFacilityId,
      toFacilityName,
      aiAssisted: referral.aiAssisted,
      humanReviewed: referral.humanReviewed,
    },
    metadata: {
      draftGenerated: draft !== null,
      aiUnavailable,
      criticalAction: 'referral',
    },
    ipAddress: getClientIp(request),
    userAgent: getUserAgent(request),
  });

  return created({
    referral,
    draftGenerated: draft !== null,
    // Exact required copy — the human action succeeded, the AI step did not.
    warning: aiUnavailable ? AI_UNAVAILABLE_MESSAGE : undefined,
  });
});

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
