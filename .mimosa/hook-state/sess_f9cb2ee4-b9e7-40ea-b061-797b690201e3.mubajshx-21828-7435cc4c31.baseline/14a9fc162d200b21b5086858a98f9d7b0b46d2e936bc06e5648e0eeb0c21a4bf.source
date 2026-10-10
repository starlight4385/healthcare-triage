import 'server-only';

import { clearSessionCookie, getSessionPayload } from '@/lib/auth';
import { recordAudit } from '@/lib/audit';
import { AUDIT_ACTIONS } from '@/lib/constants';
import { ok, withApi, getClientIp, getUserAgent } from '@/lib/api';

/**
 * POST /api/auth/logout
 *
 * Clears the session cookie. Signing out is always best-effort: the cookie is
 * removed even if the account was deleted or disabled in the meantime, and the
 * audit entry is recorded from the token itself (no database round trip), so
 * the endpoint can never fail because of a missing user row.
 */
export const POST = withApi(async (request: Request) => {
  const payload = await getSessionPayload();

  await clearSessionCookie();

  if (payload) {
    await recordAudit({
      actor: { id: payload.sub, name: payload.name, role: payload.role },
      action: AUDIT_ACTIONS.LOGOUT,
      entityType: 'User',
      entityId: payload.sub,
      summary: `${payload.name || payload.email} signed out`,
      ipAddress: getClientIp(request),
      userAgent: getUserAgent(request),
    });
  }

  return ok({ ok: true });
});

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
