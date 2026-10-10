'use client';

import * as React from 'react';
import { useRouter } from 'next/navigation';
import { CheckCircle2, FileSignature, Pencil, Send, Sparkles } from 'lucide-react';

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
import { AiAssistBanner, AiUnavailableNotice, Alert, EmptyState } from '@/components/ui/feedback';
import { Checkbox, Field, Select, Textarea } from '@/components/ui/input';
import { ReferralStatusBadge } from '@/components/dashboard/shared';
import { useCaseAction, type CaseViewer, type FacilityOption } from '@/components/case/use-case-action';
import { AI_REVIEW_BANNER, FACILITY_TYPE_LABELS, type FacilityType } from '@/lib/constants';
import { formatDateTime } from '@/lib/utils';
import type { CaseDetail } from '@/server/queries';

/**
 * REFERRALS — THE AI DRAFT AND THE HUMAN-APPROVED TEXT ARE NEVER THE SAME THING.
 *
 * The two texts are rendered as two visually distinct blocks, always:
 *
 *   draftText  → written once by the model, kept verbatim, labelled AI-generated
 *   finalText  → written and approved by a qualified professional
 *
 * The approve route refuses to run until human-approved text exists, and the
 * send route refuses until the referral is approved. This panel mirrors those
 * preconditions instead of pretending the AI's draft can be sent.
 *
 * Preparing a referral is a HUMAN decision: if the AI is unavailable the
 * referral is still created (without a draft) and the exact required message is
 * shown — nothing is invented to fill the gap.
 */

const URGENCY_OPTIONS: { value: string; label: string }[] = [
  { value: 'ROUTINE', label: 'Routine' },
  { value: 'URGENT', label: 'Urgent' },
  { value: 'EMERGENCY', label: 'Emergency' },
];

type ReferralRow = CaseDetail['referrals'][number];

