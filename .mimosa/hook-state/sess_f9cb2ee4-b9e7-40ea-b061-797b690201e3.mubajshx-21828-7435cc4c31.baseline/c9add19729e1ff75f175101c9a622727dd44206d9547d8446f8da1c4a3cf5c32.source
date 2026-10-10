import { redirect } from 'next/navigation';

import { getCurrentUser } from '@/lib/auth';
import { listCases, type CaseScope } from '@/server/queries';
import { CaseQueue } from '@/components/case/case-queue';

/**
 * /cases/urgent — the urgent lane.
 *
 * `urgentOnly` is a preset, not a suggestion: the queue always loads with the
 * URGENT workflow category only. A reviewer can still narrow it further by
 * status or free-text search.
 */

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

function first(value: string | string[] | undefined): string | undefined {
  if (Array.isArray(value)) return value[0];
  return value;
}

export default async function UrgentCasesPage({ searchParams }: { searchParams: SearchParams }) {
  const user = await getCurrentUser();
  if (!user) redirect('/login');

  const sp = await searchParams;
  const status = first(sp.status)?.trim() || undefined;
  const category = first(sp.category)?.trim() || undefined;
  const search = first(sp.q)?.trim() || undefined;
  const mine = first(sp.mine) === 'true';

  const canReadAll = user.capabilities.includes('case:read:all');
  const scope: CaseScope = mine ? 'assigned' : canReadAll ? 'all' : 'facility';

  const { cases, total } = await listCases({
    scope,
    userId: user.id,
    facilityId: user.facilityId,
    statuses: status ? [status] : undefined,
    categories: category ? [category] : undefined,
    search,
    urgentOnly: true,
    take: 100,
    sort: 'recent',
  });

  return (
    <CaseQueue
      rows={cases}
      total={total}
      title="Urgent cases"
      description="Cases the deterministic safety layer placed in the urgent workflow category — configured warning signs were detected, so a qualified professional must review the information. A signal is not a diagnosis."
      canCreate={false}
      lockUrgent
      initialFilters={{ status, category, q: search, mine, urgent: true }}
    />
  );
}

export const dynamic = 'force-dynamic';
