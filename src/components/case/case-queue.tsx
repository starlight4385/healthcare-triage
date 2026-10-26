'use client';

import * as React from 'react';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { ClipboardList, Info, Loader2, PlusCircle, Search, X } from 'lucide-react';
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
import { CountPill } from '@/components/ui/badge';
import { Button, buttonVariants } from '@/components/ui/button';
import { Checkbox, Input, Label, Select } from '@/components/ui/input';
import { CategoryBadge, CategoryLegend, StatusBadge } from '@/components/ui/domain-badges';
import { SectionHeading } from '@/components/ui/stat-card';
import {
  CASE_STATUS_META,
  TRIAGE_CATEGORY_META,
  languageLabel,
  type CaseStatus,
  type TriageCategory,
} from '@/lib/constants';
import { cn, formatDateTime, relativeTime } from '@/lib/utils';

/**
 * THE TRIAGE QUEUE
 * ----------------
 * One component renders every queue view (/cases, /cases/urgent,
 * /cases/assigned). The rows arrive already filtered from the server, so the
 * scoping decision is made once, on the server, from the caller's capabilities.
 *
 * Filters are held in the URL, which means:
 *   - a refresh (or a shared link) keeps exactly the same view,
 *   - the back button walks the reviewer's filter history.
 *
 * A triage category is a WORKFLOW PRIORITY, never a diagnosis — the legend and
 * the hint under the table say so explicitly.
 */

export interface CaseQueueRow {
  id: string;
  caseCode: string;
  status: string;
  triageCategory: string;
  priority: number;
  preferredLanguage: string;
  chiefComplaint: string | null;
  submittedAt: Date | string | null;
  createdAt: Date | string;
  lastActivityAt: Date | string;
  requiresInfo: boolean;
  patient: { fullName: string; age: number | null; ageUnit: string; gender: string | null };
  facility: { name: string; type: string } | null;
  assignedTo: { fullName: string; roleKey: string } | null;
  urgencyFlags: { id: string; severity: string; isAcknowledged: boolean }[];
}

export interface CaseQueueFilters {
  status?: string;
  category?: string;
  q?: string;
  mine?: boolean;
  urgent?: boolean;
}

interface CaseQueueProps {
  rows: CaseQueueRow[];
  total: number;
  title: string;
  description?: string;
  /** Show the "Create a case" affordance (capability `case:create`). */
  canCreate?: boolean;
  /** Show the "My cases only" toggle at all. */
  allowMine?: boolean;
  /** The preset is fixed (used by /cases/urgent and /cases/assigned). */
  lockUrgent?: boolean;
  lockMine?: boolean;
  initialFilters?: CaseQueueFilters;
  /** Whether this view is strictly the OPD queue (excludes Red & Orange). */
  opdOnly?: boolean;
  /** Number of active emergency cases currently in Emergency Department. */
  emergencyCount?: number;
}

const STATUS_ORDER: CaseStatus[] = [
  'NEW',
  'PROCESSING',
  'AWAITING_INFORMATION',
  'READY_FOR_REVIEW',
  'UNDER_NURSE_REVIEW',
  'UNDER_DOCTOR_REVIEW',
  'REFERRED',
  'FOLLOW_UP',
  'CONTINUE_AT_FACILITY',
  'CLOSED',
];

const CATEGORY_ORDER: TriageCategory[] = ['URGENT', 'ORANGE', 'REVIEW', 'ROUTINE', 'REFERRAL'];

/**
 * The search box holds the typed query locally while the reviewer types. It is
 * keyed on the applied query by `CaseQueue`, so whenever that changes — a
 * filter chip is removed, "Clear all filters" is used, or the browser moves
 * back — the form remounts with the value that is actually applied, instead of
 * an effect syncing the draft.
 */
