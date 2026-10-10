import Link from 'next/link';
import { ArrowRight, Lock, ScrollText, Search } from 'lucide-react';
import { prisma } from '@/lib/prisma';
import { getCurrentUser } from '@/lib/auth';
import { Card, CardContent, Panel } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { EmptyState } from '@/components/ui/feedback';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { SearchForm, FilterSelect } from '@/components/dashboard/worklist-controls';
import { NotPermitted } from '@/components/dashboard/shared';
import { formatDateTime, relativeTime } from '@/lib/utils';
import { AUDIT_ACTION_LABELS, ROLE_LABELS, type RoleKey } from '@/lib/constants';

export const metadata = { title: 'Audit logs' };

/**
 * AUDIT LOG
 * ---------
 * The governance view: who did what, when, to which case, and what changed.
 *
 * The log is APPEND-ONLY. Nothing in the application updates or deletes an audit
 * row, which is why this page offers filters and a read-only table and no edit
 * affordance of any kind. Previous and new values are shown side by side with an
 * arrow between them so a change can be read as a before/after pair.
 *
 * Filters travel in the URL and are applied on the server.
 */

const TAKE = 200;

function prettyValue(raw: string | null): string | null {
  if (raw === null || raw === undefined || raw === '') return null;
  try {
    const parsed = JSON.parse(raw);
    if (parsed === null) return null;
    return JSON.stringify(parsed, null, 1);
  } catch {
    return raw;
  }
}

