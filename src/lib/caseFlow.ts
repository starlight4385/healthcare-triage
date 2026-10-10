import 'server-only';
import { prisma } from './prisma';
import { ApiError, ERROR_CODES } from './api';
import { recordAudit, type AuditActor } from './audit';
import {
  CASE_STATUS,
  ROLES,
  workflowState,
  type CaseStatus,
  type RoleKey,
  type WorkflowState,
} from './constants';
import {
  canRunTransition,
  getTransition,
  resolveTargetState,
  type TransitionDef,
} from './workflow';
import type { AuthUser } from './auth';
import { stringifyJson } from './json';

/**
 * ============================================================================
 * TRANSITION EXECUTOR
 * ============================================================================
 * The ONLY function permitted to change `Case.workflowState` or `Case.status`.
 *
 * Centralising it buys three guarantees the spec asks for:
 *   1. An invalid jump is impossible. The transition must exist, must be legal
 *      from the case's current state, and the actor must hold the capability.
 *   2. History is append-only. Transitions never overwrite prior reviews; each
 *      one appends a Review row and an AuditLog entry.
 *   3. Side effects are consistent. Assignment, notifications, timestamps and
 *      the parked-state resume pointer are handled here, not in page code.
 */

export interface TransitionInput {
  caseId: string;
  transitionId: string;
  actor: AuthUser;
  /** Mandatory when the transition declares `requiresReason`. */
  reason?: string | null;
  notes?: string | null;
  findings?: string | null;
  decisionNote?: string | null;
  timeSpentSeconds?: number | null;
  /** Optional follow-up payload when the transition creates one. */
  followUp?: {
    dueDate: string;
    reason: string;
    /** Nullable because a form may send an explicit null for an untouched field. */
    instructions?: string | null;
    assignedToId?: string | null;
  } | null;
  ipAddress?: string | null;
  userAgent?: string | null;
}

export interface TransitionResult {
  caseId: string;
  caseCode: string;
  fromState: WorkflowState;
  toState: WorkflowState;
  fromStatus: string;
  toStatus: CaseStatus;
  transition: TransitionDef;
  reviewId?: string;
  followUpId?: string;
}

/** Roles that may own a case at each review state. */
const OWNER_ROLE_BY_STATE: Partial<Record<WorkflowState, RoleKey>> = {
  HEALTH_WORKER_REVIEW: ROLES.HEALTH_WORKER,
  NURSE_REVIEW: ROLES.NURSE,
  DOCTOR_REVIEW: ROLES.DOCTOR,
  MEDICAL_OFFICER_OVERSIGHT: ROLES.MEDICAL_OFFICER,
};

function auditActor(user: AuthUser): AuditActor {
  return { id: user.id, name: user.fullName, role: user.roleKey };
}

/**
 * Find the next free reviewer for a role, preferring the same facility.
 * Returns null when nobody is available — the case then stays in the shared
 * queue rather than being dropped, which is the safe behaviour.
 */
async function pickAssignee(
  roleKey: RoleKey,
  facilityId: string,
): Promise<{ id: string; fullName: string } | null> {
  const atFacility = await prisma.user.findFirst({
    where: { roleKey, isActive: true, facilityId },
    orderBy: { createdAt: 'asc' },
    select: { id: true, fullName: true },
  });
  if (atFacility) return atFacility;

  return prisma.user.findFirst({
    where: { roleKey, isActive: true },
    orderBy: { createdAt: 'asc' },
    select: { id: true, fullName: true },
  });
}

