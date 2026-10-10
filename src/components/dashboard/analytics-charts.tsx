import * as React from 'react';
import Link from 'next/link';
import { BarChart3, Clock, Globe2, Layers, PieChart, TrendingUp } from 'lucide-react';
import { cn, percent } from '@/lib/utils';
import { languageLabel } from '@/lib/constants';
import { Panel } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/feedback';
import { BarChart, chartPaint, ColumnChart, colorAt, DonutChart, type Datum } from '@/components/ui/charts';
import { CategoryNotDiagnosisNote, categorySeries } from './shared';

/**
 * SHARED ANALYTICS SURFACE
 * ------------------------
 * The six chart families the specification requires, in one component so the
 * medical officer dashboard and the analytics page can never disagree.
 *
 * Two rules govern everything here:
 *  1. No patient identifiers are selected by the query that feeds these charts,
 *     so an aggregate can never be traced back to a person.
 *  2. The triage category mix is a workflow routing picture, not a clinical one.
 */

export interface AnalyticsData {
  cards: {
    total: number;
    today: number;
    pending: number;
    urgent: number;
    referrals: number;
    followUps: number;
    avgReviewMinutes: number | null;
    facilityCount: number;
  };
  byCategory: Record<string, number>;
  byLanguage: Record<string, number>;
  byAge: Record<string, number>;
  byFacility: Record<string, number>;
  daySeries: { label: string; value: number }[];
  referralTrend: { label: string; value: number }[];
  facilityWorkload: { id: string; name: string; type: string; cases: number }[];
  urgentShare: number;
}

const AGE_BAND_ORDER = ['0–4', '5–14', '15–29', '30–44', '45–59', '60+', 'Unknown'];

/** Segmented window control: one visible state, one obvious active state. */
export function DayRangeSelector({
  basePath,
  days,
  className,
}: {
  basePath: string;
  days: number;
  className?: string;
}) {
  const options = [7, 30, 90];
  return (
    <div
      className={cn(
        'inline-flex items-center gap-0.5 rounded-xl border border-card-border bg-card p-1 shadow-xs',
        className,
      )}
      role="group"
      aria-label="Reporting window"
    >
      {options.map((option) => {
        const active = option === days;
        return (
          <Link
            key={option}
            href={`${basePath}?days=${option}`}
            aria-current={active ? 'true' : undefined}
            className={cn(
              'rounded-lg px-3 py-1.5 text-xs font-medium tabular-nums transition-all duration-150',
              active
                ? 'bg-[image:var(--gradient-brand)] text-primary-foreground shadow-sm'
                : 'text-muted-foreground hover:bg-secondary hover:text-foreground',
            )}
          >
            {option} days
          </Link>
        );
      })}
    </div>
  );
}

function ChartCaption({ children }: { children: React.ReactNode }) {
  return (
    <p className="mt-4 border-t border-border/70 pt-3 text-[11px] leading-relaxed text-muted-foreground">
      {children}
    </p>
  );
}

/** Age bands in a fixed clinical order so two runs are always comparable. */
export function ageSeries(byAge: Record<string, number>): Datum[] {
  const known = AGE_BAND_ORDER.filter((band) => byAge[band] !== undefined);
  const extra = Object.keys(byAge).filter((band) => !AGE_BAND_ORDER.includes(band));
  return [...known, ...extra].map((band) => ({ label: band, value: byAge[band] ?? 0 }));
}

export function languageSeries(byLanguage: Record<string, number>): Datum[] {
  return Object.entries(byLanguage)
    .sort((a, b) => b[1] - a[1])
    .map(([code, value]) => ({ label: languageLabel(code), value }));
}

/**
 * The KPI sparklines, derived from the same daily series the charts plot: the
 * last `window` days of volume, and the running build-up of the whole period
 * behind an all-time total. No new query, no invented numbers.
 */
export function volumeSeries(
  daySeries: { value: number }[],
  window = 14,
): { daily: number[]; cumulative: number[]; hasSeries: boolean } {
  const values = daySeries.map((point) => point.value);
  const cumulative: number[] = [];
  let running = 0;
  for (const value of values) {
    running += value;
    cumulative.push(running);
  }
  return { daily: values.slice(-window), cumulative, hasSeries: values.length > 1 };
}

