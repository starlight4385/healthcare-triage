import 'server-only';
import Link from 'next/link';
import {
  AlertTriangle,
  CalendarCheck2,
  CheckCircle2,
  ClipboardList,
  FolderOpen,
  Share2,
  Sparkles,
} from 'lucide-react';
import type { AuthUser } from '@/lib/auth';
import { getDoctorDashboard } from '@/server/queries';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Panel } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/feedback';
import { StatCard } from '@/components/ui/stat-card';
import { formatDate, relativeTime } from '@/lib/utils';
import { ROLE_LABELS } from '@/lib/constants';
import { CaseListPanel, DashboardHeader, FollowUpList, ReferralStatusBadge } from './shared';

/**
 * DOCTOR DASHBOARD
 * ----------------
 * The doctor's queue plus the two long-running threads they own: referrals
 * (with the AI-draft / human-approved distinction kept visible) and follow-ups.
 */

export async function DoctorDashboard({ user }: { user: AuthUser }) {
  const data = await getDoctorDashboard(user);

  return (
    <div className="space-y-5">
      <DashboardHeader
        title="Clinical review and referrals"
        roleLabel={ROLE_LABELS[user.roleKey]}
        facilityName={user.facilityName}
        description="Review the complete case picture, record your decision, and keep referrals and follow-ups moving."
        action={
          <Button asChild variant="outline" size="sm">
            <Link href="/cases">
              <ClipboardList aria-hidden />
              Review queue
            </Link>
          </Button>
        }
      />

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
        <StatCard
          label="Awaiting review"
          value={data.cards.awaitingReview}
          hint="At doctor review or ready for review"
          icon={<ClipboardList />}
          tone="review"
          href="/cases"
        />
        <StatCard
          label="Urgent"
          value={data.cards.urgent}
          hint="Urgency signal, still open"
          icon={<AlertTriangle />}
          tone="urgent"
          href="/cases/urgent"
          emphasis
        />
        <StatCard
          label="Referrals"
          value={data.cards.referrals}
          hint="Raised from this facility"
          icon={<Share2 />}
          tone="referral"
          href="/referrals"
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
          label="Completed reviews"
          value={data.cards.completedReviews}
          hint="Closed or continuing at facility"
          icon={<CheckCircle2 />}
          tone="routine"
        />
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <CaseListPanel
          title="Review queue"
          hint="Each row shows the workflow bucket and how long the case has been waiting."
          icon={<ClipboardList />}
          cases={data.awaitingReview}
          emptyTitle="Review queue is clear"
          emptyDescription="Cases forwarded for doctor review appear here. Nothing is waiting at this stage right now."
        />

        <CaseListPanel
          title="Urgent cases"
          hint="Urgency signal detected — requires qualified professional review."
          icon={<AlertTriangle />}
          tone="danger"
          cases={data.urgent}
          emptyTitle="No urgent cases"
          emptyDescription="No open case at this facility currently carries an urgency signal."
        />
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Panel
          title="Recent referrals"
          hint="Draft text is AI-assisted and must be reviewed before a referral is approved or sent."
          icon={<FolderOpen />}
          action={
            <Link href="/referrals" className="text-xs font-medium text-primary hover:underline">
              Open worklist
            </Link>
          }
          bodyClassName="p-0"
        >
          {data.referrals.length === 0 ? (
            <div className="p-4">
              <EmptyState
                title="No referrals from this facility"
                description="Referrals you or a colleague prepare appear here with their approval and send status."
              />
            </div>
          ) : (
            <ul className="divide-y divide-border/70">
              {data.referrals.map((referral) => (
                <li key={referral.id} className="px-4 py-3.5 transition-colors hover:bg-muted/50">
                  <div className="flex flex-wrap items-center gap-2">
                    <Link
                      href={`/cases/${referral.case.id}`}
                      className="font-mono text-xs font-semibold text-primary hover:underline"
                    >
                      {referral.referralCode}
                    </Link>
                    <ReferralStatusBadge status={referral.status} />
                    {referral.aiAssisted ? (
                      <Badge
                        tone="referral"
                        title="The draft text was produced with AI assistance and requires human review."
                      >
                        <Sparkles className="size-3" aria-hidden />
                        AI-assisted draft
                      </Badge>
                    ) : null}
                    {referral.humanReviewed ? (
                      <Badge tone="routine">
                        <CheckCircle2 className="size-3" aria-hidden />
                        Human-approved text
                      </Badge>
                    ) : null}
                  </div>
                  <p className="mt-1.5 truncate text-sm font-medium text-foreground">
                    {referral.case.patient.fullName}
                    <span className="font-normal text-muted-foreground">
                      {' · '}
                      {referral.toFacility?.name ?? referral.toFacilityName ?? 'Destination not set'}
                    </span>
                  </p>
                  <p className="mt-0.5 text-xs text-muted-foreground tabular-nums">
                    {formatDate(referral.createdAt)} · {relativeTime(referral.createdAt)} · urgency{' '}
                    {referral.urgency.toLowerCase()}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </Panel>

        <Panel
          title="Follow-ups"
          hint="Scheduled or due, with the case they belong to."
          icon={<CalendarCheck2 />}
          bodyClassName="p-0"
        >
          <FollowUpList
            items={data.followUps}
            emptyTitle="No follow-ups scheduled"
            emptyDescription="Follow-ups created after a review appear here with their due date and owner."
          />
        </Panel>
      </div>

      <Panel title="Reviewer notes" tone="muted">
        <ul className="space-y-1.5 text-xs leading-relaxed text-muted-foreground">
          <li>
            A triage category is a workflow priority bucket. It is not a diagnosis and it does not
            replace your assessment.
          </li>
          <li>
            AI-assisted text always sits beside the human-approved version. Approval is refused until a
            professional has taken responsibility for the text that will be sent.
          </li>
          <li>Closing a case is a decision, not an automatic consequence of finishing a follow-up.</li>
        </ul>
      </Panel>
    </div>
  );
}
