'use client';

import * as React from 'react';
import { useRouter } from 'next/navigation';
import { Lock, NotebookPen, Plus } from 'lucide-react';

import { Badge } from '@/components/ui/badge';
import { CategoryBadge } from '@/components/ui/domain-badges';
import { Button } from '@/components/ui/button';
import { Panel } from '@/components/ui/card';
import { Alert, EmptyState } from '@/components/ui/feedback';
import { Field, Input, Textarea } from '@/components/ui/input';
import { useCaseAction, fieldErrorLine, type CaseViewer } from '@/components/case/use-case-action';
import {
  DECISION_LABELS,
  ROLE_LABELS,
  type DecisionKey,
  type RoleKey,
  type ToneKey,
} from '@/lib/constants';
import { can, type Capability } from '@/lib/permissions';
import { cn, formatDateTime } from '@/lib/utils';
import type { CaseDetail } from '@/server/queries';

/**
 * THE REVIEW CHAIN — APPEND-ONLY, IN ORDER, FOREVER.
 *
 * A Review row is a professional's record: who wrote it, at which stage, what
 * they decided and how long it took. Nothing here edits or deletes one:
 *
 *   - the list is rendered chronologically, first note to latest,
 *   - the form APPENDS a new note through POST /api/reviews,
 *   - corrections are added as addenda (a new superseding row), so the original
 *     text is always still readable.
 *
 * The stage recorded is the caller's own stage, and the API requires the
 * matching capability (case:screening, case:nurse-review, case:doctor-review,
 * case:oversight) — the UI merely reflects that.
 */

const STAGE_FOR_ROLE: Partial<
  Record<RoleKey, { stage: string; capability: Capability; label: string }>
> = {
  HEALTH_WORKER: { stage: 'HEALTH_WORKER', capability: 'case:screening', label: 'Health worker screening' },
  NURSE: { stage: 'NURSE', capability: 'case:nurse-review', label: 'Nurse review' },
  DOCTOR: { stage: 'DOCTOR', capability: 'case:doctor-review', label: 'Doctor review' },
  MEDICAL_OFFICER: { stage: 'MEDICAL_OFFICER', capability: 'case:oversight', label: 'Medical officer oversight' },
};

const STAGE_LABELS: Record<string, string> = {
  HEALTH_WORKER: 'Health worker',
  NURSE: 'Nurse',
  DOCTOR: 'Doctor',
  MEDICAL_OFFICER: 'Medical officer',
};

const DECISION_TONE: Record<string, ToneKey> = {
  FORWARD: 'indigo',
  REQUEST_INFO: 'warning',
  REFER: 'referral',
  FOLLOW_UP: 'followup',
  CLOSE: 'closed',
  ESCALATE: 'urgent',
  REOPEN: 'review',
  ACKNOWLEDGE: 'neutral',
};

type ReviewRow = CaseDetail['reviews'][number];