function QueueSearchForm({
  initialQuery,
  onApply,
}: {
  initialQuery: string;
  onApply: (query: string | null) => void;
}) {
  const [draft, setDraft] = React.useState(initialQuery);

  return (
    <form
      className="min-w-[15rem] flex-1"
      onSubmit={(event) => {
        event.preventDefault();
        onApply(draft.trim() || null);
      }}
    >
      <Label htmlFor="queue-search" className="mb-1 block">
        Search
      </Label>
      <div className="flex gap-2">
        <div className="relative flex-1">
          <Search
            className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground"
            aria-hidden
          />
          <Input
            id="queue-search"
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            placeholder="Case ID, patient name or complaint"
            className="pl-8"
          />
        </div>
        <Button type="submit" variant="outline" size="sm" className="h-9">
          Search
        </Button>
      </div>
    </form>
  );
}

export function CaseQueue({
  rows,
  total,
  title,
  description,
  canCreate = false,
  allowMine = true,
  lockUrgent = false,
  lockMine = false,
  initialFilters,
  opdOnly = false,
  emergencyCount,
}: CaseQueueProps) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [pending, startTransition] = React.useTransition();

  const readParam = React.useCallback(
    (key: string, preset?: string) => searchParams.get(key) ?? preset ?? '',
    [searchParams],
  );

  const status = readParam('status', initialFilters?.status);
  const category = readParam('category', initialFilters?.category);
  const search = readParam('q', initialFilters?.q);
  const urgent = lockUrgent ? true : readParam('urgent', initialFilters?.urgent ? 'true' : '') === 'true';
  const mine = lockMine ? true : readParam('mine', initialFilters?.mine ? 'true' : '') === 'true';

  const categoryOptions: TriageCategory[] = opdOnly
    ? ['REVIEW', 'ROUTINE', 'REFERRAL']
    : CATEGORY_ORDER;

  const apply = React.useCallback(
    (updates: Record<string, string | null>) => {
      const params = new URLSearchParams(searchParams.toString());
      for (const [key, value] of Object.entries(updates)) {
        if (value === null || value === '') params.delete(key);
        else params.set(key, value);
      }
      const query = params.toString();
      startTransition(() => {
        router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false });
      });
    },
    [pathname, router, searchParams],
  );

  const chips: { label: string; onRemove: () => void }[] = [];
  if (status) {
    chips.push({
      label: `Status: ${CASE_STATUS_META[status as CaseStatus]?.label ?? status}`,
      onRemove: () => apply({ status: null }),
    });
  }
  if (category) {
    chips.push({
      label: `Category: ${TRIAGE_CATEGORY_META[category as TriageCategory]?.label ?? category}`,
      onRemove: () => apply({ category: null }),
    });
  }
  if (search) {
    chips.push({ label: `Search: “${search}”`, onRemove: () => apply({ q: null }) });
  }
  if (urgent && !lockUrgent) {
    chips.push({ label: 'Urgent only', onRemove: () => apply({ urgent: null }) });
  }
  if (mine && !lockMine) {
    chips.push({ label: 'My cases only', onRemove: () => apply({ mine: null }) });
  }

  const hasFilters = chips.length > 0;

  return (
    <div className="space-y-4">
      <SectionHeading
        title={title}
        description={description}
        action={
          canCreate ? (
            <Button asChild variant="darkPill" size="pill">
              <Link href="/cases/new">
                <PlusCircle aria-hidden />
                Create a case
              </Link>
            </Button>
          ) : null
        }
      />

      {/* ------------------------------------------------------------ filters -- */}
      <div className="no-print space-y-3.5 rounded-2xl border border-card-border/80 bg-card p-4 shadow-sm">
        {opdOnly ? (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-red-500/25 bg-red-500/5 px-3.5 py-2.5 text-xs shadow-2xs">
            <div className="flex items-center gap-2 text-foreground">
              <span className="flex size-2 rounded-full bg-red-500 animate-pulse" />
              <span>
                <strong className="text-red-600 dark:text-red-400 font-semibold">Emergency Partition Active:</strong>{' '}
                🔴 Immediate and 🟠 Very Urgent cases bypass OPD directly to the Emergency Department.
              </span>
            </div>
            <Link
              href="/emergency"
              className="inline-flex items-center gap-1.5 rounded-full bg-red-600 px-3 py-1 text-[11px] font-semibold text-white shadow-2xs hover:bg-red-700 transition-colors"
            >
              <span>View Emergency Dept</span>
              {emergencyCount !== undefined && emergencyCount > 0 ? (
                <span className="rounded-full bg-white/20 px-1.5 py-0.2 text-[10px] font-bold tabular-nums">
                  {emergencyCount}
                </span>
              ) : null}
            </Link>
          </div>
        ) : null}

        <div className="flex flex-wrap items-end gap-3">
          <QueueSearchForm key={search} initialQuery={search} onApply={(query) => apply({ q: query })} />

          <div className="w-44">
            <Label htmlFor="queue-status" className="mb-1 block">
              Status
            </Label>
            <Select
              id="queue-status"
              value={status}
              onChange={(event) => apply({ status: event.target.value || null })}
            >
              <option value="">All statuses</option>
              {STATUS_ORDER.map((key) => (
                <option key={key} value={key}>
                  {CASE_STATUS_META[key].label}
                </option>
              ))}
            </Select>
          </div>

          <div className="w-44">
            <Label htmlFor="queue-category" className="mb-1 block">
              Triage category
            </Label>
            <Select
              id="queue-category"
              value={category}
              onChange={(event) => apply({ category: event.target.value || null })}
            >
              <option value="">{opdOnly ? 'All OPD categories' : 'All categories'}</option>
              {categoryOptions.map((key) => (
                <option key={key} value={key}>
                  {TRIAGE_CATEGORY_META[key].label}
                </option>
              ))}
            </Select>
          </div>

          <div className="flex items-center gap-4 pb-2">
            {!opdOnly ? (
              <label className="flex cursor-pointer items-center gap-2 text-sm">
                <Checkbox
                  checked={urgent}
                  disabled={lockUrgent}
                  onChange={(event) => apply({ urgent: event.target.checked ? 'true' : null })}
                />
                Urgent only
              </label>
            ) : null}
            {allowMine ? (
              <label className="flex cursor-pointer items-center gap-2 text-sm">
                <Checkbox
                  checked={mine}
                  disabled={lockMine}
                  onChange={(event) => apply({ mine: event.target.checked ? 'true' : null })}
                />
                My cases only
              </label>
            ) : null}
          </div>

          {pending ? (
            <span
              className="inline-flex items-center gap-1.5 pb-2 text-xs text-muted-foreground"
              role="status"
            >
              <Loader2 className="size-3.5 animate-spin" aria-hidden />
              Updating…
            </span>
          ) : null}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-card-border pt-3.5">
          <p className="text-xs text-muted-foreground">
            <span className="font-semibold tabular-nums text-foreground">{rows.length}</span> of{' '}
            <span className="tabular-nums">{total}</span> case
            {total === 1 ? '' : 's'} shown
            {hasFilters ? ' — filters applied' : ''}
          </p>
          <CategoryLegend />
        </div>

        {hasFilters ? (
          <div className="flex flex-wrap items-center gap-2 border-t border-card-border pt-3.5">
            <span className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
              Filters
            </span>
            {chips.map((chip) => (
              <span
                key={chip.label}
                className="inline-flex items-center gap-1.5 rounded-full border border-border bg-secondary py-1 pl-2.5 pr-1.5 text-[11px] font-medium"
              >
                {chip.label}
                <button
                  type="button"
                  onClick={chip.onRemove}
                  className="rounded-full p-0.5 text-muted-foreground transition-colors hover:bg-card hover:text-foreground"
                  aria-label={`Remove filter ${chip.label}`}
                >
                  <X className="size-3" aria-hidden />
                </button>
              </span>
            ))}
            <button
              type="button"
              onClick={() => apply({ status: null, category: null, q: null, urgent: null, mine: null })}
              className="rounded-full px-2 py-1 text-[11px] font-medium text-primary underline-offset-4 transition-colors hover:bg-primary-subtle hover:underline"
            >
              Clear all filters
            </button>
          </div>
        ) : null}

        <div className="rounded-lg border border-border/70 bg-card/60 p-2.5 text-[11px] text-muted-foreground flex flex-wrap items-center justify-between gap-2.5 shadow-2xs">
          <div className="flex items-center gap-1.5">
            <span className="size-2 rounded-full bg-red-500 animate-pulse" />
            <strong className="text-foreground">Track 1 — Emergency Department (🔴 Red & 🟠 Orange):</strong>
            <span>Direct fast-track for acute life threats (bypasses OPD).</span>
          </div>
          <div className="flex items-center gap-1.5">
            <span className="size-2 rounded-full bg-amber-500" />
            <strong className="text-foreground">Track 2 — OPD Queue Triage (🟡 Yellow, 🟢 Green & 🔵 Blue):</strong>
            <span>Prioritized outpatient waiting queue (Yellow = Priority review).</span>
          </div>
        </div>

        <p className="flex items-start gap-1.5 text-[11px] leading-relaxed text-muted-foreground">
          <Info className="mt-0.5 size-3 shrink-0" aria-hidden />
          <span>
            Triage categories are workflow priority buckets used to route a case to the right
            reviewer. They are <strong className="font-semibold">not diagnoses</strong> and carry no
            clinical meaning.
          </span>
        </p>
      </div>

      {/* -------------------------------------------------------------- table -- */}
      <TableFrame>
        <Table>
          <TableHeader sticky>
            <TableRow className="hover:bg-transparent">
              <TableHead>Case ID</TableHead>
              <TableHead>Patient</TableHead>
              <TableHead numeric>Age</TableHead>
              <TableHead>Language</TableHead>
              <TableHead>Submitted Time</TableHead>
              <TableHead>Triage Category</TableHead>
              <TableHead>Status</TableHead>
              <TableHead>Assigned To</TableHead>
              <TableHead className="no-print text-right">Action</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.length === 0 ? (
              <TableEmpty colSpan={9} icon={<ClipboardList aria-hidden />} title="No cases match this view">
                {hasFilters ? (
                  <div className="space-y-3">
                    <p>
                      Try removing a filter or widening the search. Cases appear here as soon as they
                      are submitted.
                    </p>
                    <div className="flex flex-wrap items-center justify-center gap-2">
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() =>
                          apply({ status: null, category: null, q: null, urgent: null, mine: null })
                        }
                      >
                        Clear filters
                      </Button>
                      {canCreate ? (
                        <Button asChild size="sm">
                          <Link href="/cases/new">
                            <PlusCircle aria-hidden />
                            Create a case
                          </Link>
                        </Button>
                      ) : null}
                    </div>
                  </div>
                ) : (
                  <div className="space-y-3">
                    <p>No cases have been submitted yet for this scope.</p>
                    {canCreate ? (
                      <Button asChild size="sm">
                        <Link href="/cases/new">
                          <PlusCircle aria-hidden />
                          Create a case
                        </Link>
                      </Button>
                    ) : null}
                  </div>
                )}
              </TableEmpty>
            ) : (
              rows.map((row) => {
                const unacknowledged = row.urgencyFlags.filter((flag) => !flag.isAcknowledged).length;
                const submitted = row.submittedAt ?? row.createdAt;
                return (
                  <TableRow
                    key={row.id}
                    className="cursor-pointer [content-visibility:auto] [contain-intrinsic-size:auto_56px]"
                    onClick={() => router.push(`/cases/${row.id}`)}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter') router.push(`/cases/${row.id}`);
                    }}
                    tabIndex={0}
                    role="link"
                    aria-label={`Open case ${row.caseCode}`}
                  >
                    <TableCell className="font-mono text-xs font-semibold">
                      <Link
                        href={`/cases/${row.id}`}
                        className="text-primary underline-offset-4 hover:underline"
                        onClick={(event) => event.stopPropagation()}
                      >
                        {row.caseCode}
                      </Link>
                      <span className="block font-sans text-[10px] font-normal text-muted-foreground">
                        updated {relativeTime(row.lastActivityAt)}
                      </span>
                    </TableCell>
                    <TableCell>
                      <span className="font-medium">{row.patient.fullName}</span>
                      {row.chiefComplaint ? (
                        <span className="block max-w-[16rem] truncate text-xs text-muted-foreground">
                          {row.chiefComplaint}
                        </span>
                      ) : null}
                    </TableCell>
                    <TableCell numeric className="whitespace-nowrap text-sm">
                      {row.patient.age === null
                        ? '—'
                        : `${row.patient.age} ${
                            row.patient.ageUnit === 'months' ? 'months' : 'yrs'
                          }`}
                    </TableCell>
                    <TableCell className="whitespace-nowrap text-sm">
                      {languageLabel(row.preferredLanguage, true)}
                      <span className="block text-[10px] text-muted-foreground">
                        {languageLabel(row.preferredLanguage)}
                      </span>
                    </TableCell>
                    <TableCell className="whitespace-nowrap text-sm">
                      {formatDateTime(submitted)}
                      <span className="block text-[10px] text-muted-foreground tabular-nums">
                        {relativeTime(submitted)}
                      </span>
                    </TableCell>
                    <TableCell>
                      <CategoryBadge category={row.triageCategory} />
                      <span className="mt-1 block text-[10px] tabular-nums text-muted-foreground">
                        {row.triageCategory === 'URGENT'
                          ? '🚨 Emergency Dept (< 5 min)'
                          : row.triageCategory === 'ORANGE'
                            ? '🚨 Emergency Dept (< 15 min)'
                            : row.triageCategory === 'REVIEW'
                              ? '🏥 OPD Queue (Priority 30–60m)'
                              : row.triageCategory === 'ROUTINE'
                                ? '🏥 OPD Queue (Standard < 4h)'
                                : '🏥 OPD Queue (Elective/Refill)'}
                      </span>
                    </TableCell>
                    <TableCell>
                      <StatusBadge status={row.status} />
                      {row.urgencyFlags.length > 0 ? (
                        <span className="mt-1 flex items-center gap-1.5">
                          <CountPill
                            count={row.urgencyFlags.length}
                            tone={unacknowledged > 0 ? 'urgent' : 'neutral'}
                            label={`${row.urgencyFlags.length} urgency signal(s)`}
                          />
                          <span className="text-[10px] text-muted-foreground">
                            {unacknowledged > 0 ? 'urgency signal' : 'acknowledged'}
                          </span>
                        </span>
                      ) : null}
                    </TableCell>
                    <TableCell className="text-sm">
                      {row.assignedTo ? (
                        <>
                          <span className="font-medium">{row.assignedTo.fullName}</span>
                          <span className="block text-[10px] text-muted-foreground">
                            OPD Section Doctor
                          </span>
                        </>
                      ) : row.triageCategory === 'URGENT' || row.triageCategory === 'ORANGE' ? (
                        <>
                          <span className="font-medium text-red-600 dark:text-red-400">Emergency Department</span>
                          <span className="block text-[10px] text-muted-foreground">
                            Emergency Medical Team (Bypasses OPD)
                          </span>
                        </>
                      ) : (
                        <>
                          <span className="font-medium text-amber-700 dark:text-amber-400">Dr. Anjali Menon</span>
                          <span className="block text-[10px] text-muted-foreground">
                            OPD Queue Triage Clinician
                          </span>
                        </>
                      )}
                    </TableCell>
                    <TableCell className="no-print text-right">
                      <Link
                        href={`/cases/${row.id}`}
                        className={cn(buttonVariants({ variant: 'outline', size: 'sm' }))}
                        onClick={(event) => event.stopPropagation()}
                      >
                        Open
                      </Link>
                    </TableCell>
                  </TableRow>
                );
              })
            )}
          </TableBody>
        </Table>
      </TableFrame>
    </div>
  );
}
