import { redirect } from 'next/navigation';
import Link from 'next/link';
import { Clock, Flame, ShieldAlert, Stethoscope } from 'lucide-react';

import { getCurrentUser } from '@/lib/auth';
import { listCases, type CaseScope } from '@/server/queries';
import { CaseQueue } from '@/components/case/case-queue';
import { TRIAGE_CATEGORY } from '@/lib/constants';

export const metadata = {
  title: 'Emergency Department (Casualty & Resuscitation)',
};

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

function first(value: string | string[] | undefined): string | undefined {
  if (Array.isArray(value)) return value[0];
  return value;
}

export default async function EmergencyDepartmentPage({ searchParams }: { searchParams: SearchParams }) {
  const user = await getCurrentUser();
  if (!user) redirect('/login');

  const sp = await searchParams;
  const status = first(sp.status)?.trim() || undefined;
  const category = first(sp.category)?.trim() || undefined;
  const search = first(sp.q)?.trim() || undefined;
  const mine = first(sp.mine) === 'true';

  const canReadAll = user.capabilities.includes('case:read:all');
  const scope: CaseScope = mine ? 'assigned' : canReadAll ? 'all' : 'facility';

  // Fetch all Emergency cases (Red / URGENT and Orange)
  const { cases, total } = await listCases({
    scope,
    userId: user.id,
    facilityId: user.facilityId,
    statuses: status ? [status] : undefined,
    categories: category ? [category] : undefined,
    search,
    urgentOnly: true, // queries both URGENT and ORANGE
    take: 100,
    sort: 'recent',
  });

  const redCount = cases.filter((c) => c.triageCategory === TRIAGE_CATEGORY.URGENT).length;
  const orangeCount = cases.filter((c) => c.triageCategory === TRIAGE_CATEGORY.ORANGE).length;

  return (
    <div className="space-y-5">
      {/* Emergency Header Banner */}
      <div className="relative overflow-hidden rounded-2xl border border-red-500/30 bg-gradient-to-r from-red-950/40 via-orange-950/20 to-background p-5 shadow-lg">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3.5">
            <div className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-red-500/20 text-red-500 ring-1 ring-red-500/40 shadow-inner">
              <ShieldAlert className="size-6 animate-pulse" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="inline-flex items-center gap-1.5 rounded-full bg-red-500/15 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-red-600 dark:text-red-400 ring-1 ring-inset ring-red-500/30">
                  <span className="size-1.5 rounded-full bg-red-500 animate-ping" />
                  Direct Fast-Track
                </span>
                <span className="text-xs font-medium text-muted-foreground">
                  Bypasses OPD Queue
                </span>
              </div>
              <h1 className="mt-1 text-xl font-bold tracking-tight text-foreground sm:text-2xl">
                Emergency Department (Casualty & Resuscitation)
              </h1>
              <p className="mt-1 max-w-2xl text-xs text-muted-foreground leading-relaxed">
                Cases flagged with acute physiological distress or life-threatening red flags.
                Priority 1 (Red &lt; 5 min) and Priority 2 (Orange &lt; 15 min) cases are routed directly here for immediate resuscitation and clinician intervention.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 sm:self-start">
            <Link
              href="/cases/new"
              className="inline-flex items-center gap-1.5 rounded-xl bg-red-600 px-3.5 py-2 text-xs font-semibold text-white shadow-xs hover:bg-red-700 transition-colors"
            >
              <Flame className="size-3.5" />
              <span>Register Emergency Case</span>
            </Link>
          </div>
        </div>

        {/* Emergency Triage KPI Strip */}
        <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-4 border-t border-red-500/20 pt-4">
          <div className="rounded-xl border border-red-500/20 bg-red-500/5 p-3">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold text-red-600 dark:text-red-400">🔴 Immediate (Red)</span>
              <span className="text-[10px] font-medium text-muted-foreground">&lt; 5 min</span>
            </div>
            <div className="mt-1 flex items-baseline gap-2">
              <span className="text-2xl font-bold tabular-nums tracking-tight text-foreground">{redCount}</span>
              <span className="text-[11px] text-muted-foreground">critical cases</span>
            </div>
          </div>

          <div className="rounded-xl border border-orange-500/20 bg-orange-500/5 p-3">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold text-orange-600 dark:text-orange-400">🟠 Very Urgent (Orange)</span>
              <span className="text-[10px] font-medium text-muted-foreground">&lt; 15 min</span>
            </div>
            <div className="mt-1 flex items-baseline gap-2">
              <span className="text-2xl font-bold tabular-nums tracking-tight text-foreground">{orangeCount}</span>
              <span className="text-[11px] text-muted-foreground">urgent cases</span>
            </div>
          </div>

          <div className="rounded-xl border border-border/70 bg-card/60 p-3">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold text-foreground">Clinical Routing</span>
              <Clock className="size-3 text-muted-foreground" />
            </div>
            <div className="mt-1">
              <span className="text-sm font-bold text-foreground">Crash Room / Casualty</span>
              <span className="block text-[10px] text-muted-foreground">Zero OPD wait time</span>
            </div>
          </div>

          <div className="rounded-xl border border-border/70 bg-card/60 p-3">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold text-foreground">Attending Team</span>
              <Stethoscope className="size-3 text-muted-foreground" />
            </div>
            <div className="mt-1">
              <span className="text-sm font-bold text-foreground">Emergency Medical Team</span>
              <span className="block text-[10px] text-muted-foreground">24/7 Rapid Response</span>
            </div>
          </div>
        </div>
      </div>

      {/* Emergency Department Active Queue */}
      <CaseQueue
        rows={cases}
        total={total}
        title="Emergency Department Live Queue"
        description="Active cases requiring immediate medical evaluation. Sorted by highest urgency signal and response time target."
        canCreate={false}
        lockUrgent
        initialFilters={{ status, category, q: search, mine, urgent: true }}
      />
    </div>
  );
}

export const dynamic = 'force-dynamic';
