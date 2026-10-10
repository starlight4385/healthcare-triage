import 'server-only';
import Link from 'next/link';
import {
  AlertTriangle,
  BarChart3,
  Building2,
  CalendarClock,
  CalendarDays,
  ClipboardList,
  Clock,
  Share2,
  Timer,
  TrendingUp,
} from 'lucide-react';
import type { AuthUser } from '@/lib/auth';
import { getMedicalOfficerDashboard } from '@/server/queries';
import { Panel } from '@/components/ui/card';
import { StatCard } from '@/components/ui/stat-card';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { percent } from '@/lib/utils';
import {
  FACILITY_TYPE_LABELS,
  ROLE_LABELS,
  URGENCY_SIGNAL_STATEMENT,
  type FacilityType,
} from '@/lib/constants';
import { AnalyticsCharts, DayRangeSelector, volumeSeries } from './analytics-charts';
import { CategoryNotDiagnosisNote, DashboardHeader, PrivacyNote, formatMinutes } from './shared';

/**
 * MEDICAL OFFICER DASHBOARD
 * -------------------------
 * Facility oversight: workload, urgency, referral flow and review turnaround.
 *
 * Everything on this screen is aggregated. The query behind it selects a
 * minimal field set with no patient identifiers, so the oversight view can
 * never be used to look up an individual.
 */
