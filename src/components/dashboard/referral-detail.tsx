'use client';

import * as React from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { CheckCircle2, FileText, Send, Sparkles } from 'lucide-react';
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Field, Select, Textarea } from '@/components/ui/input';
import { Alert, AiAssistBanner } from '@/components/ui/feedback';
import { useToast } from '@/components/ui/toast';
import { formatDateTime } from '@/lib/utils';
import { apiRequest } from './api-client';
import { ReferralStatusBadge } from './shared';

/**
 * REFERRAL DETAIL
 * ---------------
 * The one screen where the two texts are shown side by side:
 *   - `draftText`  — what the AI assistant proposed (labelled, never hidden)
 *   - `finalText`  — what a professional took responsibility for
 *
 * The draft is never overwritten by an edit, and approval is refused by the
 * server until human-approved text exists. This component mirrors that contract
 * instead of working around it.
 */

export interface ReferralDetailData {
  id: string;
  referralCode: string;
  status: string;
  urgency: string;
  reason: string;
  draftText: string | null;
  finalText: string | null;
  aiAssisted: boolean;
  humanReviewed: boolean;
  createdAt: string;
  approvedAt: string | null;
  sentAt: string | null;
  createdByName: string | null;
  approvedByName: string | null;
  fromFacilityName: string;
  toFacilityName: string | null;
  caseId: string;
  caseCode: string;
  patientName: string;
  triageCategory: string;
}

const URGENCY_TONE: Record<string, 'routine' | 'warning' | 'urgent'> = {
  ROUTINE: 'routine',
  URGENT: 'warning',
  EMERGENCY: 'urgent',
};

