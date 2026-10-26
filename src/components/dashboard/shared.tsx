import * as React from 'react';
import Link from 'next/link';
import { AlertTriangle, CalendarClock, ChevronRight, Clock, Info, ShieldAlert } from 'lucide-react';
import { cn, formatDate, formatDuration, relativeTime } from '@/lib/utils';
import { CountPill, Badge } from '@/components/ui/badge';
import { Panel } from '@/components/ui/card';
import { Alert, EmptyState, Skeleton } from '@/components/ui/feedback';
import { SectionHeading } from '@/components/ui/stat-card';
import {
  CategoryBadge,
  CategoryLegend,
  StatusBadge,
} from '@/components/ui/domain-badges';
import {
  languageLabel,
  TONE_CLASSES,
  TRIAGE_CATEGORY_META,
  type ToneKey,
  type TriageCategory,
} from '@/lib/constants';

/**
 * SHARED DASHBOARD PIECES
 * -----------------------
 * Every role dashboard is assembled from these primitives so that the same
 * concept (a case in a queue, a follow-up, a triage category) looks and reads
 * identically everywhere. It also keeps the colour system in one place: the
 * triage category colour a reviewer learns on one screen is the same colour on
 * every other screen, in either theme.
 *
 * Two product rules are encoded here rather than repeated per page:
 *   1. A triage category is a WORKFLOW PRIORITY BUCKET, never a diagnosis.
 *   2. Analytics surfaces describe populations, never named patients.
 */

export interface CaseListItem {
  id: string;
  caseCode: string;
  status: string;
  triageCategory: string;
  chiefComplaint?: string | null;
  preferredLanguage?: string;
  requiresInfo?: boolean;
  createdAt: Date | string;
  lastActivityAt: Date | string;
  patient: {
    fullName: string;
    age?: number | null;
    ageUnit?: string | null;
    gender?: string | null;
  };
  facility?: { name: string } | null;
  assignedTo?: { fullName: string; roleKey?: string } | null;
  urgencyFlags?: { severity: string; isAcknowledged: boolean }[];
}

export interface FollowUpListItem {
  id: string;
  reason: string;
  instructions?: string | null;
  status: string;
  dueDate: Date | string;
  case: { id: string; caseCode: string; patient?: { fullName: string } | null };
  assignedTo?: { fullName: string } | null;
  facility?: { name: string } | null;
}

/** Palette matched to the semantic tones in constants.ts. */
export const CATEGORY_COLORS: Record<string, string> = {
  URGENT: '#ef4444',   // Immediate (Red)
  ORANGE: '#f97316',   // Very Urgent (Orange)
  REVIEW: '#0ea5e9',   // Urgent Review (Sky / Blue)
  ROUTINE: '#10b981',  // Routine (Emerald / Green)
  REFERRAL: '#8b5cf6', // Referral (Violet / Purple)
};

/**
 * Referral lifecycle labels. A referral has its own status vocabulary (the case
 * status map does not cover draft/approved/sent), so it gets its own badge
 * rather than being forced through the case vocabulary.
 */
export const REFERRAL_STATUS_META: Record<string, { label: string; tone: ToneKey }> = {
  DRAFT: { label: 'Draft', tone: 'neutral' },
  AI_DRAFTED: { label: 'AI-assisted draft', tone: 'referral' },
  PENDING_REVIEW: { label: 'Pending review', tone: 'warning' },
  APPROVED: { label: 'Approved', tone: 'indigo' },
  SENT: { label: 'Sent', tone: 'referral' },
  ACKNOWLEDGED: { label: 'Acknowledged', tone: 'routine' },
  CANCELLED: { label: 'Cancelled', tone: 'closed' },
};

export function ReferralStatusBadge({ status }: { status: string }) {
  const meta = REFERRAL_STATUS_META[status];
  return (
    <Badge tone={meta?.tone ?? 'neutral'} dot>
      {meta?.label ?? status}
    </Badge>
  );
}

export function ageLabel(age?: number | null, ageUnit?: string | null): string {
  if (age === null || age === undefined) return 'Age not recorded';
  return ageUnit === 'months' ? `${age} months` : `${age} years`;
}

