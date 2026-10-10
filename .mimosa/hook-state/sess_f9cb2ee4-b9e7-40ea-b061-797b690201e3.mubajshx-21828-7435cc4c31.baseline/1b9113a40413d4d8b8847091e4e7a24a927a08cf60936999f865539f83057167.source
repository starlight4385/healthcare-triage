'use client';

import * as React from 'react';
import {
  ArrowRight,
  Bot,
  CalendarClock,
  CheckCircle2,
  FileSignature,
  FileText,
  History,
  LogIn,
  LogOut,
  Lock,
  NotebookPen,
  ShieldAlert,
  Undo2,
  UserCog,
} from 'lucide-react';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Panel } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/feedback';
import { AUDIT_ACTION_LABELS, ROLE_LABELS, type RoleKey } from '@/lib/constants';
import { cn, formatDate, formatTime } from '@/lib/utils';

/**
 * THE AUDIT HISTORY — every recorded event, newest first.
 *
 * The log is append-only: rows are written by the server for every action and
 * are never edited or deleted from inside the application (there is no route
 * that updates or removes one). Where an action changed a value, the previous
 * and the new value are shown side by side in a monospace block, so a reviewer
 * can see exactly what changed.
 *
 * It is rendered as a real timeline — day separators, an icon tile per action
 * family, a rail down the left — because the ORDER and the WHO of a case's
 * history is the point, not a flat list of strings.
 *
 * JSON columns (`previousValue`, `newValue`) are parsed on the SERVER and
 * arrive here as plain objects — this component never parses strings.
 */

export interface AuditRowView {
  id: string;
  action: string;
  summary: string;
  entityType: string;
  entityId: string | null;
  createdAt: Date;
  actorName: string;
  actorRole: string;
  previousValue: Record<string, unknown> | null;
  newValue: Record<string, unknown> | null;
}

const PAGE_SIZE = 25;

