import 'server-only';
import * as React from 'react';
import { Suspense } from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  CalendarCheck2,
  ClipboardList,
  FilePlus2,
  HelpCircle,
  Hourglass,
  Info,
  PieChart,
  PlusCircle,
  Send,
} from 'lucide-react';
import type { AuthUser } from '@/lib/auth';
import {
  getHealthWorkerSummary,
  getHealthWorkerUrgentCases,
  getHealthWorkerReadyForReview,
  getFacilityFollowUps,
} from '@/server/queries';
import { Button } from '@/components/ui/button';
import { Panel } from '@/components/ui/card';
import { DonutChart } from '@/components/ui/charts';
import { EmptyState } from '@/components/ui/feedback';
import { StatCard } from '@/components/ui/stat-card';
import { ROLE_LABELS } from '@/lib/constants';
import {
  CaseListPanel,
  CaseListSkeletonPanel,
  CategoryNotDiagnosisNote,
  DashboardHeader,
  FollowUpList,
  FollowUpListSkeleton,
  categorySeries,
} from './shared';

async function UrgentCasesSection({ facilityId }: { facilityId: string }) {
  const cases = await getHealthWorkerUrgentCases(facilityId);
  return (
    <CaseListPanel
      title="Urgent cases"
      hint="Warning signs were detected by the deterministic safety layer. A qualified professional reviews these first."
      icon={<AlertTriangle />}
      tone="danger"
      cases={cases}
      emptyTitle="No urgent cases right now"
      emptyDescription="Nothing at this facility currently carries an urgency signal. New flags appear here immediately."
      action={
        <Link href="/emergency" className="text-xs font-medium text-primary hover:underline">
          View Emergency Dept
        </Link>
      }
    />
  );
}

async function ReadyForReviewSection({ facilityId }: { facilityId: string }) {
  const cases = await getHealthWorkerReadyForReview(facilityId);
  return (
    <CaseListPanel
      title="Ready for review"
      hint="Screened and waiting for a nurse"
      icon={<ClipboardList />}
      cases={cases}
      emptyTitle="Nothing waiting for review"
      emptyDescription="Cases you submit to a nurse for review appear here until the nurse picks them up."
    />
  );
}

async function UpcomingFollowUpsSection({ facilityId }: { facilityId: string }) {
  const followUps = await getFacilityFollowUps(facilityId, 5);
  return (
    <FollowUpList
      items={followUps}
      emptyTitle="No follow-ups scheduled"
      emptyDescription="Follow-ups you or a reviewer schedule for a case appear here with their due date."
    />
  );
}

/**
 * HEALTH WORKER DASHBOARD
 * -----------------------
 * Streamed with React <Suspense>: summary numbers render in <100ms
 * while the case lists and follow-up worklists stream in progressively.
 */