/** Working age band, mirroring `ageBand` in lib/utils. */
export function bandLabel(age?: number | null, ageUnit?: string | null): string {
  if (age === null || age === undefined) return 'Not recorded';
  if (ageUnit === 'months') return 'Under 1 year';
  return `${age} years`;
}

export function isOverdue(dueDate: Date | string): boolean {
  return new Date(dueDate).getTime() < Date.now();
}

/** Average review minutes rendered the way a reviewer reads a clock. */
export function formatMinutes(minutes: number | null | undefined): string {
  if (minutes === null || minutes === undefined) return '—';
  if (minutes < 1) return '<1m';
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest ? `${hours}h ${rest}m` : `${hours}h`;
}

/** Ordered (urgent → routine) chart series for a category-count record. */
export function categorySeries(counts: Record<string, number>) {
  return (Object.keys(TRIAGE_CATEGORY_META) as TriageCategory[]).map((key) => ({
    label: TRIAGE_CATEGORY_META[key].label,
    value: counts[key] ?? 0,
    color: CATEGORY_COLORS[key],
  }));
}

// ---------------------------------------------------------------- header --

/**
 * Dashboard header. Role and facility live in the eyebrow (context, not the
 * headline), the title states the page's purpose, and the legend underneath
 * says once and for all that these colours are routing buckets.
 */
export function DashboardHeader({
  title,
  roleLabel,
  facilityName,
  description,
  action,
}: {
  title: string;
  roleLabel: string;
  facilityName: string | null;
  description?: string;
  action?: React.ReactNode;
}) {
  return (
    <header className="space-y-3">
      <SectionHeading
        eyebrow={`${roleLabel} · ${facilityName ?? 'All facilities'}`}
        title={title}
        description={description}
        action={action}
      />

      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-t border-border/70 pt-3">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <span className="text-[10px] font-semibold uppercase tracking-[0.09em] text-muted-foreground">
            Workflow buckets
          </span>
          <CategoryLegend />
        </div>
        <p className="text-[11px] text-muted-foreground tabular-nums">
          Information current as of {formatDate(new Date())}
        </p>
      </div>
    </header>
  );
}

// ----------------------------------------------------------------- lists --

/**
 * One case in a queue. The whole row is the link to the case, so the affordance
 * is the row itself rather than a small code in the corner; the chevron is the
 * visual cue and the row keeps its hover state on keyboard focus too.
 */
export function CaseRow({ item, showQueueTime = true }: { item: CaseListItem; showQueueTime?: boolean }) {
  const flags = item.urgencyFlags ?? [];
  const unacknowledged = flags.filter((flag) => !flag.isAcknowledged).length;
  // A brand-new case has been waiting since it was created; a case already in
  // review has been waiting since the last person touched it.
  const waitingSince =
    item.status === 'NEW' || item.status === 'PROCESSING' ? item.createdAt : item.lastActivityAt;

  return (
    <li>
      <Link
        href={`/cases/${item.id}`}
        className="group flex items-center gap-3 px-4 py-3.5 transition-colors hover:bg-muted/50 focus-visible:bg-muted/50"
      >
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-mono text-xs font-semibold text-primary">{item.caseCode}</span>
            <CategoryBadge category={item.triageCategory} />
            <StatusBadge status={item.status} />
            {unacknowledged > 0 ? (
              <span
                className="inline-flex items-center gap-1.5 rounded-full bg-red-500/10 px-2 py-0.5 text-[10px] font-bold text-red-600 dark:text-red-400 ring-1 ring-inset ring-red-500/30 shadow-2xs"
                title={`${unacknowledged} unacknowledged urgency flag${unacknowledged > 1 ? 's' : ''}`}
              >
                <span className="size-1.5 rounded-full bg-red-500 animate-pulse" aria-hidden />
                {unacknowledged} Critical Flag{unacknowledged > 1 ? 's' : ''}
              </span>
            ) : null}
          </div>

          <p className="mt-1 truncate text-sm font-medium text-foreground">
            {item.patient.fullName}
            <span className="font-normal text-muted-foreground">
              {' · '}
              {ageLabel(item.patient.age, item.patient.ageUnit)}
              {item.preferredLanguage ? ` · ${languageLabel(item.preferredLanguage)}` : ''}
            </span>
          </p>

          {item.chiefComplaint ? (
            <p className="mt-0.5 line-clamp-1 text-xs text-muted-foreground">{item.chiefComplaint}</p>
          ) : null}
        </div>

        <div className="shrink-0 text-right text-xs text-muted-foreground">
          {showQueueTime ? (
            <span className="inline-flex items-center gap-1 rounded-full bg-muted px-2 py-0.5 font-medium tabular-nums text-foreground ring-1 ring-inset ring-border">
              <Clock className="size-3" aria-hidden />
              Waiting {formatDuration(waitingSince)}
            </span>
          ) : null}
          <p className="mt-1.5">
            {item.assignedTo?.fullName ? `Assigned: ${item.assignedTo.fullName}` : 'Unassigned'}
          </p>
          <p className="mt-0.5">{relativeTime(item.lastActivityAt)}</p>
        </div>

        <ChevronRight
          className="size-4 shrink-0 text-muted-foreground/50 transition-transform duration-200 group-hover:translate-x-0.5 group-hover:text-primary"
          aria-hidden
        />
      </Link>
    </li>
  );
}

