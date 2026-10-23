'use client';

import * as React from 'react';
import { useRouter } from 'next/navigation';
import {
  ArrowRight,
  ArrowUpRight,
  ChevronDown,
  ClipboardList,
  Flag,
  HelpCircle,
  Lock,
  Send,
  ShieldAlert,
  UserCog,
} from 'lucide-react';

import { TRANSITIONS, canRunTransition, transitionsFrom, type TransitionDef } from '@/lib/workflow';
import {
  ROLE_LABELS,
  TRIAGE_CATEGORY_META,
  WORKFLOW_STATE_LABELS,
  type RoleKey,
  type TriageCategory,
  type WorkflowState,
} from '@/lib/constants';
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
import { Alert } from '@/components/ui/feedback';
import { Field, Input, Select, Textarea } from '@/components/ui/input';
import { useCaseAction, fieldErrorLine, type CaseViewer, type StaffOption } from '@/components/case/use-case-action';
import { RequestInfoDialog } from '@/components/case/missing-info-panel';
import { CategoryBadge } from '@/components/ui/domain-badges';
import { cn } from '@/lib/utils';
import type { CaseDetail } from '@/server/queries';

/**
 * THE ACTION PANEL — every workflow action a case can take, and nothing else.
 *
 *  - The list is GENERATED from the state machine: `transitionsFrom(state)`
 *    decides what exists, `canRunTransition(...)` decides what this user may do.
 *    A transition that the current state does not allow is impossible to render
 *    as a button, which is why an illegal jump cannot be produced by the UI.
 *  - Every action shows the transition's own description and, when the machine
 *    demands a justification (`requiresReason`), the confirm dialog refuses to
 *    submit without one. The API enforces the same rule; a 422 is displayed
 *    inline with the exact server message.
 *  - Actions that exist but are not available to this reviewer are listed in a
 *    collapsed section WITH the machine's reason, so a reviewer can see why.
 *
 * NO ACTION HERE DIAGNOSES, PRESCRIBES OR RECOMMENDS TREATMENT. The vocabulary
 * is limited to: Review Information, Add Reviewer Note, Request Information,
 * Escalate, Prepare Referral, Create Follow-up, Close Case.
 */

const GROUP_LABELS: Record<
  TransitionDef['group'],
  { title: string; hint: string; icon: React.ReactNode; wrap: string; heading: string }
> = {
  advance: {
    title: 'Move the case forward',
    hint: 'The routine next steps for a case at this stage.',
    icon: <ArrowRight aria-hidden />,
    wrap: 'border-border bg-muted/25',
    heading: 'text-muted-foreground',
  },
  final: {
    title: 'Decide the outcome',
    hint: 'Final actions: referral, follow-up, continuing at this facility, or closing the case.',
    icon: <Flag aria-hidden />,
    wrap: 'border-[var(--warning)]/35 bg-[var(--warning-subtle)]/50',
    heading: 'text-[var(--warning)]',
  },
  exception: {
    title: 'Exception paths',
    hint: 'Used when the case needs to leave the normal path. All of these need a written reason.',
    icon: <ShieldAlert aria-hidden />,
    wrap: 'border-dashed border-border bg-card',
    heading: 'text-muted-foreground',
  },
};

/**
 * How each action reads. Final decisions carry weight and are outlined rather
 * than filled; closing a case is the only genuinely destructive action and is
 * the only one that uses the destructive fill. Nothing here is styled to look
 * casual, because nothing here is casual.
 */
function actionVariant(transition: TransitionDef): 'secondary' | 'outline' | 'destructive' {
  if (transition.id === 'CLOSE_CASE') return 'destructive';
  if (transition.group === 'final') return 'outline';
  if (transition.group === 'exception') return 'outline';
  return 'secondary';
}

function todayPlusDays(days: number): string {
  const date = new Date(Date.now() + days * 86_400_000);
  return date.toISOString().slice(0, 10);
}

