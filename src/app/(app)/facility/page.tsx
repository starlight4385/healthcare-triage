import Link from 'next/link';
import {
  AlertTriangle,
  Building2,
  CalendarCheck2,
  ChartColumnBig,
  ClipboardList,
  MapPin,
  Timer,
  UserRoundX,
} from 'lucide-react';
import { prisma } from '@/lib/prisma';
import { getCurrentUser } from '@/lib/auth';
import { Panel } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { BarChart, type Datum } from '@/components/ui/charts';
import { EmptyState } from '@/components/ui/feedback';
import { CategoryBadge, StatusBadge } from '@/components/ui/domain-badges';
import { StatCard, SectionHeading } from '@/components/ui/stat-card';
import {
  Table,
  TableBody,
  TableCell,
  TableEmpty,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { AssignCaseDialog } from '@/components/dashboard/assign-case';
import { NotPermitted, PrivacyNote, formatMinutes } from '@/components/dashboard/shared';
import { cn, formatDuration, percent } from '@/lib/utils';
import {
  CASE_STATUS,
  FACILITY_TYPE_LABELS,
  OPEN_STATUSES,
  ROLES,
  TONE_CLASSES,
  type FacilityType,
  type ToneKey,
} from '@/lib/constants';

export const metadata = { title: 'Facility overview' };

/**
 * FACILITY OVERVIEW
 * -----------------
 * Operations view for an oversight role: how much work each facility is
 * carrying, what is blocked, and where the review turnaround is slow.
 *
 * PRIVACY: this page deliberately exposes no patient detail at all. Every figure
 * is a count, and the unassigned list identifies work by case code, facility and
 * workflow category — enough to route the work, not enough to identify a person.
 *
 * "Average review time" is derived from case creation to the first recorded
 * review. It shows "—" where no review has been recorded yet, rather than
 * inventing a number.
 */

const LEVEL_TONE: Record<string, ToneKey> = {
  PRIMARY: 'routine',
  SECONDARY: 'review',
  TERTIARY: 'referral',
};

function minutesBetween(from: Date, to: Date): number {
  return (to.getTime() - from.getTime()) / 60_000;
}

export default async function FacilityPage() {
  const user = await getCurrentUser();
  if (!user) return null;

  const oversight =
    user.capabilities.includes('case:oversight') || user.capabilities.includes('case:read:all');
  if (!oversight) return <NotPermitted capability="case:oversight" />;

  const scoped = !user.capabilities.includes('case:read:all');
  const scopeWhere = scoped ? { facilityId: user.facilityId ?? '__none__' } : {};

  const [facilities, pendingRows, urgentRows, referralRows, followUpRows, reviewRows, unassigned, staff] =
    await Promise.all([
      prisma.facility.findMany({
        where: scoped ? { id: user.facilityId ?? '__none__' } : {},
        orderBy: { name: 'asc' },
        select: {
          id: true,
          code: true,
          name: true,
          type: true,
          level: true,
          district: true,
          state: true,
          isActive: true,
          _count: { select: { cases: true, users: true } },
        },
      }),
      prisma.case.groupBy({
        by: ['facilityId'],
        where: {
          ...scopeWhere,
          status: {
            in: [
              CASE_STATUS.READY_FOR_REVIEW,
              CASE_STATUS.UNDER_NURSE_REVIEW,
              CASE_STATUS.UNDER_DOCTOR_REVIEW,
            ],
          },
        },
        _count: { _all: true },
      }),
      prisma.case.groupBy({
        by: ['facilityId'],
        where: { ...scopeWhere, triageCategory: 'URGENT', status: { in: OPEN_STATUSES } },
        _count: { _all: true },
      }),
      prisma.referral.groupBy({
        by: ['fromFacilityId'],
        where: scoped ? { fromFacilityId: user.facilityId ?? '__none__' } : {},
        _count: { _all: true },
      }),
      prisma.followUp.groupBy({
        by: ['facilityId'],
        where: { ...scopeWhere, status: { in: ['SCHEDULED', 'DUE'] } },
        _count: { _all: true },
      }),
      // First review per case, used for the per-facility turnaround figure.
      prisma.case.findMany({
        where: { ...scopeWhere, reviews: { some: {} } },
        select: {
          facilityId: true,
          createdAt: true,
          reviews: {
            select: { createdAt: true },
            orderBy: { createdAt: 'asc' },
            take: 1,
          },
        },
        take: 1000,
      }),
      prisma.case.findMany({
        where: { ...scopeWhere, assignedToId: null, status: { in: OPEN_STATUSES } },
        orderBy: { lastActivityAt: 'asc' },
        take: 25,
        select: {
          id: true,
          caseCode: true,
          status: true,
          triageCategory: true,
          createdAt: true,
          lastActivityAt: true,
          facility: { select: { id: true, name: true } },
        },
      }),
      prisma.user.findMany({
        where: {
          isActive: true,
          roleKey: { in: [ROLES.HEALTH_WORKER, ROLES.NURSE, ROLES.DOCTOR, ROLES.MEDICAL_OFFICER] },
          ...(scoped ? { facilityId: user.facilityId ?? '__none__' } : {}),
        },
        orderBy: { fullName: 'asc' },
        take: 300,
        select: {
          id: true,
          fullName: true,
          roleKey: true,
          facility: { select: { name: true } },
        },
      }),
    ]);

  const pendingBy = new Map(
    pendingRows.map((row) => [row.facilityId, row._count._all] as const),
  );
  const urgentBy = new Map(urgentRows.map((row) => [row.facilityId, row._count._all] as const));
  const referralBy = new Map(
    referralRows.map((row) => [row.fromFacilityId, row._count._all] as const),
  );
  const followUpBy = new Map(followUpRows.map((row) => [row.facilityId, row._count._all] as const));

  // Per-facility mean of (first review − case creation).
  const durations = new Map<string, number[]>();
  for (const row of reviewRows) {
    const first = row.reviews[0];
    if (!first) continue;
    const list = durations.get(row.facilityId) ?? [];
    list.push(minutesBetween(row.createdAt, first.createdAt));
    durations.set(row.facilityId, list);
  }
  const avgByFacility = new Map<string, number | null>();
  for (const facility of facilities) {
    const list = durations.get(facility.id);
    avgByFacility.set(
      facility.id,
      list && list.length > 0 ? Math.round(list.reduce((a, b) => a + b, 0) / list.length) : null,
    );
  }

  const totalCases = facilities.reduce((sum, facility) => sum + facility._count.cases, 0);
  const totalPending = Array.from(pendingBy.values()).reduce((a, b) => a + b, 0);
  const totalUrgent = Array.from(urgentBy.values()).reduce((a, b) => a + b, 0);
  const totalFollowUps = Array.from(followUpBy.values()).reduce((a, b) => a + b, 0);
  const canAssign = user.capabilities.includes('case:assign');

  // Workload chart — counts of cases per facility, nothing that identifies a person.
  const workload: Datum[] = facilities
    .map((facility) => ({ label: facility.name, value: facility._count.cases }))
    .sort((a, b) => b.value - a.value);

  const staffOptions = staff.map((member) => ({
    id: member.id,
    fullName: member.fullName,
    roleKey: member.roleKey,
    facilityName: member.facility?.name ?? null,
  }));

  return (
    <div className="space-y-5">
      <SectionHeading
        eyebrow={`${scoped ? (user.facilityName ?? 'Your facility') : 'All facilities'} · Oversight`}
        title="Facility overview"
        description="Workload, blocked work and review turnaround across the facilities in your scope. Counts only — this view is built for routing work, not for reading patient records."
      />

      <PrivacyNote>
        No individual patient details are exposed on this page. Every figure is a count, and unassigned
        work is identified by case code, facility and workflow category only — enough to route work
        between facilities and staff, deliberately not enough to identify a person.
      </PrivacyNote>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          label="Facilities in scope"
          value={facilities.length}
          hint={`${totalCases} cases recorded`}
          icon={<Building2 />}
          tone="neutral"
        />
        <StatCard
          label="Pending reviews"
          value={totalPending}
          hint="Waiting at a review stage"
          icon={<ClipboardList />}
          tone="review"
        />
        <StatCard
          label="Urgency flags"
          value={totalUrgent}
          hint="Open urgent cases across scope"
          icon={<AlertTriangle />}
          tone="urgent"
        />
        <StatCard
          label="Follow-ups open"
          value={totalFollowUps}
          hint="Scheduled or due now"
          icon={<CalendarCheck2 />}
          tone="followup"
        />
      </div>

      <Panel
        title="Workload by facility"
        hint="Case counts only. The share is each facility's slice of all cases in your scope."
        icon={<ChartColumnBig />}
      >
        <BarChart
          data={workload}
          unit="cases"
          emptyLabel="No facilities are visible for your role yet"
        />
      </Panel>

      <Panel
        title="Facility table"
        hint="Counts per facility. No name, contact detail or patient code is selected by this query."
        icon={<Building2 />}
        bodyClassName="p-0"
      >
        <Table>
          <TableHeader sticky>
            <TableRow>
              <TableHead>Facility</TableHead>
              <TableHead>Type / level</TableHead>
              <TableHead>Location</TableHead>
              <TableHead numeric>Cases</TableHead>
              <TableHead numeric>Share</TableHead>
              <TableHead numeric>Pending</TableHead>
              <TableHead numeric>Urgent</TableHead>
              <TableHead numeric>Referrals</TableHead>
              <TableHead numeric>Follow-ups</TableHead>
              <TableHead numeric>Avg. review</TableHead>
              <TableHead numeric>Staff</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {facilities.length === 0 ? (
              <TableEmpty
                colSpan={11}
                icon={<Building2 className="size-5" />}
                title="No facilities visible"
              >
                Your role is not linked to a facility, or no facility has been registered yet. An
                administrator can add facilities and assign your account to one.
              </TableEmpty>
            ) : (
              facilities.map((facility) => {
                const share = percent(facility._count.cases, totalCases);
                const urgent = urgentBy.get(facility.id) ?? 0;
                return (
                  <TableRow key={facility.id} className={facility.isActive ? undefined : 'opacity-60'}>
                    <TableCell>
                      <span className="flex items-center gap-2.5">
                        <span
                          aria-hidden
                          className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground ring-1 ring-inset ring-border"
                        >
                          <Building2 className="size-4" />
                        </span>
                        <span className="min-w-0">
                          <span className="block truncate text-sm font-medium">{facility.name}</span>
                          <span className="mt-0.5 block font-mono text-[11px] text-muted-foreground">
                            {facility.code}
                          </span>
                        </span>
                      </span>
                    </TableCell>
                    <TableCell>
                      <Badge tone={LEVEL_TONE[facility.level] ?? 'neutral'} dot>
                        {FACILITY_TYPE_LABELS[facility.type as FacilityType] ?? facility.type}
                      </Badge>
                      <span className="mt-1 block text-[11px] text-muted-foreground">
                        {facility.level.toLowerCase()}
                      </span>
                    </TableCell>
                    <TableCell className="text-xs text-muted-foreground">
                      {[facility.district, facility.state].filter(Boolean).join(', ') || (
                        <span className="inline-flex items-center gap-1">
                          <MapPin className="size-3" aria-hidden />
                          Not recorded
                        </span>
                      )}
                    </TableCell>
                    <TableCell numeric className="text-sm">
                      {facility._count.cases}
                    </TableCell>
                    <TableCell numeric>
                      <span className="flex items-center justify-end gap-2">
                        <span className="hidden h-1.5 w-16 overflow-hidden rounded-full bg-muted sm:block">
                          <span
                            className="block h-full rounded-full bg-[image:var(--gradient-brand)]"
                            style={{ width: `${Math.max(share, facility._count.cases > 0 ? 4 : 0)}%` }}
                          />
                        </span>
                        <span className="text-xs text-muted-foreground">{share}%</span>
                      </span>
                    </TableCell>
                    <TableCell numeric className="text-sm">
                      {pendingBy.get(facility.id) ?? 0}
                    </TableCell>
                    <TableCell numeric className="text-sm">
                      {urgent > 0 ? (
                        <span className={cn('font-semibold', TONE_CLASSES.urgent.text)}>{urgent}</span>
                      ) : (
                        <span className="text-muted-foreground">0</span>
                      )}
                    </TableCell>
                    <TableCell numeric className="text-sm">
                      {referralBy.get(facility.id) ?? 0}
                    </TableCell>
                    <TableCell numeric className="text-sm">
                      {followUpBy.get(facility.id) ?? 0}
                    </TableCell>
                    <TableCell numeric className="text-sm">
                      {formatMinutes(avgByFacility.get(facility.id) ?? null)}
                    </TableCell>
                    <TableCell numeric className="text-sm">
                      {facility._count.users}
                    </TableCell>
                  </TableRow>
                );
              })
            )}
          </TableBody>
        </Table>
      </Panel>

      <Panel
        title="Unassigned cases"
        hint="Open cases with no named owner, oldest first — the work most likely to be forgotten."
        icon={<UserRoundX />}
        action={
          canAssign ? (
            <Badge tone="indigo" dot>
              Assignment enabled for your role
            </Badge>
          ) : (
            <Badge tone="neutral">Read only for your role</Badge>
          )
        }
        bodyClassName="p-0"
      >
        {unassigned.length === 0 ? (
          <div className="p-5">
            <EmptyState
              icon={<UserRoundX className="size-5" />}
              title="Every open case has an owner"
              description="Nothing in your scope is sitting unassigned. New cases appear here as soon as they are opened."
            />
          </div>
        ) : (
          <Table>
            <TableHeader sticky>
              <TableRow>
                <TableHead>Case</TableHead>
                <TableHead>Facility</TableHead>
                <TableHead>Category</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Open for</TableHead>
                <TableHead className="text-right">Action</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {unassigned.map((item) => (
                <TableRow key={item.id}>
                  <TableCell>
                    <Link
                      href={`/cases/${item.id}`}
                      className="font-mono text-xs font-semibold text-primary hover:underline"
                    >
                      {item.caseCode}
                    </Link>
                  </TableCell>
                  <TableCell className="text-xs">{item.facility.name}</TableCell>
                  <TableCell>
                    <CategoryBadge category={item.triageCategory} />
                  </TableCell>
                  <TableCell>
                    <StatusBadge status={item.status} />
                  </TableCell>
                  <TableCell className="text-xs text-muted-foreground tabular-nums">
                    {formatDuration(item.createdAt)}
                  </TableCell>
                  <TableCell className="text-right">
                    {canAssign ? (
                      <AssignCaseDialog
                        caseId={item.id}
                        caseCode={item.caseCode}
                        currentAssigneeId={null}
                        staff={staffOptions}
                      />
                    ) : (
                      <span className="text-xs text-muted-foreground">View only</span>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </Panel>

      <Panel
        title="How these figures are derived"
        tone="muted"
        icon={<Timer />}
      >
        <ul className="space-y-2 text-xs leading-relaxed text-muted-foreground">
          <li>
            &ldquo;Avg. review&rdquo; is case creation to the first recorded review for that facility,
            averaged across reviewed cases. It shows &ldquo;—&rdquo; until a review exists.
          </li>
          <li>
            &ldquo;Referrals&rdquo; counts referrals raised <em>from</em> each facility, not referrals
            received by it.
          </li>
          <li>
            Assignment respects case scope: a case can only be handed to an active staff member you are
            allowed to see, and the change is written to the case audit history.
          </li>
          <li>Triage categories are workflow priority buckets, not diagnoses.</li>
        </ul>
      </Panel>
    </div>
  );
}
