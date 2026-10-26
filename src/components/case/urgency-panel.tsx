'use client';

import * as React from 'react';
import { AlertOctagon, ShieldAlert, ShieldCheck } from 'lucide-react';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/dialog';
import { Label, Textarea } from '@/components/ui/input';
import { SeverityBadge } from '@/components/ui/domain-badges';
import { URGENCY_SIGNAL_STATEMENT, type RoleKey } from '@/lib/constants';
import { can, type Capability } from '@/lib/permissions';
import { cn, formatDateTime } from '@/lib/utils';
import { useCaseAction, type CaseViewer } from '@/components/case/use-case-action';
import type { CaseDetail } from '@/server/queries';

/**
 * URGENCY SIGNALS — the loudest thing on the screen.
 *
 * A signal is a configured warning sign that matched the recorded information,
 * or an advisory signal raised by the AI. It is NOT a diagnosis, and this panel
 * never phrases one as a diagnosis: it says what was detected, quotes the exact
 * patient phrasing that triggered it, and states that a qualified professional
 * must review it.
 *
 * VISUAL CONTRACT: this is the highest-contrast element in the workspace. It is
 * a solid alert band, not a tinted card with a red badge — a reviewer scrolling
 * on a phone must not be able to miss it. It carries `role="alert"` while any
 * signal is unacknowledged, so assistive technology is told too.
 *
 * Acknowledging is recorded as an append-only reviewer note (POST /api/reviews,
 * decision ACKNOWLEDGE). There is deliberately no route that deletes or mutates
 * a flag: the record of what was detected survives the acknowledgment, which is
 * exactly what a safety layer must do.
 */

const STAGE_FOR_ROLE: Partial<Record<RoleKey, { stage: string; capability: Capability }>> = {
  HEALTH_WORKER: { stage: 'HEALTH_WORKER', capability: 'case:screening' },
  NURSE: { stage: 'NURSE', capability: 'case:nurse-review' },
  DOCTOR: { stage: 'DOCTOR', capability: 'case:doctor-review' },
  MEDICAL_OFFICER: { stage: 'MEDICAL_OFFICER', capability: 'case:oversight' },
};

