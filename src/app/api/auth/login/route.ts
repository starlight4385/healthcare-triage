import 'server-only';

import { prisma } from '@/lib/prisma';
import { setSessionCookie, verifyPassword } from '@/lib/auth';
import { recordAudit } from '@/lib/audit';
import { loginSchema } from '@/lib/validation';
import { AUDIT_ACTIONS, ROLE_HOME, type RoleKey } from '@/lib/constants';
import { failure, ok, withApi, parseBody, getClientIp, getUserAgent } from '@/lib/api';
import { enforceRateLimit } from '@/lib/rateLimit';

/**
 * POST /api/auth/login
 *
 * Email + password sign-in.
 *
 * Account enumeration is deliberately prevented: a missing account, a wrong
 * password and a disabled account all produce the SAME 401 message, and a
 * bcrypt comparison runs even when the email is unknown so the timing does not
 * reveal whether the account exists either. The only difference between the
 * cases is what lands in the audit log, which only staff with `audit:read` see.
 */
const TIMING_EQUALISER_HASH =
  '$2b$12$jxhOV1ufM513A34iWO1kM.F6GN5dDAFbt5iobzCWUiWtaTHYNSKde';

export const POST = withApi(async (request: Request) => {
  enforceRateLimit(
    request,
    { bucketName: 'auth-login', windowMs: 5 * 60 * 1000, maxRequests: 25 },
    'Too many sign-in attempts from this network. Please wait a few minutes before trying again.',
  );

  const body = await parseBody(request, loginSchema);
  const ipAddress = getClientIp(request);
  const userAgent = getUserAgent(request);

  const user = await prisma.user.findUnique({
    where: { email: body.email },
    include: { facility: { select: { name: true } } },
  });

  // Always run one comparison, even for an unknown email (see note above).
  const passwordMatches = await verifyPassword(
    body.password,
    user?.passwordHash ?? TIMING_EQUALISER_HASH,
  );

  if (!user || !user.isActive || !passwordMatches) {
    await recordAudit({
      actor: {
        id: user?.id ?? null,
        name: user?.fullName ?? body.email,
        role: user?.roleKey ?? null,
      },
      action: AUDIT_ACTIONS.LOGIN_FAILED,
      entityType: 'User',
      entityId: user?.id ?? null,
      summary: `Failed sign-in attempt for ${user?.fullName ?? body.email}`,
      metadata: { reason: !user ? 'unknown-account' : !user.isActive ? 'inactive-account' : 'bad-password' },
      ipAddress,
      userAgent,
    });

    return failure(401, 'UNAUTHORIZED', 'Email or password is incorrect.');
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
      action: AUDIT_ACTIONS.LOGIN,
      entityType: 'User',
      entityId: user.id,
      summary: `${user.fullName} signed in`,
      ipAddress,
      userAgent,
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
