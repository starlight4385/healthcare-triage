'use client';

import * as React from 'react';
import { useRouter } from 'next/navigation';
import { CheckCircle2 } from 'lucide-react';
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
import { Checkbox, Field, Select, Textarea } from '@/components/ui/input';
import { Alert } from '@/components/ui/feedback';
import { useToast } from '@/components/ui/toast';
import { formatDate } from '@/lib/utils';
import { apiRequest } from './api-client';

/**
 * RECORD A FOLLOW-UP OUTCOME
 * --------------------------
 * A follow-up is a task for a named person, so closing it is a deliberate act
 * with an outcome recorded: completed, missed or cancelled.
 *
 * Closing the parent case is offered separately and is never implied. The API
 * only closes the case when the caller asks AND holds the permission, and it
 * says plainly which of the two happened.
 */

interface CompletionResult {
  followUp: { id: string; status: string };
  caseClosed: boolean;
  closure: { requested: boolean; closed: boolean; reason: string | null };
  note: string;
}

export function CompleteFollowUpDialog({
  followUpId,
  caseCode,
  reason,
  dueDate,
  caseStatus,
  canCloseCase,
  triggerLabel = 'Mark complete',
  triggerVariant = 'outline',
}: {
  followUpId: string;
  caseCode: string;
  reason: string;
  dueDate: string;
  caseStatus?: string;
  canCloseCase: boolean;
  triggerLabel?: string;
  triggerVariant?: 'outline' | 'default' | 'secondary';
}) {
  const router = useRouter();
  const { success, error, info } = useToast();
  const [open, setOpen] = React.useState(false);
  const [pending, setPending] = React.useState(false);
  const [status, setStatus] = React.useState('COMPLETED');
  const [note, setNote] = React.useState('');
  const [closeCases, setCloseCases] = React.useState(false);
  const [formError, setFormError] = React.useState<string | null>(null);

  const closable = canCloseCase && caseStatus === 'FOLLOW_UP';

  async function submit() {
    setPending(true);
    setFormError(null);
    const result = await apiRequest<CompletionResult>(`/api/followups/${followUpId}`, {
      method: 'PATCH',
      body: JSON.stringify({
        status,
        completionNote: note.trim() || undefined,
        closeCases: closeCases && closable ? true : undefined,
      }),
    });
    setPending(false);

    if (!result.ok) {
      setFormError(result.message);
      error('Could not record the follow-up', result.message);
      return;
    }

    setOpen(false);
    setNote('');
    setCloseCases(false);
    if (result.data.caseClosed) {
      success('Follow-up recorded and case closed', result.data.note);
    } else if (result.data.closure.reason) {
      info('Follow-up recorded', result.data.closure.reason);
    } else {
      success('Follow-up recorded', result.data.note);
    }
    router.refresh();
  }

  return (
    <>
      <Button variant={triggerVariant} size="sm" onClick={() => setOpen(true)}>
        <CheckCircle2 className="size-3.5" />
        {triggerLabel}
      </Button>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Record a follow-up outcome</DialogTitle>
            <DialogDescription>
              {caseCode} · {reason} · due {formatDate(dueDate)}
            </DialogDescription>
          </DialogHeader>

          <DialogBody className="space-y-4">
            <Field label="Outcome" htmlFor="followup-status" required>
              <Select
                id="followup-status"
                value={status}
                onChange={(event) => setStatus(event.target.value)}
              >
                <option value="COMPLETED">Completed — the follow-up happened</option>
                <option value="MISSED">Missed — the patient could not be reached</option>
                <option value="CANCELLED">Cancelled — no longer needed</option>
              </Select>
            </Field>

            <Field
              label="Note"
              htmlFor="followup-note"
              hint="Stored on the case history and visible to the next reviewer."
            >
              <Textarea
                id="followup-note"
                value={note}
                onChange={(event) => setNote(event.target.value)}
                placeholder="What happened, and what the next reviewer should know."
                maxLength={1000}
              />
            </Field>

            {status === 'COMPLETED' ? (
              <label className="flex items-start gap-3 rounded-lg border border-card-border bg-muted/40 p-3.5">
                <Checkbox
                  className="mt-0.5"
                  checked={closeCases}
                  disabled={!closable}
                  onChange={(event) => setCloseCases(event.target.checked)}
                  aria-describedby="close-case-hint"
                />
                <span className="min-w-0">
                  <span className="block text-[0.8125rem] font-medium">Also close the case</span>
                  <span id="close-case-hint" className="mt-1 block text-xs leading-relaxed text-muted-foreground">
                    {closable
                      ? 'Optional. Closing ends the episode; a completed follow-up on its own does not.'
                      : canCloseCase
                        ? 'Only a case in follow-up can be closed from here.'
                        : 'Your role cannot close a case, so it stays open for a colleague.'}
                  </span>
                </span>
              </label>
            ) : null}

            {formError ? (
              <Alert tone="danger" title="The outcome was not recorded">
                {formError}
              </Alert>
            ) : null}
          </DialogBody>

          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)} disabled={pending}>
              Cancel
            </Button>
            <Button onClick={submit} loading={pending}>
              Record outcome
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
