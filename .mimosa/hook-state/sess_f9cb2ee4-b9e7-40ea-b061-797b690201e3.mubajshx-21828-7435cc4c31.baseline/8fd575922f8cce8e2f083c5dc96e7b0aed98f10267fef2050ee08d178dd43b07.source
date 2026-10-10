import 'server-only';
import { requireUser } from '@/lib/auth';
import { getNurseDashboard } from '@/server/queries';
import { ok, withApi } from '@/lib/api';

/**
 * GET /api/dashboard/nurse
 *
 * Nurse worklist: cases assigned to the caller, cases under nurse review, and
 * the urgent queue. Nothing here is clinical advice — it is queue information
 * for a qualified professional.
 */
export const GET = withApi(async () => {
  const user = await requireUser();
  const data = await getNurseDashboard(user);
  return ok(data);
});

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
