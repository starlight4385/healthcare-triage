import 'server-only';

import { prisma } from '@/lib/prisma';
import { hashPassword, requireCapability } from '@/lib/auth';
import { recordAudit } from '@/lib/audit';
import { registerSchema } from '@/lib/validation';
import { AUDIT_ACTIONS } from '@/lib/constants';
import { badRequest, conflict, created, withApi, parseBody, getClientIp, getUserAgent } from '@/lib/api';

/**
 * POST /api/auth/register
 *
 * Creates a staff account. Only holders of `user:manage` (administrators) may
 * do this — there is no public self-registration, so a patient cannot mint
 * themselves a clinical role.
 *
 * The password is hashed before it touches the database, and the hash is never
 * echoed back in the response.
 */
export const POST = withApi(async (request: Request) => {
  const actor = await requireCapability('user:manage');
  const body = await parseBody(request, registerSchema);

  const existing = await prisma.user.findUnique({
    where: { email: body.email },
    select: { id: true },
  });
  if (existing) {
    throw conflict('An account with that email already exists.');
  }

  if (body.facilityId) {
    const facility = await prisma.facility.findUnique({
      where: { id: body.facilityId },
      select: { id: true, isActive: true },
    });
    if (!facility) throw badRequest('That facility does not exist.');
    if (!facility.isActive) throw badRequest('That facility is not active.');
  }

  const passwordHash = await hashPassword(body.password);

  const user = await prisma.user.create({
    data: {
      email: body.email,
      passwordHash,
      fullName: body.fullName,
      roleKey: body.roleKey,
      facilityId: body.facilityId ?? null,
      phone: body.phone ?? null,
      designation: body.designation ?? null,
      registrationNo: body.registrationNo ?? null,
      preferredLanguage: body.preferredLanguage,
      isActive: true,
    },
    select: {
      id: true,
      email: true,
      fullName: true,
      roleKey: true,
      facilityId: true,
      designation: true,
      preferredLanguage: true,
      isActive: true,
      createdAt: true,
    },
  });

  await recordAudit({
    actor: { id: actor.id, name: actor.fullName, role: actor.roleKey },
    action: AUDIT_ACTIONS.USER_CREATED,
    entityType: 'User',
    entityId: user.id,
    summary: `Created ${body.roleKey.replace(/_/g, ' ').toLowerCase()} account for ${user.fullName}`,
    newValue: {
      email: user.email,
      fullName: user.fullName,
      roleKey: user.roleKey,
      facilityId: user.facilityId,
      isActive: user.isActive,
    },
    metadata: { createdBy: actor.fullName },
    ipAddress: getClientIp(request),
    userAgent: getUserAgent(request),
  });

  return created({ user });
});

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
