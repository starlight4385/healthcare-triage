import 'server-only';
import { prisma } from '@/lib/prisma';
import { AuthorizationError, canAccessCase, requireCapability, requireUser, type AuthUser } from '@/lib/auth';
import { canAny } from '@/lib/permissions';
import { auditUnauthorizedAccess, recordAudit, type AuditActor } from '@/lib/audit';
import { AUDIT_ACTIONS, CASE_STATUS } from '@/lib/constants';
import { applyTransition } from '@/lib/caseFlow';
import { getTransition, isWorkflowState } from '@/lib/workflow';
import { createFollowUpSchema } from '@/lib/validation';
import { listFollowUps } from '@/server/queries';
import { formatDate } from '@/lib/utils';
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

/**
 * GET  /api/followups   — upcoming follow-ups in the caller's scope.
 * POST /api/followups   — schedule a follow-up for a case.
 *
 * A follow-up is a task for a named person with a date, so two things must
 * happen together: the task row is created (and its assignee notified), and the
 * case moves to the FOLLOW_UP final state through the workflow machine.
 *
 * The case is moved with `applyTransition('CREATE_FOLLOW_UP')`, passing the
 * follow-up payload — the same fields the caller supplied. That keeps workflow
 * state changes inside the single code path that owns them (state machine,
 * review row, audit entry) and lets the transition create the task when the
 * case is still at a review stage. If the case has already left review, the
 * task is created directly and only the case's operational status is touched.
 */

function auditActor(user: AuthUser): AuditActor {
  return { id: user.id, name: user.fullName, role: user.roleKey };
}

export const GET = withApi(async (request: Request) => {
  const user = await requireUser();

  // Reading the follow-up worklist needs case-read access: oversight and admin
  // roles hold `case:read:all` and should see the worklist, even though they do
  // not create follow-ups themselves.
  if (!canAny(user.capabilities, ['case:read:facility', 'case:read:all'])) {
    throw new AuthorizationError('Your role does not permit this action.', 'case:read:facility');
  }

  const statuses = new URL(request.url).searchParams
    .getAll('status')
    .flatMap((value) => value.split(','))
    .map((value) => value.trim())
    .filter(Boolean);

  const followUps = await listFollowUps(user, statuses.length ? statuses : undefined);
  return ok({ followUps, count: followUps.length });
});

export const POST = withApi(async (request: Request) => {
  const user = await requireCapability('case:follow-up');
  const body = await parseBody(request, createFollowUpSchema);

  const caseRecord = await prisma.case.findUnique({
    where: { id: body.caseId },
    select: {
      id: true,
      caseCode: true,
      facilityId: true,
      status: true,
      workflowState: true,
      triageCategory: true,
      patient: { select: { userId: true, fullName: true } },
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
      'Attempted to create a follow-up on a case outside the caller’s scope',
    );
    throw forbidden(
      'This case belongs to another facility. You can only schedule follow-ups for cases you can access.',
    );
  }

  const dueDate = new Date(body.dueDate);
  if (Number.isNaN(dueDate.getTime())) {
    throw new ApiError(
      422,
      ERROR_CODES.VALIDATION_FAILED,
      'Please provide a valid follow-up date.',
      { fieldErrors: { dueDate: ['That date could not be understood.'] } },
    );
  }

  if (body.assignedToId) {
    const assignee = await prisma.user.findUnique({
      where: { id: body.assignedToId },
      select: { id: true, isActive: true },
    });
    if (!assignee || !assignee.isActive) {
      throw new ApiError(422, ERROR_CODES.VALIDATION_FAILED, 'Select an active team member.', {
        fieldErrors: { assignedToId: ['That user cannot be assigned work.'] },
      });
    }
  }

  const followUpPayload = {
    dueDate: body.dueDate,
    reason: body.reason,
    instructions: body.instructions,
    assignedToId: body.assignedToId,
  };

  const transitionDef = getTransition('CREATE_FOLLOW_UP');
  const currentState = caseRecord.workflowState;
  const canTransition =
    isWorkflowState(currentState) && (transitionDef?.from.includes(currentState) ?? false);

  let transitionResult: Awaited<ReturnType<typeof applyTransition>> | null = null;
  if (canTransition) {
    transitionResult = await applyTransition({
      caseId: caseRecord.id,
      transitionId: 'CREATE_FOLLOW_UP',
      actor: user,
      reason: body.reason,
      notes: body.instructions ?? null,
      followUp: followUpPayload,
      ipAddress: getClientIp(request),
      userAgent: getUserAgent(request),
    });
  }

  const followUpInclude = {
    case: { select: { id: true, caseCode: true, status: true, triageCategory: true } },
    assignedTo: { select: { id: true, fullName: true, roleKey: true } },
    createdBy: { select: { id: true, fullName: true } },
    facility: { select: { id: true, name: true } },
  } as const;

  const followUp = transitionResult?.followUpId
    ? await prisma.followUp.findUniqueOrThrow({
        where: { id: transitionResult.followUpId },
        include: followUpInclude,
      })
    : await prisma.followUp.create({
        data: {
          caseId: caseRecord.id,
          facilityId: caseRecord.facilityId,
          reason: body.reason,
          instructions: body.instructions ?? null,
          dueDate,
          status: 'SCHEDULED',
          assignedToId: body.assignedToId ?? user.id,
          createdById: user.id,
        },
        include: followUpInclude,
      });

  // When the transition created the task it also wrote the FOLLOWUP_CREATED
  // audit entry; when we created it directly, the entry is written here.
  if (!transitionResult?.followUpId) {
    await prisma.case.update({
      where: { id: caseRecord.id },
      data: {
        status: CASE_STATUS.FOLLOW_UP,
        finalAction: 'FOLLOW_UP',
        finalActionNote: body.reason,
        lastActivityAt: new Date(),
      },
    });

    await recordAudit({
      caseId: caseRecord.id,
      actor: auditActor(user),
      action: AUDIT_ACTIONS.FOLLOWUP_CREATED,
      entityType: 'FollowUp',
      entityId: followUp.id,
      summary: `${user.fullName} scheduled a follow-up for ${caseRecord.caseCode} (due ${formatDate(dueDate)})`,
      newValue: {
        id: followUp.id,
        reason: followUp.reason,
        instructions: followUp.instructions,
        dueDate: dueDate.toISOString(),
        assignedToId: followUp.assignedToId,
        status: followUp.status,
      },
      metadata: { caseStatus: CASE_STATUS.FOLLOW_UP, workflowTransition: null },
      ipAddress: getClientIp(request),
      userAgent: getUserAgent(request),
    });
  }

  // Notify the assignee so the task is visible where the work happens.
  if (followUp.assignedToId && followUp.assignedToId !== user.id) {
    await prisma.notification.create({
      data: {
        userId: followUp.assignedToId,
        facilityId: caseRecord.facilityId,
        caseId: caseRecord.id,
        title: `Follow-up due ${formatDate(dueDate)}`,
        message: `${caseRecord.patient.fullName} — ${body.reason}`,
        type: 'FOLLOWUP',
        severity: caseRecord.triageCategory === 'URGENT' ? 'HIGH' : 'NORMAL',
        link: `/cases/${caseRecord.id}`,
      },
    });
  }

  return created({
    followUp,
    transitionId: transitionResult?.transition.id ?? null,
    case: {
      id: caseRecord.id,
      status: transitionResult?.toStatus ?? CASE_STATUS.FOLLOW_UP,
      workflowState: transitionResult?.toState ?? currentState,
    },
  });
});

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