/** All six required chart families. */
export function AnalyticsCharts({ data, windowDays }: { data: AnalyticsData; windowDays: number }) {
  const mix = categorySeries(data.byCategory);
  const mixTotal = mix.reduce((sum, entry) => sum + entry.value, 0);
  const facilitySeries: Datum[] = data.facilityWorkload
    .filter((facility) => facility.cases > 0)
    .map((facility) => ({ label: facility.name, value: facility.cases }));
  const languages = languageSeries(data.byLanguage);
  const ages = ageSeries(data.byAge);

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Panel
        title="Cases by triage category"
        hint="Workflow priority bucket, assigned by the deterministic safety layer."
        icon={<PieChart />}
      >
        {mixTotal === 0 ? (
          <EmptyState
            title="No cases in this window"
            description="Widen the window, or wait for the first case of the period to be recorded."
          />
        ) : (
          <>
            <DonutChart data={mix} centerValue={mixTotal} centerLabel="cases" />
            <CategoryNotDiagnosisNote className="mt-4" />
            <ChartCaption>
              Shows how the case load is distributed across the four routing buckets. Urgent means a
              configured warning sign was detected and a qualified professional must review it; it is
              not a severity score and it is not a diagnosis.
            </ChartCaption>
          </>
        )}
      </Panel>

      <Panel
        title="Cases by facility"
        hint="Case volume per facility over the selected window."
        icon={<BarChart3 />}
      >
        <BarChart data={facilitySeries} unit="cases" emptyLabel="No cases in this window" />
        <ChartCaption>
          Compares workload across facilities. A long bar means more cases were recorded, not that
          patients there are sicker — population, staffing and reporting habits all differ.
        </ChartCaption>
      </Panel>

      <Panel title="Cases by age group" hint="Case load by patient age band." icon={<Layers />}>
        <BarChart data={ages} unit="cases" emptyLabel="No age information in this window" />
        <ChartCaption>
          Age bands group the patients a case belongs to. An empty band means no case was recorded for
          that age range, which may be a service gap rather than an absence of need.
        </ChartCaption>
      </Panel>

      <Panel
        title="Cases by language"
        hint="Preferred language recorded for each case."
        icon={<Globe2 />}
      >
        {languages.length === 0 ? (
          <EmptyState
            title="No cases in this window"
            description="The language mix appears once cases are recorded in the selected window."
          />
        ) : (
          <DonutChart data={languages} centerValue={mixTotal || undefined} centerLabel="cases" />
        )}
        <ChartCaption>
          The language a patient chose to describe their problem in. Original patient wording is always
          preserved, so this also shows where interpretation support is needed most.
        </ChartCaption>
      </Panel>

      <Panel
        title="Referral trends"
        hint="Referrals raised from this scope, grouped by week."
        icon={<TrendingUp />}
      >
        <ColumnChart
          data={data.referralTrend}
          unit="referrals"
          emptyLabel="No referrals in this window"
        />
        <ChartCaption>
          A rising column means more cases were escalated to a higher facility in that week. Referral
          volume reflects capacity and case mix as well as clinical need.
        </ChartCaption>
      </Panel>

      <Panel
        title="Daily case volume"
        hint={`Cases created per day over the last ${windowDays} days.`}
        icon={<Clock />}
      >
        <ColumnChart data={data.daySeries} unit="cases" height={200} emptyLabel="No cases in this window" />
        <ChartCaption>
          Reveals the weekly rhythm of demand — camp days, clinic days and quiet days stand out. Use it
          to plan staffing rather than to judge any individual case.
        </ChartCaption>
      </Panel>
    </div>
  );
}

/** Compact table used for the by-facility and by-language breakdowns. */
export function BreakdownTable({
  title,
  hint,
  rows,
  unit = 'cases',
  className,
}: {
  title: string;
  hint?: React.ReactNode;
  rows: { label: string; value: number }[];
  unit?: string;
  className?: string;
}) {
  const total = rows.reduce((sum, row) => sum + row.value, 0);
  return (
    <Panel title={title} hint={hint} icon={<BarChart3 />} className={className} bodyClassName="p-0">
      {rows.length === 0 ? (
        <div className="p-4">
          <EmptyState
            title="Nothing to break down yet"
            description="This table fills in as cases are recorded in the selected window."
          />
        </div>
      ) : (
        <ul className="divide-y divide-border/70">
          {rows.map((row, index) => {
            const share = percent(row.value, total);
            const p = chartPaint(colorAt(index));
            return (
              <li
                key={row.label}
                className="flex items-center gap-3 px-4 py-2.5 text-sm transition-colors hover:bg-muted/50"
              >
                <span
                  className={cn('size-2.5 shrink-0 rounded-full bg-current', p.className)}
                  style={p.style}
                  aria-hidden
                />
                <span className="min-w-0 flex-1 truncate text-foreground">{row.label}</span>
                <span className="shrink-0 tabular-nums text-muted-foreground">
                  {row.value} {unit}
                </span>
                <span className="w-12 shrink-0 text-right font-medium tabular-nums text-foreground">
                  {share}%
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </Panel>
  );
}