export function ReviewNotesPanel({
  caseRecord,
  viewer,
}: {
  caseRecord: CaseDetail;
  viewer: CaseViewer;
}) {
  const router = useRouter();
  const { run, isPending } = useCaseAction();

  const [formOpen, setFormOpen] = React.useState(false);
  const [notes, setNotes] = React.useState('');
  const [findings, setFindings] = React.useState('');
  const [decisionNote, setDecisionNote] = React.useState('');
  const [timeSpent, setTimeSpent] = React.useState('');
  const [error, setError] = React.useState<string | null>(null);

  const stage = STAGE_FOR_ROLE[viewer.roleKey as RoleKey];
  const mayRecord = stage ? can(viewer.capabilities, stage.capability) : false;
  const [reviews, setReviews] = React.useState(caseRecord.reviews);

  React.useEffect(() => {
    setReviews(caseRecord.reviews);
  }, [caseRecord.reviews]);

  async function submitNote() {
    if (!stage) return;
    setError(null);
    if (notes.trim().length < 2 && findings.trim().length < 2) {
      setError('Write the note or the findings. An empty note is not recorded.');
      return;
    }
    const body: Record<string, unknown> = {
      caseId: caseRecord.id,
      stage: stage.stage,
      // ACKNOWLEDGE is the "note, no workflow change" decision — it appends a
      // reviewer note without moving the case.
      decision: 'ACKNOWLEDGE',
    };
    if (notes.trim()) body.notes = notes.trim();
    if (findings.trim()) body.findings = findings.trim();
    if (decisionNote.trim()) body.decisionNote = decisionNote.trim();
    if (timeSpent.trim()) {
      body.timeSpentSeconds = Math.max(0, Math.round(Number(timeSpent) * 60));
    }

    const result = await run<any>({
      key: 'add-review-note',
      url: '/api/reviews',
      body,
      successMessage: 'Reviewer note added',
      successDescription:
        'Appended to the review chain with your name, role and the time. It cannot be edited afterwards.',
      onError: (apiError) => {
        const detail = fieldErrorLine(apiError.fieldErrors);
        setError(detail ? `${apiError.message} ${detail}` : apiError.message);
      },
    });

    if (result) {
      setReviews((prev) => [...prev, result]);
      setNotes('');
      setFindings('');
      setDecisionNote('');
      setTimeSpent('');
      setFormOpen(false);
      React.startTransition(() => {
        router.refresh();
      });
    }
  }

  return (
    <Panel
      title="Review notes"
      icon={<NotebookPen aria-hidden />}
      hint="The chronological review chain for this case, oldest first."
      action={
        mayRecord ? (
          <Button
            size="sm"
            className="no-print"
            onClick={() => {
              setError(null);
              setFormOpen((open) => !open);
            }}
          >
            <Plus aria-hidden />
            Add reviewer note
          </Button>
        ) : null
      }
    >
      <div className="mb-3.5 flex items-start gap-2.5 rounded-xl border border-border bg-muted/40 p-3">
        <Lock className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" aria-hidden />
        <p className="text-[11px] leading-relaxed text-muted-foreground">
          <span className="font-semibold text-foreground">This record is append-only.</span> A reviewer
          note cannot be edited or deleted, and nothing here overwrites an earlier note. If something
          needs correcting, an addendum is added as a new entry so both versions stay readable.
        </p>
      </div>

      {/* --------------------------------------------------------- add note -- */}
      {formOpen && mayRecord ? (
        <div className="no-print mb-4 space-y-3 rounded-xl border border-dashed border-border bg-muted/20 p-3.5">
          {error ? <Alert tone="danger" title={error} /> : null}
          <p className="text-xs text-muted-foreground">
            Recording as{' '}
            <strong className="font-medium text-foreground">{stage?.label}</strong> — your name, role
            and the time are stored with the note.
          </p>
          <Field
            label="Reviewer note"
            htmlFor="review-notes"
            hint="What you observed and what you did. This platform does not diagnose — write only what is on the record."
          >
            <Textarea
              id="review-notes"
              value={notes}
              onChange={(event) => setNotes(event.target.value)}
              rows={4}
              maxLength={8000}
            />
          </Field>
          <Field
            label="Findings (optional)"
            htmlFor="review-findings"
            hint="Observations recorded at this stage — for example vitals taken at the facility."
          >
            <Textarea
              id="review-findings"
              value={findings}
              onChange={(event) => setFindings(event.target.value)}
              rows={3}
              maxLength={4000}
            />
          </Field>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Decision note (optional)" htmlFor="review-decision-note">
              <Input
                id="review-decision-note"
                value={decisionNote}
                onChange={(event) => setDecisionNote(event.target.value)}
                maxLength={1000}
              />
            </Field>
            <Field label="Time spent (minutes, optional)" htmlFor="review-time">
              <Input
                id="review-time"
                inputMode="numeric"
                value={timeSpent}
                onChange={(event) => setTimeSpent(event.target.value.replace(/[^0-9.]/g, ''))}
                className="w-32"
              />
            </Field>
          </div>
          <div className="flex items-center gap-2">
            <Button onClick={submitNote} loading={isPending('add-review-note')}>
              Add note to the record
            </Button>
            <Button variant="outline" onClick={() => setFormOpen(false)}>
              Cancel
            </Button>
          </div>
        </div>
      ) : null}

      {!mayRecord ? (
        <p className="mb-3 rounded-xl border border-border bg-muted/40 p-3 text-[11px] leading-relaxed text-muted-foreground">
          Your role does not record reviews at a review stage, so you cannot add a note here. You can
          read the whole chain below.
        </p>
      ) : null}

      {/* ------------------------------------------------------- review chain -- */}
      {reviews.length === 0 ? (
        <EmptyState
          icon={<NotebookPen aria-hidden />}
          title="No reviewer notes yet"
          description="The first entry appears when a reviewer records a screening, a review or a note. Notes are append-only — nothing recorded here can be edited or deleted."
          className="border-0 bg-transparent px-0 py-4"
        />
      ) : (
        <ol className="relative space-y-4">
          {(reviews as ReviewRow[]).map((review, index) => (
            <li key={review.id} className="flex gap-3.5">
              <div className="flex flex-col items-center pt-1.5" aria-hidden>
                <span
                  className={cn(
                    'size-3.5 shrink-0 rounded-full ring-4',
                    review.isAddendum
                      ? 'bg-[var(--warning)] ring-[var(--warning-subtle)]'
                      : 'bg-[var(--primary)] ring-[var(--primary-subtle)]',
                  )}
                />
                {index < reviews.length - 1 ? (
                  <span className="mt-1 w-px flex-1 bg-gradient-to-b from-[var(--primary)]/35 to-border" />
                ) : null}
              </div>

              <div className={cn('min-w-0 flex-1', index < reviews.length - 1 && 'pb-1')}>
                <div className="rounded-xl border border-card-border bg-card p-3.5 shadow-xs">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-semibold">{review.reviewer.fullName}</span>
                    <Badge tone="neutral">
                      {ROLE_LABELS[review.reviewer.roleKey as RoleKey] ?? review.reviewer.roleKey}
                    </Badge>
                    {review.reviewer.designation ? (
                      <span className="text-[11px] text-muted-foreground">
                        {review.reviewer.designation}
                      </span>
                    ) : null}
                    <Badge tone="review">
                      {STAGE_LABELS[review.stage] ?? review.stage.replace(/_/g, ' ').toLowerCase()}
                    </Badge>
                    <Badge tone={DECISION_TONE[review.decision] ?? 'neutral'}>
                      {DECISION_LABELS[review.decision as DecisionKey] ??
                        review.decision.replace(/_/g, ' ').toLowerCase()}
                    </Badge>
                    {review.isAddendum ? <Badge tone="warning">Addendum</Badge> : null}
                  </div>

                  <p className="mt-1 text-[11px] text-muted-foreground">
                    {formatDateTime(review.createdAt)}
                    {review.timeSpentSeconds !== null
                      ? ` · ${Math.max(1, Math.round(review.timeSpentSeconds / 60))} min spent`
                      : ''}
                    {review.triageCategoryBefore && review.triageCategoryAfter ? (
                      <span className="inline-flex items-center gap-1.5 ml-2">
                        <span>· category</span>
                        <CategoryBadge category={review.triageCategoryBefore} className="text-[10px] px-2 py-0.5" />
                        <span>→</span>
                        <CategoryBadge category={review.triageCategoryAfter} className="text-[10px] px-2 py-0.5" />
                      </span>
                    ) : null}
                  </p>

                  {review.notes ? (
                    <p className="mt-2 whitespace-pre-wrap text-sm leading-relaxed">{review.notes}</p>
                  ) : null}
                  {review.findings ? (
                    <div className="mt-2">
                      <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                        Findings
                      </p>
                      <p className="whitespace-pre-wrap text-sm leading-relaxed">{review.findings}</p>
                    </div>
                  ) : null}
                  {review.decisionNote ? (
                    <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
                      <span className="font-medium text-foreground">Decision note:</span>{' '}
                      {review.decisionNote}
                    </p>
                  ) : null}
                </div>
              </div>
            </li>
          ))}
        </ol>
      )}
    </Panel>
  );
}
