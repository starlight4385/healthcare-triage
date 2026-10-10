import 'server-only';

import { prisma } from '@/lib/prisma';
import { requireUser, setSessionCookie } from '@/lib/auth';
import { recordAudit } from '@/lib/audit';
import { updateOwnProfileSchema } from '@/lib/validation';
import { AUDIT_ACTIONS, ROLES, type RoleKey } from '@/lib/constants';
import {
  badRequest,
  getClientIp,
  getUserAgent,
  ok,
  parseBody,
  withApi,
} from '@/lib/api';

/**
 * GET  /api/auth/me       — the signed-in user + capabilities (+ patient record)
 * PATCH /api/auth/me      — edit your OWN profile
 *
 * Profile editing is deliberately narrow: email and role never change here
 * (those are administration), and each role may only touch its own fields —
 * patient-only fields are rejected for staff and vice versa, with a 422, so a
 * crafted request cannot slip demographic data onto the wrong record.
 *
 * For a patient it also returns their linked patient record so the intake
 * wizard can prefill the details step from what the facility already knows —
 * a returning patient should not have to retype their demographics.
 */

const PATIENT_ONLY_FIELDS = ['age', 'ageUnit', 'gender', 'village', 'district', 'state'] as const;
const STAFF_ONLY_FIELDS = ['designation', 'registrationNo'] as const;

export const GET = withApi(async () => {
  const user = await requireUser();

  const patientProfile =
    user.roleKey === ROLES.PATIENT
      ? await prisma.patient.findUnique({
          where: { userId: user.id },
          select: {
            id: true,
            patientCode: true,
            facilityId: true,
            fullName: true,
            age: true,
            ageUnit: true,
            gender: true,
            phone: true,
            village: true,
            district: true,
            state: true,
            preferredLanguage: true,
          },
        })
      : null;

  return ok({
    user: {
      id: user.id,
      email: user.email,
      fullName: user.fullName,
      roleKey: user.roleKey,
      facilityId: user.facilityId,
      facilityName: user.facilityName,
      designation: user.designation,
      preferredLanguage: user.preferredLanguage,
      isDemoUser: user.isDemoUser,
    },
    capabilities: user.capabilities,
    patientProfile,
  });
});

export const PATCH = withApi(async (request: Request) => {
  const user = await requireUser();
  const body = await parseBody(request, updateOwnProfileSchema);
  const isPatient = user.roleKey === ROLES.PATIENT;

  // Role-scoped field guards (see file header).
  if (!isPatient && PATIENT_ONLY_FIELDS.some((f) => body[f] !== undefined)) {
    throw badRequest('Those fields belong to the patient record and cannot be set on a staff account.');
  }
  if (isPatient && STAFF_ONLY_FIELDS.some((f) => body[f] !== undefined)) {
    throw badRequest('Those fields belong to professional accounts.');
  }

  const previous = await prisma.user.findUniqueOrThrow({
    where: { id: user.id },
    select: { fullName: true, phone: true, preferredLanguage: true, designation: true, registrationNo: true },
  });

  const updated = await prisma.user.update({
    where: { id: user.id },
    data: {
      ...(body.fullName !== undefined ? { fullName: body.fullName } : {}),
      ...(body.phone !== undefined ? { phone: body.phone } : {}),
      ...(body.preferredLanguage !== undefined ? { preferredLanguage: body.preferredLanguage } : {}),
      ...(!isPatient && body.designation !== undefined ? { designation: body.designation } : {}),
      ...(!isPatient && body.registrationNo !== undefined ? { registrationNo: body.registrationNo } : {}),
    },
    select: { id: true, email: true, fullName: true, roleKey: true, facilityId: true },
  });

  // The session token carries the display name and language; keep it in sync.
  await setSessionCookie({
    sub: updated.id,
    email: updated.email,
    role: updated.roleKey as RoleKey,
    name: updated.fullName,
    facilityId: updated.facilityId,
  });

  if (isPatient) {
    const patient = await prisma.patient.findUnique({ where: { userId: user.id } });
    if (patient) {
      await prisma.patient.update({
        where: { id: patient.id },
        data: {
          ...(body.fullName !== undefined ? { fullName: body.fullName } : {}),
          ...(body.phone !== undefined ? { phone: body.phone } : {}),
          ...(body.preferredLanguage !== undefined
            ? { preferredLanguage: body.preferredLanguage }
            : {}),
          ...(body.age !== undefined ? { age: body.age } : {}),
          ...(body.ageUnit !== undefined ? { ageUnit: body.ageUnit ?? 'years' } : {}),
          ...(body.gender !== undefined ? { gender: body.gender } : {}),
          ...(body.village !== undefined ? { village: body.village } : {}),
          ...(body.district !== undefined ? { district: body.district } : {}),
          ...(body.state !== undefined ? { state: body.state } : {}),
        },
      });
    }
  }

  await recordAudit({
    actor: { id: user.id, name: user.fullName, role: user.roleKey },
    action: AUDIT_ACTIONS.USER_UPDATED,
    entityType: 'User',
    entityId: user.id,
    summary: `${user.fullName} updated their own profile`,
    previousValue: previous,
    newValue: {
      fullName: updated.fullName,
      preferredLanguage: body.preferredLanguage ?? previous.preferredLanguage,
    },
    metadata: { selfService: true },
    ipAddress: getClientIp(request),
    userAgent: getUserAgent(request),
  });

  return ok({ user: { id: updated.id, fullName: updated.fullName, roleKey: updated.roleKey } });
});

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