export async function HealthWorkerDashboard({ user }: { user: AuthUser }) {
  const facilityId = user.facilityId ?? '__none__';
  const summary = await getHealthWorkerSummary(user);
  const canCreateCase = user.capabilities.includes('case:create');

  const mix = categorySeries(summary.categories);
  const mixTotal = mix.reduce((sum, entry) => sum + entry.value, 0);

  return (
    <div className="space-y-5">
      <DashboardHeader
        title="Screening and case intake"
        roleLabel={ROLE_LABELS[user.roleKey]}
        facilityName={user.facilityName}
        description="Screen new cases, keep the information complete, and make sure nothing flagged by the safety layer waits."
        action={
          canCreateCase ? (
            <Button asChild size="sm">
              <Link href="/cases/new">
                <PlusCircle aria-hidden />
                New case
              </Link>
            </Button>
          ) : null
        }
      />

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
        <StatCard
          label="New cases"
          value={summary.cards.newCases}
          hint="Not yet screened at this facility"
          icon={<FilePlus2 />}
          tone="new"
          href="/cases"
        />
        <StatCard
          label="Waiting for review"
          value={summary.cards.waitingForReview}
          hint="Ready to go to a nurse"
          icon={<ClipboardList />}
          tone="review"
          href="/cases"
        />
        <StatCard
          label="Emergency (ED)"
          value={summary.cards.urgentFlags}
          hint="Red & Orange acute emergencies"
          icon={<AlertTriangle />}
          tone="urgent"
          href="/emergency"
          emphasis
        />
        <StatCard
          label="Awaiting information"
          value={summary.cards.awaitingInformation}
          hint="Waiting on the patient or you"
          icon={<HelpCircle />}
          tone="warning"
        />
        <StatCard
          label="Follow-ups"
          value={summary.cards.followUps}
          hint="Scheduled or due now"
          icon={<CalendarCheck2 />}
          tone="followup"
          href="/follow-ups"
        />
        <StatCard
          label="Submitted today"
          value={summary.cards.submittedToday}
          hint="Cases created since midnight"
          icon={<Send />}
          tone="processing"
        />
      </div>

      <Suspense
        fallback={
          <CaseListSkeletonPanel
            title="Urgent cases"
            hint="Warning signs were detected by the deterministic safety layer. A qualified professional reviews these first."
            icon={<AlertTriangle />}
            tone="danger"
            rows={3}
          />
        }
      >
        <UrgentCasesSection facilityId={facilityId} />
      </Suspense>

      <div className="grid gap-4 lg:grid-cols-2">
        <Suspense
          fallback={
            <CaseListSkeletonPanel
              title="Ready for review"
              hint="Screened and waiting for a nurse"
              icon={<ClipboardList />}
              rows={4}
            />
          }
        >
          <ReadyForReviewSection facilityId={facilityId} />
        </Suspense>

        <div className="space-y-4">
          <Panel
            title="Case mix by triage category"
            hint="Every case at this facility, grouped by the workflow priority bucket it was routed to."
            icon={<PieChart />}
          >
            {mixTotal === 0 ? (
              <EmptyState
                title="No cases recorded yet"
                description="Once a case is submitted at this facility, the split across workflow buckets appears here."
              />
            ) : (
              <>
                <DonutChart data={mix} centerValue={mixTotal} centerLabel="cases" />
                <CategoryNotDiagnosisNote className="mt-4" />
              </>
            )}
          </Panel>

          <Panel
            title="Upcoming follow-ups"
            hint="Earliest due date first."
            icon={<CalendarCheck2 />}
            bodyClassName="p-0"
          >
            <Suspense fallback={<FollowUpListSkeleton rows={3} />}>
              <UpcomingFollowUpsSection facilityId={facilityId} />
            </Suspense>
          </Panel>
        </div>
      </div>

      {summary.cards.awaitingInformation > 0 ? (
        <Panel
          title="Information requested"
          hint="These cases are paused until the missing information arrives."
          icon={<HelpCircle />}
          tone="muted"
        >
          <p className="flex items-start gap-2.5 text-sm">
            <Info className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden />
            <span>
              {summary.cards.awaitingInformation} case{summary.cards.awaitingInformation === 1 ? '' : 's'} at
              this facility {summary.cards.awaitingInformation === 1 ? 'is' : 'are'} waiting for more
              information. Open the case to see exactly what was asked for and who it was asked of.
            </span>
          </p>
        </Panel>
      ) : null}

      <Panel title="How this dashboard works" tone="muted" icon={<Hourglass />}>
        <ul className="space-y-1.5 text-xs leading-relaxed text-muted-foreground">
          <li>
            Counts cover only <strong className="font-semibold text-foreground">this facility</strong> —
            your role cannot see cases elsewhere.
          </li>
          <li>
            &ldquo;Urgent flags&rdquo; counts cases the deterministic rule engine raised, not cases
            anyone has assessed clinically.
          </li>
          <li>
            Nothing here is a diagnosis. Every case is reviewed by a qualified professional before any
            decision is made.
          </li>
        </ul>
      </Panel>
    </div>
  );
}