/** "TRIAGE_CATEGORY_CHANGED" → "Triage category changed" when unmapped. */
function prettifyAction(action: string): string {
  const words = action.replace(/_/g, ' ').toLowerCase().trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/**
 * One icon per family of action. The tile gives the eye a shape to scan for —
 * an escalation should not look like a routine field edit.
 */
function actionIcon(action: string): React.ReactNode {
  if (action === 'LOGIN' || action === 'DEMO_ROLE_SWITCHED') return <LogIn />;
  if (action === 'LOGOUT' || action === 'LOGIN_FAILED' || action === 'USER_DISABLED') return <LogOut />;
  if (action.startsWith('AI_') || action.startsWith('OCR_') || action === 'VOICE_TRANSCRIBED') {
    return <Bot />;
  }
  if (action.startsWith('REFERRAL_')) return <FileSignature />;
  if (action.startsWith('FOLLOWUP_')) return <CalendarClock />;
  if (action.startsWith('REPORT_')) return <FileText />;
  if (action === 'URGENCY_FLAG_ACKNOWLEDGED' || action === 'CASE_ESCALATED') return <ShieldAlert />;
  if (action === 'CASE_REOPENED') return <Undo2 />;
  if (action === 'CASE_CLOSED' || action === 'REVIEW_COMPLETED') return <CheckCircle2 />;
  if (action === 'NOTE_CREATED' || action === 'INFORMATION_ADDED') return <NotebookPen />;
  if (action === 'ASSIGNMENT_CHANGED' || action === 'PRIORITY_CHANGED') return <UserCog />;
  return <History />;
}

/** Action families that carry a heavier colour, so they stand out in the rail. */
function actionTone(action: string): 'critical' | 'warning' | 'review' | 'neutral' {
  if (action === 'CASE_ESCALATED' || action === 'LOGIN_FAILED' || action === 'UNAUTHORIZED_ACCESS_ATTEMPT') {
    return 'critical';
  }
  if (action.startsWith('AI_') || action === 'OCR_FAILED' || action === 'AI_UNAVAILABLE') {
    return 'warning';
  }
  if (action === 'CASE_CLOSED' || action === 'REVIEW_COMPLETED' || action === 'CASE_REOPENED') {
    return 'review';
  }
  return 'neutral';
}

const TILE_TONE: Record<ReturnType<typeof actionTone>, string> = {
  critical: 'bg-[var(--destructive-subtle)] text-[var(--destructive)] ring-[var(--destructive)]/25',
  warning: 'bg-[var(--warning-subtle)] text-[var(--warning)] ring-[var(--warning)]/25',
  review: 'bg-[var(--primary-subtle)] text-[var(--primary)] ring-[var(--primary)]/25',
  neutral: 'bg-muted text-muted-foreground ring-border',
};

function dayKey(value: Date): string {
  return `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, '0')}-${String(
    value.getDate(),
  ).padStart(2, '0')}`;
}

function dayLabel(value: Date): string {
  const today = dayKey(new Date());
  const key = dayKey(value);
  if (key === today) return `Today · ${formatDate(value)}`;
  const yesterday = new Date();
  yesterday.setDate(yesterday.getDate() - 1);
  if (key === dayKey(yesterday)) return `Yesterday · ${formatDate(value)}`;
  return formatDate(value);
}

function valueText(value: unknown): string {
  if (value === null || value === undefined) return '—';
  if (typeof value === 'string') return value.length > 300 ? `${value.slice(0, 300)}…` : value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  try {
    const json = JSON.stringify(value);
    if (!json) return '—';
    return json.length > 300 ? `${json.slice(0, 300)}…` : json;
  } catch {
    return String(value);
  }
}

function ValueChange({ label, value }: { label: string; value: Record<string, unknown> }) {
  const entries = Object.entries(value);
  if (entries.length === 0) return null;
  return (
    <div className="min-w-0 flex-1">
      <p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
        {label}
      </p>
      <pre className="mt-1 max-h-40 overflow-auto scroll-slim whitespace-pre-wrap break-words rounded-lg border border-border bg-muted/40 p-2.5 font-mono text-[10px] leading-relaxed">
        {entries.map(([key, entryValue]) => `${key}: ${valueText(entryValue)}`).join('\n')}
      </pre>
    </div>
  );
}

export function AuditPanel({ rows, caseCode }: { rows: AuditRowView[]; caseCode: string }) {
  const [visible, setVisible] = React.useState(PAGE_SIZE);

  // The server already orders newest-first; sorting again here keeps the
  // guarantee local to the component that depends on it.
  const ordered = React.useMemo(
    () => [...rows].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime()),
    [rows],
  );

  const shown = ordered.slice(0, visible);

  // Group the rendered slice by calendar day for a scannable reading order.
  const groups: { key: string; label: string; rows: AuditRowView[] }[] = [];
  for (const row of shown) {
    const key = dayKey(row.createdAt);
    const last = groups[groups.length - 1];
    if (last && last.key === key) {
      last.rows.push(row);
    } else {
      groups.push({ key, label: dayLabel(row.createdAt), rows: [row] });
    }
  }

  return (
    <Panel
      title="Audit history"
      icon={<History aria-hidden />}
      hint={`Every recorded event on ${caseCode}, newest first.`}
      action={<Badge tone="neutral">{ordered.length} entries</Badge>}
    >
      <div className="mb-4 flex items-start gap-2.5 rounded-xl border border-border bg-muted/40 p-3">
        <Lock className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" aria-hidden />
        <p className="text-[11px] leading-relaxed text-muted-foreground">
          <span className="font-semibold text-foreground">The audit log is append-only.</span> Entries
          are written by the server for each action and can never be edited or removed — including by
          administrators. There is no route in this application that changes a log row.
        </p>
      </div>

      {ordered.length === 0 ? (
        <EmptyState
          icon={<History aria-hidden />}
          title="No audit entries yet"
          description="Every action on this case is written here by the server as it happens. Nothing has been recorded so far."
          className="border-0 bg-transparent px-0 py-4"
        />
      ) : (
        <div className="space-y-6">
          {groups.map((group) => (
            <section key={group.key}>
              {/* ------------------------------------------------- day separator -- */}
              <div className="mb-3 flex items-center gap-3">
                <span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-muted/60 px-2.5 py-0.5 text-[11px] font-semibold text-foreground">
                  <CalendarClock className="size-3 text-muted-foreground" aria-hidden />
                  {group.label}
                </span>
                <span
                  className="h-px flex-1 bg-gradient-to-r from-border to-transparent"
                  aria-hidden
                />
                <span className="text-[10px] tabular-nums text-muted-foreground">
                  {group.rows.length} entr{group.rows.length === 1 ? 'y' : 'ies'}
                </span>
              </div>

              <ol className="space-y-2.5">
                {group.rows.map((row, index) => {
                  const tone = actionTone(row.action);
                  return (
                    <li key={row.id} className="flex gap-3">
                      {/* ------------------------------------------------- rail -- */}
                      <div className="flex flex-col items-center" aria-hidden>
                        <span
                          className={cn(
                            'flex size-8 shrink-0 items-center justify-center rounded-xl ring-1 ring-inset [&_svg]:size-3.5',
                            TILE_TONE[tone],
                          )}
                        >
                          {actionIcon(row.action)}
                        </span>
                        {index < group.rows.length - 1 ? (
                          <span className="mt-1 w-px flex-1 bg-border" />
                        ) : null}
                      </div>

                      <div className="min-w-0 flex-1 rounded-xl border border-card-border bg-card p-3.5 shadow-xs">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono text-[11px] font-medium tabular-nums text-muted-foreground">
                            {formatTime(row.createdAt)}
                          </span>
                          <span className="text-sm font-semibold">{row.actorName}</span>
                          <Badge tone="neutral">
                            {ROLE_LABELS[row.actorRole as RoleKey] ?? row.actorRole}
                          </Badge>
                          <Badge tone="review">
                            {AUDIT_ACTION_LABELS[row.action] ?? prettifyAction(row.action)}
                          </Badge>
                        </div>

                        <p className="mt-1.5 text-xs leading-relaxed">{row.summary}</p>

                        <p className="mt-1 font-mono text-[10px] uppercase tracking-wide text-muted-foreground">
                          {row.action} · {row.entityType}
                          {row.entityId ? ` · ${row.entityId}` : ''} · {formatDate(row.createdAt)}{' '}
                          {formatTime(row.createdAt)}
                        </p>

                        {row.previousValue || row.newValue ? (
                          <div className="mt-2.5 flex flex-col gap-2 sm:flex-row sm:items-center">
                            {row.previousValue ? (
                              <ValueChange label="Previous value" value={row.previousValue} />
                            ) : null}
                            {row.previousValue && row.newValue ? (
                              <span className="self-center text-muted-foreground" aria-hidden>
                                <ArrowRight className="size-3.5" />
                              </span>
                            ) : null}
                            {row.newValue ? (
                              <ValueChange label="New value" value={row.newValue} />
                            ) : null}
                          </div>
                        ) : null}
                      </div>
                    </li>
                  );
                })}
              </ol>
            </section>
          ))}

          {visible < ordered.length ? (
            <div className="flex justify-center">
              <Button variant="outline" size="sm" onClick={() => setVisible((v) => v + PAGE_SIZE)}>
                Show older entries ({ordered.length - visible} remaining)
              </Button>
            </div>
          ) : null}
        </div>
      )}
    </Panel>
  );
}
