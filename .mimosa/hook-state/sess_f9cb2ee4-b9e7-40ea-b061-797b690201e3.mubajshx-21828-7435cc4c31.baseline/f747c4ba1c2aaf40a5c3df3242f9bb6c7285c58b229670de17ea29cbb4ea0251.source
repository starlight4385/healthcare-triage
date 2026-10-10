'use client';

import * as React from 'react';
import { useRouter } from 'next/navigation';
import { Pencil, Plus, ShieldCheck } from 'lucide-react';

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
import {
  Table,
  TableBody,
  TableCell,
  TableEmpty,
  TableFrame,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import {
  PendingVerifyBadge,
  SeverityBadge,
  SourceBadge,
  VerifiedBadge,
} from '@/components/ui/domain-badges';
import { useCaseAction, fieldErrorLine, type CaseViewer } from '@/components/case/use-case-action';
import { formatDateTime } from '@/lib/utils';
import type { CaseDetail } from '@/server/queries';

/**
 * STRUCTURED SYMPTOMS — with provenance and a correction flow that never
 * overwrites what it corrects.
 *
 *   add      POST /api/cases/[id]/symptoms   → a new, verified row attributed
 *                                              to the acting role
 *   correct  POST /api/cases/[id]/symptoms   → the original row is deactivated
 *                                              (kept forever) and a NEW row
 *                                              supersedes it, carrying the
 *                                              reviewer's reason into the audit
 *
 * The correction dialog requires a reason because the API requires one, and the
 * UI says plainly that the old value stays in the history.
 */

const SEVERITIES = ['UNKNOWN', 'MILD', 'MODERATE', 'SEVERE'];

type SymptomRow = CaseDetail['symptoms'][number];

export function SymptomPanel({
  caseRecord,
  viewer,
}: {
  caseRecord: CaseDetail;
  viewer: CaseViewer;
}) {
  const router = useRouter();
  const { run, isPending } = useCaseAction();

  const [addOpen, setAddOpen] = React.useState(false);
  const [correcting, setCorrecting] = React.useState<SymptomRow | null>(null);
  const [error, setError] = React.useState<string | null>(null);

  const [name, setName] = React.useState('');
  const [duration, setDuration] = React.useState('');
  const [severity, setSeverity] = React.useState('');
  const [notes, setNotes] = React.useState('');
  const [reason, setReason] = React.useState('');

  const mayAdd = viewer.capabilities.includes('case:add-information');
  const mayCorrect =
    viewer.capabilities.includes('case:correct-ai') ||
    viewer.capabilities.includes('case:add-information');

  function openCorrect(symptom: SymptomRow) {
    setCorrecting(symptom);
    setName(symptom.name);
    setDuration(symptom.duration ?? '');
    setSeverity(symptom.severity ?? '');
    setNotes(symptom.notes ?? '');
    setReason('');
    setError(null);
  }

  function openAdd() {
    setName('');
    setDuration('');
    setSeverity('');
    setNotes('');
    setError(null);
    setAddOpen(true);
  }

  async function submitAdd() {
    setError(null);
    if (name.trim().length < 2) {
      setError('Enter the symptom as it was reported.');
      return;
    }
    const result = await run({
      key: 'add-symptom',
      url: `/api/cases/${caseRecord.id}/symptoms`,
      body: {
        name: name.trim(),
        duration: duration.trim() || null,
        severity: severity || null,
        notes: notes.trim() || null,
      },
      successMessage: 'Information added',
      successDescription: 'Recorded as new information, attributed to you.',
      onError: (apiError) => {
        const detail = fieldErrorLine(apiError.fieldErrors);
        setError(detail ? `${apiError.message} ${detail}` : apiError.message);
      },
    });
    if (result) {
      setAddOpen(false);
      router.refresh();
    }
  }

  async function submitCorrection() {
    if (!correcting) return;
    setError(null);
    if (reason.trim().length < 3) {
      setError('A reason for the correction is required. It is stored in the case history.');
      return;
    }
    const result = await run({
      key: 'correct-symptom',
      url: `/api/cases/${caseRecord.id}/symptoms`,
      body: {
        symptomId: correcting.id,
        name: name.trim() || undefined,
        duration: duration.trim() === '' ? undefined : duration.trim(),
        severity: severity === '' ? undefined : severity,
        notes: notes.trim() === '' ? undefined : notes.trim(),
        reason: reason.trim(),
      },
      successMessage: 'Correction recorded',
      successDescription:
        'The previous entry was superseded, not deleted. Both values stay readable in the history.',
      onError: (apiError) => {
        const detail = fieldErrorLine(apiError.fieldErrors);
        setError(detail ? `${apiError.message} ${detail}` : apiError.message);
      },
    });
    if (result) {
      setCorrecting(null);
      router.refresh();
    }
  }

  return (
    <Panel
      title="Structured symptoms"
      icon={<ShieldCheck aria-hidden />}
      hint="Each entry keeps its provenance: who or what asserted it, and whether a person verified it."
      action={
        mayAdd ? (
          <Button size="sm" variant="outline" className="no-print" onClick={openAdd}>
            <Plus aria-hidden />
            Add information
          </Button>
        ) : null
      }
    >
      <TableFrame>
        <Table>
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              <TableHead>Symptom</TableHead>
              <TableHead>Duration</TableHead>
              <TableHead>Severity</TableHead>
              <TableHead>Onset</TableHead>
              <TableHead>Notes</TableHead>
              <TableHead>Source</TableHead>
              <TableHead>Verification</TableHead>
              <TableHead className="no-print text-right">Action</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {caseRecord.symptoms.length === 0 ? (
              <TableEmpty
                colSpan={8}
                icon={<ShieldCheck aria-hidden />}
                title="No structured symptoms recorded"
              >
                {mayAdd
                  ? 'Use “Add information” to record what was reported. Every entry keeps its provenance.'
                  : 'Nothing has been recorded here yet.'}
              </TableEmpty>
            ) : (
              caseRecord.symptoms.map((symptom) => (
                <TableRow key={symptom.id}>
                  <TableCell>
                    <span className="font-medium">{symptom.name}</span>
                    {symptom.originalText ? (
                      <blockquote className="mt-1 border-l-2 border-border pl-2 text-[11px] italic text-muted-foreground">
                        “{symptom.originalText}”
                      </blockquote>
                    ) : null}
                    {symptom.confidence !== null && symptom.source === 'AI_EXTRACTION' ? (
                      <span className="mt-0.5 block text-[10px] text-muted-foreground">
                        extraction confidence {(symptom.confidence * 100).toFixed(0)}%
                      </span>
                    ) : null}
                  </TableCell>
                  <TableCell className="text-sm">{symptom.duration ?? '—'}</TableCell>
                  <TableCell>
                    {symptom.severity ? <SeverityBadge severity={symptom.severity} /> : '—'}
                  </TableCell>
                  <TableCell className="text-sm">{symptom.onset ?? '—'}</TableCell>
                  <TableCell className="max-w-56 text-sm text-muted-foreground">
                    {symptom.notes ?? '—'}
                  </TableCell>
                  <TableCell>
                    <SourceBadge source={symptom.source} />
                  </TableCell>
                  <TableCell>
                    {symptom.isVerified ? (
                      <>
                        <VerifiedBadge />
                        <span className="mt-0.5 block text-[10px] text-muted-foreground">
                          {symptom.verifiedBy?.fullName ?? 'verified'}
                          {symptom.verifiedAt ? ` · ${formatDateTime(symptom.verifiedAt)}` : ''}
                        </span>
                      </>
                    ) : (
                      <PendingVerifyBadge />
                    )}
                  </TableCell>
                  <TableCell className="no-print text-right">
                    {mayCorrect ? (
                      <Button variant="ghost" size="sm" onClick={() => openCorrect(symptom)}>
                        <Pencil aria-hidden />
                        Correct
                      </Button>
                    ) : null}
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </TableFrame>

      <p className="mt-2.5 text-[11px] leading-relaxed text-muted-foreground">
        Correcting an entry supersedes it: the previous value is deactivated but kept forever and
        remains visible in the audit history. Nothing is silently overwritten.
      </p>

      {/* ------------------------------------------------------- add dialog -- */}
      <Dialog open={addOpen} onOpenChange={setAddOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Add information</DialogTitle>
            <DialogDescription>
              Add a symptom or observation that was reported. It is recorded as new information with
              your name and role, and marked verified by you.
            </DialogDescription>
          </DialogHeader>
          <DialogBody className="space-y-3">
            {error ? <Alert tone="danger" title={error} /> : null}
            <Field label="Symptom" htmlFor="symptom-name" required>
              <Input
                id="symptom-name"
                value={name}
                onChange={(event) => setName(event.target.value)}
                maxLength={160}
                placeholder="As reported, e.g. “cough”"
              />
            </Field>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Duration" htmlFor="symptom-duration" hint="Free text, e.g. “3 days”.">
                <Input
                  id="symptom-duration"
                  value={duration}
                  onChange={(event) => setDuration(event.target.value)}
                  maxLength={80}
                />
              </Field>
              <Field label="Severity" htmlFor="symptom-severity">
                <Select
                  id="symptom-severity"
                  value={severity}
                  onChange={(event) => setSeverity(event.target.value)}
                >
                  <option value="">Not recorded</option>
                  {SEVERITIES.map((value) => (
                    <option key={value} value={value}>
                      {value.charAt(0) + value.slice(1).toLowerCase()}
                    </option>
                  ))}
                </Select>
              </Field>
            </div>
            <Field label="Notes" htmlFor="symptom-notes">
              <Textarea
                id="symptom-notes"
                value={notes}
                onChange={(event) => setNotes(event.target.value)}
                rows={3}
                maxLength={500}
              />
            </Field>
          </DialogBody>
          <DialogFooter>
            <Button variant="outline" onClick={() => setAddOpen(false)}>
              Cancel
            </Button>
            <Button onClick={submitAdd} loading={isPending('add-symptom')}>
              Add information
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* -------------------------------------------------- correct dialog -- */}
      <Dialog open={correcting !== null} onOpenChange={(open) => (open ? null : setCorrecting(null))}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Correct this entry</DialogTitle>
            <DialogDescription>
              The current value stays in the record. Your corrected version supersedes it and both
              remain readable in the case history.
            </DialogDescription>
          </DialogHeader>
          <DialogBody className="space-y-3">
            {error ? <Alert tone="danger" title={error} /> : null}

            <div className="rounded-xl border border-border bg-muted/40 p-3 text-xs">
              <p className="font-semibold text-foreground">Current value</p>
              <p className="mt-1">
                {correcting?.name}
                {correcting?.duration ? ` · ${correcting.duration}` : ''}
                {correcting?.severity ? ` · ${correcting.severity.toLowerCase()}` : ''}
              </p>
              <p className="mt-0.5 text-muted-foreground">
                Source: {correcting?.source.replace(/_/g, ' ').toLowerCase()}
                {correcting?.isVerified ? ' · verified' : ' · not yet verified'}
              </p>
            </div>

            <Field label="Symptom" htmlFor="correct-name">
              <Input
                id="correct-name"
                value={name}
                onChange={(event) => setName(event.target.value)}
                maxLength={160}
              />
            </Field>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Duration" htmlFor="correct-duration">
                <Input
                  id="correct-duration"
                  value={duration}
                  onChange={(event) => setDuration(event.target.value)}
                  maxLength={80}
                />
              </Field>
              <Field label="Severity" htmlFor="correct-severity">
                <Select
                  id="correct-severity"
                  value={severity}
                  onChange={(event) => setSeverity(event.target.value)}
                >
                  <option value="">Not recorded</option>
                  {SEVERITIES.map((value) => (
                    <option key={value} value={value}>
                      {value.charAt(0) + value.slice(1).toLowerCase()}
                    </option>
                  ))}
                </Select>
              </Field>
            </div>
            <Field label="Notes" htmlFor="correct-notes">
              <Textarea
                id="correct-notes"
                value={notes}
                onChange={(event) => setNotes(event.target.value)}
                rows={2}
                maxLength={500}
              />
            </Field>
            <Field
              label="Reason for the correction"
              htmlFor="correct-reason"
              required
              hint="Required. Stored with the previous and the new value in the audit history."
            >
              <Textarea
                id="correct-reason"
                value={reason}
                onChange={(event) => setReason(event.target.value)}
                rows={2}
                maxLength={300}
              />
            </Field>
          </DialogBody>
          <DialogFooter>
            <Button variant="outline" onClick={() => setCorrecting(null)}>
              Cancel
            </Button>
            <Button onClick={submitCorrection} loading={isPending('correct-symptom')}>
              Record correction
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Panel>
  );
}
