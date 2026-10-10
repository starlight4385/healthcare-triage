'use client';

import * as React from 'react';
import { useRouter } from 'next/navigation';
import { CalendarClock, CalendarPlus, CheckCircle2, TriangleAlert } from 'lucide-react';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Panel } from '@/components/ui/card';
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Alert, EmptyState } from '@/components/ui/feedback';
import { Checkbox, Field, Input, Select, Textarea } from '@/components/ui/input';
import { useCaseAction, type CaseViewer, type StaffOption } from '@/components/case/use-case-action';
import { ROLE_LABELS, type RoleKey, type ToneKey } from '@/lib/constants';
import { formatDate, formatDateTime } from '@/lib/utils';
import type { CaseDetail } from '@/server/queries';

/**
 * FOLLOW-UPS — tasks with an owner and a date.
 *
 * Creating one goes through POST /api/followups, which also moves the case into
 * the FOLLOW_UP final state through the workflow state machine (when the case
 * is still at a review stage). Completing one is PATCH /api/followups/[id]:
 * the outcome is recorded with a note, and closing the parent case is offered
 * separately — a completed task is not automatically the end of the episode.
 *
 * A follow-up is never deleted or rewritten: once it is completed, missed or
 * cancelled it is final. Corrections are made by scheduling a new follow-up.
 */

const STATUS_META: Record<string, { label: string; tone: ToneKey }> = {
  SCHEDULED: { label: 'Scheduled', tone: 'followup' },
  DUE: { label: 'Due', tone: 'warning' },
  COMPLETED: { label: 'Completed', tone: 'routine' },
  MISSED: { label: 'Missed', tone: 'urgent' },
  CANCELLED: { label: 'Cancelled', tone: 'closed' },
};

type FollowUpRow = CaseDetail['followUps'][number];

function todayPlusDays(days: number): string {
  return new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);
}

