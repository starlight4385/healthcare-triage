import Link from 'next/link';
import { AlertTriangle, CalendarCheck2, CalendarClock, ListChecks, Timer } from 'lucide-react';
import { getCurrentUser } from '@/lib/auth';
import { listFollowUps } from '@/server/queries';
import { Panel } from '@/components/ui/card';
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
import { Alert } from '@/components/ui/feedback';
import { CategoryBadge, StatusBadge } from '@/components/ui/domain-badges';
import { StatCard, SectionHeading } from '@/components/ui/stat-card';
import { CompleteFollowUpDialog } from '@/components/dashboard/follow-up-complete';
import { FilterSelect } from '@/components/dashboard/worklist-controls';
import { NotPermitted } from '@/components/dashboard/shared';
import { cn, formatDate, formatDuration } from '@/lib/utils';
import { TONE_CLASSES } from '@/lib/constants';

export const metadata = { title: 'Follow-ups' };

/**
 * FOLLOW-UP WORKLIST
 * ------------------
 * Every scheduled follow-up in the viewer's scope, most urgent first: anything
 * already past its due date is shown first and marked with the shared urgent
 * tone, so "overdue" reads as overdue without inventing a new colour.
 *
 * Scoping comes from `listFollowUps`, which applies the facility restriction in
 * one place, so a nurse cannot see another facility's tasks.
 */

const STATUS_FILTERS: Record<string, string[] | null> = {
  '': null,
  SCHEDULED: ['SCHEDULED'],
  DUE: ['DUE'],
  DONE: ['COMPLETED', 'MISSED', 'CANCELLED'],
};