export async function MedicalOfficerDashboard({ user, days }: { user: AuthUser; days: number }) {
  const data = await getMedicalOfficerDashboard(user, days);

  // A real series straight from the query: one point per day in the window.
  const { daily: recentDaily, cumulative, hasSeries } = volumeSeries(data.daySeries);

  return (
    <div className="space-y-5">
      <DashboardHeader
        title="Facility oversight"
        roleLabel={ROLE_LABELS[user.roleKey]}
        facilityName={user.facilityName}
        description={`Case flow, urgency signals and review turnaround over the last ${days} days.`}
        action={<DayRangeSelector basePath="/dashboard" days={days} />}
      />

      <PrivacyNote>
        This dashboard counts cases, not people. No patient name, contact detail or patient code is
        selected by the queries behind it, and no chart here can be traced back to an individual.
      </PrivacyNote>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          label="Total cases"
          value={data.cards.total}
          hint="All cases in your scope"
          icon={<ClipboardList />}
          tone="indigo"
          href="/cases"
          spark={hasSeries ? cumulative : undefined}
        />
        <StatCard
          label="Cases today"
          value={data.cards.today}
          hint="Created since midnight"
          icon={<CalendarDays />}
          tone="new"
          spark={hasSeries ? recentDaily : undefined}
        />
        <StatCard
          label="Pending reviews"
          value={data.cards.pending}
          hint="Waiting at a review stage"
          icon={<Clock />}
          tone="review"
        />
        <StatCard
          label="Urgency flags"
          value={data.cards.urgent}
          hint={`${data.urgentShare}% of all cases`}
          icon={<AlertTriangle />}
          tone="urgent"
          href="/cases/urgent"
          emphasis
        />
        <StatCard
          label="Referrals"
          value={data.cards.referrals}
          hint="Raised from this scope"
          icon={<Share2 />}
          tone="referral"
          href="/referrals"
        />
        <StatCard
          label="Follow-ups"
          value={data.cards.followUps}
          hint="Scheduled or due now"
          icon={<CalendarClock />}
          tone="followup"
          href="/follow-ups"
        />
        <StatCard
          label="Average review time"
          value={formatMinutes(data.cards.avgReviewMinutes)}
          hint="Case creation to first recorded review"
          icon={<Timer />}
          tone="processing"
        />
        <StatCard
          label="Facility workload"
          value={data.cards.facilityCount}
          hint="Active facilities reporting cases"
          icon={<Building2 />}
          tone="neutral"
          href="/facility"
        />
      </div>

      {hasSeries ? (
        <p className="text-[11px] leading-relaxed text-muted-foreground">
          The two trend lines plot the daily series behind this window (last {days} days), taken from
          the same aggregated query as the charts below.
        </p>
      ) : null}

      <Panel
        title="Urgency signals in plain terms"
        hint={URGENCY_SIGNAL_STATEMENT}
        tone="muted"
        icon={<AlertTriangle />}
      >
        <p className="text-xs leading-relaxed text-muted-foreground">
          {data.cards.urgent} open case{data.cards.urgent === 1 ? '' : 's'} in your scope currently
          carr{data.cards.urgent === 1 ? 'ies' : 'y'} an urgency signal from the deterministic rule
          engine — {data.urgentShare}% of all cases in this scope. Urgency is a routing signal: each one
          must be reviewed by a qualified professional. It is not a severity score and it is not a
          diagnosis.
        </p>
      </Panel>

      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="flex items-center gap-2 text-sm font-semibold text-foreground">
            <BarChart3 className="size-4 text-muted-foreground" aria-hidden />
            Analytics
          </h2>
          <p className="mt-0.5 text-xs text-muted-foreground">
            Six views of the same window. Each carries a note explaining what it does and does not show.
          </p>
        </div>
        <Link
          href={`/analytics?days=${days}`}
          className="text-xs font-medium text-primary hover:underline"
        >
          Open the full analytics workspace
        </Link>
      </div>

      <AnalyticsCharts data={data} windowDays={days} />

      <Panel
        title="Facility workload"
        hint="Cases recorded per facility in this window, with each facility's share of the total."
        icon={<Building2 />}
        action={
          <Link href="/facility" className="text-xs font-medium text-primary hover:underline">
            Facility overview
          </Link>
        }
        bodyClassName="p-0"
      >
        {data.facilityWorkload.length === 0 ? (
          <p className="px-4 py-6 text-center text-xs text-muted-foreground">
            No active facilities are visible to your role.
          </p>
        ) : (
          <Table>
            <caption className="sr-only">Cases per facility with share of total</caption>
            <TableHeader>
              <TableRow>
                <TableHead>Facility</TableHead>
                <TableHead numeric>Cases</TableHead>
                <TableHead>Share</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {data.facilityWorkload.map((facility) => {
                const share = percent(facility.cases, data.cards.total);
                return (
                  <TableRow key={facility.id}>
                    <TableCell>
                      <span className="font-medium text-foreground">{facility.name}</span>
                      <span className="ml-2 text-xs text-muted-foreground">
                        {FACILITY_TYPE_LABELS[facility.type as FacilityType] ?? facility.type}
                      </span>
                    </TableCell>
                    <TableCell numeric>{facility.cases}</TableCell>
                    <TableCell>
                      <span className="flex items-center gap-2">
                        <span className="h-1.5 w-24 overflow-hidden rounded-full bg-muted">
                          <span
                            className="block h-full rounded-full bg-[image:var(--gradient-brand)]"
                            style={{ width: `${Math.max(share, facility.cases > 0 ? 4 : 0)}%` }}
                          />
                        </span>
                        <span className="tabular-nums text-xs text-muted-foreground">{share}%</span>
                      </span>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        )}
      </Panel>

      <CategoryNotDiagnosisNote />

      <Panel title="How to read this dashboard" tone="muted" icon={<TrendingUp />}>
        <ul className="space-y-1.5 text-xs leading-relaxed text-muted-foreground">
          <li>
            The window selector changes the trend charts and the aggregations, not the card totals that
            describe the current queue.
          </li>
          <li>
            &ldquo;Average review time&rdquo; measures case creation to the first recorded review. It
            shows &ldquo;—&rdquo; when no review has been recorded in the window yet.
          </li>
          <li>
            Nothing here is a diagnosis, and no figure replaces the judgement of the clinician who
            reviews the case.
          </li>
        </ul>
      </Panel>
    </div>
  );
}
