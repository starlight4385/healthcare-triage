import Link from 'next/link';
import { ArrowRight, CheckCircle2, Clock3, FileText, FolderOpen, Send, Sparkles } from 'lucide-react';
import { getCurrentUser } from '@/lib/auth';
import { listReferrals } from '@/server/queries';
import { Badge } from '@/components/ui/badge';
import {
  Table,
  TableBody,
  TableCell,
  TableEmpty,
  TableFrame,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Panel } from '@/components/ui/card';
import { StatCard, SectionHeading } from '@/components/ui/stat-card';
import { FilterSelect } from '@/components/dashboard/worklist-controls';
import { ReferralDetailDialog } from '@/components/dashboard/referral-detail';
import { NotPermitted, ReferralStatusBadge } from '@/components/dashboard/shared';
import { formatDate } from '@/lib/utils';
import { AI_ASSISTED_LABEL, type ToneKey } from '@/lib/constants';

export const metadata = { title: 'Referrals' };

/**
 * REFERRAL WORKLIST
 * -----------------
 * Two things must stay legible on this screen, because they are the safety
 * contract of the referral flow:
 *   1. Which text is an AI-assisted draft, and which text a professional adopted.
 *   2. How far the referral has travelled: draft → approved → sent → acknowledged.
 */

const URGENCY_TONE: Record<string, ToneKey> = {
  ROUTINE: 'routine',
  URGENT: 'warning',
  EMERGENCY: 'urgent',
};

const STATUS_FILTERS = ['DRAFT', 'AI_DRAFTED', 'PENDING_REVIEW', 'APPROVED', 'SENT', 'ACKNOWLEDGED', 'CANCELLED'];

