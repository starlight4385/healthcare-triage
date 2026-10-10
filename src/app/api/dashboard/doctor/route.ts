import 'server-only';
import { requireUser } from '@/lib/auth';
import { getDoctorDashboard } from '@/server/queries';
import { ok, withApi } from '@/lib/api';

/**
 * GET /api/dashboard/doctor
 *
 * Doctor review queue, referrals raised from this facility and follow-ups due.
 * The endpoint returns queue data only; no diagnosis, no treatment suggestion.
 */
export const GET = withApi(async () => {
  const user = await requireUser();
  const data = await getDoctorDashboard(user);
  return ok(data);
});

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
