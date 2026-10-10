import { redirect } from 'next/navigation';

import { getCurrentUser } from '@/lib/auth';
import { listCases, type CaseScope } from '@/server/queries';
import { CaseQueue } from '@/components/case/case-queue';

/**
 * /cases — the triage queue.
 *
 * The scope is decided HERE, on the server, from the caller's capabilities —
 * never from the query string. A facility-scoped role sees its own facility; an
 * oversight role sees every facility; a patient (who is routed to the portal)
 * would only ever see their own cases.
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
  const urgentOnly = first(sp.urgent) === 'true';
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
    urgentOnly,
    take: 100,
    sort: 'recent',
  });

  return (
    <CaseQueue
      rows={cases}
      total={total}
      title="Triage queue"
      description={`Cases waiting to be routed and reviewed${
        canReadAll ? ' across every facility' : ` at ${user.facilityName ?? 'your facility'}`
      }.`}
      canCreate={user.capabilities.includes('case:create')}
      initialFilters={{ status, category, q: search, mine, urgent: urgentOnly }}
    />
  );
}

export const dynamic = 'force-dynamic';