export function ActionPanel({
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

  const state = caseRecord.workflowState as WorkflowState;
  const available = React.useMemo(
    () =>
      transitionsFrom(state).map((transition) => ({
        transition,
        availability: canRunTransition(transition, state, viewer.capabilities),
      })),
    [state, viewer.capabilities],
  );

  const allowed = available.filter((entry) => entry.availability.allowed);
  const blockedHere = available.filter((entry) => !entry.availability.allowed);
  const blockedElsewhere = TRANSITIONS.filter((transition) => !transition.from.includes(state));

  const [active, setActive] = React.useState<TransitionDef | null>(null);
  const [reason, setReason] = React.useState('');
  const [notes, setNotes] = React.useState('');
  const [findings, setFindings] = React.useState('');
  const [timeSpent, setTimeSpent] = React.useState('');
  const [dueDate, setDueDate] = React.useState(todayPlusDays(7));
  const [followUpReason, setFollowUpReason] = React.useState('');
  const [followUpInstructions, setFollowUpInstructions] = React.useState('');
  const [assignee, setAssignee] = React.useState('');
  const [dialogError, setDialogError] = React.useState<string | null>(null);

  const [categoryOpen, setCategoryOpen] = React.useState(false);
  const [category, setCategory] = React.useState(caseRecord.triageCategory);
  const [priority, setPriority] = React.useState(String(caseRecord.priority));
  const [categoryReason, setCategoryReason] = React.useState('');

  const [assignOpen, setAssignOpen] = React.useState(false);
  const [assignedToId, setAssignedToId] = React.useState(caseRecord.assignedToId ?? '');
  const [requestInfoOpen, setRequestInfoOpen] = React.useState(false);

  const mayRequestInfo = viewer.capabilities.includes('case:request-info');
  const mayChangeTriage =
    viewer.roleKey !== 'HEALTH_WORKER' && viewer.capabilities.includes('case:change-triage');
  const mayAssign = viewer.capabilities.includes('case:assign');

  const latestRuleEngine = caseRecord.assessments.find(
    (assessment) => assessment.method === 'RULE_ENGINE',
  );

  function openTransition(transition: TransitionDef) {
    setActive(transition);
    setReason('');
    setNotes('');
    setFindings('');
    setTimeSpent('');
    setDialogError(null);
    if (transition.id === 'CREATE_FOLLOW_UP') {
      setDueDate(todayPlusDays(7));
      setFollowUpReason('');
      setFollowUpInstructions('');
      setAssignee(viewer.id);
    }
  }

  async function submitTransition() {
    if (!active) return;
    setDialogError(null);

    const isFollowUp = active.id === 'CREATE_FOLLOW_UP';
    const effectiveReason = isFollowUp ? followUpReason.trim() : reason.trim();

    if (active.requiresReason && effectiveReason.length < 3) {
      setDialogError(
        isFollowUp
          ? 'Give a brief reason for the follow-up. It is stored in the case history.'
          : 'This action requires a written justification. It is stored in the case audit history.',
      );
      return;
    }
    if (isFollowUp && !dueDate) {
      setDialogError('Select the date the follow-up is due.');
      return;
    }

    const body: Record<string, unknown> = { transitionId: active.id };
    if (effectiveReason) body.reason = effectiveReason;
    if (notes.trim()) body.notes = notes.trim();
    if (findings.trim()) body.findings = findings.trim();
    if (timeSpent.trim()) body.timeSpentSeconds = Math.max(0, Math.round(Number(timeSpent) * 60));
    if (isFollowUp) {
      body.followUp = {
        dueDate,
        reason: followUpReason.trim(),
        ...(followUpInstructions.trim() ? { instructions: followUpInstructions.trim() } : {}),
        ...(assignee ? { assignedToId: assignee } : {}),
      };
    }

    const result = await run<{ toStatus: string }>({
      key: `transition-${active.id}`,
      url: `/api/cases/${caseRecord.id}/transition`,
      body,
      successMessage: `${active.label} recorded`,
      onError: (error) => {
        const detail = fieldErrorLine(error.fieldErrors);
        setDialogError(detail ? `${error.message} ${detail}` : error.message);
      },
    });

    if (result) {
      setActive(null);
      router.refresh();
    }
  }

  async function submitCategoryChange() {
    setDialogError(null);
    if (categoryReason.trim().length < 3) {
      setDialogError('A justification is required when changing the triage category.');
      return;
    }
    const priorityChanged = Number(priority) !== caseRecord.priority;
    const body: Record<string, unknown> = {
      triageCategory: category,
      categoryReason: categoryReason.trim(),
    };
    if (priorityChanged) {
      body.priority = Number(priority);
      body.priorityReason = categoryReason.trim();
    }

    const result = await run({
      key: 'change-category',
      url: `/api/cases/${caseRecord.id}`,
      method: 'PATCH',
      body,
      successMessage: 'Triage category updated',
      successDescription:
        'The change is recorded as a human override. The urgency signals and the original rule-engine assessment stay on the record.',
      onError: (error) => setDialogError(error.message),
    });

    if (result) {
      setCategoryOpen(false);
      setCategoryReason('');
      router.refresh();
    }
  }

  async function submitAssignment() {
    setDialogError(null);
    const result = await run({
      key: 'assign',
      url: `/api/cases/${caseRecord.id}`,
      method: 'PATCH',
      body: { assignedToId: assignedToId || null },
      successMessage: assignedToId ? 'Case reassigned' : 'Case returned to the shared queue',
      onError: (error) => setDialogError(error.message),
    });
    if (result) {
      setAssignOpen(false);
      router.refresh();
    }
  }

  const showFindings = /RECORD_REVIEW|RECORD_SCREENING|OVERSIGHT_RECORD/.test(active?.id ?? '');

  return (
    <Panel
      title="Actions"
      icon={<ClipboardList aria-hidden />}
      hint="Every action is recorded in the case audit history. Actions that diagnose or prescribe are not part of this system."
      className="no-print"
    >
      <div className="space-y-4">
        {allowed.length === 0 ? (
          <p className="rounded-xl border border-border bg-muted/40 p-3 text-xs leading-relaxed text-muted-foreground">
            Your role has no workflow action available while this case is at the{' '}
            <strong className="font-semibold text-foreground">
              {WORKFLOW_STATE_LABELS[state] ?? state}
            </strong>{' '}
            stage. You can still read everything on the case, and add information where your role
            permits it.
          </p>
        ) : null}

        {(['advance', 'final', 'exception'] as const).map((group) => {
          const entries = allowed.filter((entry) => entry.transition.group === group);
          if (entries.length === 0) return null;
          const meta = GROUP_LABELS[group];
          return (
            <div key={group} className={cn('rounded-xl border p-3', meta.wrap)}>
              <div className="flex items-center gap-1.5">
                <span className={cn('[&_svg]:size-3.5', meta.heading)} aria-hidden>
                  {meta.icon}
                </span>
                <p className={cn('text-[11px] font-semibold uppercase tracking-wide', meta.heading)}>
                  {meta.title}
                </p>
              </div>
              <p className="mt-0.5 text-[11px] leading-relaxed text-muted-foreground">
                {meta.hint}
              </p>
              <div className="mt-2.5 space-y-1.5">
                {entries.map(({ transition }) => (
                  <Button
                    key={transition.id}
                    variant={actionVariant(transition)}
                    size="sm"
                    className={cn(
                      'w-full justify-start',
                      transition.group === 'final' &&
                        transition.id !== 'CLOSE_CASE' &&
                        'border-[var(--warning)]/45 bg-card hover:bg-[var(--warning-subtle)]',
                      transition.group === 'exception' && 'border-dashed',
                    )}
                    onClick={() => openTransition(transition)}
                  >
                    {transition.group === 'advance' ? (
                      <ArrowRight aria-hidden />
                    ) : transition.group === 'final' ? (
                      <Flag aria-hidden />
                    ) : (
                      <ShieldAlert aria-hidden />
                    )}
                    <span className="truncate">{transition.label}</span>
                    {transition.requiresReason ? (
                      <span className="ml-auto shrink-0 text-[10px] font-normal text-muted-foreground">
                        reason required
                      </span>
                    ) : null}
                  </Button>
                ))}
              </div>
            </div>
          );
        })}

        {/* ------------------------------------------------- gated side actions -- */}
        {mayRequestInfo || mayChangeTriage || mayAssign ? (
          <div className="border-t border-border pt-3.5">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
              Information &amp; routing
            </p>
            <p className="mt-0.5 text-[11px] leading-relaxed text-muted-foreground">
              Add information or route the case without deciding its outcome.
            </p>
            <div className="mt-2.5 space-y-1.5">
              {mayRequestInfo ? (
                <Button
                  variant="outline"
                  size="sm"
                  className="w-full justify-start"
                  onClick={() => setRequestInfoOpen(true)}
                >
                  <HelpCircle aria-hidden />
                  <span className="truncate">Request information</span>
                  <span className="ml-auto shrink-0 text-[10px] font-normal text-muted-foreground">
                    park the case
                  </span>
                </Button>
              ) : null}
              {mayAssign ? (
                <Button
                  variant="outline"
                  size="sm"
                  className="w-full justify-start"
                  onClick={() => {
                    setAssignedToId(caseRecord.assignedToId ?? '');
                    setAssignOpen(true);
                  }}
                >
                  <UserCog aria-hidden />
                  Assign / reassign
                </Button>
              ) : null}
              {mayChangeTriage ? (
                <Button
                  variant="outline"
                  size="sm"
                  className="w-full justify-between"
                  onClick={() => {
                    setCategory(caseRecord.triageCategory);
                    setPriority(String(caseRecord.priority));
                    setCategoryReason('');
                    setDialogError(null);
                    setCategoryOpen(true);
                  }}
                >
                  <span className="inline-flex items-center gap-2 truncate">
                    <ArrowUpRight aria-hidden />
                    <span>Change triage category</span>
                  </span>
                  <CategoryBadge category={caseRecord.triageCategory} showDot={true} className="text-[10px] px-2 py-0.5 shrink-0" />
                </Button>
              ) : null}
            </div>
          </div>
        ) : null}

        {/* -------------------------------------------- why others are absent -- */}
        {blockedHere.length > 0 || blockedElsewhere.length > 0 ? (
          <details className="group border-t border-border pt-3">
            <summary className="flex cursor-pointer list-none items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground transition-colors hover:text-foreground">
              <ChevronDown className="size-3.5 transition-transform group-open:rotate-180" aria-hidden />
              Not available at this stage ({blockedHere.length + blockedElsewhere.length})
            </summary>

            <div className="mt-2.5 space-y-3 text-[11px]">
              {blockedHere.length > 0 ? (
                <div className="rounded-xl border border-border bg-muted/30 p-2.5">
                  <p className="font-semibold text-foreground">Blocked for your role</p>
                  <ul className="mt-1.5 space-y-1.5">
                    {blockedHere.map(({ transition, availability }) => (
                      <li key={transition.id} className="flex items-start gap-1.5 text-muted-foreground">
                        <Lock className="mt-0.5 size-3 shrink-0" aria-hidden />
                        <span className="leading-relaxed">
                          <span className="font-medium text-foreground">{transition.label}</span> —{' '}
                          {availability.reason}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}

              {blockedElsewhere.length > 0 ? (
                <details className="rounded-xl border border-border bg-muted/30 p-2.5">
                  <summary className="cursor-pointer list-none font-medium text-foreground">
                    Actions that belong to other stages ({blockedElsewhere.length})
                  </summary>
                  <ul className="mt-1.5 space-y-1.5">
                    {blockedElsewhere.map((transition) => {
                      const availability = canRunTransition(
                        transition,
                        state,
                        viewer.capabilities,
                      );
                      return (
                        <li key={transition.id} className="leading-relaxed text-muted-foreground">
                          <span className="font-medium text-foreground">{transition.label}</span> —{' '}
                          {availability.reason ??
                            'This action applies at a different stage of the workflow.'}
                        </li>
                      );
                    })}
                  </ul>
                </details>
              ) : null}
            </div>
          </details>
        ) : null}
      </div>

      {/* ------------------------------------------------- transition dialog -- */}
      <Dialog open={active !== null} onOpenChange={(open) => (open ? null : setActive(null))}>
        <DialogContent size="lg">
          <DialogHeader>
            <DialogTitle>{active?.label}</DialogTitle>
            <DialogDescription>{active?.description}</DialogDescription>
          </DialogHeader>
          <DialogBody className="space-y-3">
            {dialogError ? <Alert tone="danger" title={dialogError} /> : null}

            {active?.requiresReason ? (
              <Alert tone="info">
                This action requires a written justification. It is stored in the audit history
                with your name and the time.
              </Alert>
            ) : null}

            {active?.id === 'CREATE_FOLLOW_UP' ? (
              <div className="space-y-3 rounded-md border border-border bg-muted/30 p-3">
                <p className="text-xs font-medium">Follow-up details</p>
                <div className="grid gap-3 sm:grid-cols-2">
                  <Field label="Due date" htmlFor="follow-up-due" required>
                    <Input
                      id="follow-up-due"
                      type="date"
                      value={dueDate}
                      min={new Date().toISOString().slice(0, 10)}
                      onChange={(event) => setDueDate(event.target.value)}
                    />
                  </Field>
                  <Field label="Assign to" htmlFor="follow-up-assignee">
                    <Select
                      id="follow-up-assignee"
                      value={assignee}
                      onChange={(event) => setAssignee(event.target.value)}
                    >
                      <option value="">{viewer.fullName} (me)</option>
                      {staff.map((member) => (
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
                  htmlFor="follow-up-reason"
                  required
                  hint="What needs to be checked, and why it matters."
                >
                  <Input
                    id="follow-up-reason"
                    value={followUpReason}
                    onChange={(event) => setFollowUpReason(event.target.value)}
                    maxLength={300}
                  />
                </Field>
                <Field label="Instructions (optional)" htmlFor="follow-up-instructions">
                  <Textarea
                    id="follow-up-instructions"
                    value={followUpInstructions}
                    onChange={(event) => setFollowUpInstructions(event.target.value)}
                    rows={3}
                    maxLength={1000}
                  />
                </Field>
              </div>
            ) : null}

            {active?.requiresReason && active?.id !== 'CREATE_FOLLOW_UP' ? (
              <Field
                label="Justification"
                htmlFor="transition-reason"
                required
                hint="Required. Stored in the case audit history."
              >
                <Textarea
                  id="transition-reason"
                  value={reason}
                  onChange={(event) => setReason(event.target.value)}
                  rows={3}
                  maxLength={1000}
                />
              </Field>
            ) : (
              active && active.id !== 'CREATE_FOLLOW_UP' ? (
                <Field label="Reason (optional)" htmlFor="transition-reason-optional">
                  <Textarea
                    id="transition-reason-optional"
                    value={reason}
                    onChange={(event) => setReason(event.target.value)}
                    rows={2}
                    maxLength={1000}
                  />
                </Field>
              ) : null
            )}

            <Field
              label="Reviewer notes (optional)"
              htmlFor="transition-notes"
              hint="Appended to this case as a reviewer note. Notes are never edited; corrections are added as addenda."
            >
              <Textarea
                id="transition-notes"
                value={notes}
                onChange={(event) => setNotes(event.target.value)}
                rows={3}
                maxLength={8000}
              />
            </Field>

            {showFindings ? (
              <Field
                label="Findings (optional)"
                htmlFor="transition-findings"
                hint="Observations recorded at this stage — for example vitals taken at the facility."
              >
                <Textarea
                  id="transition-findings"
                  value={findings}
                  onChange={(event) => setFindings(event.target.value)}
                  rows={3}
                  maxLength={4000}
                />
              </Field>
            ) : null}

            <Field label="Time spent (minutes, optional)" htmlFor="transition-time">
              <Input
                id="transition-time"
                inputMode="numeric"
                value={timeSpent}
                onChange={(event) => setTimeSpent(event.target.value.replace(/[^0-9.]/g, ''))}
                className="w-32"
              />
            </Field>
          </DialogBody>
          <DialogFooter>
            <Button variant="outline" onClick={() => setActive(null)}>
              Cancel
            </Button>
            <Button
              onClick={submitTransition}
              loading={isPending(`transition-${active?.id ?? ''}`)}
              disabled={isPending(`transition-${active?.id ?? ''}`)}
            >
              {active?.id === 'CLOSE_CASE' ? 'Close case' : (active?.label ?? 'Confirm')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* --------------------------------------------------- category dialog -- */}
      <Dialog open={categoryOpen} onOpenChange={setCategoryOpen}>
        <DialogContent size="lg">
          <DialogHeader>
            <DialogTitle>Change triage category</DialogTitle>
            <DialogDescription>
              A triage category is a workflow priority bucket that routes the case to a reviewer. It
              is not a diagnosis. Changing it is recorded as a human override with your reason.
            </DialogDescription>
          </DialogHeader>
          <DialogBody className="space-y-3">
            {dialogError ? <Alert tone="danger" title={dialogError} /> : null}

            <div className="rounded-xl border border-border bg-muted/40 p-3.5 text-xs space-y-2.5">
              <div className="flex items-center justify-between border-b border-border/40 pb-2">
                <span className="font-semibold text-foreground">Context for this decision</span>
                <span className="text-[10px] text-muted-foreground uppercase font-mono tracking-wider">Human Override</span>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-muted-foreground">Current category:</span>
                <CategoryBadge category={caseRecord.triageCategory} showDot={true} />
                <span className="text-muted-foreground font-mono text-[11px]">(Priority {caseRecord.priority})</span>
              </div>
              {latestRuleEngine ? (
                <div className="flex flex-wrap items-center gap-2 pt-0.5">
                  <span className="text-muted-foreground">Deterministic safety layer:</span>
                  <CategoryBadge category={latestRuleEngine.category} showDot={true} />
                  {latestRuleEngine.rationale ? (
                    <span className="text-muted-foreground text-[11px] truncate max-w-sm">
                      — {latestRuleEngine.rationale}
                    </span>
                  ) : null}
                </div>
              ) : (
                <p className="text-muted-foreground">
                  No rule-engine assessment has been recorded yet.
                </p>
              )}
              <p className="text-[11px] text-muted-foreground pt-1 border-t border-border/40">
                {caseRecord.urgencyFlags.length} urgency signal
                {caseRecord.urgencyFlags.length === 1 ? '' : 's'} on this case. Signals are
                retained even when the category is changed.
              </p>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Triage category" htmlFor="category-select" required>
                <Select
                  id="category-select"
                  value={category}
                  onChange={(event) => {
                    const newCat = event.target.value as TriageCategory;
                    setCategory(newCat);
                    const meta = TRIAGE_CATEGORY_META[newCat];
                    if (meta) {
                      setPriority(String(meta.priority));
                    }
                  }}
                >
                  {(Object.keys(TRIAGE_CATEGORY_META) as TriageCategory[]).map((key) => {
                    const m = TRIAGE_CATEGORY_META[key];
                    return (
                      <option key={key} value={key}>
                        {m.emoji} {m.label} ({m.color}) — {m.description}
                      </option>
                    );
                  })}
                </Select>
              </Field>
              <Field label="Priority level" htmlFor="priority-select">
                <Select
                  id="priority-select"
                  value={priority}
                  onChange={(event) => setPriority(event.target.value)}
                >
                  {[
                    { val: '1', label: 'Priority 1 (Immediate < 5 min — Emergency Department)' },
                    { val: '2', label: 'Priority 2 (Very Urgent < 15 min — Emergency Department)' },
                    { val: '3', label: 'Priority 3 (Urgent Review 30–60 min — OPD Queue Triage)' },
                    { val: '4', label: 'Priority 4 (Routine Within 4 hrs — OPD Queue Triage)' },
                    { val: '5', label: 'Priority 5 (Elective / Fast-track — OPD Queue Triage)' },
                  ].map((opt) => (
                    <option key={opt.val} value={opt.val}>
                      {opt.label}
                    </option>
                  ))}
                </Select>
              </Field>
            </div>

            {/* Target category colored circle card */}
            <div className="rounded-xl border border-border/70 bg-card p-3 shadow-2xs space-y-2">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2.5">
                  <span className="text-xs text-muted-foreground">Selected target:</span>
                  <CategoryBadge category={category} showDot={true} className="text-xs px-2.5 py-1" />
                </div>
                <div className="text-[11px] text-muted-foreground">
                  Priority: <span className="font-semibold text-foreground">{priority}</span>
                </div>
              </div>
              <div className="flex items-center justify-between text-[11px] border-t border-border/40 pt-2 text-muted-foreground">
                <span>Unit: <strong className="text-foreground">{TRIAGE_CATEGORY_META[category as TriageCategory]?.targetUnit ?? 'OPD Section'}</strong></span>
                <span>Attending: <strong className="text-foreground">{TRIAGE_CATEGORY_META[category as TriageCategory]?.assignedDoctor ?? 'Dr. Anjali Menon'}</strong></span>
              </div>
            </div>

            <Field
              label="Reason for the change"
              htmlFor="category-reason"
              required
              hint="Required. Recorded in the audit history with the previous and the new value."
            >
              <Textarea
                id="category-reason"
                value={categoryReason}
                onChange={(event) => setCategoryReason(event.target.value)}
                rows={3}
                maxLength={500}
                placeholder="e.g. Clinical assessment indicates patient requires urgent escalation due to worsening vitals."
              />
            </Field>
          </DialogBody>
          <DialogFooter>
            <Button variant="outline" onClick={() => setCategoryOpen(false)}>
              Cancel
            </Button>
            <Button onClick={submitCategoryChange} loading={isPending('change-category')}>
              Record category change
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ----------------------------------------------------- assign dialog -- */}
      <Dialog open={assignOpen} onOpenChange={setAssignOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Assign / reassign case</DialogTitle>
            <DialogDescription>
              Assignment decides whose worklist the case appears in. Every change is recorded in the
              audit history.
            </DialogDescription>
          </DialogHeader>
          <DialogBody className="space-y-3">
            {dialogError ? <Alert tone="danger" title={dialogError} /> : null}
            <Field label="Assign to" htmlFor="assign-select">
              <Select
                id="assign-select"
                value={assignedToId}
                onChange={(event) => setAssignedToId(event.target.value)}
              >
                <option value="">Return to the shared queue (unassigned)</option>
                {staff.map((member) => (
                  <option key={member.id} value={member.id}>
                    {member.fullName} — {ROLE_LABELS[member.roleKey as RoleKey] ?? member.roleKey}
                    {member.designation ? ` (${member.designation})` : ''}
                  </option>
                ))}
              </Select>
            </Field>
            {staff.length === 0 ? (
              <p className="text-xs text-muted-foreground">
                No clinical staff are available at this facility to assign.
              </p>
            ) : null}
          </DialogBody>
          <DialogFooter>
            <Button variant="outline" onClick={() => setAssignOpen(false)}>
              Cancel
            </Button>
            <Button onClick={submitAssignment} loading={isPending('assign')}>
              <Send aria-hidden />
              Save assignment
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Reuses the single request-information dialog so the two entry points
          can never drift apart. It is mounted only while open, so the dialog
          starts from fresh state on every open. */}
      {requestInfoOpen ? (
        <RequestInfoDialog open onOpenChange={setRequestInfoOpen} caseRecord={caseRecord} />
      ) : null}
    </Panel>
  );
}
