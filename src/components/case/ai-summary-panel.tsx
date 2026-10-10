'use client';

import * as React from 'react';
import { useRouter } from 'next/navigation';
import { CheckCircle2, History, Pencil, RefreshCw, Sparkles } from 'lucide-react';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Panel } from '@/components/ui/card';
import {
  ConfirmDialog,
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { AiAssistBanner, AiUnavailableNotice, Alert } from '@/components/ui/feedback';
import { Field, Textarea } from '@/components/ui/input';
import { useCaseAction, type CaseViewer } from '@/components/case/use-case-action';
import {
  AI_ASSISTED_LABEL,
  AI_REVIEW_BANNER,
  type ToneKey,
} from '@/lib/constants';
import { formatDateTime } from '@/lib/utils';
import type { CaseDetail } from '@/server/queries';

/**
 * THE AI-ASSISTED CASE SUMMARY — clearly labelled, never authoritative.
 *
 * Three facts are kept visually and structurally separate:
 *   1. the model's CURRENT text (`summaryText`),
 *   2. the model's ORIGINAL text, preserved inside `content.originalSummaryText`
 *      once a reviewer edits it — the AI's own words are never destroyed,
 *   3. who accepted or edited it, and why.
 *
 * Regenerating supersedes the previous summary row (kept in history). The panel
 * never invents a summary: when Mistral is unavailable the route returns 503 and
 * the required "continue with manual review" notice is shown instead.
 */

export interface SummaryView {
  id: string;
  model: string | null;
  promptVersion: string;
  summaryText: string;
  status: string;
  humanReviewed: boolean;
  acceptedBy: { fullName: string } | null;
  acceptedAt: Date | null;
  editedBy: { fullName: string } | null;
  editedAt: Date | null;
  editedReason: string | null;
  tokensUsed: number | null;
  latencyMs: number | null;
  createdAt: Date;
  /** The full structured payload the model returned, parsed on the server. */
  content: Record<string, unknown>;
  /** The model's original wording, kept when a reviewer edited the summary. */
  originalSummaryText: string | null;
  safetyViolations: { reason: string; excerpt: string }[];
}

const STATUS_META: Record<string, { label: string; tone: ToneKey }> = {
  GENERATED: { label: 'AI-generated — not yet reviewed by a person', tone: 'referral' },
  EDITED: { label: 'Edited by a reviewer — the original AI text is preserved', tone: 'warning' },
  ACCEPTED: { label: 'Accepted by a reviewer', tone: 'routine' },
  SUPERSEDED: { label: 'Superseded — kept in history', tone: 'closed' },
  FAILED: { label: 'Generation failed', tone: 'urgent' },
};

/**
 * Provenance metadata (model, prompt version, latency, tokens) as a quiet chip.
 * It must be readable but must never compete with the summary text itself — the
 * text is what a person has to read and judge.
 */
function MetaChip({ label, value }: { label: string; value: string }) {
  return (
    <div className="inline-flex items-center gap-1.5 rounded-full border border-border bg-muted/50 px-2 py-0.5">
      <dt className="text-[10px] uppercase tracking-wide text-muted-foreground">{label}</dt>
      <dd className="font-mono text-[10px] font-medium text-foreground">{value}</dd>
    </div>
  );
}

export function AiSummaryPanel({
  caseRecord,
  viewer,
  aiAvailable,
  summary,
}: {
  caseRecord: CaseDetail;
  viewer: CaseViewer;
  aiAvailable: boolean;
  /** Already parsed by the server: `contentJson` arrives as an object. */
  summary: SummaryView | null;
}) {
  const router = useRouter();
  const { run, isPending } = useCaseAction();

  const [regenerateOpen, setRegenerateOpen] = React.useState(false);
  const [editOpen, setEditOpen] = React.useState(false);
  const [acceptOpen, setAcceptOpen] = React.useState(false);
  const [guidance, setGuidance] = React.useState('');
  const [editedText, setEditedText] = React.useState('');
  const [editReason, setEditReason] = React.useState('');
  const [error, setError] = React.useState<string | null>(null);
  const [aiDown, setAiDown] = React.useState(!aiAvailable);

  const mayProcess = viewer.capabilities.includes('ai:process');
  const mayAccept = viewer.capabilities.includes('ai:accept');
  const statusMeta = summary ? STATUS_META[summary.status] : null;

  async function runProcessing() {
    setError(null);
    const result = await run({
      key: 'run-processing',
      url: `/api/cases/${caseRecord.id}/process`,
      body: {},
      successMessage: 'AI-assisted processing complete',
      successDescription:
        'Extracted information is labelled as AI-assisted and must be verified by a reviewer.',
      onError: (apiError) => {
        if (apiError.status === 503) setAiDown(true);
        setError(apiError.message);
      },
    });
    if (result) router.refresh();
  }

  async function regenerate() {
    setError(null);
    const result = await run({
      key: 'regenerate-summary',
      url: `/api/cases/${caseRecord.id}/summary`,
      body: guidance.trim() ? { guidance: guidance.trim() } : {},
      successMessage: 'New AI-assisted summary generated',
      successDescription:
        'The previous summary was superseded, not deleted — it stays in the case history.',
      onError: (apiError) => {
        if (apiError.status === 503) setAiDown(true);
        setError(apiError.message);
      },
    });
    if (result) {
      setRegenerateOpen(false);
      setGuidance('');
      router.refresh();
    }
  }

  async function saveEdit() {
    setError(null);
    if (editedText.trim().length < 10) {
      setError('Write the summary text you want to keep. It must be at least 10 characters.');
      return;
    }
    const result = await run({
      key: 'edit-summary',
      url: `/api/cases/${caseRecord.id}/summary`,
      method: 'PATCH',
      body: { editedText: editedText.trim(), editReason: editReason.trim() || undefined },
      successMessage: 'Edit recorded',
      successDescription:
        'Your version is stored with your name. The original AI text is preserved separately in the history.',
      onError: (apiError) => setError(apiError.message),
    });
    if (result) {
      setEditOpen(false);
      setEditReason('');
      router.refresh();
    }
  }

  async function acceptSummary() {
    setError(null);
    const result = await run({
      key: 'accept-summary',
      url: `/api/cases/${caseRecord.id}/summary`,
      method: 'PATCH',
      body: {},
      successMessage: 'Summary accepted',
      successDescription:
        'Recorded that a person has checked this summary against the case record.',
      onError: (apiError) => setError(apiError.message),
    });
    if (result) {
      setAcceptOpen(false);
      router.refresh();
    }
  }

  return (
    <Panel
      tone="ai"
      title="AI-assisted case summary"
      icon={<Sparkles aria-hidden />}
      hint="An organisational summary of the recorded information — never a diagnosis, and never a substitute for reading the record."
      action={
        summary && mayProcess ? (
          <Button
            size="sm"
            variant="ghost"
            disabled={aiDown}
            title={aiDown ? 'AI processing is currently unavailable' : undefined}
            onClick={() => {
              setError(null);
              setRegenerateOpen(true);
            }}
          >
            <RefreshCw aria-hidden />
            Regenerate
          </Button>
        ) : null
      }
    >
      <div className="space-y-3">
        {error && !(aiDown && !summary) ? <Alert tone="danger" title={error} /> : null}

        {!summary ? (
          aiDown || !aiAvailable ? (
            <AiUnavailableNotice detail="No AI-assisted summary exists for this case, and AI processing is unavailable right now. Everything already recorded remains readable and can be reviewed manually." />
          ) : (
            <div className="space-y-3">
              <AiAssistBanner label={AI_REVIEW_BANNER} />
              <p className="text-sm text-muted-foreground">
                No AI-generated summary exists for this case yet. Running processing asks the AI
                assistant to organise the recorded information into a draft summary, symptoms, a
                timeline and follow-up questions. Every AI-produced item is labelled and must be
                verified by a person.
              </p>
              {mayProcess ? (
                <Button onClick={runProcessing} loading={isPending('run-processing')}>
                  <Sparkles aria-hidden />
                  Run AI processing
                </Button>
              ) : (
                <p className="rounded-xl border border-border bg-card/60 p-3 text-xs text-muted-foreground">
                  Your role does not run AI-assisted processing. A colleague with that permission can
                  start it; the case is fully reviewable without it.
                </p>
              )}
            </div>
          )
        ) : (
          <>
            <AiAssistBanner label={AI_REVIEW_BANNER} />

            <div className="flex flex-wrap items-center gap-2">
              {statusMeta ? <Badge tone={statusMeta.tone}>{statusMeta.label}</Badge> : null}
              <Badge tone="referral">{AI_ASSISTED_LABEL}</Badge>
              {summary.humanReviewed ? (
                <Badge tone="routine">
                  <CheckCircle2 className="size-3" aria-hidden />
                  Checked by a person
                </Badge>
              ) : (
                <Badge tone="warning">No person has reviewed this yet</Badge>
              )}
            </div>

            <p className="whitespace-pre-wrap rounded-xl border border-violet-200/80 bg-card p-4 text-[0.9375rem] leading-relaxed shadow-xs dark:border-violet-500/25">
              {summary.summaryText}
            </p>

            {/* Model metadata as quiet chips — present, but never competing with the text. */}
            <dl className="flex flex-wrap items-center gap-1.5">
              <MetaChip label="Model" value={summary.model ?? 'not reported'} />
              <MetaChip label="Prompt" value={summary.promptVersion} />
              <MetaChip label="Generated" value={formatDateTime(summary.createdAt)} />
              <MetaChip
                label="Latency"
                value={summary.latencyMs === null ? 'not recorded' : `${summary.latencyMs} ms`}
              />
              {summary.tokensUsed !== null ? (
                <MetaChip label="Tokens" value={String(summary.tokensUsed)} />
              ) : null}
            </dl>

            {summary.status === 'ACCEPTED' && summary.acceptedBy ? (
              <p className="rounded-xl border border-[var(--success)]/30 bg-[var(--success-subtle)] p-3 text-xs leading-relaxed text-foreground">
                Accepted by <strong className="font-semibold">{summary.acceptedBy.fullName}</strong>
                {summary.acceptedAt ? ` on ${formatDateTime(summary.acceptedAt)}` : ''} as an accurate
                organisation of the recorded information. Acceptance does not turn this into a
                diagnosis.
              </p>
            ) : null}

            {summary.editedBy ? (
              <p className="rounded-xl border border-[var(--warning)]/35 bg-[var(--warning-subtle)] p-3 text-xs leading-relaxed text-foreground">
                Edited by <strong className="font-semibold">{summary.editedBy.fullName}</strong>
                {summary.editedAt ? ` on ${formatDateTime(summary.editedAt)}` : ''}
                {summary.editedReason ? ` — “${summary.editedReason}”` : ''}. The model’s original
                wording is preserved below and in the audit history.
              </p>
            ) : null}

            {summary.originalSummaryText ? (
              <details className="rounded-xl border border-border bg-card/70 p-3">
                <summary className="cursor-pointer text-xs font-medium">
                  <History className="mr-1 inline size-3" aria-hidden />
                  Original AI text (preserved — not deleted by the edit)
                </summary>
                <pre className="mt-2 max-h-56 overflow-auto scroll-slim whitespace-pre-wrap rounded-lg border border-border bg-muted/40 p-2.5 font-mono text-[11px] leading-relaxed">
                  {summary.originalSummaryText}
                </pre>
              </details>
            ) : null}

            {summary.safetyViolations.length > 0 ? (
              <Alert tone="warning" title="The safety layer filtered part of the model output">
                <ul className="mt-1 list-disc space-y-1 pl-4">
                  {summary.safetyViolations.map((violation, index) => (
                    <li key={index}>
                      {violation.reason}
                      {violation.excerpt ? ` — “${violation.excerpt}”` : ''}
                    </li>
                  ))}
                </ul>
                <p className="mt-1">
                  Filtered content is never shown to reviewers and is never replaced with invented
                  text.
                </p>
              </Alert>
            ) : null}

            {mayAccept ? (
              <div className="flex flex-wrap items-center gap-3 border-t border-violet-200/70 pt-3 dark:border-violet-500/20">
                <div className="flex flex-wrap items-center gap-1.5">
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => {
                      setError(null);
                      setEditedText(summary.summaryText);
                      setEditReason('');
                      setEditOpen(true);
                    }}
                  >
                    <Pencil aria-hidden />
                    Edit summary
                  </Button>
                  {!summary.humanReviewed ? (
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        setError(null);
                        setAcceptOpen(true);
                      }}
                    >
                      <CheckCircle2 aria-hidden />
                      Accept summary
                    </Button>
                  ) : null}
                </div>
                <span className="text-[11px] leading-relaxed text-muted-foreground">
                  Reading the summary comes first. Editing keeps the AI’s original text beside yours;
                  accepting records that a person checked it.
                </span>
              </div>
            ) : (
              <p className="border-t border-violet-200/70 pt-3 text-[11px] text-muted-foreground dark:border-violet-500/20">
                Your role does not accept or edit AI-assisted output. A reviewer with that permission
                can do so; the text above remains fully readable.
              </p>
            )}
          </>
        )}
      </div>

      {/* --------------------------------------------------- regenerate dialog -- */}
      <Dialog open={regenerateOpen} onOpenChange={setRegenerateOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Regenerate the AI-assisted summary</DialogTitle>
            <DialogDescription>
              The current summary is superseded — it stays in the case history and remains readable.
              Nothing about the patient’s original information changes.
            </DialogDescription>
          </DialogHeader>
          <DialogBody className="space-y-3">
            {error ? <Alert tone="danger" title={error} /> : null}
            <Field
              label="Guidance for this regeneration (optional)"
              htmlFor="summary-guidance"
              hint="An instruction about how to write the summary — for example “keep it under 120 words”. It is never treated as information about the patient."
            >
              <Textarea
                id="summary-guidance"
                value={guidance}
                onChange={(event) => setGuidance(event.target.value)}
                rows={3}
                maxLength={600}
                placeholder="e.g. Focus on the reported timeline and list what is still missing."
              />
            </Field>
          </DialogBody>
          <DialogFooter>
            <Button variant="outline" onClick={() => setRegenerateOpen(false)}>
              Cancel
            </Button>
            <Button onClick={regenerate} loading={isPending('regenerate-summary')}>
              <RefreshCw aria-hidden />
              Regenerate
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* --------------------------------------------------------- edit dialog -- */}
      <Dialog open={editOpen} onOpenChange={setEditOpen}>
        <DialogContent size="lg">
          <DialogHeader>
            <DialogTitle>Edit the AI-assisted summary</DialogTitle>
            <DialogDescription>
              Your version is stored as the reviewer’s text with your name and reason. The model’s
              original text is preserved in the history and is never overwritten.
            </DialogDescription>
          </DialogHeader>
          <DialogBody className="space-y-3">
            {error ? <Alert tone="danger" title={error} /> : null}
            <Alert tone="ai">
              Edit only to make the summary accurate to what is recorded. It is an organisational
              text — it must not contain a diagnosis or a treatment recommendation.
            </Alert>
            {summary?.originalSummaryText ? (
              <details className="rounded-md border border-border bg-muted/40 p-2.5">
                <summary className="cursor-pointer text-xs font-medium">
                  Original AI text (read-only)
                </summary>
                <pre className="mt-2 max-h-40 overflow-auto scroll-slim whitespace-pre-wrap font-mono text-[11px] leading-relaxed">
                  {summary.originalSummaryText}
                </pre>
              </details>
            ) : null}
            <Field label="Summary text" htmlFor="summary-text" required>
              <Textarea
                id="summary-text"
                value={editedText}
                onChange={(event) => setEditedText(event.target.value)}
                rows={10}
                maxLength={20000}
              />
            </Field>
            <Field
              label="Reason for the edit (optional)"
              htmlFor="summary-edit-reason"
              hint="Stored with the edit in the audit history."
            >
              <Textarea
                id="summary-edit-reason"
                value={editReason}
                onChange={(event) => setEditReason(event.target.value)}
                rows={2}
                maxLength={400}
              />
            </Field>
          </DialogBody>
          <DialogFooter>
            <Button variant="outline" onClick={() => setEditOpen(false)}>
              Cancel
            </Button>
            <Button onClick={saveEdit} loading={isPending('edit-summary')}>
              <Pencil aria-hidden />
              Save edited summary
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ------------------------------------------------------- accept dialog -- */}
      <ConfirmDialog
        open={acceptOpen}
        onOpenChange={setAcceptOpen}
        title="Accept this summary"
        description="Accepting records that a person has checked the summary against the case record. It is still an organisational summary, not a diagnosis, and the case remains open to review."
        confirmLabel="Accept summary"
        loading={isPending('accept-summary')}
        onConfirm={acceptSummary}
      />
    </Panel>
  );
}
