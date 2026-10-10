import 'server-only';
import { z } from 'zod';

import { prisma } from '@/lib/prisma';
import { AuthorizationError, canAccessCase, requireUser, type AuthUser } from '@/lib/auth';
import { auditUnauthorizedAccess, recordAudit } from '@/lib/audit';
import { correctSymptomSchema } from '@/lib/validation';
import { AUDIT_ACTIONS, SOURCE } from '@/lib/constants';
import {
  conflict,
  created,
  forbidden,
  notFound,
  ok,
  parseBody,
  withApi,
  getClientIp,
  getUserAgent,
} from '@/lib/api';

/**
 * POST /api/cases/[id]/symptoms
 *
 * Two shapes, one rule: a correction NEVER overwrites the row it corrects.
 *
 *   add      { name, duration?, severity?, notes?, source? }
 *            → a verified Symptom attributed to the acting role
 *
 *   correct  { symptomId, name?, duration?, severity?, notes?, reason }
 *            → the original row is deactivated (isActive:false, kept forever)
 *              and a NEW row supersedes it, carrying the corrected values,
 *              the actor as source and a link back via `supersedesId`.
 *
 * The correction is recorded in the audit log with the previous and the new
 * values plus the reason the reviewer gave.
 */

const addSymptomSchema = z.object({
  name: z.string().trim().min(2, 'Enter the symptom as it was reported.').max(160, 'That name is too long.'),
  duration: z.string().trim().max(80).nullable().optional(),
  severity: z.enum(['MILD', 'MODERATE', 'SEVERE', 'UNKNOWN']).nullable().optional(),
  notes: z.string().trim().max(500).nullable().optional(),
  originalText: z.string().trim().max(500).nullable().optional(),
  /** Advisory only: provenance always follows the acting role when it can. */
  source: z.enum(['PATIENT', 'HEALTH_WORKER', 'NURSE', 'DOCTOR', 'MEDICAL_OFFICER']).optional(),
});

const ACTOR_SOURCES: string[] = [
  SOURCE.PATIENT,
  SOURCE.HEALTH_WORKER,
  SOURCE.NURSE,
  SOURCE.DOCTOR,
  SOURCE.MEDICAL_OFFICER,
];

function resolveSource(user: AuthUser, requested?: string): string {
  if (ACTOR_SOURCES.includes(user.roleKey)) return user.roleKey;
  if (requested && ACTOR_SOURCES.includes(requested)) return requested;
  return SOURCE.HEALTH_WORKER;
}

async function loadCase(user: AuthUser, caseId: string) {
  const caseRecord = await prisma.case.findUnique({
    where: { id: caseId },
    select: {
      id: true,
      caseCode: true,
      facilityId: true,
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
      'Symptom write attempted from outside the caller’s facility scope.',
    );
    throw forbidden('This case belongs to another facility.');
  }

  return caseRecord;
}

export const POST = withApi(
  async (request: Request, { params }: { params: Promise<{ id: string }> }) => {
    const { id } = await params;
    const user = await requireUser();
    const raw = await parseBody(request, z.record(z.string(), z.unknown()));
    const ipAddress = getClientIp(request);
    const userAgent = getUserAgent(request);
    const actor = { id: user.id, name: user.fullName, role: user.roleKey };

    const isCorrection =
      typeof raw.symptomId === 'string' && raw.symptomId.trim().length > 0;

    if (isCorrection && !user.capabilities.includes('case:correct-ai') && !user.capabilities.includes('case:add-information')) {
      throw new AuthorizationError(
        'Your role does not permit correcting case information.',
        'case:correct-ai',
      );
    }
    if (!isCorrection && !user.capabilities.includes('case:add-information')) {
      throw new AuthorizationError('Your role does not permit adding case information.', 'case:add-information');
    }

    // The sub-schema's ZodError is converted to a 422 with field errors by withApi.
    const parsed = isCorrection
      ? correctSymptomSchema.parse(raw)
      : addSymptomSchema.parse(raw);

    if (!isCorrection) {
      const values = parsed as z.infer<typeof addSymptomSchema>;
      await loadCase(user, id);

      const symptom = await prisma.symptom.create({
        data: {
          caseId: id,
          name: values.name,
          duration: values.duration ?? null,
          severity: values.severity ?? null,
          notes: values.notes ?? null,
          originalText: values.originalText ?? null,
          source: resolveSource(user, values.source),
          isVerified: true,
          verifiedById: user.id,
          verifiedAt: new Date(),
          isActive: true,
        },
      });

      await recordAudit({
        caseId: id,
        actor,
        action: AUDIT_ACTIONS.INFORMATION_ADDED,
        entityType: 'Symptom',
        entityId: symptom.id,
        summary: `${user.fullName} recorded symptom "${symptom.name}"`,
        newValue: {
          name: symptom.name,
          duration: symptom.duration,
          severity: symptom.severity,
          notes: symptom.notes,
          source: symptom.source,
          isVerified: true,
        },
        ipAddress,
        userAgent,
      });

      return created({ symptom });
    }

    const values = parsed as z.infer<typeof correctSymptomSchema>;
    await loadCase(user, id);

    const original = await prisma.symptom.findFirst({
      where: { id: values.symptomId, caseId: id },
    });
    if (!original) throw notFound('That symptom entry does not belong to this case.');
    if (!original.isActive) {
      throw conflict(
        'That symptom entry has already been corrected. Correct the current entry instead.',
      );
    }

    const correctedValues = {
      name: values.name ?? original.name,
      duration: values.duration === undefined ? original.duration : values.duration,
      severity: values.severity === undefined ? original.severity : values.severity,
      notes: values.notes === undefined ? original.notes : values.notes,
    };

    const correction = await prisma.$transaction(async (tx) => {
      // Soft-supersede: the original row stays on the record, just inactive.
      await tx.symptom.update({
        where: { id: original.id },
        data: { isActive: false },
      });
      return tx.symptom.create({
        data: {
          caseId: id,
          name: correctedValues.name,
          duration: correctedValues.duration,
          severity: correctedValues.severity,
          notes: correctedValues.notes,
          source: resolveSource(user),
          originalText: original.originalText,
          isVerified: true,
          verifiedById: user.id,
          verifiedAt: new Date(),
          isActive: true,
          supersedesId: original.id,
        },
      });
    });

    await recordAudit({
      caseId: id,
      actor,
      action: AUDIT_ACTIONS.INFORMATION_CORRECTED,
      entityType: 'Symptom',
      entityId: correction.id,
      summary: `${user.fullName} corrected symptom "${original.name}" (reason: ${values.reason})`,
      previousValue: {
        id: original.id,
        name: original.name,
        duration: original.duration,
        severity: original.severity,
        notes: original.notes,
        source: original.source,
        isVerified: original.isVerified,
      },
      newValue: {
        id: correction.id,
        name: correction.name,
        duration: correction.duration,
        severity: correction.severity,
        notes: correction.notes,
        source: correction.source,
        isVerified: correction.isVerified,
        supersedesId: original.id,
      },
      metadata: { reason: values.reason, supersededId: original.id },
      ipAddress,
      userAgent,
    });

    return ok({ symptom: correction, supersededId: original.id });
  },
);

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
