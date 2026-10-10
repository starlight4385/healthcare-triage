import 'server-only';
import { Prisma } from '@prisma/client';

import { prisma } from '@/lib/prisma';
import { AuthorizationError, canAccessCase, requireUser, type AuthUser } from '@/lib/auth';
import { auditUnauthorizedAccess, recordAudit } from '@/lib/audit';
import { getCaseDetail } from '@/server/queries';
import { updateCaseSchema } from '@/lib/validation';
import { AUDIT_ACTIONS, type TriageCategory } from '@/lib/constants';
import { CATEGORY_TO_PRIORITY } from '@/lib/workflow';
import { TRIAGE_COLOR_META, type TriageColorCode } from '@/lib/triageColor';
import {
  ApiError,
  ERROR_CODES,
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
 * GET   /api/cases/[id] — the full case workspace.
 * PATCH /api/cases/[id] — edit case-level fields.
 *
 * Access is facility-scoped (a patient only ever reaches their own case) and a
 * blocked attempt is written to the audit log, not just refused.
 *
 * A triage category or priority change is a HUMAN OVERRIDE: it demands the
 * `case:change-triage` capability, a written justification, and it appends a
 * TriageAssessment row. It never touches the existing urgency flags — the
 * safety layer's findings stay on the record even when a human disagrees with
 * the category they produced.
 */

const caseSelect = {
  id: true,
  caseCode: true,
  facilityId: true,
  patientId: true,
  assignedToId: true,
  chiefComplaint: true,
  structuredNote: true,
  patientNarrative: true,
  workflowState: true,
  triageCategory: true,
  priority: true,
  priorityReason: true,
  patient: { select: { userId: true } },
} satisfies Prisma.CaseSelect;

/**
 * Workflow states in which the patient's statement is still being prepared.
 * Once a reviewer has picked the case up, the narrative is frozen: it is the
 * record of what the patient said, and editing it then would rewrite history
 * rather than complete it.
 */
const NARRATIVE_EDITABLE_STATES = new Set([
  'PATIENT_INPUT',
  'CONSENT',
  'PROCESSING',
  'AI_EXTRACTION',
  'TRIAGE_CLASSIFICATION',
]);

function requireJustification(field: 'categoryReason' | 'priorityReason', message: string) {
  return new ApiError(422, ERROR_CODES.VALIDATION_FAILED, message, {
    fieldErrors: { [field]: ['Please give a brief reason. This is stored in the case history.'] },
  });
}

export const GET = withApi(
  async (_request: Request, { params }: { params: Promise<{ id: string }> }) => {
    const { id } = await params;
    const user = await requireUser();
    await requireAccessibleCase(user, id);

    const caseRecord = await getCaseDetail(id);
    if (!caseRecord) throw notFound('That case could not be found.');

    return ok({ case: caseRecord, viewer: { id: user.id, roleKey: user.roleKey } });
  },
);

export const PATCH = withApi(
  async (request: Request, { params }: { params: Promise<{ id: string }> }) => {
    const { id } = await params;
    const user = await requireUser();
    const actor = { id: user.id, name: user.fullName, role: user.roleKey };

    const mayAddInformation = user.capabilities.includes('case:add-information');
    const mayChangeTriage = user.capabilities.includes('case:change-triage');
    if (!mayAddInformation && !mayChangeTriage) {
      throw new AuthorizationError(
        'Your role does not permit editing this case.',
        'case:add-information',
      );
    }

    const body = await parseBody(request, updateCaseSchema);
    const caseRecord = await requireAccessibleCase(user, id);
    const ipAddress = getClientIp(request);
    const userAgent = getUserAgent(request);

    const data: Prisma.CaseUncheckedUpdateInput = { lastActivityAt: new Date() };

    const complaintChanged =
      body.chiefComplaint !== undefined && body.chiefComplaint !== caseRecord.chiefComplaint;
    if (complaintChanged) data.chiefComplaint = body.chiefComplaint ?? null;

    // The patient's own words: writable only while the statement is still being
    // prepared (the intake wizard completes it after the voice/text step), and
    // always audited with the previous value so nothing said earlier is lost.
    let narrativeChanged = false;
    if (body.patientNarrative !== undefined && body.patientNarrative !== caseRecord.patientNarrative) {
      if (!NARRATIVE_EDITABLE_STATES.has(caseRecord.workflowState)) {
        throw conflict(
          'This case has already entered review, so the original statement can no longer be changed. Add the new information as a case note instead.',
        );
      }
      narrativeChanged = true;
      data.patientNarrative = body.patientNarrative;
    }

    const noteChanged =
      body.structuredNote !== undefined && body.structuredNote !== caseRecord.structuredNote;
    if (noteChanged) data.structuredNote = body.structuredNote ?? null;

    // --- assignment --------------------------------------------------------
    let assigneeName: string | null = null;
    const assignmentChanged =
      body.assignedToId !== undefined && body.assignedToId !== caseRecord.assignedToId;
    if (assignmentChanged) {
      if (!user.capabilities.includes('case:assign')) {
        throw new AuthorizationError(
          'Only roles with assignment permission can reassign a case.',
          'case:assign',
        );
      }
      if (body.assignedToId === null) {
        data.assignedToId = null;
        data.assignedRole = null;
      } else {
        const assignee = await prisma.user.findUnique({
          where: { id: body.assignedToId },
          select: { id: true, fullName: true, roleKey: true, isActive: true },
        });
        if (!assignee || !assignee.isActive) {
          throw notFound('That user account is not available for assignment.');
        }
        data.assignedToId = assignee.id;
        data.assignedRole = assignee.roleKey;
        assigneeName = assignee.fullName;
      }
    }

    // --- triage override ---------------------------------------------------
    const triageChanged =
      body.triageCategory !== undefined && body.triageCategory !== caseRecord.triageCategory;
    const priorityChanged = body.priority !== undefined && body.priority !== caseRecord.priority;

    if ((triageChanged || priorityChanged) && (!mayChangeTriage || user.roleKey === 'HEALTH_WORKER')) {
      throw new AuthorizationError(
        'Health workers are not permitted to change the triage category or priority.',
        'case:change-triage',
      );
    }
    if (triageChanged && !body.categoryReason?.trim()) {
      throw requireJustification(
        'categoryReason',
        'A justification is required when changing the triage category.',
      );
    }
    if (priorityChanged && !body.priorityReason?.trim()) {
      throw requireJustification(
        'priorityReason',
        'A justification is required when changing the priority.',
      );
    }

    if (triageChanged) data.triageCategory = body.triageCategory;
    if (priorityChanged) {
      data.priority = body.priority;
      data.priorityReason = body.priorityReason?.trim();
    }

    const isTriageOverride = triageChanged || priorityChanged;

    // The urgency flags found by the safety layer are captured in the override
    // assessment and are NEVER deleted by a human category change.
    const activeFlags = isTriageOverride
      ? await prisma.urgencyFlag.findMany({
          where: { caseId: id },
          select: {
            id: true,
            code: true,
            label: true,
            severity: true,
            ruleId: true,
            matchedText: true,
            isAcknowledged: true,
          },
          orderBy: { createdAt: 'asc' },
        })
      : [];

    const updated = await prisma.$transaction(async (tx) => {
      if (isTriageOverride) {
        await tx.triageAssessment.create({
          data: {
            caseId: id,
            category: body.triageCategory ?? caseRecord.triageCategory,
            priority: body.priority ?? caseRecord.priority,
            method: 'HUMAN_OVERRIDE',
            rationale: (body.categoryReason ?? body.priorityReason ?? '').trim() || null,
            matchedRulesJson: JSON.stringify(activeFlags),
            previousCategory: caseRecord.triageCategory,
            isOverride: true,
            assessedById: user.id,
            isCurrent: true,
          },
        });

        // Sync TRIAGE_COLOR summary so the acuity hero badge reflects the override immediately
        const newCat = body.triageCategory ?? caseRecord.triageCategory;
        const colorMap: Record<string, TriageColorCode> = {
          URGENT: 'RED',
          ORANGE: 'ORANGE',
          REVIEW: 'YELLOW',
          ROUTINE: 'GREEN',
          REFERRAL: 'BLUE',
        };
        const targetColor = colorMap[newCat] ?? 'YELLOW';
        const colorMeta = TRIAGE_COLOR_META[targetColor];

        // Automatic clinical routing: Red & Orange -> Emergency Unit; Yellow, Green, Blue -> Dr. Anjali Menon (OPD)
        if (body.assignedToId === undefined) {
          if (newCat === 'URGENT' || newCat === 'ORANGE') {
            data.assignedToId = null;
            data.assignedRole = null;
          } else {
            const drMenon = await prisma.user.findFirst({
              where: { email: 'dr.menon@demo.triage' },
              select: { id: true, roleKey: true },
            });
            if (drMenon) {
              data.assignedToId = drMenon.id;
              data.assignedRole = drMenon.roleKey;
            }
          }
        }

        if (colorMeta) {
          await tx.aISummary.updateMany({
            where: { caseId: id, kind: 'TRIAGE_COLOR' },
            data: { isCurrent: false },
          });
          await tx.aISummary.create({
            data: {
              caseId: id,
              kind: 'TRIAGE_COLOR',
              model: 'clinical-override',
              promptVersion: 'v1',
              summaryText: `Category updated to ${newCat} via clinical override: ${(body.categoryReason || '').trim() || 'Clinical reclassification'}.`,
              contentJson: JSON.stringify({
                color: targetColor,
                colorLabel: colorMeta.label,
                urgencyLevel: colorMeta.level,
                defaultResponseTime: colorMeta.defaultResponseTime,
                targetUnit: colorMeta.targetUnit,
                assignedDoctor: colorMeta.assignedDoctor,
                isEmergency: colorMeta.isEmergency,
                rationale: `Category updated to ${newCat} via clinical override: ${(body.categoryReason || '').trim() || 'Clinical reclassification'}.`,
                model: 'clinical-override',
              }),
              status: 'ACCEPTED',
              isCurrent: true,
              aiAssisted: false,
              humanReviewed: true,
            },
          });
        }
      }
      return tx.case.update({ where: { id }, data });
    });

    // --- audits ------------------------------------------------------------
    if (triageChanged) {
      await recordAudit({
        caseId: id,
        actor,
        action: AUDIT_ACTIONS.TRIAGE_CATEGORY_CHANGED,
        entityType: 'Case',
        entityId: id,
        summary: `Triage category changed from ${caseRecord.triageCategory} to ${body.triageCategory} by ${user.fullName} (reason: ${body.categoryReason})`,
        previousValue: { triageCategory: caseRecord.triageCategory },
        newValue: { triageCategory: body.triageCategory },
        metadata: {
          reason: body.categoryReason,
          method: 'HUMAN_OVERRIDE',
          urgencyFlagsRetained: activeFlags.length,
        },
        ipAddress,
        userAgent,
      });
    }

    if (priorityChanged) {
      await recordAudit({
        caseId: id,
        actor,
        action: AUDIT_ACTIONS.PRIORITY_CHANGED,
        entityType: 'Case',
        entityId: id,
        summary: `Priority changed from ${caseRecord.priority} to ${body.priority} by ${user.fullName} (reason: ${body.priorityReason})`,
        previousValue: { priority: caseRecord.priority },
        newValue: { priority: body.priority },
        metadata: { reason: body.priorityReason, method: 'HUMAN_OVERRIDE' },
        ipAddress,
        userAgent,
      });
    }

    if (assignmentChanged) {
      await recordAudit({
        caseId: id,
        actor,
        action: AUDIT_ACTIONS.ASSIGNMENT_CHANGED,
        entityType: 'Case',
        entityId: id,
        summary: assigneeName
          ? `Case assigned to ${assigneeName}`
          : 'Case returned to the shared queue',
        previousValue: { assignedToId: caseRecord.assignedToId },
        newValue: { assignedToId: body.assignedToId ?? null },
        ipAddress,
        userAgent,
      });
    }

    if (complaintChanged || noteChanged || narrativeChanged) {
      await recordAudit({
        caseId: id,
        actor,
        action: AUDIT_ACTIONS.INFORMATION_ADDED,
        entityType: 'Case',
        entityId: id,
        summary: narrativeChanged
          ? `${user.fullName} completed the patient statement`
          : `${user.fullName} updated the case record`,
        previousValue: {
          chiefComplaint: caseRecord.chiefComplaint,
          patientNarrative: caseRecord.patientNarrative,
          structuredNote: caseRecord.structuredNote,
        },
        newValue: {
          chiefComplaint: complaintChanged ? (body.chiefComplaint ?? null) : caseRecord.chiefComplaint,
          patientNarrative: narrativeChanged ? body.patientNarrative : caseRecord.patientNarrative,
          structuredNote: noteChanged ? (body.structuredNote ?? null) : caseRecord.structuredNote,
        },
        metadata: { triageOverride: isTriageOverride },
        ipAddress,
        userAgent,
      });
    }

    return ok({
      case: updated,
      triageCategory: updated.triageCategory as TriageCategory,
      priority: updated.priority,
      priorityFromCategory: CATEGORY_TO_PRIORITY[updated.triageCategory as TriageCategory],
    });
  },
);

/**
 * Load the case and enforce facility scoping. A refused attempt is recorded as
 * UNAUTHORIZED_ACCESS_ATTEMPT so probing for other facilities' cases is visible.
 */
async function requireAccessibleCase(user: AuthUser, id: string) {
  const caseRecord = await prisma.case.findUnique({ where: { id }, select: caseSelect });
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
      'Case is outside the caller’s facility scope.',
    );
    throw forbidden(
      'This case belongs to another facility. You can only work on cases you are allowed to see.',
    );
  }

  return caseRecord;
}

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
