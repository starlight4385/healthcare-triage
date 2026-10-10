import 'server-only';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { hashPassword, requireCapability } from '@/lib/auth';
import { recordAudit } from '@/lib/audit';
import { AUDIT_ACTIONS } from '@/lib/constants';
import { createUserSchema } from '@/lib/validation';
import {
  ApiError,
  ERROR_CODES,
  conflict,
  created,
  getClientIp,
  getUserAgent,
  ok,
  parseBody,
  parseQuery,
  withApi,
} from '@/lib/api';

/**
 * GET  /api/users    — account list for the administrator console.
 * POST /api/users    — create an account.
 *
 * `passwordHash` is NEVER selected or returned. The select lists below are
 * explicit allow-lists rather than `omit`, so a new sensitive column added to
 * the schema cannot leak through this endpoint by default.
 *
 * Passwords are hashed with bcrypt (cost 12) before they touch the database,
 * and the plaintext is never logged or audited.
 */

const querySchema = z.object({
  search: z.string().trim().max(120).optional(),
  roleKey: z.string().trim().max(40).optional(),
  facilityId: z.string().trim().max(60).optional(),
});

const USER_SELECT = {
  id: true,
  fullName: true,
  email: true,
  roleKey: true,
  phone: true,
  designation: true,
  registrationNo: true,
  preferredLanguage: true,
  facilityId: true,
  facility: { select: { id: true, name: true, code: true } },
  isActive: true,
  isDemoUser: true,
  lastLoginAt: true,
  createdAt: true,
  updatedAt: true,
} as const;

export const GET = withApi(async (request: Request) => {
  await requireCapability('user:manage');
  const { search, roleKey, facilityId } = parseQuery(request, querySchema);

  const users = await prisma.user.findMany({
    where: {
      ...(roleKey ? { roleKey } : {}),
      ...(facilityId ? { facilityId } : {}),
      ...(search
        ? {
            OR: [
              { fullName: { contains: search } },
              { email: { contains: search } },
              { designation: { contains: search } },
            ],
          }
        : {}),
    },
    orderBy: [{ isActive: 'desc' }, { fullName: 'asc' }],
    take: 300,
    select: USER_SELECT,
  });

  return ok({ users, count: users.length });
});

export const POST = withApi(async (request: Request) => {
  const actor = await requireCapability('user:manage');
  const body = await parseBody(request, createUserSchema);

  const existing = await prisma.user.findUnique({
    where: { email: body.email },
    select: { id: true },
  });
  if (existing) {
    throw conflict('An account with that email address already exists.');
  }

  const role = await prisma.role.findUnique({ where: { key: body.roleKey }, select: { id: true } });
  if (!role) {
    throw new ApiError(422, ERROR_CODES.VALIDATION_FAILED, 'Select a valid role.', {
      fieldErrors: { roleKey: ['That role does not exist.'] },
    });
  }

  if (body.facilityId) {
    const facility = await prisma.facility.findUnique({
      where: { id: body.facilityId },
      select: { id: true, isActive: true },
    });
    if (!facility) {
      throw new ApiError(422, ERROR_CODES.VALIDATION_FAILED, 'Select a valid facility.', {
        fieldErrors: { facilityId: ['That facility does not exist.'] },
      });
    }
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
    select: USER_SELECT,
  });

  await recordAudit({
    actor: { id: actor.id, name: actor.fullName, role: actor.roleKey },
    action: AUDIT_ACTIONS.USER_CREATED,
    entityType: 'User',
    entityId: user.id,
    summary: `${actor.fullName} created a ${body.roleKey.replace(/_/g, ' ').toLowerCase()} account for ${user.fullName}`,
    previousValue: null,
    newValue: {
      id: user.id,
      email: user.email,
      fullName: user.fullName,
      roleKey: user.roleKey,
      facilityId: user.facilityId,
      designation: user.designation,
      isActive: user.isActive,
    },
    metadata: { passwordSet: true, isDemoUser: false },
    ipAddress: getClientIp(request),
    userAgent: getUserAgent(request),
  });

  return created({ user });
});

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