export async function applyTransition(input: TransitionInput): Promise<TransitionResult> {
  const transition = getTransition(input.transitionId);
  if (!transition) {
    throw new ApiError(
      400,
      ERROR_CODES.BAD_REQUEST,
      `Unknown workflow action "${input.transitionId}".`,
    );
  }

  const caseRecord = await prisma.case.findUnique({
    where: { id: input.caseId },
    select: {
      id: true,
      caseCode: true,
      workflowState: true,
      status: true,
      resumeState: true,
      facilityId: true,
      triageCategory: true,
      assignedToId: true,
      patientId: true,
      patient: { select: { fullName: true, userId: true } },
    },
  });

  if (!caseRecord) {
    throw new ApiError(404, ERROR_CODES.NOT_FOUND, 'That case could not be found.');
  }

  // Facility scoping: oversight roles act across facilities; a patient acts on
  // their OWN case — ownership, not facility, is what binds them to it, because
  // a walk-in patient's account carries no facility while the case names the
  // one they are being seen at. Everyone else stays within their own facility.
  // (Capabilities still gate WHICH transitions a role may fire, so this widens
  // nothing for a patient beyond the intake transitions they already hold.)
  const isOwningPatient =
    input.actor.roleKey === ROLES.PATIENT && caseRecord.patient.userId === input.actor.id;

  if (!isOwningPatient && !input.actor.capabilities.includes('case:read:all')) {
    const mayAccess =
      caseRecord.facilityId === input.actor.facilityId ||
      input.actor.isDemoUser ||
      process.env.DEMO_MODE === 'true';

    if (!mayAccess) {
      throw new ApiError(
        403,
        ERROR_CODES.FORBIDDEN,
        'This case belongs to another facility. You can only work on cases at your own facility.',
      );
    }
  }

  const currentState = caseRecord.workflowState as WorkflowState;
  const permission = canRunTransition(transition, currentState, input.actor.capabilities);
  if (!permission.allowed) {
    throw new ApiError(409, ERROR_CODES.INVALID_TRANSITION, permission.reason ?? 'Action not allowed.');
  }

  if (transition.requiresReason && !input.reason?.trim()) {
    throw new ApiError(
      422,
      ERROR_CODES.VALIDATION_FAILED,
      'A justification is required for this action and is stored in the case audit history.',
      { fieldErrors: { reason: ['Please give a brief reason.'] } },
    );
  }

  const fromStatus = caseRecord.status;
  const toState = resolveTargetState(transition, caseRecord.resumeState);
  const toStatus = transition.status;

  const now = new Date();
  const isFinalAction = toState === workflowState.FINAL_ACTION;
  const isClosed = toState === workflowState.CLOSED;

  // Parked-state bookkeeping: remember where to resume from.
  let nextResumeState: string | null = caseRecord.resumeState;
  if (transition.id === 'REQUEST_INFORMATION') {
    nextResumeState = currentState;
  } else if (transition.resumeParked || transition.id === 'ESCALATE' || transition.id === 'REOPEN_CASE') {
    nextResumeState = null;
  }

  const ownerRole = OWNER_ROLE_BY_STATE[toState] ?? null;
  const assignee = ownerRole ? await pickAssignee(ownerRole, caseRecord.facilityId) : null;

  const result = await prisma.$transaction(async (tx) => {
    // 1. Append the review record FIRST so the human trace exists even if a
    //    later side effect fails. Reviews are never updated or deleted.
    let reviewId: string | undefined;
    const recordsReview =
      transition.decision !== undefined ||
      transition.id.endsWith('_RECORD_REVIEW') ||
      transition.id.endsWith('_RECORD_SCREENING') ||
      transition.id === 'OVERSIGHT_RECORD' ||
      transition.id === 'DOCTOR_RECORD_REVIEW';

    if (recordsReview || input.notes || input.findings) {
      const review = await tx.review.create({
        data: {
          caseId: caseRecord.id,
          reviewerId: input.actor.id,
          reviewerRole: input.actor.roleKey,
          stage: stageForTransition(transition, input.actor.roleKey),
          notes: input.notes ?? input.reason ?? null,
          findings: input.findings ?? null,
          decision: transition.decision ?? 'ACKNOWLEDGE',
          decisionNote: input.decisionNote ?? input.reason ?? null,
          triageCategoryBefore: caseRecord.triageCategory,
          triageCategoryAfter: caseRecord.triageCategory,
          timeSpentSeconds: input.timeSpentSeconds ?? null,
        },
        select: { id: true },
      });
      reviewId = review.id;
    }

    // 2. Move the case.
    const enteringReview = Boolean(ownerRole) && !caseRecord.assignedToId;

    await tx.case.update({
      where: { id: caseRecord.id },
      data: {
        workflowState: toState,
        status: toStatus,
        resumeState: nextResumeState,
        requiresInfo: toStatus === CASE_STATUS.AWAITING_INFORMATION,
        infoRequestedAt: toStatus === CASE_STATUS.AWAITING_INFORMATION ? now : undefined,
        // A finished case keeps whoever last owned it, for reporting.
        assignedToId: ownerRole ? (assignee?.id ?? null) : undefined,
        assignedRole: ownerRole ?? undefined,
        lastActivityAt: now,
        reviewStartedAt: enteringReview ? now : undefined,
        closedAt: isClosed ? now : undefined,
        finalAction: isFinalAction || isClosed ? finalActionFor(transition) : undefined,
        finalActionNote:
          isFinalAction || isClosed ? (input.reason ?? input.decisionNote ?? null) : undefined,
        reopenedCount: transition.id === 'REOPEN_CASE' ? { increment: 1 } : undefined,
      },
    });

    // 3. Create a follow-up task when the transition carries one.
    let followUpId: string | undefined;
    if (transition.id === 'CREATE_FOLLOW_UP' && input.followUp) {
      const due = new Date(input.followUp.dueDate);
      const followUp = await tx.followUp.create({
        data: {
          caseId: caseRecord.id,
          facilityId: caseRecord.facilityId,
          reason: input.followUp.reason,
          instructions: input.followUp.instructions ?? null,
          dueDate: Number.isNaN(due.getTime()) ? new Date(Date.now() + 7 * 86_400_000) : due,
          assignedToId: input.followUp.assignedToId ?? input.actor.id,
          createdById: input.actor.id,
          status: 'SCHEDULED',
        },
        select: { id: true },
      });
      followUpId = followUp.id;
    }

    // 4. Notify the next owner so a case never silently stalls in a queue.
    if (assignee && assignee.id !== input.actor.id && toState !== workflowState.FINAL_ACTION) {
      await tx.notification.create({
        data: {
          userId: assignee.id,
          caseId: caseRecord.id,
          title: `Case ${caseRecord.caseCode} needs your review`,
          message: `${caseRecord.patient.fullName} — ${transition.label} by ${input.actor.fullName}.`,
          type: toStatus === CASE_STATUS.UNDER_DOCTOR_REVIEW ? 'ACTION_REQUIRED' : 'ASSIGNMENT',
          severity: caseRecord.triageCategory === 'URGENT' ? 'HIGH' : 'NORMAL',
          link: `/cases/${caseRecord.id}`,
        },
      });
    }

    // Escalations are high-signal events — notify the whole clinical group.
    if (transition.id === 'ESCALATE') {
      await tx.notification.createMany({
        data: [ROLES.DOCTOR, ROLES.MEDICAL_OFFICER].map((roleKey) => ({
          roleKey,
          facilityId: caseRecord.facilityId,
          caseId: caseRecord.id,
          title: `Escalated: ${caseRecord.caseCode}`,
          message: `${input.actor.fullName} escalated this case: ${input.reason ?? 'no reason given'}`,
          type: 'URGENT',
          severity: 'CRITICAL',
          link: `/cases/${caseRecord.id}`,
        })),
      });
    }

    return { reviewId, followUpId };
  });

  // 5. Audit — outside the transaction so a logging failure can never roll back
  //    a clinician's action (recordAudit swallows its own errors).
  await recordAudit({
    caseId: caseRecord.id,
    actor: auditActor(input.actor),
    action: transition.auditAction,
    entityType: 'Case',
    entityId: caseRecord.id,
    summary: `${transition.label} — moved from ${labelFor(fromStatus)} to ${labelFor(toStatus)}${
      input.reason ? ` (reason: ${input.reason})` : ''
    }`,
    previousValue: { status: fromStatus, workflowState: currentState },
    newValue: { status: toStatus, workflowState: toState },
    metadata: {
      transitionId: transition.id,
      requiresReason: Boolean(transition.requiresReason),
      assignedTo: assignee?.fullName ?? null,
      followUpId: result.followUpId ?? null,
    },
    ipAddress: input.ipAddress,
    userAgent: input.userAgent,
  });

  return {
    caseId: caseRecord.id,
    caseCode: caseRecord.caseCode,
    fromState: currentState,
    toState,
    fromStatus,
    toStatus,
    transition,
    reviewId: result.reviewId,
    followUpId: result.followUpId,
  };
}

function stageForTransition(transition: TransitionDef, actorRole: RoleKey): string {
  if (transition.id.startsWith('HW_')) return 'HEALTH_WORKER';
  if (transition.id.startsWith('NURSE_')) return 'NURSE';
  if (transition.id.startsWith('DOCTOR_')) return 'DOCTOR';
  if (transition.id.startsWith('OVERSIGHT')) return 'MEDICAL_OFFICER';
  return actorRole;
}

function finalActionFor(transition: TransitionDef): string | null {
  switch (transition.id) {
    case 'PREPARE_REFERRAL':
      return 'REFERRAL';
    case 'CREATE_FOLLOW_UP':
      return 'FOLLOW_UP';
    case 'CONTINUE_AT_FACILITY':
      return 'CONTINUE_AT_FACILITY';
    case 'CLOSE_CASE':
      return 'CLOSE_CASE';
    default:
      return null;
  }
}

function labelFor(status: string): string {
  return status.replace(/_/g, ' ').toLowerCase();
}

/** Serialise the actor for the audit trail without exposing the password hash. */
export function actorSummary(user: AuthUser) {
  return stringifyJson({ id: user.id, role: user.roleKey, facilityId: user.facilityId });
}