export function UrgencyPanel({
  caseRecord,
  viewer,
}: {
  caseRecord: CaseDetail;
  viewer: CaseViewer;
}) {
  const { run, isPending } = useCaseAction();
  const [open, setOpen] = React.useState(false);
  const [note, setNote] = React.useState('');

  const flags = caseRecord.urgencyFlags;
  const openFlags = flags.filter((flag) => !flag.isAcknowledged);
  const stage = STAGE_FOR_ROLE[viewer.roleKey as RoleKey];
  // `can()` narrows the capability to the real union, so an unknown/absent
  // stage can never be compared against the capability list.
  const mayAcknowledge = stage ? can(viewer.capabilities, stage.capability) : false;
  const alarmed = openFlags.length > 0;

  async function acknowledge() {
    const lines = openFlags.map(
      (flag) => `• ${flag.label} [${flag.severity}] (${flag.code}${flag.ruleId ? ` / ${flag.ruleId}` : ''})${
        flag.matchedText ? ` — reported as: “${flag.matchedText}”` : ''
      }`,
    );

    const result = await run<{ review: { id: string } }>({
      key: 'acknowledge-flags',
      url: '/api/reviews',
      body: {
        caseId: caseRecord.id,
        stage: stage?.stage,
        decision: 'ACKNOWLEDGE',
        notes: [
          `Urgency signal acknowledgement by ${viewer.fullName}.`,
          'The flagged signals below remain on the case record and are not modified or removed.',
          ...lines,
        ].join('\n'),
        decisionNote: note.trim() || null,
      },
      successMessage: 'Acknowledgment recorded',
      successDescription:
        'A reviewer note was appended. The urgency signals stay on the permanent record.',
    });

    if (result) {
      setOpen(false);
      setNote('');
    }
  }

  return (
    <section
      role={alarmed ? 'alert' : undefined}
      aria-labelledby="urgency-signal-heading"
      className={cn(
        'overflow-hidden rounded-2xl border-2 shadow-lg',
        alarmed
          ? 'border-[var(--destructive)] shadow-[0_12px_32px_-14px_var(--destructive)]'
          : 'border-border shadow-sm',
      )}
    >
      {/* ------------------------------------------------- unmissable alert band -- */}
      <header
        className={cn(
          'flex items-start gap-3 px-4 py-3.5',
          alarmed
            ? 'bg-[var(--destructive)] text-[var(--destructive-foreground)] dark:bg-red-950 dark:text-red-50'
            : 'bg-muted/70 text-foreground',
        )}
      >
        <span
          aria-hidden
          className={cn(
            'mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-full',
            alarmed
              ? 'bg-white/15 ring-1 ring-inset ring-white/25'
              : 'bg-card text-muted-foreground ring-1 ring-inset ring-border',
          )}
        >
          <AlertOctagon className="size-4.5" />
        </span>

        <div className="min-w-0 flex-1">
          <h2
            id="urgency-signal-heading"
            className={cn(
              'text-[0.9375rem] font-bold leading-snug tracking-[-0.01em]',
              alarmed ? 'text-[inherit]' : 'text-foreground',
            )}
          >
            {URGENCY_SIGNAL_STATEMENT}
          </h2>
          <p
            className={cn(
              'mt-1 text-[11px] leading-relaxed',
              alarmed ? 'opacity-90' : 'text-muted-foreground',
            )}
          >
            A signal is a warning sign that matched the recorded information. It is not a diagnosis.
          </p>

          {flags.length > 0 ? (
            <p className="mt-2 flex flex-wrap items-center gap-2 text-[11px] font-medium">
              <span className="inline-flex items-center gap-1.5">
                {alarmed ? (
                  <span
                    aria-hidden
                    className="size-2 animate-pulse-ring rounded-full bg-white/90 dark:bg-red-200"
                  />
                ) : null}
                <span className="tabular-nums">
                  {openFlags.length} unacknowledged of {flags.length} signal
                  {flags.length === 1 ? '' : 's'}
                </span>
              </span>
            </p>
          ) : null}
        </div>
      </header>

      <div className="bg-card p-4">
        {flags.length === 0 ? (
          <div className="flex items-start gap-2.5 rounded-xl border border-border bg-muted/30 p-3">
            <ShieldCheck className="mt-0.5 size-4 shrink-0 text-[var(--success)]" aria-hidden />
            <div className="text-xs">
              <p className="font-semibold text-foreground">No urgency signals on this case</p>
              <p className="mt-1 leading-relaxed text-muted-foreground">
                The deterministic rule engine found no configured warning signs in the recorded
                information. This does not replace professional judgement — a reviewer must still
                assess the case on its merits.
              </p>
            </div>
          </div>
        ) : (
          <div className="space-y-3">
            <ul className="space-y-2.5">
              {flags.map((flag) => (
                <li
                  key={flag.id}
                  className={cn(
                    'rounded-xl border p-3.5',
                    flag.isAcknowledged
                      ? 'border-border bg-card'
                      : 'border-[var(--destructive)]/45 bg-[var(--destructive-subtle)]/60 ring-1 ring-inset ring-[var(--destructive)]/15',
                  )}
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <SeverityBadge severity={flag.severity} />
                    <span className="text-sm font-semibold">{flag.label}</span>
                    {flag.isAcknowledged ? (
                      <Badge tone="routine">Acknowledged</Badge>
                    ) : (
                      <Badge tone="urgent">Needs review</Badge>
                    )}
                    {flag.source === 'RULE_ENGINE' ? (
                      <Badge tone="routine" title="Matched by the deterministic rule engine">
                        Rule engine
                      </Badge>
                    ) : (
                      <Badge tone="referral" title="Suggested by the AI assistant — advisory only">
                        AI-assisted — advisory
                      </Badge>
                    )}
                  </div>

                  {flag.matchedText ? (
                    <blockquote
                      className={cn(
                        'mt-2.5 border-l-2 px-3 py-2 text-xs italic',
                        flag.isAcknowledged
                          ? 'border-border bg-muted/40 text-muted-foreground'
                          : 'border-[var(--destructive)]/60 bg-card text-foreground',
                      )}
                    >
                      “{flag.matchedText}”
                    </blockquote>
                  ) : null}

                  {flag.detail ? (
                    <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">
                      {flag.detail}
                    </p>
                  ) : null}

                  <p className="mt-2 font-mono text-[10px] uppercase tracking-wide text-muted-foreground">
                    {flag.code}
                    {flag.ruleId ? ` · rule ${flag.ruleId}` : ''} · {flag.source}
                  </p>

                  {flag.isAcknowledged ? (
                    <p className="mt-1.5 text-[11px] text-muted-foreground">
                      Acknowledged by {flag.acknowledgedBy?.fullName ?? 'a reviewer'}
                      {flag.acknowledgedAt ? ` on ${formatDateTime(flag.acknowledgedAt)}` : ''}
                      {flag.acknowledgeNote ? ` — “${flag.acknowledgeNote}”` : ''}
                    </p>
                  ) : null}
                </li>
              ))}
            </ul>

            <p className="text-[11px] leading-relaxed text-muted-foreground">
              Signals are retained permanently. Acknowledging records that a person has seen the
              signal; it never removes or edits it, so the case history still shows what was detected.
            </p>

            {openFlags.length > 0 ? (
              mayAcknowledge ? (
                <Button size="sm" variant="destructive" onClick={() => setOpen(true)}>
                  <ShieldAlert aria-hidden />
                  Acknowledge {openFlags.length} signal{openFlags.length === 1 ? '' : 's'}
                </Button>
              ) : (
                <p className="rounded-xl border border-border bg-muted/40 p-2.5 text-[11px] leading-relaxed text-muted-foreground">
                  Acknowledgment is recorded by a reviewer note. Your role does not record reviews on
                  this case, so a reviewer must acknowledge these signals.
                </p>
              )
            ) : null}
          </div>
        )}
      </div>

      <ConfirmDialog
        open={open}
        onOpenChange={setOpen}
        title="Acknowledge urgency signals"
        description="These signals stay on the record. Your acknowledgment is appended as a reviewer note — nothing is edited or deleted."
        confirmLabel="Record acknowledgment"
        destructive
        loading={isPending('acknowledge-flags')}
        onConfirm={acknowledge}
      >
        <ul className="mb-3 space-y-1 rounded-xl border border-border bg-muted/40 p-2.5 text-xs">
          {openFlags.map((flag) => (
            <li key={flag.id}>
              <span className="font-medium">{flag.label}</span> — {flag.severity}
              {flag.matchedText ? (
                <span className="text-muted-foreground"> · “{flag.matchedText}”</span>
              ) : null}
            </li>
          ))}
        </ul>
        <Label htmlFor="acknowledge-note" className="mb-1 block">
          Note (optional)
        </Label>
        <Textarea
          id="acknowledge-note"
          value={note}
          onChange={(event) => setNote(event.target.value)}
          rows={3}
          placeholder="e.g. Reviewed with the nurse; patient called back for assessment."
        />
      </ConfirmDialog>
    </section>
  );
}
