'use client';

import * as React from 'react';
import { useRouter } from 'next/navigation';
import { ClipboardCheck, HelpCircle, Plus, Send } from 'lucide-react';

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
import { Checkbox, Field, Input, Label, Select, Textarea } from '@/components/ui/input';
import { useCaseAction, fieldErrorLine, type CaseViewer } from '@/components/case/use-case-action';
import { formatDateTime } from '@/lib/utils';
import type { CaseDetail } from '@/server/queries';

/**
 * MISSING INFORMATION
 * -------------------
 * Two directions, two routes, both append-only:
 *
 *   Request  POST /api/cases/[id]/request-info
 *            records each requested item and parks the case (AWAITING_INFORMATION)
 *            through the state machine, so asking for information is auditable.
 *
 *   Record   POST /api/cases/[id]/missing-info
 *            stores the value that was supplied against the item and appends it
 *            to the case note as attributed information. Nothing is overwritten.
 */

const IMPORTANCE_TONE: Record<string, 'critical' | 'warning' | 'neutral'> = {
  CRITICAL: 'critical',
  IMPORTANT: 'warning',
  OPTIONAL: 'neutral',
};

const STATUS_TONE: Record<string, 'neutral' | 'warning' | 'routine' | 'closed'> = {
  OPEN: 'neutral',
  REQUESTED: 'warning',
  PROVIDED: 'routine',
  DISMISSED: 'closed',
};