export function ReferralDetailDialog({
  referral,
  canEdit,
  canApprove,
}: {
  referral: ReferralDetailData;
  canEdit: boolean;
  canApprove: boolean;
}) {
  const router = useRouter();
  const { success, error, info } = useToast();
  const [open, setOpen] = React.useState(false);
  const [pending, setPending] = React.useState<'save' | 'approve' | 'send' | null>(null);
  const [text, setText] = React.useState(referral.finalText ?? referral.draftText ?? '');
  const [urgency, setUrgency] = React.useState(referral.urgency);
  const [formError, setFormError] = React.useState<string | null>(null);

  const isSent = referral.status === 'SENT' || referral.status === 'ACKNOWLEDGED';
  const isApproved = referral.status === 'APPROVED';

  async function saveText(): Promise<boolean> {
    const trimmed = text.trim();
    if (!trimmed) {
      setFormError('Add the text that will be sent before saving.');
      return false;
    }
    const payload: Record<string, unknown> = {};
    if (trimmed !== (referral.finalText ?? '')) payload.finalText = trimmed;
    if (urgency !== referral.urgency) payload.urgency = urgency;
    if (Object.keys(payload).length === 0) return true;

    const result = await apiRequest(`/api/referrals/${referral.id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
    if (!result.ok) {
      setFormError(result.message);
      error('Could not save the referral text', result.message);
      return false;
    }
    return true;
  }

  async function handleSave() {
    setPending('save');
    setFormError(null);
    const ok = await saveText();
    setPending(null);
    if (ok) {
      success('Referral saved', 'Your text is recorded as the human-reviewed version. The AI draft is kept beside it.');
      router.refresh();
    }
  }

  async function handleApprove() {
    setPending('approve');
    setFormError(null);
    // Approval requires human-approved text, so the text is saved first.
    const saved = await saveText();
    if (!saved) {
      setPending(null);
      return;
    }
    const result = await apiRequest<{ referral: { status: string }; alreadyApproved?: boolean }>(
      `/api/referrals/${referral.id}/approve`,
      { method: 'POST' },
    );
    setPending(null);
    if (!result.ok) {
      setFormError(result.message);
      error('Could not approve the referral', result.message);
      return;
    }
    success('Referral approved', 'Approval records that a qualified professional takes responsibility for the text.');
    router.refresh();
  }

  async function handleSend() {
    setPending('send');
    setFormError(null);
    const result = await apiRequest<{ notifiedReceivers: number; referral: { status: string } }>(
      `/api/referrals/${referral.id}/send`,
      { method: 'POST' },
    );
    setPending(null);
    if (!result.ok) {
      setFormError(result.message);
      error('Could not send the referral', result.message);
      return;
    }
    info(
      'Referral sent',
      result.data.notifiedReceivers > 0
        ? `${result.data.notifiedReceivers} receiving clinician${result.data.notifiedReceivers === 1 ? '' : 's'} notified.`
        : 'The case now shows as referred.',
    );
    router.refresh();
  }

  return (
    <>
      <Button variant="outline" size="sm" onClick={() => setOpen(true)}>
        <FileText className="size-3.5" />
        Open
      </Button>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent size="lg">
          <DialogHeader>
            <DialogTitle className="flex flex-wrap items-center gap-2">
              <span className="font-mono text-sm">{referral.referralCode}</span>
              <ReferralStatusBadge status={referral.status} />
              <Badge tone={URGENCY_TONE[referral.urgency] ?? 'neutral'} dot>
                {referral.urgency.toLowerCase()}
              </Badge>
            </DialogTitle>
            <DialogDescription>
              {referral.fromFacilityName} → {referral.toFacilityName ?? 'destination not set'} ·{' '}
              <Link href={`/cases/${referral.caseId}`} className="text-primary hover:underline">
                {referral.caseCode}
              </Link>{' '}
              · {referral.patientName} · raised {formatDateTime(referral.createdAt)}
              {referral.createdByName ? ` by ${referral.createdByName}` : ''}
            </DialogDescription>
          </DialogHeader>

          <DialogBody className="space-y-5">
            <div className="rounded-lg border border-card-border bg-muted/40 p-3.5">
              <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">
                Reason for referral
              </p>
              <p className="mt-1.5 text-sm leading-relaxed">{referral.reason}</p>
            </div>

            {referral.draftText ? (
              <section className="rounded-xl border border-violet-200/80 bg-gradient-to-b from-violet-50/70 to-card p-4 dark:border-violet-500/25 dark:from-violet-500/[0.07]">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.08em] text-violet-800 dark:text-violet-200">
                    <Sparkles className="size-3.5 shrink-0" aria-hidden />
                    AI-assisted draft — not approved
                  </p>
                  <AiAssistBanner label="AI-generated — requires human review" />
                </div>
                <p className="mt-3 whitespace-pre-wrap text-xs leading-relaxed text-violet-950 dark:text-violet-100">
                  {referral.draftText}
                </p>
                <p className="mt-3 text-[11px] leading-relaxed text-violet-900/80 dark:text-violet-200/80">
                  Stored exactly as produced and never edited. If the assistant is unavailable, this panel
                  is simply absent and the referral is written by hand.
                </p>
              </section>
            ) : (
              <Alert tone="info" title="No AI-assisted draft for this referral">
                This referral was written by a person. Nothing needs to be regenerated for it to be
                approved and sent.
              </Alert>
            )}

            <section className="rounded-xl border border-card-border bg-card p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">
                  Human-approved text — what will be sent
                </p>
                {referral.humanReviewed && referral.finalText ? (
                  <Badge tone="routine">
                    <CheckCircle2 className="size-3" aria-hidden />
                    Adopted by a professional
                  </Badge>
                ) : (
                  <Badge tone="warning">Awaiting human review</Badge>
                )}
              </div>
              {referral.finalText ? (
                <p className="mt-3 whitespace-pre-wrap text-xs leading-relaxed">{referral.finalText}</p>
              ) : (
                <p className="mt-3 text-xs leading-relaxed text-muted-foreground">
                  Nothing has been approved yet. Until a professional adopts the text, the referral
                  cannot be approved or sent.
                </p>
              )}
              {referral.approvedByName ? (
                <p className="mt-3 text-[11px] text-muted-foreground">
                  Approved by {referral.approvedByName}
                  {referral.approvedAt ? ` on ${formatDateTime(referral.approvedAt)}` : ''}
                </p>
              ) : null}
            </section>

            {canApprove && !isSent ? (
              <section className="space-y-3 rounded-xl border border-card-border bg-muted/30 p-4">
                <div className="flex items-center gap-2">
                  <Sparkles className="size-3.5 text-violet-600 dark:text-violet-400" aria-hidden />
                  <p className="text-[0.8125rem] font-semibold">Review, approve and send</p>
                </div>

                <Field
                  label="Referral text to send"
                  htmlFor="referral-final-text"
                  hint={
                    canEdit
                      ? 'Edit the draft into your own words, or write it from scratch. Your version is stored separately from the AI draft.'
                      : 'Review the text that will be sent.'
                  }
                >
                  <Textarea
                    id="referral-final-text"
                    value={text}
                    onChange={(event) => setText(event.target.value)}
                    rows={8}
                    className="min-h-40 font-mono text-xs"
                    placeholder="Write the referral text that will be sent to the receiving facility."
                  />
                </Field>

                <Field label="Urgency" htmlFor="referral-urgency">
                  <Select
                    id="referral-urgency"
                    value={urgency}
                    onChange={(event) => setUrgency(event.target.value)}
                  >
                    <option value="ROUTINE">Routine</option>
                    <option value="URGENT">Urgent</option>
                    <option value="EMERGENCY">Emergency</option>
                  </Select>
                </Field>

                <p className="text-[11px] leading-relaxed text-muted-foreground">
                  Approving records that a qualified professional takes responsibility for this text.
                  Sending dispatches it and moves the case to referred.
                </p>
              </section>
            ) : null}

            {formError ? (
              <Alert tone="danger" title="The referral was not saved">
                {formError}
              </Alert>
            ) : null}
          </DialogBody>

          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)} disabled={pending !== null}>
              Close
            </Button>
            {canApprove && !isSent ? (
              <>
                <Button variant="secondary" onClick={handleSave} loading={pending === 'save'} disabled={pending !== null}>
                  Save text
                </Button>
                {!isApproved ? (
                  <Button onClick={handleApprove} loading={pending === 'approve'} disabled={pending !== null}>
                    <CheckCircle2 className="size-4" />
                    Approve
                  </Button>
                ) : (
                  <Button onClick={handleSend} loading={pending === 'send'} disabled={pending !== null}>
                    <Send className="size-4" />
                    Send referral
                  </Button>
                )}
              </>
            ) : null}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