export function CaseListPanel({
  title,
  hint,
  icon,
  action,
  cases,
  emptyTitle,
  emptyDescription,
  tone = 'default',
  showQueueTime = true,
  className,
}: {
  title: string;
  hint?: React.ReactNode;
  icon?: React.ReactNode;
  action?: React.ReactNode;
  cases: CaseListItem[];
  emptyTitle: string;
  emptyDescription: string;
  tone?: 'default' | 'ai' | 'danger' | 'muted';
  showQueueTime?: boolean;
  className?: string;
}) {
  const defaultAction =
    tone === 'danger' && cases.length > 0 ? (
      <Badge tone="urgent" dot className="font-semibold shadow-2xs">
        {cases.length} active flag{cases.length > 1 ? 's' : ''}
      </Badge>
    ) : (
      <Badge variant="outline">{cases.length}</Badge>
    );

  return (
    <Panel
      title={title}
      hint={hint}
      icon={icon}
      action={action ?? defaultAction}
      tone={tone}
      className={className}
      bodyClassName={cases.length === 0 ? undefined : 'p-0'}
    >
      {cases.length === 0 ? (
        <EmptyState icon={icon} title={emptyTitle} description={emptyDescription} />
      ) : (
        <ul className="divide-y divide-border/70">
          {cases.map((item) => (
            <CaseRow key={item.id} item={item} showQueueTime={showQueueTime} />
          ))}
        </ul>
      )}
    </Panel>
  );
}

export function CaseListSkeletonPanel({
  title,
  hint,
  icon,
  tone = 'default',
  rows = 4,
}: {
  title: string;
  hint?: React.ReactNode;
  icon?: React.ReactNode;
  tone?: 'default' | 'ai' | 'danger' | 'muted';
  rows?: number;
}) {
  return (
    <Panel
      title={title}
      hint={hint}
      icon={icon}
      action={<Skeleton className="h-5 w-8 rounded-full" />}
      tone={tone}
      bodyClassName="p-0"
    >
      <div className="divide-y divide-border/70">
        {Array.from({ length: rows }).map((_, i) => (
          <div key={i} className="flex items-center justify-between gap-3 px-4 py-3.5">
            <div className="space-y-2 flex-1">
              <div className="flex items-center gap-2">
                <Skeleton className="h-4 w-20" />
                <Skeleton className="h-4 w-16" />
                <Skeleton className="h-4 w-24" />
              </div>
              <Skeleton className="h-4 w-48" />
              <Skeleton className="h-3 w-64 max-w-full" />
            </div>
            <div className="space-y-1.5 flex flex-col items-end shrink-0">
              <Skeleton className="h-4 w-20 rounded-full" />
              <Skeleton className="h-3 w-16" />
            </div>
          </div>
        ))}
      </div>
    </Panel>
  );
}

export function FollowUpListSkeleton({ rows = 3 }: { rows?: number }) {
  return (
    <div className="divide-y divide-border/70">
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="flex items-center justify-between gap-3 p-3">
          <div className="space-y-1.5 flex-1">
            <div className="flex items-center gap-2">
              <Skeleton className="h-4 w-16" />
              <Skeleton className="h-4 w-28" />
            </div>
            <Skeleton className="h-3 w-40" />
          </div>
          <Skeleton className="h-4 w-16 rounded-full shrink-0" />
        </div>
      ))}
    </div>
  );
}

