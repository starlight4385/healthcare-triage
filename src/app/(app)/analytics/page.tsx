import Link from 'next/link';
import { AlertTriangle, BarChart3, CalendarDays, ClipboardList, Share2, Timer } from 'lucide-react';
import { getCurrentUser } from '@/lib/auth';
import { getMedicalOfficerDashboard } from '@/server/queries';
import { Panel } from '@/components/ui/card';
import { Alert } from '@/components/ui/feedback';
import { AnalyticsCharts, BreakdownTable, DayRangeSelector, ageSeries, languageSeries, volumeSeries } from '@/components/dashboard/analytics-charts';
import { NotPermitted, PrivacyNote, formatMinutes, categorySeries } from '@/components/dashboard/shared';
import { SectionHeading, StatCard } from '@/components/ui/stat-card';
import { formatDate } from '@/lib/utils';
import { ROLE_LABELS } from '@/lib/constants';

export const metadata = { title: 'Analytics' };

/**
 * ANALYTICS WORKSPACE
 * -------------------
 * The deeper view of the same aggregation the medical officer dashboard
 * summarises: case mix, facility and language distribution, age bands, referral
 * trend and daily volume.
 *
 * PRIVACY CONTRACT (spec section 8): the query behind this page selects no
 * patient identifier — no name, no contact detail, no patient code. Every view
 * here therefore describes a population and can never be used to look someone up.
 */

const ALLOWED_WINDOWS = [7, 30, 90];

export default async function AnalyticsPage({
  searchParams,
}: {
  searchParams: Promise<{ days?: string | string[] }>;
}) {
  const user = await getCurrentUser();
  if (!user) return null;

  if (!user.capabilities.includes('analytics:read')) {
    return <NotPermitted capability="analytics:read" />;
  }

  const params = await searchParams;
  const rawDays = Array.isArray(params.days) ? params.days[0] : params.days;
  const parsedDays = rawDays ? Number.parseInt(rawDays, 10) : Number.NaN;
  const days = ALLOWED_WINDOWS.includes(parsedDays) ? parsedDays : 30;

  const data = await getMedicalOfficerDashboard(user, days);
  const { daily: recentDaily, cumulative, hasSeries } = volumeSeries(data.daySeries);

  const facilityRows = data.facilityWorkload
    .filter((facility) => facility.cases > 0)
    .map((facility) => ({ label: facility.name, value: facility.cases }));

  return (
    <div className="space-y-5">
      <SectionHeading
        eyebrow={`${ROLE_LABELS[user.roleKey]} · ${user.facilityName ?? 'All facilities'}`}
        title="Analytics"
        description={`Aggregated case flow for the last ${days} days, updated ${formatDate(new Date())}. Counts describe populations — never a named patient.`}
        action={<DayRangeSelector basePath="/analytics" days={days} />}
      />

      <PrivacyNote>
        Analytics deliberately exclude patient identifiers. The questions behind these charts select
        counts, workflow categories, language, age band and facility — never a name, a contact detail or
        a patient code.
      </PrivacyNote>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          label="Total cases"
          value={data.cards.total}
          hint="All time, in your scope"
          icon={<ClipboardList />}
          tone="indigo"
          spark={hasSeries ? cumulative : undefined}
        />
        <StatCard
          label="Cases today"
          value={data.cards.today}
          hint="Since midnight"
          icon={<CalendarDays />}
          tone="new"
          spark={hasSeries ? recentDaily : undefined}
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
          label="Average review time"
          value={formatMinutes(data.cards.avgReviewMinutes)}
          hint="Creation to first review"
          icon={<Timer />}
          tone="processing"
        />
        <StatCard
          label="Pending reviews"
          value={data.cards.pending}
          hint="Waiting at a review stage"
          icon={<ClipboardList />}
          tone="review"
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
          label="Follow-ups open"
          value={data.cards.followUps}
          hint="Scheduled or due now"
          icon={<BarChart3 />}
          tone="followup"
          href="/follow-ups"
        />
        <StatCard
          label="Facilities reporting"
          value={data.cards.facilityCount}
          hint="Active in this deployment"
          icon={<BarChart3 />}
          tone="neutral"
          href="/facility"
        />
      </div>

      {hasSeries ? (
        <p className="text-[11px] leading-relaxed text-muted-foreground">
          The two trend lines plot the daily series behind the selected window, taken from the same
          aggregated query as the charts below.
        </p>
      ) : null}

      <Panel
        title={`Window: last ${days} days`}
        hint="The trend charts below follow this window. Queue cards above always describe the current state."
        tone="muted"
      >
        <p className="text-xs leading-relaxed text-muted-foreground">
          Change the window with the selector in the header: 7 days suits a weekly review meeting, 30
          days a monthly one, and 90 days a quarterly picture. A longer window smooths weekly rhythm; a
          shorter one reacts faster to a change in demand.
        </p>
      </Panel>

      <AnalyticsCharts data={data} windowDays={days} />

      <div className="grid gap-4 lg:grid-cols-2">
        <BreakdownTable
          title="Cases by facility"
          hint="Counts per facility with each facility's share of the total."
          rows={facilityRows}
        />
        <BreakdownTable
          title="Cases by language"
          hint="Preferred language recorded on each case, with share of the total."
          rows={languageSeries(data.byLanguage)}
        />
        <BreakdownTable
          title="Triage category mix"
          hint="Workflow priority buckets, not diagnoses."
          rows={categorySeries(data.byCategory).map((entry) => ({
            label: entry.label,
            value: entry.value,
          }))}
        />
        <BreakdownTable
          title="Age-band distribution"
          hint="Case load by patient age band, with share of the total."
          rows={ageSeries(data.byAge)}
        />
      </div>

      <Alert tone="warning" title="How to read this workspace">
        <ul className="mt-1 space-y-1.5">
          <li>
            Every figure counts cases, not people. One patient with three episodes of care appears three
            times.
          </li>
          <li>
            A triage category records the workflow bucket a case was routed to, decided by the
            deterministic rule engine and reviewable by a human. It is never a diagnosis.
          </li>
          <li>
            Referral volume reflects capacity, case mix and referral practice as much as clinical need,
            so treat a rising column as a question to ask, not a conclusion.
          </li>
          <li>
            Charts show &ldquo;no data for this period&rdquo; rather than a zero-filled line, so an empty
            period is not mistaken for a measured zero.
          </li>
        </ul>
      </Alert>

      <p className="text-xs text-muted-foreground">
        Need the case-level detail behind a figure? Open the worklist for that facility or{' '}
        <Link href="/cases" className="text-primary hover:underline">
          the triage queue
        </Link>
        . Access there is checked per case, and every view is recorded in the audit log.
      </p>
    </div>
  );
}