export default async function ReferralsPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string | string[] }>;
}) {
  const user = await getCurrentUser();
  if (!user) return null;

  if (!user.capabilities.includes('case:read:facility') && !user.capabilities.includes('case:read:all')) {
    return <NotPermitted capability="case:read:facility" />;
  }

  const params = await searchParams;
  const rawStatus = Array.isArray(params.status) ? params.status[0] : params.status;
  const statusKey = rawStatus && STATUS_FILTERS.includes(rawStatus) ? rawStatus : '';

  const referrals = await listReferrals(user, statusKey ? [statusKey] : undefined);
  const canEdit = user.capabilities.includes('case:refer');
  const canApprove = user.capabilities.includes('case:approve-referral');

  const awaitingReview = referrals.filter((item) =>
    ['DRAFT', 'AI_DRAFTED', 'PENDING_REVIEW'].includes(item.status),
  ).length;
  const approved = referrals.filter((item) => item.status === 'APPROVED').length;
  const sent = referrals.filter((item) => item.status === 'SENT' || item.status === 'ACKNOWLEDGED').length;
  const aiDrafted = referrals.filter((item) => item.aiAssisted && item.draftText).length;

  return (
    <div className="space-y-5">
      <SectionHeading
        eyebrow={`${user.facilityName ?? 'All facilities'} · Worklist`}
        title="Referrals"
        description="Referrals raised from cases in your scope. An AI-assisted draft is never approved or sent on its own — a qualified professional adopts the text first."
        action={
          <FilterSelect
            paramName="status"
            value={statusKey}
            label="Filter by status"
            allLabel="All statuses"
            options={[
              { value: 'DRAFT', label: 'Draft' },
              { value: 'AI_DRAFTED', label: 'AI-assisted draft' },
              { value: 'PENDING_REVIEW', label: 'Pending review' },
              { value: 'APPROVED', label: 'Approved' },
              { value: 'SENT', label: 'Sent' },
              { value: 'ACKNOWLEDGED', label: 'Acknowledged' },
              { value: 'CANCELLED', label: 'Cancelled' },
            ]}
            className="w-full sm:w-56"
          />
        }
      />

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          label="Awaiting review"
          value={awaitingReview}
          hint="Draft or pending a professional"
          icon={<Clock3 />}
          tone={awaitingReview > 0 ? 'warning' : 'neutral'}
          emphasis={awaitingReview > 0}
        />
        <StatCard
          label="Approved"
          value={approved}
          hint="Ready to send"
          icon={<CheckCircle2 />}
          tone="indigo"
        />
        <StatCard
          label="Sent"
          value={sent}
          hint="Dispatched to a receiving facility"
          icon={<Send />}
          tone="referral"
        />
        <StatCard
          label={`${AI_ASSISTED_LABEL} drafts`}
          value={aiDrafted}
          hint="Every draft needs a human reviewer"
          icon={<Sparkles />}
          tone="referral"
        />
      </div>

      <TableFrame>
        <Table>
          <TableHeader sticky>
            <TableRow>
              <TableHead>Referral</TableHead>
              <TableHead>Case</TableHead>
              <TableHead>Patient</TableHead>
              <TableHead>From / To</TableHead>
              <TableHead>Urgency</TableHead>
              <TableHead>Status</TableHead>
              <TableHead>Text</TableHead>
              <TableHead className="text-right">Detail</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {referrals.length === 0 ? (
              <TableEmpty
                colSpan={8}
                icon={<FolderOpen className="size-5" />}
                title={statusKey ? 'No referrals with this status' : 'No referrals yet'}
              >
                A referral is created from a case during review. It appears here with its approval and
                send status, and with the AI-assisted draft kept beside the human-approved text.
              </TableEmpty>
            ) : (
              referrals.map((referral) => (
                <TableRow key={referral.id}>
                  <TableCell>
                    <span className="block font-mono text-xs font-semibold">{referral.referralCode}</span>
                    <span className="mt-0.5 block text-[11px] text-muted-foreground">
                      {formatDate(referral.createdAt)}
                    </span>
                  </TableCell>
                  <TableCell>
                    <Link
                      href={`/cases/${referral.case.id}`}
                      className="font-mono text-xs font-semibold text-primary hover:underline"
                    >
                      {referral.case.caseCode}
                    </Link>
                  </TableCell>
                  <TableCell className="text-sm">
                    {referral.case.patient.fullName}
                    {referral.case.patient.age !== null ? (
                      <span className="block text-xs text-muted-foreground">
                        {referral.case.patient.age} years
                      </span>
                    ) : null}
                  </TableCell>
                  <TableCell className="text-xs">
                    <span className="block font-medium">{referral.fromFacility.name}</span>
                    <span className="mt-0.5 flex items-start gap-1 text-muted-foreground">
                      <ArrowRight className="mt-0.5 size-3 shrink-0" aria-hidden />
                      <span>
                        {referral.toFacility?.name ??
                          referral.toFacilityName ??
                          'destination not set'}
                        {referral.toFacility?.district ? ` (${referral.toFacility.district})` : ''}
                      </span>
                    </span>
                  </TableCell>
                  <TableCell>
                    <Badge tone={URGENCY_TONE[referral.urgency] ?? 'neutral'} dot>
                      {referral.urgency.toLowerCase()}
                    </Badge>
                  </TableCell>
                  <TableCell>
                    <ReferralStatusBadge status={referral.status} />
                    {referral.status === 'DRAFT' || referral.status === 'AI_DRAFTED' ? (
                      <span className="mt-1 block text-[11px] text-muted-foreground">
                        Not yet approved
                      </span>
                    ) : null}
                  </TableCell>
                  <TableCell>
                    <span className="flex flex-wrap items-center gap-1.5">
                      {referral.aiAssisted && referral.draftText ? (
                        <Badge
                          tone="referral"
                          title="An AI-assisted draft exists. It must be reviewed and adopted by a professional before the referral is approved."
                        >
                          <Sparkles className="size-3" aria-hidden />
                          {AI_ASSISTED_LABEL} draft
                        </Badge>
                      ) : (
                        <Badge tone="neutral">
                          <FileText className="size-3" aria-hidden />
                          Written by a person
                        </Badge>
                      )}
                      {referral.humanReviewed && referral.finalText ? (
                        <Badge tone="routine" title="A qualified professional adopted this text.">
                          <CheckCircle2 className="size-3" aria-hidden />
                          Human-approved
                        </Badge>
                      ) : (
                        <Badge tone="warning">
                          <Clock3 className="size-3" aria-hidden />
                          Needs human review
                        </Badge>
                      )}
                    </span>
                  </TableCell>
                  <TableCell className="text-right">
                    <ReferralDetailDialog
                      canEdit={canEdit}
                      canApprove={canApprove}
                      referral={{
                        id: referral.id,
                        referralCode: referral.referralCode,
                        status: referral.status,
                        urgency: referral.urgency,
                        reason: referral.reason,
                        draftText: referral.draftText,
                        finalText: referral.finalText,
                        aiAssisted: referral.aiAssisted,
                        humanReviewed: referral.humanReviewed,
                        createdAt: referral.createdAt.toISOString(),
                        approvedAt: referral.approvedAt ? referral.approvedAt.toISOString() : null,
                        sentAt: referral.sentAt ? referral.sentAt.toISOString() : null,
                        createdByName: referral.createdBy?.fullName ?? null,
                        approvedByName: referral.approvedBy?.fullName ?? null,
                        fromFacilityName: referral.fromFacility.name,
                        toFacilityName: referral.toFacility?.name ?? referral.toFacilityName ?? null,
                        caseId: referral.case.id,
                        caseCode: referral.case.caseCode,
                        patientName: referral.case.patient.fullName,
                        triageCategory: referral.case.triageCategory,
                      }}
                    />
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </TableFrame>

      <Panel title="How approval works" tone="muted" icon={<FileText />}>
        <ul className="space-y-1.5 text-xs leading-relaxed text-muted-foreground">
          <li>
            Showing {referrals.length} referral{referrals.length === 1 ? '' : 's'}.
            {canApprove
              ? ' Approval requires human-reviewed text; a draft can never be approved or sent on its own.'
              : ' Your role can read referrals but not approve or send them.'}
          </li>
          <li>
            The AI-assisted draft is stored exactly as produced and is never overwritten. Opening a
            referral keeps the draft and the human-approved text in two separate, labelled panels.
          </li>
          <li>
            Referral urgency is a routing label for the receiving facility. It is not a diagnosis.
          </li>
        </ul>
      </Panel>
    </div>
  );
}
