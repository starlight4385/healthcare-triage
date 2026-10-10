import 'server-only';
import { requireUser } from '@/lib/auth';
import { getMedicalOfficerDashboard } from '@/server/queries';
import { ok, withApi } from '@/lib/api';
import { ROLE_LABELS } from '@/lib/constants';

/**
 * GET /api/dashboard/medical-officer?days=30
 *
 * Facility oversight analytics. `days` windows the trend series; it is clamped
 * to 7–180 so a crafted query can never ask for an unbounded aggregation, and
 * an unparseable value falls back to the default rather than erroring — the
 * dashboard should always render.
 *
 * The aggregations select a minimal field set (no patient identifiers), so the
 * analytics surface cannot leak personal data. `roleLabels` is returned so the
 * UI renders role names from the single label map instead of hardcoding them.
 */

const DEFAULT_DAYS = 30;
const MIN_DAYS = 7;
const MAX_DAYS = 180;

export const GET = withApi(async (request: Request) => {
  const user = await requireUser();

  const raw = new URL(request.url).searchParams.get('days');
  const parsed = raw === null ? Number.NaN : Number.parseInt(raw, 10);
  const requested = Number.isFinite(parsed) ? parsed : DEFAULT_DAYS;
  const days = Math.min(MAX_DAYS, Math.max(MIN_DAYS, requested));

  const data = await getMedicalOfficerDashboard(user, days);

  return ok({
    ...data,
    window: { days, requested },
    roleLabels: ROLE_LABELS,
  });
});

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
