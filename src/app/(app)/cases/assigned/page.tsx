import { redirect } from 'next/navigation';

import { getCurrentUser } from '@/lib/auth';
import { listCases } from '@/server/queries';
import { CaseQueue } from '@/components/case/case-queue';

/**
 * /cases/assigned — the reviewer's own worklist.
 *
 * The scope is `assigned`: the case is assigned to the signed-in user. Filters
 * (status, category, search) still apply, but the scope toggle is fixed so the
 * worklist can never silently widen to the whole facility.
 */

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

function first(value: string | string[] | undefined): string | undefined {
  if (Array.isArray(value)) return value[0];
  return value;
}

export default async function AssignedCasesPage({ searchParams }: { searchParams: SearchParams }) {
  const user = await getCurrentUser();
  if (!user) redirect('/login');

  const sp = await searchParams;
  const status = first(sp.status)?.trim() || undefined;
  const category = first(sp.category)?.trim() || undefined;
  const search = first(sp.q)?.trim() || undefined;
  const urgentOnly = first(sp.urgent) === 'true';

  const { cases, total } = await listCases({
    scope: 'assigned',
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
      title="Assigned to me"
      description={`Cases currently assigned to ${user.fullName}. Assignment changes are recorded in the case audit history.`}
      canCreate={false}
      lockMine
      initialFilters={{ status, category, q: search, mine: true, urgent: urgentOnly }}
    />
  );
}

export const dynamic = 'force-dynamic';
