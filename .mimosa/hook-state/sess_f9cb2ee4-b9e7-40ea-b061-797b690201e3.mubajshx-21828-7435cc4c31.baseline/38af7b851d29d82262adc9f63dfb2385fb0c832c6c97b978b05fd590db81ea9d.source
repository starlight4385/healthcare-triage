import 'server-only';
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
import { getHealthWorkerDashboard } from '@/server/queries';
import { Button } from '@/components/ui/button';
import { Panel } from '@/components/ui/card';
import { DonutChart } from '@/components/ui/charts';
import { EmptyState } from '@/components/ui/feedback';
import { StatCard } from '@/components/ui/stat-card';
import { ROLE_LABELS } from '@/lib/constants';
import {
  CaseListPanel,
  CategoryNotDiagnosisNote,
  DashboardHeader,
  FollowUpList,
  categorySeries,
} from './shared';

/**
 * HEALTH WORKER DASHBOARD
 * -----------------------
 * The community health worker's day: what came in, what is waiting to be
 * screened, what the safety layer flagged, what is stuck waiting for the
 * patient, and who needs a follow-up visit.
 *
 * The case mix chart exists so the worker can see the shape of their own
 * workload — never to suggest what a patient has.
 */
export async function HealthWorkerDashboard({ user }: { user: AuthUser }) {
  const data = await getHealthWorkerDashboard(user);
  const canCreateCase = user.capabilities.includes('case:create');

  const mix = categorySeries(data.categories);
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
          value={data.cards.newCases}
          hint="Not yet screened at this facility"
          icon={<FilePlus2 />}
          tone="new"
          href="/cases"
        />
        <StatCard
          label="Waiting for review"
          value={data.cards.waitingForReview}
          hint="Ready to go to a nurse"
          icon={<ClipboardList />}
          tone="review"
          href="/cases"
        />
        <StatCard
          label="Urgent flags"
          value={data.cards.urgentFlags}
          hint="Warning signs detected by the rule engine"
          icon={<AlertTriangle />}
          tone="urgent"
          href="/cases/urgent"
          emphasis
        />
        <StatCard
          label="Awaiting information"
          value={data.cards.awaitingInformation}
          hint="Waiting on the patient or you"
          icon={<HelpCircle />}
          tone="warning"
        />
        <StatCard
          label="Follow-ups"
          value={data.cards.followUps}
          hint="Scheduled or due now"
          icon={<CalendarCheck2 />}
          tone="followup"
          href="/follow-ups"
        />
        <StatCard
          label="Submitted today"
          value={data.cards.submittedToday}
          hint="Cases created since midnight"
          icon={<Send />}
          tone="processing"
        />
      </div>

      <CaseListPanel
        title="Urgent cases"
        hint="Warning signs were detected by the deterministic safety layer. A qualified professional reviews these first."
        icon={<AlertTriangle />}
        tone="danger"
        cases={data.urgentCases}
        emptyTitle="No urgent cases right now"
        emptyDescription="Nothing at this facility currently carries an urgency signal. New flags appear here immediately."
        action={
          <Link href="/cases/urgent" className="text-xs font-medium text-primary hover:underline">
            View all
          </Link>
        }
      />

      <div className="grid gap-4 lg:grid-cols-2">
        <CaseListPanel
          title="Ready for review"
          hint="Screened and waiting for a nurse"
          icon={<ClipboardList />}
          cases={data.readyForReview}
          emptyTitle="Nothing waiting for review"
          emptyDescription="Cases you submit to a nurse for review appear here until the nurse picks them up."
        />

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
            <FollowUpList
              items={data.upcomingFollowUps}
              emptyTitle="No follow-ups scheduled"
              emptyDescription="Follow-ups you or a reviewer schedule for a case appear here with their due date."
            />
          </Panel>
        </div>
      </div>

      {data.cards.awaitingInformation > 0 ? (
        <Panel
          title="Information requested"
          hint="These cases are paused until the missing information arrives."
          icon={<HelpCircle />}
          tone="muted"
        >
          <p className="flex items-start gap-2.5 text-sm">
            <Info className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden />
            <span>
              {data.cards.awaitingInformation} case{data.cards.awaitingInformation === 1 ? '' : 's'} at
              this facility {data.cards.awaitingInformation === 1 ? 'is' : 'are'} waiting for more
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