export function FollowUpList({
  items,
  emptyTitle = 'No follow-ups scheduled',
  emptyDescription = 'Follow-ups created from a case review appear here with their due date.',
  showCase = true,
  className,
}: {
  items: FollowUpListItem[];
  emptyTitle?: string;
  emptyDescription?: string;
  showCase?: boolean;
  className?: string;
}) {
  if (items.length === 0) {
    return (
      <EmptyState
        icon={<CalendarClock className="size-5" />}
        title={emptyTitle}
        description={emptyDescription}
        className={className}
      />
    );
  }

  return (
    <ul className={cn('divide-y divide-border/70', className)}>
      {items.map((item) => {
        const overdue = isOverdue(item.dueDate);
        const tone: ToneKey = overdue ? 'urgent' : 'warning';
        return (
          <li
            key={item.id}
            className={cn(
              'flex flex-wrap items-start justify-between gap-3 px-4 py-3 transition-colors hover:bg-muted/50',
              overdue && 'bg-destructive-subtle/40',
            )}
          >
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                {showCase ? (
                  <Link
                    href={`/cases/${item.case.id}`}
                    className="font-mono text-xs font-semibold text-primary hover:underline"
                  >
                    {item.case.caseCode}
                  </Link>
                ) : null}
                <span
                  className={cn(
                    'inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium ring-1 ring-inset',
                    TONE_CLASSES[tone].badge,
                  )}
                >
                  {overdue ? (
                    <AlertTriangle className="size-3" aria-hidden />
                  ) : (
                    <CalendarClock className="size-3" aria-hidden />
                  )}
                  {overdue ? 'Overdue' : 'Scheduled'}
                </span>
              </div>
              <p className="mt-1 truncate text-sm text-foreground">{item.reason}</p>
              {showCase && item.case.patient?.fullName ? (
                <p className="mt-0.5 truncate text-xs text-muted-foreground">
                  {item.case.patient.fullName}
                  {item.facility?.name ? ` · ${item.facility.name}` : ''}
                </p>
              ) : null}
            </div>
            <div className="shrink-0 text-right text-xs">
              <p className={cn('font-medium tabular-nums', TONE_CLASSES[tone].text)}>
                Due {formatDate(item.dueDate)}
              </p>
              <p className="mt-0.5 text-muted-foreground">
                {item.assignedTo?.fullName ? `Owner: ${item.assignedTo.fullName}` : 'Unassigned'}
              </p>
            </div>
          </li>
        );
      })}
    </ul>
  );
}

// ---------------------------------------------------------------- notices --

/** Shown when a page is opened by a role that does not hold the capability. */
export function NotPermitted({ capability }: { capability: string }) {
  return (
    <div className="mx-auto max-w-2xl py-8">
      <EmptyState
        icon={<ShieldAlert className="size-6" />}
        title="This area is not available for your role"
        description={`Opening this page requires the "${capability}" capability. Permissions are enforced on the server for every request — hiding a menu item is presentation only. Ask an administrator if you need access.`}
        action={
          <Link href="/dashboard" className="text-sm font-medium text-primary hover:underline">
            Back to dashboard
          </Link>
        }
      />
    </div>
  );
}

/**
 * The standing note on every aggregated surface. Analytics deliberately carry
 * no patient identifiers, so the counts cannot be traced back to a person.
 */
export function PrivacyNote({
  children,
  className,
}: {
  children?: React.ReactNode;
  className?: string;
}) {
  return (
    <Alert
      tone="info"
      title="Aggregated view — no patient identifiers"
      className={className}
      icon={<Info className="size-4 text-sky-600 dark:text-sky-400" aria-hidden />}
    >
      {children ??
        'These figures count cases, not people: no name, contact detail or patient code is selected by this query, so nothing here can be traced back to an individual.'}
    </Alert>
  );
}

/** Reminder that the triage category is a routing bucket, not a clinical finding. */
export function CategoryNotDiagnosisNote({ className }: { className?: string }) {
  return (
    <p className={cn('text-[11px] leading-relaxed text-muted-foreground', className)}>
      Triage categories are workflow priority buckets used to route a case to the right reviewer. They
      are not diagnoses and do not describe a medical condition.
    </p>
  );
}
