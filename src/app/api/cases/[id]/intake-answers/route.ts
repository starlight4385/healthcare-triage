import 'server-only';

import { prisma } from '@/lib/prisma';
import { canAccessCase, requireUser, AuthorizationError } from '@/lib/auth';
import { auditUnauthorizedAccess, recordAudit } from '@/lib/audit';
import { intakeAnswersSchema } from '@/lib/validation';
import { AUDIT_ACTIONS, ROLES, ROLE_LABELS, type RoleKey } from '@/lib/constants';
import {
  forbidden,
  notFound,
  ok,
  parseBody,
  withApi,
  getClientIp,
  getUserAgent,
} from '@/lib/api';

/**
 * POST /api/cases/[id]/intake-answers
 *
 * Attaches the answers the patient gave to the AI's follow-up questions
 * during the intake wizard to the freshly created case.
 *
 * The wizard no longer creates the case until its final step, so the
 * per-question PATCH endpoint cannot be used while the patient is answering
 * — the answers live in component state until here. For every answer the
 * matching question row is found BY TEXT, or created when the processing
 * pipeline has not produced that exact text yet, and the answer is recorded.
 * The run is idempotent: rows that already carry an answer are skipped, so
 * retrying the final submit never duplicates anything.
 *
 * Authorization mirrors PATCH /questions/[questionId]: ownership for the
 * case's own patient, `case:add-information` for staff.
 */
export const POST = withApi(
  async (request: Request, { params }: { params: Promise<{ id: string }> }) => {
    const { id } = await params;
    const user = await requireUser();
    const body = await parseBody(request, intakeAnswersSchema);
    const actor = { id: user.id, name: user.fullName, role: user.roleKey };
    const ipAddress = getClientIp(request);
    const userAgent = getUserAgent(request);

    const caseRecord = await prisma.case.findUnique({
      where: { id },
      select: {
        id: true,
        caseCode: true,
        facilityId: true,
        preferredLanguage: true,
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
        actor,
        `case ${caseRecord.caseCode}`,
        'Intake answers submitted from outside the caller’s facility scope.',
      );
      throw forbidden('This case belongs to another facility.');
    }

    const isOwningPatient =
      user.roleKey === ROLES.PATIENT && caseRecord.patient.userId === user.id;
    if (!isOwningPatient && !user.capabilities.includes('case:add-information')) {
      throw new AuthorizationError('Your role does not permit this action.', 'case:add-information');
    }

    const now = new Date();
    const roleLabel = ROLE_LABELS[user.roleKey as RoleKey] ?? user.roleKey;
    const noteBlocks: string[] = [];
    let applied = 0;
    let skipped = 0;

    for (const item of body.answers) {
      let question = await prisma.followUpQuestion.findFirst({
        where: { caseId: id, question: item.question },
      });

      if (!question) {
        // The processing pipeline has not generated this exact text (it runs
        // AFTER this endpoint). Create the row so the answer has somewhere to
        // live; the pipeline's dedupe will then keep it untouched.
        question = await prisma.followUpQuestion.create({
          data: {
            caseId: id,
            question: item.question,
            questionEn: item.questionEn ?? null,
            targetRole: item.targetRole,
            language: item.language ?? caseRecord.preferredLanguage,
            source: 'AI_ASSISTED',
            status: 'PENDING',
          },
        });
      }

      if (question.status === 'ANSWERED' || question.answer) {
        skipped += 1;
        continue;
      }

      const answered = await prisma.followUpQuestion.update({
        where: { id: question.id },
        data: { answer: item.answer, status: 'ANSWERED', answeredAt: now },
      });

      noteBlocks.push(`Q: ${item.question}\nA: ${item.answer}`);
      applied += 1;

      await recordAudit({
        caseId: id,
        actor,
        action: AUDIT_ACTIONS.QUESTION_ANSWERED,
        entityType: 'FollowUpQuestion',
        entityId: answered.id,
        summary: `${user.fullName} recorded an intake answer to a follow-up question`,
        previousValue: { status: question.status, answer: question.answer },
        newValue: { status: answered.status, answer: answered.answer },
        metadata: {
          question: item.question,
          targetRole: answered.targetRole,
          language: answered.language,
          source: 'INTAKE_WIZARD',
          appendedToCaseNote: true,
        },
        ipAddress,
        userAgent,
      });
    }

    if (noteBlocks.length > 0) {
      // The running note is appended to, never rewritten — same block format
      // the per-question PATCH endpoint uses.
      const header = `[Follow-up questions answered during intake — ${user.fullName} (${roleLabel}), ${now.toISOString()}]`;
      const block = `${header}\n${noteBlocks.join('\n')}`;
      await prisma.case.update({
        where: { id },
        data: {
          structuredNote: caseRecord.structuredNote?.trim()
            ? `${caseRecord.structuredNote}\n\n${block}`
            : block,
          lastActivityAt: now,
        },
      });
    }

    return ok({ applied, skipped, caseId: id });
  },
);

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
