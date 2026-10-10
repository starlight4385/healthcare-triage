import 'server-only';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { setSessionCookie } from '@/lib/auth';
import { recordAudit } from '@/lib/audit';
import { isDemoModeEnabled } from '@/lib/demo';
import { AUDIT_ACTIONS, ROLE_HOME, type RoleKey } from '@/lib/constants';
import { failure, ok, withApi, getClientIp, getUserAgent } from '@/lib/api';

const schema = z.object({
  role: z.enum([
    'HEALTH_WORKER',
    'NURSE',
    'DOCTOR',
    'MEDICAL_OFFICER',
    'SYSTEM_ADMIN',
  ]).optional(),
  email: z.string().email().optional(),
});

/**
 * POST /api/auth/demo-login
 *
 * Signs in as the synthetic demo account for a role so the hackathon demo can
 * move between dashboards in one click.
 *
 * Safety properties:
 *  - Fails closed: refuses unless DEMO_MODE is exactly "true".
 *  - Only ever selects users explicitly flagged `isDemoUser`, so a real account
 *    can never be reached through this endpoint, whatever its email.
 *  - Issues the same session as a normal login and records the sign-in in the
 *    audit log, so demo activity is fully traceable.
 */
export const POST = withApi(async (request: Request) => {
  if (!isDemoModeEnabled()) {
    return failure(
      403,
      'FORBIDDEN',
      'Demo mode is disabled. Sign in with your work account.',
    );
  }

  const body = await request.json().catch(() => null);
  const parsed = schema.safeParse(body);
  if (!parsed.success || (!parsed.data.role && !parsed.data.email)) {
    return failure(422, 'VALIDATION_FAILED', 'Select a valid demo account or role.');
  }

  const user = await prisma.user.findFirst({
    where: {
      ...(parsed.data.email ? { email: parsed.data.email } : { roleKey: parsed.data.role }),
      isDemoUser: true,
      isActive: true,
    },
    orderBy: { createdAt: 'asc' },
    include: { facility: { select: { name: true } } },
  });

  if (!user) {
    return failure(
      404,
      'NOT_FOUND',
      'That demo account has not been created yet. Run the database seed to load the synthetic demo data.',
    );
  }

  await setSessionCookie({
    sub: user.id,
    email: user.email,
    role: user.roleKey as RoleKey,
    name: user.fullName,
    facilityId: user.facilityId,
  });

  // Parallelize database write operations for fast response
  await Promise.all([
    prisma.user.update({
      where: { id: user.id },
      data: { lastLoginAt: new Date() },
    }),
    recordAudit({
      actor: { id: user.id, name: user.fullName, role: user.roleKey },
      action: AUDIT_ACTIONS.DEMO_ROLE_SWITCHED,
      entityType: 'User',
      entityId: user.id,
      summary: `Demo sign-in as ${user.roleKey.replace(/_/g, ' ').toLowerCase()}`,
      ipAddress: getClientIp(request),
      userAgent: getUserAgent(request),
    }),
  ]);

  return ok({
    user: {
      id: user.id,
      fullName: user.fullName,
      roleKey: user.roleKey,
      facilityName: user.facility?.name ?? null,
    },
    redirectTo: ROLE_HOME[user.roleKey as RoleKey] ?? '/dashboard',
  });
});

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export type DemoLoginResponse = NextResponse;
