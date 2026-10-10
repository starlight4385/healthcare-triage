import 'server-only';

import { Prisma } from '@prisma/client';

import { prisma } from '@/lib/prisma';
import { hashPassword } from '@/lib/auth';
import { recordAudit } from '@/lib/audit';
import { signupSchema } from '@/lib/validation';
import { AUDIT_ACTIONS } from '@/lib/constants';
import {
  badRequest,
  conflict,
  created,
  getClientIp,
  getUserAgent,
  parseBody,
  withApi,
} from '@/lib/api';

/**
 * POST /api/auth/signup — public self-service registration, STAFF ONLY.
 *
 * Since the 2026-10-09 workflow change patients have no accounts and no
 * portal: a health worker opens every case at intake and a nurse approves it.
 * HEALTH_WORKER / NURSE / DOCTOR may request an account here; it is created
 * with isActive=false and waits for administrator approval. No session cookie
 * is ever issued by this route.
 *
 * SYSTEM_ADMIN / MEDICAL_OFFICER are rejected by signupSchema (422), and
 * PATIENT is rejected too — a crafted request can never mint an
 * administrator-level role or a patient login.
 */
export const POST = withApi(async (request: Request) => {
  const body = await parseBody(request, signupSchema);
  const ipAddress = getClientIp(request);
  const userAgent = getUserAgent(request);

  // Email uniqueness before the unique constraint, so the user gets a friendly
  // 409 instead of a 500. signupSchema lowercases the email, and every other
  // write path does the same, so an exact compare covers case differences.
  const existing = await prisma.user.findUnique({
    where: { email: body.email },
    select: { id: true },
  });
  if (existing) {
    throw conflict('An account with this email already exists. Try signing in instead.');
  }

  // Professionals must point at a real, active facility.
  if (!body.facilityId) throw badRequest('Select your facility.');
  const facility = await prisma.facility.findUnique({
    where: { id: body.facilityId },
    select: { id: true, name: true, isActive: true },
  });
  if (!facility) throw badRequest('That facility does not exist.');
  if (!facility.isActive) throw badRequest('That facility is not active.');

  const passwordHash = await hashPassword(body.password);

  try {
    const user = await prisma.user.create({
      data: {
        email: body.email,
        passwordHash,
        fullName: body.fullName,
        roleKey: body.roleKey,
        facilityId: body.facilityId,
        designation: body.designation ?? null,
        registrationNo: body.registrationNo ?? null,
        phone: body.phone ?? null,
        preferredLanguage: body.preferredLanguage,
        isActive: false,
        isDemoUser: false,
      },
      select: { id: true, fullName: true, roleKey: true },
    });

    await recordAudit({
      actor: { id: user.id, name: user.fullName, role: user.roleKey },
      action: AUDIT_ACTIONS.USER_CREATED,
      entityType: 'User',
      entityId: user.id,
      summary: `${user.fullName} requested a professional account (pending approval)`,
      newValue: { email: body.email, roleKey: user.roleKey, facilityId: body.facilityId },
      metadata: { via: 'SELF_SIGNUP', pendingApproval: true },
      ipAddress,
      userAgent,
    });

    return created({ pendingApproval: true, roleKey: user.roleKey, facilityName: facility.name });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
      if (String(error.meta?.target ?? '').includes('email')) {
        throw conflict('An account with this email already exists. Try signing in instead.');
      }
    }
    throw error;
  }
});

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';