export function ReferralsPanel({
  caseRecord,
  viewer,
  facilities,
}: {
  caseRecord: CaseDetail;
  viewer: CaseViewer;
  facilities: FacilityOption[];
}) {
  const router = useRouter();
  const { run, isPending } = useCaseAction();

  const [prepareOpen, setPrepareOpen] = React.useState(false);
  const [toFacilityId, setToFacilityId] = React.useState('');
  const [reason, setReason] = React.useState('');
  const [urgency, setUrgency] = React.useState('ROUTINE');
  const [generateDraft, setGenerateDraft] = React.useState(true);
  const [prepareError, setPrepareError] = React.useState<string | null>(null);
  const [aiWarning, setAiWarning] = React.useState<string | null>(null);

  const [editing, setEditing] = React.useState<ReferralRow | null>(null);
  const [finalText, setFinalText] = React.useState('');
  const [editUrgency, setEditUrgency] = React.useState('ROUTINE');
  const [editReason, setEditReason] = React.useState('');
  const [editError, setEditError] = React.useState<string | null>(null);

  const [approving, setApproving] = React.useState<ReferralRow | null>(null);
  const [sending, setSending] = React.useState<ReferralRow | null>(null);

  const mayPrepare = viewer.capabilities.includes('case:refer');
  const mayApprove = viewer.capabilities.includes('case:approve-referral');
  const referrals = caseRecord.referrals;
  const destinations = facilities.filter((facility) => facility.id !== caseRecord.facilityId);

  async function prepareReferral() {
    setPrepareError(null);
    setAiWarning(null);
    if (reason.trim().length < 5) {
      setPrepareError('Give a brief reason for the referral. It is stored on the referral.');
      return;
    }
    const result = await run<{ referral: { id: string }; draftGenerated: boolean; warning?: string }>({
      key: 'prepare-referral',
      url: '/api/referrals',
      body: {
        caseId: caseRecord.id,
        ...(toFacilityId ? { toFacilityId } : {}),
        reason: reason.trim(),
        urgency,
        generateDraft,
      },
      successMessage: 'Referral prepared',
      successDescription: generateDraft
        ? 'The AI-assisted draft (if generated) and the approved text are stored separately.'
        : 'Stored without an AI draft — the text is written by the professional.',
      onSuccess: (data) => {
        if (data?.warning) setAiWarning(data.warning);
      },
      onError: (apiError) => setPrepareError(apiError.message),
    });
    if (result) {
      setPrepareOpen(false);
      setReason('');
      setUrgency('ROUTINE');
      setGenerateDraft(true);
      router.refresh();
    }
  }

  function openEdit(referral: ReferralRow) {
    setEditing(referral);
    setFinalText(referral.finalText ?? referral.draftText ?? '');
    setEditUrgency(referral.urgency);
    setEditReason('');
    setEditError(null);
  }

  async function saveEdit() {
    if (!editing) return;
    setEditError(null);
    if (finalText.trim().length < 5) {
      setEditError('Write the text that will be sent. It must be at least 5 characters.');
      return;
    }
    const body: Record<string, unknown> = { finalText: finalText.trim() };
    if (editReason.trim()) body.reason = editReason.trim();
    if (editUrgency !== editing.urgency) body.urgency = editUrgency;

    const result = await run({
      key: `edit-referral-${editing.id}`,
      url: `/api/referrals/${editing.id}`,
      method: 'PATCH',
      body,
      successMessage: 'Referral text saved',
      successDescription:
        'Stored as human-reviewed text. The AI draft, where one exists, is untouched beside it.',
      onError: (apiError) => setEditError(apiError.message),
    });
    if (result) {
      setEditing(null);
      router.refresh();
    }
  }

  async function approveReferral() {
    if (!approving) return;
    const result = await run({
      key: `approve-referral-${approving.id}`,
      url: `/api/referrals/${approving.id}/approve`,
      body: {},
      successMessage: 'Referral approved',
      successDescription: 'Recorded that a qualified professional took responsibility for this text.',
    });
    if (result) {
      setApproving(null);
      router.refresh();
    }
  }

  async function sendReferral() {
    if (!sending) return;
    const result = await run({
      key: `send-referral-${sending.id}`,
      url: `/api/referrals/${sending.id}/send`,
      body: {},
      successMessage: 'Referral sent',
      successDescription: 'The case has been marked as referred.',
    });
    if (result) {
      setSending(null);
      router.refresh();
    }
  }

  return (
    <Panel
      title="Referrals"
      icon={<FileSignature aria-hidden />}
      hint="Referral drafts and the human-approved text that is sent — kept as separate records."
      action={
        mayPrepare ? (
          <Button
            size="sm"
            className="no-print"
            onClick={() => {
              setPrepareError(null);
              setAiWarning(null);
              setPrepareOpen(true);
            }}
          >
            <Send aria-hidden />
            Prepare referral
          </Button>
        ) : null
      }
    >
      <div className="space-y-3">
        {aiWarning ? <AiUnavailableNotice detail={aiWarning} /> : null}

        {!mayPrepare ? (
          <p className="rounded-xl border border-border bg-muted/40 p-3 text-[11px] leading-relaxed text-muted-foreground">
            Your role does not prepare referrals. Referrals prepared for this case are listed below
            with the approved text that was sent.
          </p>
        ) : null}

        {referrals.length === 0 ? (
          <EmptyState
            icon={<FileSignature aria-hidden />}
            title="No referrals prepared"
            description={
              mayPrepare
                ? 'Use “Prepare referral” to start one. An AI-assisted draft, if you ask for one, is stored separately from the text a professional approves.'
                : 'Nothing has been prepared for this case yet.'
            }
            className="border-0 bg-transparent px-0 py-4"
          />
        ) : (
          (referrals as ReferralRow[]).map((referral) => {
            const destination = referral.toFacility?.name ?? referral.toFacilityName ?? 'To be confirmed';
            const canEdit = mayPrepare && !['SENT', 'ACKNOWLEDGED', 'CANCELLED'].includes(referral.status);
            const canApprove =
              mayApprove &&
              Boolean(referral.finalText && referral.finalText.trim().length > 0) &&
              !['APPROVED', 'SENT', 'ACKNOWLEDGED', 'CANCELLED'].includes(referral.status);
            const canSend = mayApprove && referral.status === 'APPROVED';

            return (
              <article
                key={referral.id}
                className="rounded-xl border border-card-border bg-card p-3.5 shadow-xs"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-xs font-semibold">{referral.referralCode}</span>
                      <ReferralStatusBadge status={referral.status} />
                      <Badge
                        tone={
                          referral.urgency === 'EMERGENCY'
                            ? 'urgent'
                            : referral.urgency === 'URGENT'
                              ? 'warning'
                              : 'neutral'
                        }
                      >
                        {referral.urgency.toLowerCase()}
                      </Badge>
                      {referral.aiAssisted ? <Badge tone="referral">AI-assisted draft</Badge> : null}
                      {referral.humanReviewed ? (
                        <Badge tone="routine">Human-reviewed text</Badge>
                      ) : (
                        <Badge tone="warning">No human-approved text yet</Badge>
                      )}
                    </div>
                    <p className="mt-1 text-sm">
                      <span className="text-muted-foreground">To:</span>{' '}
                      <span className="font-medium">{destination}</span>
                      {referral.toFacility?.type
                        ? ` · ${
                            FACILITY_TYPE_LABELS[referral.toFacility.type as FacilityType] ??
                            referral.toFacility.type
                          }`
                        : ''}
                      {referral.toFacility?.district ? ` · ${referral.toFacility.district}` : ''}
                    </p>
                    <p className="mt-0.5 text-[11px] text-muted-foreground">
                      Prepared by {referral.createdBy.fullName} on {formatDateTime(referral.createdAt)}
                      {referral.approvedBy && referral.approvedAt
                        ? ` · approved by ${referral.approvedBy.fullName} on ${formatDateTime(referral.approvedAt)}`
                        : ''}
                      {referral.sentAt ? ` · sent ${formatDateTime(referral.sentAt)}` : ''}
                    </p>
                  </div>

                  <div className="no-print flex flex-wrap items-center gap-1.5">
                    {canEdit ? (
                      <Button variant="outline" size="sm" onClick={() => openEdit(referral)}>
                        <Pencil aria-hidden />
                        {referral.finalText ? 'Edit referral text' : 'Write referral text'}
                      </Button>
                    ) : null}
                    {canApprove ? (
                      <Button size="sm" variant="secondary" onClick={() => setApproving(referral)}>
                        <CheckCircle2 aria-hidden />
                        Approve
                      </Button>
                    ) : null}
                    {canSend ? (
                      <Button size="sm" onClick={() => setSending(referral)}>
                        <Send aria-hidden />
                        Send
                      </Button>
                    ) : null}
                  </div>
                </div>

                <p className="mt-2 text-sm">
                  <span className="text-muted-foreground">Reason for referral:</span>{' '}
                  {referral.reason}
                </p>

                {/* ------------------------------- the two texts, kept apart -- */}
                <div className="mt-3 grid gap-3 lg:grid-cols-2">
                  <div className="rounded-xl border border-violet-200/80 bg-gradient-to-b from-violet-50/70 to-card p-3.5 dark:border-violet-500/25 dark:from-violet-500/[0.09]">
                    <AiAssistBanner label={AI_REVIEW_BANNER} />
                    <p className="mt-2 text-[11px] font-semibold uppercase tracking-wide text-violet-800 dark:text-violet-200">
                      AI-generated draft — not approved, not sent
                    </p>
                    {referral.draftText ? (
                      <>
                        <pre className="mt-2 max-h-72 overflow-auto scroll-slim whitespace-pre-wrap rounded-lg border border-violet-200/70 bg-card p-3 font-mono text-[11px] leading-relaxed dark:border-violet-500/25">
                          {referral.draftText}
                        </pre>
                        <p className="mt-1.5 text-[11px] leading-relaxed text-muted-foreground">
                          Stored exactly as the model produced it. It is never edited — the reviewer’s
                          changes go into the approved text beside it.
                        </p>
                      </>
                    ) : (
                      <p className="mt-2 text-[11px] leading-relaxed text-muted-foreground">
                        No AI draft was generated for this referral
                        {referral.aiAssisted ? '' : ' (AI processing was unavailable or not requested)'}.
                        Nothing has been invented to fill the gap.
                      </p>
                    )}
                  </div>

                  <div className="rounded-xl border border-[var(--success)]/30 bg-[var(--success-subtle)]/70 p-3.5">
                    <p className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-[var(--success)]">
                      <CheckCircle2 className="size-3.5" aria-hidden />
                      Human-approved text — this is what is sent
                    </p>
                    {referral.finalText ? (
                      <>
                        <pre className="mt-2 max-h-72 overflow-auto scroll-slim whitespace-pre-wrap rounded-lg border border-[var(--success)]/25 bg-card p-3 font-mono text-[11px] leading-relaxed">
                          {referral.finalText}
                        </pre>
                        {referral.approvedBy && referral.approvedAt ? (
                          <p className="mt-1.5 text-[11px] text-muted-foreground">
                            Approved by {referral.approvedBy.fullName} on{' '}
                            {formatDateTime(referral.approvedAt)}.
                          </p>
                        ) : (
                          <p className="mt-1.5 text-[11px] text-muted-foreground">
                            Written by a professional. Approval is the next step.
                          </p>
                        )}
                      </>
                    ) : (
                      <p className="mt-2 text-[11px] leading-relaxed text-muted-foreground">
                        No human-approved text exists yet. A draft cannot be approved or sent until a
                        professional writes and confirms the text that will go out.
                      </p>
                    )}
                  </div>
                </div>
              </article>
            );
          })
        )}
      </div>

      {/* ------------------------------------------------- prepare dialog -- */}
      <Dialog open={prepareOpen} onOpenChange={setPrepareOpen}>
        <DialogContent size="lg">
          <DialogHeader>
            <DialogTitle>Prepare a referral</DialogTitle>
            <DialogDescription>
              A referral is a professional’s decision. The AI assistant can draft the supporting text
              if you ask it to, but nothing is sent without human-approved text.
            </DialogDescription>
          </DialogHeader>
          <DialogBody className="space-y-3">
            {prepareError ? <Alert tone="danger" title={prepareError} /> : null}

            <Field
              label="Receiving facility"
              htmlFor="referral-facility"
              hint="Leave as “to be confirmed” when referring outside this network."
            >
              <Select
                id="referral-facility"
                value={toFacilityId}
                onChange={(event) => setToFacilityId(event.target.value)}
              >
                <option value="">Receiving facility (to be confirmed)</option>
                {destinations.map((facility) => (
                  <option key={facility.id} value={facility.id}>
                    {facility.name}
                    {facility.district ? ` — ${facility.district}` : ''}
                  </option>
                ))}
              </Select>
            </Field>

            <Field
              label="Reason for referral"
              htmlFor="referral-reason"
              required
              hint="Recorded on the referral and in the audit history. Minimum 5 characters."
            >
              <Textarea
                id="referral-reason"
                value={reason}
                onChange={(event) => setReason(event.target.value)}
                rows={3}
                maxLength={600}
              />
            </Field>

            <Field label="Urgency" htmlFor="referral-urgency">
              <Select
                id="referral-urgency"
                value={urgency}
                onChange={(event) => setUrgency(event.target.value)}
                className="w-48"
              >
                {URGENCY_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </Select>
            </Field>

            <label className="flex items-start gap-2 rounded-xl border border-border bg-muted/30 p-3 text-sm">
              <Checkbox
                checked={generateDraft}
                onChange={(event) => setGenerateDraft(event.target.checked)}
                className="mt-0.5"
              />
              <span>
                <span className="font-medium">Generate an AI-assisted draft</span>
                <span className="mt-0.5 block text-xs text-muted-foreground">
                  The draft is stored beside your text and clearly labelled. If AI processing is
                  unavailable the referral is still created, with no draft, and you will be told.
                </span>
              </span>
            </label>

            <Alert tone="ai" title="What the AI may write">
              A draft describing the recorded reason, symptoms, timeline and information gaps. It
              contains no diagnosis and no treatment recommendation, and it is never sent as-is.
            </Alert>
          </DialogBody>
          <DialogFooter>
            <Button variant="outline" onClick={() => setPrepareOpen(false)}>
              Cancel
            </Button>
            <Button onClick={prepareReferral} loading={isPending('prepare-referral')}>
              <Sparkles aria-hidden />
              Prepare referral
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ---------------------------------------------------- edit dialog -- */}
      <Dialog open={editing !== null} onOpenChange={(open) => (open ? null : setEditing(null))}>
        <DialogContent size="lg">
          <DialogHeader>
            <DialogTitle>Referral text</DialogTitle>
            <DialogDescription>
              This text is stored as the human-reviewed version, with your name. The AI draft, where
              one exists, is kept untouched beside it.
            </DialogDescription>
          </DialogHeader>
          <DialogBody className="space-y-3">
            {editError ? <Alert tone="danger" title={editError} /> : null}

            {editing?.draftText ? (
              <details className="rounded-xl border border-violet-200/80 bg-gradient-to-b from-violet-50/70 to-card p-3 dark:border-violet-500/25 dark:from-violet-500/[0.09]">
                <summary className="cursor-pointer text-xs font-medium text-violet-800 dark:text-violet-200">
                  Show the AI-assisted draft (reference only — read-only)
                </summary>
                <pre className="mt-2 max-h-56 overflow-auto scroll-slim whitespace-pre-wrap rounded-lg border border-violet-200/70 bg-card p-2.5 font-mono text-[11px] leading-relaxed dark:border-violet-500/25">
                  {editing.draftText}
                </pre>
              </details>
            ) : null}

            <Field
              label="Referral text that will be sent"
              htmlFor="referral-final-text"
              required
              hint="Check it against the record. It must not contain a diagnosis or a treatment recommendation."
            >
              <Textarea
                id="referral-final-text"
                value={finalText}
                onChange={(event) => setFinalText(event.target.value)}
                rows={12}
                maxLength={20000}
              />
            </Field>

            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Urgency" htmlFor="referral-edit-urgency">
                <Select
                  id="referral-edit-urgency"
                  value={editUrgency}
                  onChange={(event) => setEditUrgency(event.target.value)}
                >
                  {URGENCY_OPTIONS.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Revise the reason (optional)" htmlFor="referral-edit-reason">
                <Textarea
                  id="referral-edit-reason"
                  value={editReason}
                  onChange={(event) => setEditReason(event.target.value)}
                  rows={2}
                  maxLength={600}
                />
              </Field>
            </div>
          </DialogBody>
          <DialogFooter>
            <Button variant="outline" onClick={() => setEditing(null)}>
              Cancel
            </Button>
            <Button onClick={saveEdit} loading={isPending(`edit-referral-${editing?.id ?? ''}`)}>
              Save text
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ------------------------------------------------- approve / send -- */}
      <ConfirmDialog
        open={approving !== null}
        onOpenChange={(open) => (open ? null : setApproving(null))}
        title="Approve this referral"
        description="Approving records that you, a qualified professional, take responsibility for the text that will be sent. The AI draft remains stored separately."
        confirmLabel="Approve referral"
        loading={isPending(`approve-referral-${approving?.id ?? ''}`)}
        onConfirm={approveReferral}
      />
      <ConfirmDialog
        open={sending !== null}
        onOpenChange={(open) => (open ? null : setSending(null))}
        title="Send this referral"
        description="The approved text is dispatched to the receiving facility and the case is marked as referred. This is recorded in the audit history."
        confirmLabel="Send referral"
        loading={isPending(`send-referral-${sending?.id ?? ''}`)}
        onConfirm={sendReferral}
      />
    </Panel>
  );
}