export default async function FollowUpsPage({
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
  const statusKey = rawStatus && rawStatus in STATUS_FILTERS ? rawStatus : '';
  const statuses = STATUS_FILTERS[statusKey];
  const canComplete = user.capabilities.includes('case:follow-up');
  const canCloseCase = user.capabilities.includes('case:close');

  const followUps = await listFollowUps(user, statuses ?? undefined);

  // The reference instant for the due/overdue maths, captured once here in the
  // page's async body and reused for every row, so the whole page is compared
  // against a single "now" (and nothing reads the clock again while rendering).
  const now = new Date();
  const overdue = followUps.filter((item) => new Date(item.dueDate).getTime() < now.getTime());
  const dueToday = followUps.filter((item) => {
    const due = new Date(item.dueDate);
    const start = new Date(now);
    start.setHours(0, 0, 0, 0);
    const end = new Date(start.getTime() + 86_400_000);
    return due.getTime() >= now.getTime() && due >= start && due < end;
  });
  const upcoming = followUps.filter(
    (item) => !overdue.includes(item) && !dueToday.includes(item),
  );

  return (
    <div className="space-y-5">
      <SectionHeading
        eyebrow={`${user.facilityName ?? 'All facilities'} · Worklist`}
        title="Follow-ups"
        description="Scheduled tasks with a due date and a named owner. Overdue tasks are listed first — a missed follow-up means the patient has not been contacted, not that anything clinical has changed."
        action={
          <FilterSelect
            paramName="status"
            value={statusKey}
            label="Filter by status"
            allLabel="Open (scheduled and due)"
            options={[
              { value: 'SCHEDULED', label: 'Scheduled' },
              { value: 'DUE', label: 'Due now' },
              { value: 'DONE', label: 'Recorded outcomes' },
            ]}
            className="w-full sm:w-56"
          />
        }
      />

      <div className="grid gap-3 sm:grid-cols-3">
        <StatCard
          label="Overdue"
          value={overdue.length}
          hint="Past the due date and still open"
          icon={<AlertTriangle />}
          tone="urgent"
          emphasis={overdue.length > 0}
        />
        <StatCard
          label="Due today"
          value={dueToday.length}
          hint={formatDate(now)}
          icon={<CalendarClock />}
          tone="warning"
        />
        <StatCard
          label="Upcoming"
          value={upcoming.length}
          hint="Due after today"
          icon={<CalendarCheck2 />}
          tone="followup"
        />
      </div>

      {overdue.length > 0 ? (
        <Alert
          tone="danger"
          title={`${overdue.length} follow-up${overdue.length === 1 ? ' is' : 's are'} past the due date`}
          icon={<AlertTriangle className="size-4" aria-hidden />}
        >
          These are shown first, in the overdue tone. A missed follow-up is not automatically a clinical
          problem — it means the patient has not been contacted, so the next reviewer should know.
        </Alert>
      ) : null}

      <TableFrame>
        <Table>
          <TableHeader sticky>
            <TableRow>
              <TableHead>Due</TableHead>
              <TableHead>Case</TableHead>
              <TableHead>Patient</TableHead>
              <TableHead>Reason</TableHead>
              <TableHead>Owner</TableHead>
              <TableHead>Facility</TableHead>
              <TableHead className="text-right">Action</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {followUps.length === 0 ? (
              <TableEmpty
                colSpan={7}
                icon={<ListChecks className="size-5" />}
                title={statusKey === 'DONE' ? 'No recorded outcomes yet' : 'No follow-ups scheduled'}
              >
                {statusKey === 'DONE'
                  ? 'Follow-ups that were completed, missed or cancelled appear here with their outcome note.'
                  : 'When a reviewer schedules a follow-up for a case, the task appears here with its due date and owner.'}
              </TableEmpty>
            ) : (
              followUps.map((item) => {
                const isOverdue = new Date(item.dueDate).getTime() < now.getTime();
                return (
                  <TableRow
                    key={item.id}
                    className={cn(isOverdue && 'bg-destructive-subtle/40 hover:bg-destructive-subtle/60')}
                  >
                    <TableCell>
                      <span className="block text-sm font-medium tabular-nums">
                        {formatDate(item.dueDate)}
                      </span>
                      <span
                        className={cn(
                          'mt-0.5 flex items-center gap-1 text-xs',
                          isOverdue
                            ? cn('font-semibold', TONE_CLASSES.urgent.text)
                            : 'text-muted-foreground',
                        )}
                      >
                        {isOverdue ? (
                          <>
                            <AlertTriangle className="size-3 shrink-0" aria-hidden />
                            Overdue by {formatDuration(item.dueDate)}
                          </>
                        ) : (
                          <>
                            <Timer className="size-3 shrink-0" aria-hidden />
                            In {formatDuration(now, item.dueDate)}
                          </>
                        )}
                      </span>
                    </TableCell>
                    <TableCell>
                      <Link
                        href={`/cases/${item.case.id}`}
                        className="font-mono text-xs font-semibold text-primary hover:underline"
                      >
                        {item.case.caseCode}
                      </Link>
                      <span className="mt-1 flex flex-wrap items-center gap-1.5">
                        <CategoryBadge category={item.case.triageCategory} />
                        <StatusBadge status={item.case.status} />
                      </span>
                    </TableCell>
                    <TableCell className="text-sm">
                      {item.case.patient?.fullName ?? '—'}
                      {item.case.patient?.age !== null && item.case.patient?.age !== undefined ? (
                        <span className="block text-xs text-muted-foreground">
                          {item.case.patient.age} years
                        </span>
                      ) : null}
                    </TableCell>
                    <TableCell className="max-w-72">
                      <span className="block text-sm">{item.reason}</span>
                      {item.instructions ? (
                        <span className="mt-0.5 block text-xs text-muted-foreground">
                          {item.instructions}
                        </span>
                      ) : null}
                    </TableCell>
                    <TableCell className="text-sm">
                      {item.assignedTo?.fullName ?? (
                        <span className="text-xs text-muted-foreground">Unassigned</span>
                      )}
                    </TableCell>
                    <TableCell className="text-xs text-muted-foreground">
                      {item.facility?.name ?? user.facilityName ?? '—'}
                    </TableCell>
                    <TableCell className="text-right">
                      {canComplete ? (
                        <CompleteFollowUpDialog
                          followUpId={item.id}
                          caseCode={item.case.caseCode}
                          reason={item.reason}
                          dueDate={item.dueDate.toISOString()}
                          caseStatus={item.case.status}
                          canCloseCase={canCloseCase}
                          triggerLabel={isOverdue ? 'Record now' : 'Mark complete'}
                          triggerVariant={isOverdue ? 'default' : 'outline'}
                        />
                      ) : (
                        <span className="text-xs text-muted-foreground">View only</span>
                      )}
                    </TableCell>
                  </TableRow>
                );
              })
            )}
          </TableBody>
        </Table>
      </TableFrame>

      <Panel title="Reading this worklist" tone="muted" icon={<ListChecks />}>
        <ul className="space-y-1.5 text-xs leading-relaxed text-muted-foreground">
          <li>
            Showing {followUps.length} follow-up{followUps.length === 1 ? '' : 's'} in your scope. Use the
            status filter to include completed, missed and cancelled outcomes.
          </li>
          <li>
            Recording an outcome is a deliberate act: completed, missed or cancelled, with a note that the
            next reviewer can read. Closing the parent case is offered separately and is never implied.
          </li>
        </ul>
      </Panel>
    </div>
  );
}