export function FollowUpsPanel({
  caseRecord,
  viewer,
  staff,
}: {
  caseRecord: CaseDetail;
  viewer: CaseViewer;
  staff: StaffOption[];
}) {
  const router = useRouter();
  const { run, isPending } = useCaseAction();

  const [createOpen, setCreateOpen] = React.useState(false);
  const [dueDate, setDueDate] = React.useState(todayPlusDays(7));
  const [reason, setReason] = React.useState('');
  const [instructions, setInstructions] = React.useState('');
  const [assignee, setAssignee] = React.useState(viewer.id);
  const [createError, setCreateError] = React.useState<string | null>(null);

  const [completing, setCompleting] = React.useState<FollowUpRow | null>(null);
  const [outcome, setOutcome] = React.useState('COMPLETED');
  const [completionNote, setCompletionNote] = React.useState('');
  const [closeCase, setCloseCase] = React.useState(false);
  const [completeError, setCompleteError] = React.useState<string | null>(null);

  const mayCreate = viewer.capabilities.includes('case:follow-up');
  const mayClose = viewer.capabilities.includes('case:close');
  const followUps = caseRecord.followUps;

  // "Overdue" depends on the current time, so it is resolved after mount and
  // refreshed on a timer — the same pattern the case header uses for its clock.
  const [now, setNow] = React.useState<number | null>(null);
  React.useEffect(() => {
    const tick = () => setNow(Date.now());
    tick();
    const timer = window.setInterval(tick, 60_000);
    return () => window.clearInterval(timer);
  }, []);

  async function createFollowUp() {
    setCreateError(null);
    if (reason.trim().length < 3) {
      setCreateError('Give a brief reason for the follow-up. It is stored on the task.');
      return;
    }
    if (!dueDate) {
      setCreateError('Select the date the follow-up is due.');
      return;
    }
    const result = await run({
      key: 'create-followup',
      url: '/api/followups',
      body: {
        caseId: caseRecord.id,
        dueDate,
        reason: reason.trim(),
        ...(instructions.trim() ? { instructions: instructions.trim() } : {}),
        ...(assignee ? { assignedToId: assignee } : {}),
      },
      successMessage: 'Follow-up scheduled',
      successDescription:
        'The assignee has been notified. The case is shown as “Follow-up” in the queue.',
      onError: (apiError) => setCreateError(apiError.message),
    });
    if (result) {
      setCreateOpen(false);
      setReason('');
      setInstructions('');
      setDueDate(todayPlusDays(7));
      router.refresh();
    }
  }

  function openComplete(followUp: FollowUpRow) {
    setCompleting(followUp);
    setOutcome('COMPLETED');
    setCompletionNote('');
    setCloseCase(false);
    setCompleteError(null);
  }

  async function submitCompletion() {
    if (!completing) return;
    setCompleteError(null);
    if (outcome === 'COMPLETED' && completionNote.trim().length === 0) {
      setCompleteError('Record what happened at the follow-up. It is appended to the case record.');
      return;
    }
    const body: Record<string, unknown> = {
      status: outcome,
      ...(completionNote.trim() ? { completionNote: completionNote.trim() } : {}),
      ...(closeCase && outcome === 'COMPLETED' ? { closeCases: true } : {}),
    };
    const result = await run({
      key: `complete-followup-${completing.id}`,
      url: `/api/followups/${completing.id}`,
      method: 'PATCH',
      body,
      successMessage: 'Follow-up outcome recorded',
      successDescription:
        'The task is closed and the outcome is stored in the case history. This cannot be changed afterwards.',
      onError: (apiError) => setCompleteError(apiError.message),
    });
    if (result) {
      setCompleting(null);
      router.refresh();
    }
  }

  return (
    <Panel
      title="Follow-ups"
      icon={<CalendarClock aria-hidden />}
      hint="Tasks with an owner and a due date. Overdue items are shown in red."
      action={
        mayCreate ? (
          <Button
            size="sm"
            className="no-print"
            onClick={() => {
              setCreateError(null);
              setCreateOpen(true);
            }}
          >
            <CalendarPlus aria-hidden />
            Create follow-up
          </Button>
        ) : null
      }
    >
      <div className="space-y-3">
        {!mayCreate ? (
          <p className="rounded-xl border border-border bg-muted/40 p-3 text-[11px] leading-relaxed text-muted-foreground">
            Your role does not schedule follow-ups. Scheduled tasks for this case are listed below.
          </p>
        ) : null}

        {followUps.length === 0 ? (
          <EmptyState
            icon={<CalendarClock aria-hidden />}
            title="No follow-ups scheduled"
            description={
              mayCreate
                ? 'Use “Create follow-up” to give a named person a task with a due date. A recorded outcome is final and stays in the case history.'
                : 'Nothing has been scheduled for this case yet.'
            }
            className="border-0 bg-transparent px-0 py-4"
          />
        ) : (
          <ul className="space-y-2.5">
            {(followUps as FollowUpRow[]).map((followUp) => {
              const meta = STATUS_META[followUp.status] ?? {
                label: followUp.status,
                tone: 'neutral' as ToneKey,
              };
              const terminal = ['COMPLETED', 'MISSED', 'CANCELLED'].includes(followUp.status);
              const overdue =
                !terminal && now !== null && new Date(followUp.dueDate).getTime() < now;
              return (
                <li
                  key={followUp.id}
                  className={
                    overdue
                      ? 'rounded-xl border border-[var(--destructive)]/40 bg-[var(--destructive-subtle)]/60 p-3.5'
                      : 'rounded-xl border border-card-border bg-card p-3.5 shadow-xs'
                  }
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge tone={meta.tone}>{meta.label}</Badge>
                    {overdue ? (
                      <Badge tone="urgent">
                        <TriangleAlert className="size-3" aria-hidden />
                        Overdue
                      </Badge>
                    ) : null}
                    <span
                      className={
                        overdue
                          ? 'text-sm font-semibold text-[var(--destructive)]'
                          : 'text-sm font-medium'
                      }
                    >
                      Due {formatDate(followUp.dueDate)}
                    </span>
                    {terminal ? null : (
                      <span className="text-[11px] text-muted-foreground">
                        {followUp.status === 'SCHEDULED' || followUp.status === 'DUE'
                          ? 'open'
                          : followUp.status.toLowerCase()}
                      </span>
                    )}
                  </div>

                  <p className="mt-1.5 text-sm">{followUp.reason}</p>

                  {followUp.instructions ? (
                    <p className="mt-1 whitespace-pre-wrap text-xs leading-relaxed text-muted-foreground">
                      Instructions: {followUp.instructions}
                    </p>
                  ) : null}

                  <p className="mt-1 text-[11px] text-muted-foreground">
                    Owner: {followUp.assignedTo?.fullName ?? 'unassigned'} · created by{' '}
                    {followUp.createdBy.fullName} on {formatDateTime(followUp.createdAt)}
                  </p>

                  {followUp.completionNote ? (
                    <p className="mt-2 rounded-lg border border-border bg-muted/40 p-2.5 text-xs leading-relaxed">
                      <span className="font-semibold">Outcome:</span> {followUp.completionNote}
                      {followUp.completedBy && followUp.completedAt
                        ? ` — ${followUp.completedBy.fullName}, ${formatDateTime(followUp.completedAt)}`
                        : ''}
                    </p>
                  ) : null}

                  {!terminal && mayCreate ? (
                    <div className="no-print mt-2.5">
                      <Button size="sm" variant="outline" onClick={() => openComplete(followUp)}>
                        <CheckCircle2 aria-hidden />
                        Mark complete
                      </Button>
                    </div>
                  ) : null}
                </li>
              );
            })}
          </ul>
        )}

        <p className="text-[11px] leading-relaxed text-muted-foreground">
          A recorded outcome (completed, missed or cancelled) is final: it cannot be edited or
          deleted. If something needs to change, schedule a new follow-up — the earlier task stays in
          the history.
        </p>
      </div>

      {/* --------------------------------------------------- create dialog -- */}
      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Create a follow-up</DialogTitle>
            <DialogDescription>
              A task for a named person with a due date. The case is recorded as “Follow-up” and the
              assignee is notified.
            </DialogDescription>
          </DialogHeader>
          <DialogBody className="space-y-3">
            {createError ? <Alert tone="danger" title={createError} /> : null}

            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Due date" htmlFor="followup-due" required>
                <Input
                  id="followup-due"
                  type="date"
                  value={dueDate}
                  min={new Date().toISOString().slice(0, 10)}
                  onChange={(event) => setDueDate(event.target.value)}
                />
              </Field>
              <Field label="Assign to" htmlFor="followup-assignee">
                <Select
                  id="followup-assignee"
                  value={assignee}
                  onChange={(event) => setAssignee(event.target.value)}
                >
                  <option value={viewer.id}>{viewer.fullName} (me)</option>
                  {staff
                    .filter((member) => member.id !== viewer.id)
                    .map((member) => (
                      <option key={member.id} value={member.id}>
                        {member.fullName} —{' '}
                        {ROLE_LABELS[member.roleKey as RoleKey] ?? member.roleKey}
                      </option>
                    ))}
                </Select>
              </Field>
            </div>

            <Field
              label="Reason for the follow-up"
              htmlFor="followup-reason"
              required
              hint="What needs to be checked, and why it matters."
            >
              <Textarea
                id="followup-reason"
                value={reason}
                onChange={(event) => setReason(event.target.value)}
                rows={2}
                maxLength={300}
              />
            </Field>

            <Field label="Instructions (optional)" htmlFor="followup-instructions">
              <Textarea
                id="followup-instructions"
                value={instructions}
                onChange={(event) => setInstructions(event.target.value)}
                rows={3}
                maxLength={1000}
              />
            </Field>
          </DialogBody>
          <DialogFooter>
            <Button variant="outline" onClick={() => setCreateOpen(false)}>
              Cancel
            </Button>
            <Button onClick={createFollowUp} loading={isPending('create-followup')}>
              <CalendarPlus aria-hidden />
              Create follow-up
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ------------------------------------------------- complete dialog -- */}
      <Dialog open={completing !== null} onOpenChange={(open) => (open ? null : setCompleting(null))}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Record the follow-up outcome</DialogTitle>
            <DialogDescription>
              This closes the task and is stored permanently in the case history. It cannot be changed
              afterwards.
            </DialogDescription>
          </DialogHeader>
          <DialogBody className="space-y-3">
            {completeError ? <Alert tone="danger" title={completeError} /> : null}

            {completing ? (
              <div className="rounded-xl border border-border bg-muted/40 p-3 text-xs">
                <p className="font-semibold">{completing.reason}</p>
                <p className="mt-0.5 text-muted-foreground">
                  Due {formatDate(completing.dueDate)} · owner{' '}
                  {completing.assignedTo?.fullName ?? 'unassigned'}
                </p>
              </div>
            ) : null}

            <Field label="Outcome" htmlFor="followup-outcome" required>
              <Select
                id="followup-outcome"
                value={outcome}
                onChange={(event) => setOutcome(event.target.value)}
              >
                <option value="COMPLETED">Completed</option>
                <option value="MISSED">Missed — the patient could not be reached</option>
                <option value="CANCELLED">Cancelled — no longer needed</option>
              </Select>
            </Field>

            <Field
              label="Outcome note"
              htmlFor="followup-note"
              required={outcome === 'COMPLETED'}
              hint="What happened, in your words. Stored with your name and the time."
            >
              <Textarea
                id="followup-note"
                value={completionNote}
                onChange={(event) => setCompletionNote(event.target.value)}
                rows={4}
                maxLength={1000}
              />
            </Field>

            {caseRecord.status === 'FOLLOW_UP' && mayClose && outcome === 'COMPLETED' ? (
              <label className="flex items-start gap-2 rounded-xl border border-border bg-muted/30 p-3 text-sm">
                <Checkbox
                  checked={closeCase}
                  onChange={(event) => setCloseCase(event.target.checked)}
                  className="mt-0.5"
                />
                <span>
                  <span className="font-medium">Also close this case</span>
                  <span className="mt-0.5 block text-xs text-muted-foreground">
                    Closing marks the episode complete. All history stays readable and the case can be
                    reopened later if needed.
                  </span>
                </span>
              </label>
            ) : null}

            {caseRecord.status === 'FOLLOW_UP' && !mayClose ? (
              <p className="text-[11px] text-muted-foreground">
                Your role does not close cases, so the case will stay in follow-up for a colleague to
                close.
              </p>
            ) : null}
          </DialogBody>
          <DialogFooter>
            <Button variant="outline" onClick={() => setCompleting(null)}>
              Cancel
            </Button>
            <Button
              onClick={submitCompletion}
              loading={isPending(`complete-followup-${completing?.id ?? ''}`)}
            >
              <CheckCircle2 aria-hidden />
              Record outcome
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Panel>
  );
}
