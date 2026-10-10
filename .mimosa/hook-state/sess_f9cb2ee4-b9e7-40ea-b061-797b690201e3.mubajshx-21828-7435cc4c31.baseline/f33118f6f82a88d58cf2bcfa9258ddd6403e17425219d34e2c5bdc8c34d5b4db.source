import 'server-only';

import { prisma } from '@/lib/prisma';
import { canAccessCase, requireUser, AuthorizationError, type AuthUser } from '@/lib/auth';
import { auditUnauthorizedAccess, recordAudit } from '@/lib/audit';
import { answerQuestionSchema } from '@/lib/validation';
import { AUDIT_ACTIONS, ROLES, ROLE_LABELS, type RoleKey } from '@/lib/constants';
import {
  conflict,
  forbidden,
  notFound,
  ok,
  parseBody,
  withApi,
  getClientIp,
  getUserAgent,
} from '@/lib/api';

/**
 * PATCH /api/cases/[id]/questions/[questionId]
 *
 * Records the answer to a follow-up question.
 *
 * The answer is appended to the case's running note together with the question
 * that prompted it — the existing note is never replaced, and a question that
 * already carries an answer is not silently overwritten.
 */

async function loadCase(user: AuthUser, caseId: string) {
  const caseRecord = await prisma.case.findUnique({
    where: { id: caseId },
    select: {
      id: true,
      caseCode: true,
      facilityId: true,
      structuredNote: true,
      patient: { select: { userId: true } },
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
      { id: user.id, name: user.fullName, role: user.roleKey },
      `case ${caseRecord.caseCode}`,
      'Follow-up question answered from outside the caller’s facility scope.',
    );
    throw forbidden('This case belongs to another facility.');
  }

  return caseRecord;
}

export const PATCH = withApi(
  async (
    request: Request,
    { params }: { params: Promise<{ id: string; questionId: string }> },
  ) => {
    const { id, questionId } = await params;
    const user = await requireUser();
    const body = await parseBody(request, answerQuestionSchema);
    const actor = { id: user.id, name: user.fullName, role: user.roleKey };
    const caseRecord = await loadCase(user, id);

    // Answering a follow-up question is authorized by OWNERSHIP, not solely by
    // capability: a patient answering a question about their own case is a
    // first-class product requirement. `loadCase` already resolved access
    // through `canAccessCase`, so for a patient this means the case's patient
    // record is linked to their own user id. Staff still need the capability.
    const isOwningPatient =
      user.roleKey === ROLES.PATIENT && caseRecord.patient.userId === user.id;

    if (!isOwningPatient && !user.capabilities.includes('case:add-information')) {
      throw new AuthorizationError(
        'Your role does not permit this action.',
        'case:add-information',
      );
    }

    const question = await prisma.followUpQuestion.findFirst({
      where: { id: questionId, caseId: id },
    });
    if (!question) {
      throw notFound('That follow-up question does not belong to this case.');
    }
    if (question.status === 'ANSWERED' || question.answer) {
      throw conflict(
        'This question has already been answered. Record a new question instead of overwriting the answer.',
      );
    }

    const now = new Date();
    const answered = await prisma.followUpQuestion.update({
      where: { id: question.id },
      data: {
        answer: body.answer,
        status: 'ANSWERED',
        answeredAt: now,
      },
    });

    // Append the Q&A to the case note — the note is never rewritten.
    const roleLabel = ROLE_LABELS[user.roleKey as RoleKey] ?? user.roleKey;
    const block = `[Follow-up question answered — ${user.fullName} (${roleLabel}), ${now.toISOString()}]\nQ: ${question.question}\nA: ${body.answer}`;
    const nextNote = caseRecord.structuredNote?.trim()
      ? `${caseRecord.structuredNote}\n\n${block}`
      : block;

    await prisma.case.update({
      where: { id },
      data: { structuredNote: nextNote, lastActivityAt: now },
    });

    await recordAudit({
      caseId: id,
      actor,
      action: AUDIT_ACTIONS.QUESTION_ANSWERED,
      entityType: 'FollowUpQuestion',
      entityId: answered.id,
      summary: `${user.fullName} recorded an answer to a follow-up question`,
      previousValue: { status: question.status, answer: question.answer },
      newValue: { status: answered.status, answer: answered.answer },
      metadata: {
        question: question.question,
        targetRole: question.targetRole,
        language: question.language,
        appendedToCaseNote: true,
      },
      ipAddress: getClientIp(request),
      userAgent: getUserAgent(request),
    });

    return ok({ question: answered, caseId: id });
  },
);

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