export function RequestInfoDialog({
  open,
  onOpenChange,
  caseRecord,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  caseRecord: CaseDetail;
}) {
  const router = useRouter();
  const { run, isPending } = useCaseAction();

  const requestable = caseRecord.missingInfo.filter((item) => item.status !== 'PROVIDED');
  // The caller mounts this dialog only while it is open, so the state below is
  // created fresh on every open — outstanding items start selected, with no
  // effect needed to reset the form.
  const [selected, setSelected] = React.useState<string[]>(() =>
    requestable.filter((item) => item.status === 'OPEN').map((item) => item.id),
  );
  const [customLabel, setCustomLabel] = React.useState('');
  const [customImportance, setCustomImportance] = React.useState('IMPORTANT');
  const [targetRole, setTargetRole] = React.useState<'PATIENT' | 'HEALTH_WORKER'>('PATIENT');
  const [note, setNote] = React.useState('');
  const [error, setError] = React.useState<string | null>(null);

  async function submit() {
    setError(null);
    const items = [
      ...requestable
        .filter((item) => selected.includes(item.id))
        .map((item) => ({
          id: item.id,
          label: item.label,
          detail: item.detail ?? undefined,
          importance: item.importance,
        })),
      ...(customLabel.trim()
        ? [
            {
              label: customLabel.trim(),
              importance: customImportance,
            },
          ]
        : []),
    ];

    if (items.length === 0) {
      setError('Select at least one item to request, or describe what you need.');
      return;
    }

    const result = await run({
      key: 'request-info',
      url: `/api/cases/${caseRecord.id}/request-info`,
      body: { items, targetRole, note: note.trim() || undefined },
      successMessage: 'Information requested',
      successDescription:
        'The case is parked as “Awaiting information” and returns to the reviewer who asked once the information is provided.',
      onError: (apiError) => {
        const detail = fieldErrorLine(apiError.fieldErrors);
        setError(detail ? `${apiError.message} ${detail}` : apiError.message);
      },
    });

    if (result) {
      onOpenChange(false);
      router.refresh();
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="lg">
        <DialogHeader>
          <DialogTitle>Request information</DialogTitle>
          <DialogDescription>
            Ask the patient or a health worker for what is missing. The case leaves the review queue
            until the information arrives, then returns to the reviewer who asked for it.
          </DialogDescription>
        </DialogHeader>
        <DialogBody className="space-y-3">
          {error ? <Alert tone="danger" title={error} /> : null}

          <div>
            <Label className="mb-1 block">Items to request</Label>
            {requestable.length === 0 ? (
              <p className="rounded-xl border border-dashed border-border p-3.5 text-xs text-muted-foreground">
                There are no outstanding items on this case. Describe what you need below.
              </p>
            ) : (
              <ul className="max-h-56 space-y-1.5 overflow-y-auto scroll-slim rounded-xl border border-border p-2.5">
                {requestable.map((item) => (
                  <li key={item.id} className="flex items-start gap-2 rounded-lg p-1 transition-colors hover:bg-muted/40">
                    <Checkbox
                      id={`request-${item.id}`}
                      className="mt-0.5"
                      checked={selected.includes(item.id)}
                      onChange={(event) =>
                        setSelected((prev) =>
                          event.target.checked
                            ? [...prev, item.id]
                            : prev.filter((value) => value !== item.id),
                        )
                      }
                    />
                    <label htmlFor={`request-${item.id}`} className="cursor-pointer text-sm">
                      <span className="font-medium">{item.label}</span>{' '}
                      <Badge tone={IMPORTANCE_TONE[item.importance] ?? 'neutral'}>
                        {item.importance.toLowerCase()}
                      </Badge>
                      {item.detail ? (
                        <span className="block text-xs text-muted-foreground">{item.detail}</span>
                      ) : null}
                      {item.status !== 'OPEN' ? (
                        <span className="block text-[11px] text-[var(--warning)]">
                          Already {item.status.toLowerCase()} — asking again keeps its history.
                        </span>
                      ) : null}
                    </label>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="rounded-xl border border-border bg-muted/30 p-3">
            <Label className="mb-1 block">Add a custom item (optional)</Label>
            <div className="flex flex-wrap gap-2">
              <Input
                value={customLabel}
                onChange={(event) => setCustomLabel(event.target.value)}
                placeholder="e.g. Recent blood sugar reading"
                className="min-w-48 flex-1"
                maxLength={200}
              />
              <Select
                value={customImportance}
                onChange={(event) => setCustomImportance(event.target.value)}
                className="w-40"
                aria-label="Importance"
              >
                <option value="CRITICAL">Critical</option>
                <option value="IMPORTANT">Important</option>
                <option value="OPTIONAL">Optional</option>
              </Select>
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Ask" htmlFor="target-role">
              <Select
                id="target-role"
                value={targetRole}
                onChange={(event) => setTargetRole(event.target.value as 'PATIENT' | 'HEALTH_WORKER')}
              >
                <option value="PATIENT">The patient</option>
                <option value="HEALTH_WORKER">A health worker at the facility</option>
              </Select>
            </Field>
          </div>

          <Field
            label="Note to accompany the request (optional)"
            htmlFor="request-note"
            hint="Recorded in the audit history and sent with the request."
          >
            <Textarea
              id="request-note"
              value={note}
              onChange={(event) => setNote(event.target.value)}
              rows={3}
              maxLength={600}
            />
          </Field>
        </DialogBody>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button onClick={submit} loading={isPending('request-info')}>
            <Send aria-hidden />
            Request information
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function MissingInfoPanel({
  caseRecord,
  viewer,
}: {
  caseRecord: CaseDetail;
  viewer: CaseViewer;
}) {
  const router = useRouter();
  const { run, isPending } = useCaseAction();
  const [requestOpen, setRequestOpen] = React.useState(false);
  const [provideOpen, setProvideOpen] = React.useState(false);
  const [provideId, setProvideId] = React.useState('');
  const [providedValue, setProvidedValue] = React.useState('');
  const [error, setError] = React.useState<string | null>(null);

  const mayRequest = viewer.capabilities.includes('case:request-info');
  const mayAdd = viewer.capabilities.includes('case:add-information');
  const items = caseRecord.missingInfo;
  const outstanding = items.filter((item) => item.status !== 'PROVIDED');

  async function submitProvided() {
    setError(null);
    if (!provideId) {
      setError('Select the item the information belongs to.');
      return;
    }
    if (providedValue.trim().length === 0) {
      setError('Enter the information that was provided.');
      return;
    }

    const result = await run({
      key: 'record-info',
      url: `/api/cases/${caseRecord.id}/missing-info`,
      body: {
        items: [{ id: provideId, providedValue: providedValue.trim(), appendToCase: true }],
      },
      successMessage: 'Information recorded',
      successDescription:
        'The value is stored against the item and appended to the case note as attributed information.',
      onError: (apiError) => setError(apiError.message),
    });

    if (result) {
      setProvideOpen(false);
      setProvideId('');
      setProvidedValue('');
      router.refresh();
    }
  }

  return (
    <Panel
      title="Missing information"
      icon={<HelpCircle aria-hidden />}
      hint="What is still needed, who was asked, and what came back."
      action={
        <div className="no-print flex items-center gap-1.5">
          {mayAdd ? (
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                setProvideId(outstanding[0]?.id ?? '');
                setProvidedValue('');
                setError(null);
                setProvideOpen(true);
              }}
              disabled={items.length === 0}
            >
              <ClipboardCheck aria-hidden />
              Record provided information
            </Button>
          ) : null}
          {mayRequest ? (
            <Button size="sm" onClick={() => setRequestOpen(true)}>
              <Plus aria-hidden />
              Request information
            </Button>
          ) : null}
        </div>
      }
    >
      {items.length === 0 ? (
        <EmptyState
          icon={<HelpCircle aria-hidden />}
          title="Nothing is outstanding"
          description="No missing-information items have been identified for this case yet. AI-assisted processing can propose gaps during processing; a reviewer can also request information directly."
          className="border-0 bg-transparent px-0 py-4"
        />
      ) : (
        <ul className="space-y-2.5">
          {items.map((item) => (
            <li
              key={item.id}
              className="rounded-xl border border-card-border bg-card p-3.5 shadow-xs"
            >
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-sm font-semibold">{item.label}</span>
                <Badge tone={IMPORTANCE_TONE[item.importance] ?? 'neutral'}>
                  {item.importance.toLowerCase()}
                </Badge>
                <Badge tone={STATUS_TONE[item.status] ?? 'neutral'}>
                  {item.status.toLowerCase()}
                </Badge>
                {item.source === 'AI_ASSISTED' ? (
                  <Badge tone="referral" title="Suggested by AI-assisted processing">
                    AI-assisted — verify
                  </Badge>
                ) : (
                  <Badge tone="neutral">Requested by a person</Badge>
                )}
              </div>
              {item.detail ? (
                <p className="mt-1 text-xs leading-relaxed text-muted-foreground">{item.detail}</p>
              ) : null}
              {item.requestedFrom ? (
                <p className="mt-1 text-[11px] text-muted-foreground">
                  Requested from {item.requestedFrom.toLowerCase().replace(/_/g, ' ')}
                  {item.requestedAt ? ` on ${formatDateTime(item.requestedAt)}` : ''}
                </p>
              ) : null}
              {item.providedValue ? (
                <p className="mt-2 rounded-xl border border-[var(--success)]/30 bg-[var(--success-subtle)] p-2.5 text-xs leading-relaxed">
                  <span className="font-semibold">Provided:</span> {item.providedValue}
                  {item.providedAt ? (
                    <span className="mt-0.5 block text-[10px] text-muted-foreground">
                      recorded {formatDateTime(item.providedAt)}
                    </span>
                  ) : null}
                </p>
              ) : null}
            </li>
          ))}
        </ul>
      )}

      {requestOpen ? (
        <RequestInfoDialog open onOpenChange={setRequestOpen} caseRecord={caseRecord} />
      ) : null}

      <Dialog open={provideOpen} onOpenChange={setProvideOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Record provided information</DialogTitle>
            <DialogDescription>
              The value is stored against the item and appended to the case note. The earlier request
              stays in the history.
            </DialogDescription>
          </DialogHeader>
          <DialogBody className="space-y-3">
            {error ? <Alert tone="danger" title={error} /> : null}
            <Field label="Item" htmlFor="provide-item" required>
              <Select
                id="provide-item"
                value={provideId}
                onChange={(event) => setProvideId(event.target.value)}
              >
                <option value="">Select an item</option>
                {items.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.label} ({item.status.toLowerCase()})
                  </option>
                ))}
              </Select>
            </Field>
            <Field
              label="Information provided"
              htmlFor="provide-value"
              required
              hint="Recorded verbatim as attributed information, with your name and the time."
            >
              <Textarea
                id="provide-value"
                value={providedValue}
                onChange={(event) => setProvidedValue(event.target.value)}
                rows={4}
                maxLength={4000}
              />
            </Field>
          </DialogBody>
          <DialogFooter>
            <Button variant="outline" onClick={() => setProvideOpen(false)}>
              Cancel
            </Button>
            <Button onClick={submitProvided} loading={isPending('record-info')}>
              Save information
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Panel>
  );
}
