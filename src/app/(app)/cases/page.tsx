import { redirect } from 'next/navigation';

import { getCurrentUser } from '@/lib/auth';
import { listCases, type CaseScope } from '@/server/queries';
import { CaseQueue } from '@/components/case/case-queue';

/**
 * /cases — the OPD Triage Queue.
 *
 * Clinically partitioned: Red (Immediate) and Orange (Very Urgent) life threats
 * bypass this queue and go directly to /emergency (Emergency Department).
 * This queue handles Track 2: OPD outpatient review (Yellow, Green, and Blue).
 */

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

function first(value: string | string[] | undefined): string | undefined {
  if (Array.isArray(value)) return value[0];
  return value;
}

export default async function CasesPage({ searchParams }: { searchParams: SearchParams }) {
  const user = await getCurrentUser();
  if (!user) redirect('/login');

  const sp = await searchParams;
  const status = first(sp.status)?.trim() || undefined;
  const category = first(sp.category)?.trim() || undefined;
  const search = first(sp.q)?.trim() || undefined;
  const mine = first(sp.mine) === 'true';

  const canReadAll = user.capabilities.includes('case:read:all');
  const scope: CaseScope = mine ? 'assigned' : canReadAll ? 'all' : 'facility';

  // Fetch OPD cases (excluding Red & Orange) and count active emergencies in parallel
  const [{ cases, total }, { total: emergencyCount }] = await Promise.all([
    listCases({
      scope,
      userId: user.id,
      facilityId: user.facilityId,
      statuses: status ? [status] : undefined,
      categories: category ? [category] : undefined,
      search,
      opdOnly: true, // EXCLUDE Red & Orange from OPD Triage Queue
      take: 100,
      sort: 'recent',
    }),
    listCases({
      scope,
      userId: user.id,
      facilityId: user.facilityId,
      emergencyOnly: true, // Query count of emergencies for top banner
      take: 1,
    }),
  ]);

  return (
    <CaseQueue
      rows={cases}
      total={total}
      title="OPD Triage Queue"
      description={`Outpatient cases waiting for priority review and clinical routing${
        canReadAll ? ' across all facilities' : ` at ${user.facilityName ?? 'your facility'}`
      }. Acute red and orange emergencies bypass this queue directly to the Emergency Department.`}
      canCreate={user.capabilities.includes('case:create')}
      initialFilters={{ status, category, q: search, mine }}
      opdOnly={true}
      emergencyCount={emergencyCount}
    />
  );
}

export const dynamic = 'force-dynamic';