export default async function AuditLogsPage({
  searchParams,
}: {
  searchParams: Promise<{ action?: string | string[]; actor?: string | string[]; case?: string | string[] }>;
}) {
  const user = await getCurrentUser();
  if (!user) return null;

  if (!user.capabilities.includes('audit:read')) {
    return <NotPermitted capability="audit:read" />;
  }

  const params = await searchParams;
  const first = (value: string | string[] | undefined) =>
    (Array.isArray(value) ? value[0] : value)?.trim() ?? '';

  const action = first(params.action).slice(0, 60);
  const actorId = first(params.actor).slice(0, 60);
  const caseQuery = first(params.case).slice(0, 60);

  const where = {
    ...(action ? { action } : {}),
    ...(actorId ? { actorId } : {}),
    ...(caseQuery ? { case: { caseCode: { contains: caseQuery } } } : {}),
  };

  const [logs, total, actionRows, actorRows] = await Promise.all([
    prisma.auditLog.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      take: TAKE,
      include: {
        actor: { select: { fullName: true, roleKey: true } },
        case: { select: { id: true, caseCode: true } },
      },
    }),
    prisma.auditLog.count({ where }),
    prisma.auditLog.groupBy({ by: ['action'], _count: { _all: true } }),
    prisma.auditLog.findMany({
      distinct: ['actorId'],
      select: { actorId: true, actorName: true },
      orderBy: { actorName: 'asc' },
      take: 100,
    }),
  ]);

  const actionOptions = actionRows
    .map((row) => ({
      value: row.action,
      label: `${AUDIT_ACTION_LABELS[row.action] ?? row.action} (${row._count._all})`,
      count: row._count._all,
    }))
    .sort((a, b) => b.count - a.count);

  if (action && !actionOptions.some((option) => option.value === action)) {
    actionOptions.unshift({ value: action, label: action, count: 0 });
  }

  const actorOptions = actorRows
    .filter((row) => row.actorId)
    .map((row) => ({ value: row.actorId as string, label: row.actorName }));

  const hasFilters = Boolean(action || actorId || caseQuery);

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-lg font-semibold tracking-tight">
            <ScrollText className="size-4 text-muted-foreground" aria-hidden />
            Audit log
          </h1>
          <p className="mt-0.5 text-sm text-muted-foreground">
            Every meaningful action, newest first — {logs.length} of {total} matching entries shown
            {total > TAKE ? ` (limited to the most recent ${TAKE})` : ''}
          </p>
        </div>
      </header>

      <div className="rounded-lg border border-slate-300 bg-slate-50 p-3 text-xs leading-relaxed text-slate-800">
        <p className="flex items-center gap-2 font-medium">
          <Lock className="size-3.5" aria-hidden />
          This log is append-only
        </p>
        <p className="mt-1">
          No part of the application can edit or delete an audit entry — there is no endpoint that does
          so. Entries are written by the action that caused them, including the actor, the case, the
          previous value and the new value. Reading this page is itself restricted to roles holding the
          audit-read permission.
        </p>
      </div>

      <Card>
        <CardContent className="grid gap-3 p-4 lg:grid-cols-[minmax(0,1fr)_auto_auto]">
          <SearchForm
            paramName="case"
            defaultValue={caseQuery}
            placeholder="Filter by case code (e.g. TRI-2026-0001)"
            label="Filter audit entries by case code"
          />
          <FilterSelect
            paramName="actor"
            value={actorId}
            label="Filter by user"
            allLabel="All users"
            options={actorOptions}
          />
          <FilterSelect
            paramName="action"
            value={action}
            label="Filter by action"
            allLabel="All actions"
            options={actionOptions.map(({ value, label }) => ({ value, label }))}
          />
        </CardContent>
      </Card>

      <Card>
        <CardContent className="p-0">
          {logs.length === 0 ? (
            <div className="p-4">
              <EmptyState
                icon={hasFilters ? <Search className="size-5" /> : <ScrollText className="size-5" />}
                title={hasFilters ? 'No audit entries match these filters' : 'No audit entries yet'}
                description={
                  hasFilters
                    ? 'Clear a filter to widen the search. Filters are applied on the server, so only matching rows are read.'
                    : 'Audit entries are written as soon as anyone signs in, opens a case or changes something.'
                }
              />
            </div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="whitespace-nowrap">Timestamp</TableHead>
                  <TableHead>User</TableHead>
                  <TableHead>Action</TableHead>
                  <TableHead>Case</TableHead>
                  <TableHead>Summary</TableHead>
                  <TableHead>Previous / new value</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {logs.map((log) => {
                  const previous = prettyValue(log.previousValue);
                  const next = prettyValue(log.newValue);
                  const roleLabel =
                    ROLE_LABELS[(log.actor?.roleKey ?? log.actorRole) as RoleKey] ??
                    (log.actorRole || 'System');
                  return (
                    <TableRow key={log.id}>
                      <TableCell className="whitespace-nowrap align-top">
                        <span className="block text-xs font-medium">{formatDateTime(log.createdAt)}</span>
                        <span className="mt-0.5 block text-[11px] text-muted-foreground">
                          {relativeTime(log.createdAt)}
                        </span>
                      </TableCell>
                      <TableCell className="align-top">
                        <span className="block text-sm">{log.actor?.fullName ?? log.actorName}</span>
                        <span className="mt-0.5 block text-[11px] text-muted-foreground">{roleLabel}</span>
                      </TableCell>
                      <TableCell className="align-top">
                        <Badge variant="outline">{AUDIT_ACTION_LABELS[log.action] ?? log.action}</Badge>
                        <span className="mt-1 block font-mono text-[10px] text-muted-foreground">
                          {log.action}
                        </span>
                      </TableCell>
                      <TableCell className="align-top">
                        {log.case ? (
                          <Link
                            href={`/cases/${log.case.id}`}
                            className="font-mono text-xs font-medium text-primary hover:underline"
                          >
                            {log.case.caseCode}
                          </Link>
                        ) : (
                          <span className="text-xs text-muted-foreground">
                            {log.entityType}
                            {log.entityId ? (
                              <span className="mt-0.5 block font-mono text-[10px]">{log.entityId}</span>
                            ) : null}
                          </span>
                        )}
                      </TableCell>
                      <TableCell className="max-w-96 align-top text-xs leading-relaxed">
                        {log.summary}
                        {log.ipAddress ? (
                          <span className="mt-1 block font-mono text-[10px] text-muted-foreground">
                            {log.ipAddress}
                          </span>
                        ) : null}
                      </TableCell>
                      <TableCell className="align-top">
                        {previous || next ? (
                          <div className="flex flex-wrap items-start gap-2 text-[11px]">
                            <code className="max-w-52 overflow-hidden whitespace-pre-wrap break-words rounded border border-border bg-muted/60 px-1.5 py-1 font-mono leading-relaxed">
                              {previous ?? '—'}
                            </code>
                            <span aria-hidden className="pt-1 text-muted-foreground">
                              <ArrowRight className="size-3.5" />
                            </span>
                            <code className="max-w-52 overflow-hidden whitespace-pre-wrap break-words rounded border border-emerald-200 bg-emerald-50 px-1.5 py-1 font-mono leading-relaxed text-emerald-900">
                              {next ?? '—'}
                            </code>
                          </div>
                        ) : (
                          <span className="text-[11px] text-muted-foreground">No value change recorded</span>
                        )}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      <Panel title="What is recorded, and what is not" tone="muted">
        <ul className="space-y-1.5 text-xs leading-relaxed text-muted-foreground">
          <li>
            Passwords, tokens and anything whose key looks like a credential are redacted before an
            entry is written — a password change is recorded as having happened, never as its value.
          </li>
          <li>
            Blocked attempts to reach another facility&apos;s records are recorded as well as allowed
            actions, so probing is visible.
          </li>
          <li>
            Reading a notification does not create an entry: the audit log records what happened to a
            case and to system configuration.
          </li>
        </ul>
      </Panel>
    </div>
  );
}
