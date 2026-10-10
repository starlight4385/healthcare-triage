import 'server-only';
import { AuthorizationError, requireUser } from '@/lib/auth';
import { getAdminDashboard } from '@/server/queries';
import { canAny } from '@/lib/permissions';
import { ok, withApi } from '@/lib/api';

/**
 * GET /api/dashboard/admin
 *
 * System overview for administrators. Two different roles legitimately need
 * this page — a governance viewer (`analytics:read`) and the administrator who
 * manages accounts (`user:manage`) — so either capability is accepted.
 */
export const GET = withApi(async () => {
  const user = await requireUser();

  if (!canAny(user.capabilities, ['analytics:read', 'user:manage'])) {
    throw new AuthorizationError(
      'Your role does not permit this action.',
      'analytics:read',
    );
  }

  const data = await getAdminDashboard();
  return ok(data);
});

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
