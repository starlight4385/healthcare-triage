import 'server-only';
import { requireUser } from '@/lib/auth';
import { getHealthWorkerDashboard } from '@/server/queries';
import { ok, withApi } from '@/lib/api';

/**
 * GET /api/dashboard/health-worker
 *
 * Intake desk: what came in, what is waiting for screening, what is urgent.
 * The read itself lives in `src/server/queries.ts` so the REST payload and the
 * server-rendered dashboard page can never disagree.
 */
export const GET = withApi(async () => {
  const user = await requireUser();
  const data = await getHealthWorkerDashboard(user);
  return ok(data);
});

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
