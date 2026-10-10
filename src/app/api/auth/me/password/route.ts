import 'server-only';

import { prisma } from '@/lib/prisma';
import { hashPassword, requireUser, verifyPassword } from '@/lib/auth';
import { recordAudit } from '@/lib/audit';
import { changePasswordSchema } from '@/lib/validation';
import { AUDIT_ACTIONS } from '@/lib/constants';
import { failure, getClientIp, getUserAgent, ok, parseBody, withApi } from '@/lib/api';

/**
 * POST /api/auth/me/password — change your own password.
 *
 * Requires the current password (re-authentication), hashes the new one with
 * bcrypt before it touches the database, and audits the change without ever
 * storing or echoing either value.
 */
export const POST = withApi(async (request: Request) => {
  const user = await requireUser();
  const body = await parseBody(request, changePasswordSchema);

  const row = await prisma.user.findUniqueOrThrow({
    where: { id: user.id },
    select: { passwordHash: true },
  });

  const currentMatches = await verifyPassword(body.currentPassword, row.passwordHash);
  if (!currentMatches) {
    return failure(401, 'UNAUTHORIZED', 'Your current password is incorrect.');
  }

  await prisma.user.update({
    where: { id: user.id },
    data: { passwordHash: await hashPassword(body.newPassword) },
  });

  await recordAudit({
    actor: { id: user.id, name: user.fullName, role: user.roleKey },
    action: AUDIT_ACTIONS.USER_UPDATED,
    entityType: 'User',
    entityId: user.id,
    summary: `${user.fullName} changed their password`,
    metadata: { selfService: true, field: 'password' },
    ipAddress: getClientIp(request),
    userAgent: getUserAgent(request),
  });

  return ok({ changed: true });
});

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
