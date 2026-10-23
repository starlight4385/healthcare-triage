import 'server-only';
import * as React from 'react';
import { Suspense } from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  CalendarCheck2,
  ClipboardCheck,
  Forward,
  HelpCircle,
  ListChecks,
  Stethoscope,
} from 'lucide-react';
import type { AuthUser } from '@/lib/auth';
import {
  getNurseSummary,
  getNurseAssignedCases,
  getNurseUrgentCases,
  getNurseMissingInfoCases,
  getFacilityFollowUps,
} from '@/server/queries';
import { Button } from '@/components/ui/button';
import { Panel } from '@/components/ui/card';
import { StatCard } from '@/components/ui/stat-card';
import { ROLE_LABELS } from '@/lib/constants';
import {
  CaseListPanel,
  CaseListSkeletonPanel,
  DashboardHeader,
  FollowUpList,
  FollowUpListSkeleton,
} from './shared';

async function AssignedSection({ userId }: { userId: string }) {
  const cases = await getNurseAssignedCases(userId);
  return (
    <CaseListPanel
      title="Assigned to me"
      hint="Open cases where you are the named owner, most recently updated first."
      icon={<ListChecks />}
      cases={cases}
      emptyTitle="No cases assigned to you"
      emptyDescription="A case becomes yours when it is assigned to you or you pick it up from the review queue."
    />
  );
}

async function UrgentSection({ facilityId }: { facilityId: string }) {
  const cases = await getNurseUrgentCases(facilityId);
  return (
    <CaseListPanel
      title="Urgent at this facility"
      hint="Urgency signal detected — each needs a qualified professional to review it."
      icon={<AlertTriangle />}
      tone="danger"
      cases={cases}
      emptyTitle="No urgent cases"
      emptyDescription="No open case at this facility currently carries an urgency signal."
    />
  );
}

async function MissingInfoSection({ facilityId }: { facilityId: string }) {
  const cases = await getNurseMissingInfoCases(facilityId);
  return (
    <CaseListPanel
      title="Waiting on information"
      hint="Paused until the patient or health worker answers the request."
      icon={<HelpCircle />}
      tone="muted"
      cases={cases}
      emptyTitle="Nothing waiting on information"
      emptyDescription="Cases you or a colleague asked for more information about appear here until it arrives."
    />
  );
}

async function FollowUpsSection({ facilityId }: { facilityId: string }) {
  const items = await getFacilityFollowUps(facilityId, 5);
  return (
    <FollowUpList
      items={items}
      emptyTitle="No follow-ups scheduled"
      emptyDescription="Follow-ups created after a review appear here with their due date and owner."
    />
  );
}

/**
 * NURSE DASHBOARD
 * ---------------
 * Streamed with React <Suspense>: summary numbers render in <100ms
 * while the case queues stream in progressively.
 */
export async function NurseDashboard({ user }: { user: AuthUser }) {
  const facilityId = user.facilityId ?? '__none__';
  const summary = await getNurseSummary(user);

  return (
    <div className="space-y-5">
      <DashboardHeader
        title="Triage review"
        roleLabel={ROLE_LABELS[user.roleKey]}
        facilityName={user.facilityName}
        description="Record the triage review, request what is missing, and forward a complete picture to the doctor."
        action={
          <Button asChild variant="outline" size="sm">
            <Link href="/cases">
              <Stethoscope aria-hidden />
              Review queue
            </Link>
          </Button>
        }
      />

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
        <StatCard
          label="Assigned cases"
          value={summary.cards.assigned}
          hint="Open cases assigned to you"
          icon={<ListChecks />}
          tone="indigo"
          href="/cases/assigned"
        />
        <StatCard
          label="Pending reviews"
          value={summary.cards.pendingReviews}
          hint="Sitting at nurse review"
          icon={<ClipboardCheck />}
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
          label="Missing information"
          value={summary.cards.missingInformation}
          hint="Cases paused awaiting answers"
          icon={<HelpCircle />}
          tone="warning"
        />
        <StatCard
          label="Forwarded to doctor"
          value={summary.cards.forwardedToDoctor}
          hint="Now with a doctor"
          icon={<Forward />}
          tone="processing"
        />
        <StatCard
          label="Follow-ups"
          value={summary.cards.followUps}
          hint="Scheduled or due now"
          icon={<CalendarCheck2 />}
          tone="followup"
          href="/follow-ups"
        />
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Suspense
          fallback={
            <CaseListSkeletonPanel
              title="Assigned to me"
              hint="Open cases where you are the named owner, most recently updated first."
              icon={<ListChecks />}
              rows={4}
            />
          }
        >
          <AssignedSection userId={user.id} />
        </Suspense>

        <Suspense
          fallback={
            <CaseListSkeletonPanel
              title="Urgent at this facility"
              hint="Urgency signal detected — each needs a qualified professional to review it."
              icon={<AlertTriangle />}
              tone="danger"
              rows={4}
            />
          }
        >
          <UrgentSection facilityId={facilityId} />
        </Suspense>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Suspense
          fallback={
            <CaseListSkeletonPanel
              title="Waiting on information"
              hint="Paused until the patient or health worker answers the request."
              icon={<HelpCircle />}
              tone="muted"
              rows={3}
            />
          }
        >
          <MissingInfoSection facilityId={facilityId} />
        </Suspense>

        <Panel
          title="Upcoming follow-ups"
          hint="Scheduled or due at this facility, earliest first."
          icon={<CalendarCheck2 />}
          bodyClassName="p-0"
        >
          <Suspense fallback={<FollowUpListSkeleton rows={3} />}>
            <FollowUpsSection facilityId={facilityId} />
          </Suspense>
        </Panel>
      </div>

      <Panel title="Reminders for reviewers" tone="muted">
        <ul className="space-y-1.5 text-xs leading-relaxed text-muted-foreground">
          <li>
            Triage categories are workflow priority buckets, not diagnoses. They decide who sees a case
            next, not what a patient has.
          </li>
          <li>
            A missing-information request returns the case to whoever asked for it once the answer
            arrives, so nobody has to remember where it came from.
          </li>
          <li>Forwarding a case keeps your review note and the information you added on the record.</li>
        </ul>
      </Panel>
    </div>
  );
}
