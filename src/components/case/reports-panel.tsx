'use client';

import * as React from 'react';
import { useRouter } from 'next/navigation';
import {
  Eye,
  FileText,
  FlaskConical,
  Image as ImageIcon,
  Paperclip,
  Pill,
  ScanText,
  ShieldCheck,
  Upload,
} from 'lucide-react';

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
import { AiAssistBanner, Alert, AiUnavailableNotice, EmptyState } from '@/components/ui/feedback';
import { Field, Input, Label, Select, Textarea } from '@/components/ui/input';
import {
  Table,
  TableBody,
  TableCell,
  TableFrame,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { ReportKindBadge } from '@/components/ui/domain-badges';
import { useCaseAction, fieldErrorLine, type CaseViewer } from '@/components/case/use-case-action';
import {
  AI_REVIEW_BANNER,
  OCR_STATUS,
  REPORT_KINDS,
  ROLE_LABELS,
  type RoleKey,
} from '@/lib/constants';
import { parseJsonObject } from '@/lib/json';
import { formatBytes, formatDateTime } from '@/lib/utils';
import type { CaseDetail } from '@/server/queries';

/**
 * REPORTS, OCR TEXT AND THE HUMAN'S READING OF THEM
 * -------------------------------------------------
 * Three separate things are always shown as three separate things:
 *
 *   1. the ORIGINAL document      → /api/reports/[id]/file (opens in a new tab,
 *                                    authenticated, never cached)
 *   2. the RAW OCR text           → `ocrResult.rawText`, stored verbatim in a
 *                                    monospace block, never edited by a human
 *   3. the STRUCTURED reading     → `ocrResult.verifiedSummaryJson`. While it is
 *                                    still an AI suggestion it says so loudly;
 *                                    once a person confirms or corrects it, it
 *                                    is labelled as the human's reading and the
 *                                    AI text is preserved in the audit history.
 *
 * OCR is never invented: when the engine is unavailable the API returns 503 and
 * the panel shows the required "continue with manual review" notice.
 */

const OCR_TONE: Record<string, 'neutral' | 'processing' | 'routine' | 'urgent' | 'warning'> = {
  PENDING: 'neutral',
  SUCCESS: 'routine',
  FAILED: 'urgent',
  UNAVAILABLE: 'warning',
};

const OCR_LABEL: Record<string, string> = {
  PENDING: 'OCR not run',
  SUCCESS: 'OCR complete',
  FAILED: 'OCR failed',
  UNAVAILABLE: 'OCR unavailable',
};

/** One icon per document kind, so a list of attachments is scannable at a glance. */
const KIND_ICON: Record<string, React.ReactNode> = {
  LAB_REPORT: <FlaskConical aria-hidden />,
  IMAGE: <ImageIcon aria-hidden />,
  PRESCRIPTION: <Pill aria-hidden />,
  DISCHARGE_SUMMARY: <FileText aria-hidden />,
  OTHER: <Paperclip aria-hidden />,
};

interface Measurement {
  name?: string;
  value?: string | null;
  unit?: string | null;
  referenceRange?: string | null;
  flag?: string;
}

interface StructuredReportView {
  reportType?: string;
  collectedDate?: string | null;
  facilityName?: string | null;
  measurements?: Measurement[];
  observations?: string[];
  summary?: string;
  uncertainFields?: string[];
}

function StructuredReportBody({ structure }: { structure: StructuredReportView }) {
  return (
    <div className="space-y-3">
      <p className="text-xs text-muted-foreground">
        {structure.reportType ?? 'Report'}
        {structure.facilityName ? ` · ${structure.facilityName}` : ''}
        {structure.collectedDate ? ` · collected ${structure.collectedDate}` : ''}
      </p>

      {structure.measurements && structure.measurements.length > 0 ? (
        <TableFrame>
          <Table className="text-xs">
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead className="h-8">Measurement</TableHead>
                <TableHead className="h-8" numeric>
                  Value
                </TableHead>
                <TableHead className="h-8">Unit</TableHead>
                <TableHead className="h-8">Reference</TableHead>
                <TableHead className="h-8">Flag</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {structure.measurements.map((measurement, index) => (
                <TableRow key={`${measurement.name}-${index}`}>
                  <TableCell className="py-1.5 font-medium">{measurement.name ?? '—'}</TableCell>
                  <TableCell className="py-1.5 font-medium" numeric>
                    {measurement.value ?? '—'}
                  </TableCell>
                  <TableCell className="py-1.5">{measurement.unit ?? '—'}</TableCell>
                  <TableCell className="py-1.5 text-muted-foreground">
                    {measurement.referenceRange ?? '—'}
                  </TableCell>
                  <TableCell className="py-1.5">
                    <Badge
                      tone={
                        measurement.flag === 'HIGH' || measurement.flag === 'LOW'
                          ? 'warning'
                          : measurement.flag === 'NORMAL'
                            ? 'routine'
                            : 'neutral'
                      }
                    >
                      {(measurement.flag ?? 'unknown').toLowerCase()}
                    </Badge>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </TableFrame>
      ) : null}

      {structure.observations && structure.observations.length > 0 ? (
        <ul className="list-disc space-y-0.5 pl-4 text-xs">
          {structure.observations.map((observation, index) => (
            <li key={index}>{observation}</li>
          ))}
        </ul>
      ) : null}

      {structure.summary ? <p className="text-xs leading-relaxed">{structure.summary}</p> : null}

      {structure.uncertainFields && structure.uncertainFields.length > 0 ? (
        <p className="rounded-lg border border-[var(--warning)]/40 bg-[var(--warning-subtle)] p-2 text-[11px] text-foreground">
          <strong className="font-semibold">Check manually:</strong>{' '}
          {structure.uncertainFields.join('; ')}
        </p>
      ) : null}
    </div>
  );
}

export function ReportsPanel({
  caseRecord,
  viewer,
  aiAvailable,
}: {
  caseRecord: CaseDetail;
  viewer: CaseViewer;
  aiAvailable: boolean;
}) {
  const router = useRouter();
  const { run, isPending } = useCaseAction();
  const [expanded, setExpanded] = React.useState<string | null>(null);
  const [verifyFor, setVerifyFor] = React.useState<string | null>(null);
  const [verifyNote, setVerifyNote] = React.useState('');
  const [verifyError, setVerifyError] = React.useState<string | null>(null);
  const [uploadOpen, setUploadOpen] = React.useState(false);
  const [uploadFile, setUploadFile] = React.useState<File | null>(null);
  const [uploadKind, setUploadKind] = React.useState('LAB_REPORT');
  const [uploadLabel, setUploadLabel] = React.useState('');
  const [uploadError, setUploadError] = React.useState<string | null>(null);

  const [reports, setReports] = React.useState(caseRecord.reports);

  React.useEffect(() => {
    setReports(caseRecord.reports);
  }, [caseRecord.reports]);

  const mayRunOcr = viewer.capabilities.includes('ocr:run');
  const mayVerify = viewer.capabilities.includes('case:correct-ai');

  async function readReport(reportId: string) {
    const result = await run<{
      reportId: string;
      ocrStatus: string;
      ocrResult: any;
      structuredSummary?: any;
    }>({
      key: `ocr-${reportId}`,
      url: `/api/reports/${reportId}/ocr`,
      successMessage: 'Report read',
      successDescription: 'The extracted text is shown verbatim below. Check it against the original.',
    });
    if (result) {
      setReports((prev) =>
        prev.map((r) =>
          r.id === reportId
            ? {
                ...r,
                ocrStatus: result.ocrStatus,
                ocrResult: result.ocrResult,
              }
            : r,
        ),
      );
      setExpanded(reportId);
      React.startTransition(() => {
        router.refresh();
      });
    }
  }

  async function submitVerification(reportId: string) {
    setVerifyError(null);
    const result = await run({
      key: `verify-${reportId}`,
      url: `/api/reports/${reportId}/verify`,
      body: { note: verifyNote.trim() },
      successMessage: 'Human reading recorded',
      successDescription:
        'Stored as your reading of the document. The OCR engine text and the original file are unchanged.',
      onError: (apiError) => {
        const detail = fieldErrorLine(apiError.fieldErrors);
        setVerifyError(detail ? `${apiError.message} ${detail}` : apiError.message);
      },
    });
    if (result) {
      setReports((prev) =>
        prev.map((r) =>
          r.id === reportId && r.ocrResult
            ? {
                ...r,
                ocrResult: {
                  ...r.ocrResult,
                  verifiedAt: new Date(),
                  verifiedBy: { id: viewer.id, fullName: viewer.fullName },
                  verificationNote: verifyNote.trim() || null,
                },
              }
            : r,
        ),
      );
      setVerifyFor(null);
      setVerifyNote('');
      React.startTransition(() => {
        router.refresh();
      });
    }
  }

  async function submitUpload() {
    if (!uploadFile) {
      setUploadError('Choose a file to attach.');
      return;
    }
    setUploadError(null);
    const form = new FormData();
    form.append('file', uploadFile);
    form.append('caseId', caseRecord.id);
    form.append('kind', uploadKind);
    if (uploadLabel.trim()) form.append('label', uploadLabel.trim());

    const result = await run<{ report?: any }>({
      key: 'upload-report',
      url: '/api/reports',
      formData: form,
      successMessage: 'Report attached',
      successDescription: 'Run “Read this report” when you want its text extracted.',
      onError: (apiError) => setUploadError(apiError.message),
    });
    if (result) {
      if (result.report) {
        setReports((prev) => [result.report, ...prev]);
        setExpanded(result.report.id);
      }
      setUploadOpen(false);
      setUploadFile(null);
      setUploadLabel('');
      React.startTransition(() => {
        router.refresh();
      });
    }
  }

  return (
    <Panel
      title="Reports & documents"
      icon={<FileText aria-hidden />}
      hint="The original document, the extracted text, and a human’s reading of it — kept as three separate records."
      action={
        mayRunOcr ? (
          <Button
            size="sm"
            variant="outline"
            className="no-print"
            onClick={() => {
              setUploadError(null);
              setUploadOpen(true);
            }}
          >
            <Upload aria-hidden />
            Attach report
          </Button>
        ) : null
      }
    >
      {reports.length === 0 ? (
        <EmptyState
          icon={<FileText aria-hidden />}
          title="No documents attached"
          description={
            mayRunOcr
              ? 'Use “Attach report” to add a lab report, prescription, discharge summary or photo. The original file is never modified.'
              : 'No documents have been attached to this case yet.'
          }
          className="border-0 bg-transparent px-0 py-4"
        />
      ) : (
        <ul className="space-y-3">
          {reports.map((report) => {
            const ocr = report.ocrResult;
            const structured = ocr
              ? parseJsonObject<Record<string, unknown>>(ocr.verifiedSummaryJson)
              : {};
            const isAiSuggestion = structured.aiAssisted === true;
            const structure = (
              typeof structured.data === 'object' && structured.data !== null
                ? structured.data
                : structured
            ) as StructuredReportView;
            const isOpen = expanded === report.id;

            return (
              <li
                key={report.id}
                className="overflow-hidden rounded-xl border border-card-border bg-card shadow-xs transition-shadow duration-200 hover:shadow-sm"
              >
                <div className="flex flex-wrap items-start gap-3 p-3.5">
                  <span
                    aria-hidden
                    className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-muted text-muted-foreground ring-1 ring-inset ring-border [&_svg]:size-4.5"
                  >
                    {KIND_ICON[report.kind] ?? <FileText />}
                  </span>

                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="truncate text-sm font-semibold">
                        {report.label ?? report.originalName}
                      </span>
                      <ReportKindBadge kind={report.kind} />
                      <Badge tone={OCR_TONE[report.ocrStatus] ?? 'neutral'} dot>
                        {OCR_LABEL[report.ocrStatus] ?? report.ocrStatus}
                      </Badge>
                    </div>
                    <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-muted-foreground">
                      <span className="truncate font-mono">{report.originalName}</span>
                      <span aria-hidden>·</span>
                      <span className="tabular-nums">{formatBytes(report.sizeBytes)}</span>
                      <span aria-hidden>·</span>
                      <span>
                        attached by {report.uploadedBy.fullName} (
                        {ROLE_LABELS[report.uploadedBy.roleKey as RoleKey] ??
                          report.uploadedBy.roleKey}
                        )
                      </span>
                      <span aria-hidden>·</span>
                      <span>{formatDateTime(report.createdAt)}</span>
                    </p>
                  </div>

                  <div className="no-print flex flex-wrap items-center gap-1.5">
                    <Button asChild variant="outline" size="sm">
                      <a
                        href={`/api/reports/${report.id}/file`}
                        target="_blank"
                        rel="noreferrer"
                        title="Open the original document in a new tab"
                      >
                        <Eye aria-hidden />
                        Open original
                      </a>
                    </Button>
                    {mayRunOcr && report.ocrStatus !== OCR_STATUS.SUCCESS ? (
                      <Button
                        size="sm"
                        onClick={() => readReport(report.id)}
                        loading={isPending(`ocr-${report.id}`)}
                        disabled={!aiAvailable}
                        title={
                          aiAvailable
                            ? 'Extract the text from this document'
                            : 'AI processing is currently unavailable'
                        }
                      >
                        <ScanText aria-hidden />
                        Read this report
                      </Button>
                    ) : null}
                    {ocr ? (
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => setExpanded(isOpen ? null : report.id)}
                        aria-expanded={isOpen}
                      >
                        {isOpen ? 'Hide extracted text' : 'Show extracted text'}
                      </Button>
                    ) : null}
                  </div>
                </div>

                {!aiAvailable && report.ocrStatus !== OCR_STATUS.SUCCESS ? (
                  <div className="px-3.5 pb-3.5">
                    <AiUnavailableNotice detail="Text extraction is unavailable right now. You can still open and read the original document above." />
                  </div>
                ) : null}

                {ocr && isOpen ? (
                  <div className="space-y-3 border-t border-card-border bg-muted/20 p-3.5">
                    {/* ------------------------------------------- raw text -- */}
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                          Text read from the document (verbatim)
                        </p>
                        <Badge tone="neutral">engine output — never edited</Badge>
                        {ocr.model ? (
                          <span className="font-mono text-[10px] text-muted-foreground">
                            {ocr.model}
                          </span>
                        ) : null}
                      </div>
                      {ocr.rawText.trim().length > 0 ? (
                        <pre className="mt-2 max-h-64 overflow-auto scroll-slim whitespace-pre-wrap rounded-lg border border-card-border bg-card p-3 font-mono text-[11px] leading-relaxed shadow-xs">
                          {ocr.rawText}
                        </pre>
                      ) : (
                        <p className="mt-2 rounded-lg border border-dashed border-border p-3 text-[11px] text-muted-foreground">
                          {ocr.status === OCR_STATUS.FAILED
                            ? `The engine could not read this document${ocr.errorMessage ? `: ${ocr.errorMessage}` : '.'} Open the original and read it manually.`
                            : 'No engine text is stored for this report yet.'}
                        </p>
                      )}
                    </div>

                    {/* ------------------------------------------------ structured -- */}
                    {Object.keys(structure).length > 0 ? (
                      <div
                        className={
                          isAiSuggestion
                            ? 'rounded-xl border border-violet-200/80 bg-gradient-to-b from-violet-50/70 to-card p-3.5 dark:border-violet-500/25 dark:from-violet-500/[0.09]'
                            : 'rounded-xl border border-[var(--success)]/30 bg-[var(--success-subtle)]/70 p-3.5'
                        }
                      >
                        {isAiSuggestion ? (
                          <>
                            <AiAssistBanner label={AI_REVIEW_BANNER} />
                            <p className="mt-2 text-xs font-semibold text-violet-800 dark:text-violet-200">
                              AI-structured — verify against the original document
                            </p>
                          </>
                        ) : (
                          <p className="flex items-center gap-1.5 text-xs font-semibold text-[var(--success)]">
                            <ShieldCheck className="size-3.5" aria-hidden />
                            Human-verified reading of this document
                          </p>
                        )}
                        <div className="mt-3">
                          <StructuredReportBody structure={structure} />
                        </div>
                        {typeof structured.verifiedNote === 'string' && structured.verifiedNote ? (
                          <p className="mt-2 text-[11px] text-muted-foreground">
                            Reviewer note: {structured.verifiedNote}
                          </p>
                        ) : null}
                        {ocr.verifiedBy ? (
                          <p className="mt-1 text-[11px] text-muted-foreground">
                            Verified by {ocr.verifiedBy.fullName}
                            {ocr.verifiedAt ? ` on ${formatDateTime(ocr.verifiedAt)}` : ''}
                          </p>
                        ) : isAiSuggestion ? (
                          <p className="mt-1 text-[11px] font-medium text-violet-800 dark:text-violet-200">
                            No person has verified this reading yet.
                          </p>
                        ) : null}
                      </div>
                    ) : null}

                    {mayVerify ? (
                      <div className="no-print">
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => {
                            setVerifyFor(report.id);
                            setVerifyNote('');
                            setVerifyError(null);
                          }}
                        >
                          <ShieldCheck aria-hidden />
                          Confirm or correct this reading
                        </Button>
                      </div>
                    ) : null}
                  </div>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}

      <Alert tone="info" className="mt-3" title="Original first">
        The document you opened is the original and never changes. The extracted text can be wrong —
        always check it against the document before relying on it.
      </Alert>

      {/* ---------------------------------------------------- verify dialog -- */}
      <Dialog
        open={verifyFor !== null}
        onOpenChange={(open) => (open ? null : setVerifyFor(null))}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Confirm or correct this reading</DialogTitle>
            <DialogDescription>
              Your note is stored as a human verification of the structured reading. The engine’s
              text and the original document are not touched, and the previous value is kept in the
              audit history.
            </DialogDescription>
          </DialogHeader>
          <DialogBody className="space-y-3">
            {verifyError ? <Alert tone="danger" title={verifyError} /> : null}
            <Field
              label="Your note"
              htmlFor="verify-note"
              required
              hint="e.g. “Checked against the original — the value reads 11.2 g/dL, not 1.2.”"
            >
              <Textarea
                id="verify-note"
                value={verifyNote}
                onChange={(event) => setVerifyNote(event.target.value)}
                rows={4}
                maxLength={1000}
              />
            </Field>
          </DialogBody>
          <DialogFooter>
            <Button variant="outline" onClick={() => setVerifyFor(null)}>
              Cancel
            </Button>
            <Button
              onClick={() => verifyFor && submitVerification(verifyFor)}
              loading={isPending(`verify-${verifyFor ?? ''}`)}
              disabled={verifyNote.trim().length === 0}
            >
              Record my reading
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ---------------------------------------------------- upload dialog -- */}
      <Dialog open={uploadOpen} onOpenChange={setUploadOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Attach a report</DialogTitle>
            <DialogDescription>
              PDF, JPG, PNG or WebP up to 15 MB. The file is stored outside the web root and served
              only through an authenticated link.
            </DialogDescription>
          </DialogHeader>
          <DialogBody className="space-y-3">
            {uploadError ? <Alert tone="danger" title={uploadError} /> : null}
            <div>
              <Label className="mb-1 block">Document</Label>
              <label className="flex cursor-pointer items-center gap-2 rounded-xl border border-dashed border-border p-3.5 text-sm transition-colors duration-150 hover:bg-muted/40">
                <Paperclip className="size-4 text-muted-foreground" aria-hidden />
                <span className="truncate">
                  {uploadFile ? uploadFile.name : 'Choose a file to attach'}
                </span>
                <input
                  type="file"
                  className="sr-only"
                  accept="application/pdf,image/jpeg,image/png,image/webp"
                  onChange={(event) => setUploadFile(event.target.files?.[0] ?? null)}
                />
              </label>
            </div>
            <Field label="Document type" htmlFor="upload-kind">
              <Select
                id="upload-kind"
                value={uploadKind}
                onChange={(event) => setUploadKind(event.target.value)}
              >
                {Object.entries(REPORT_KINDS).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Label (optional)" htmlFor="upload-label">
              <Input
                id="upload-label"
                value={uploadLabel}
                onChange={(event) => setUploadLabel(event.target.value)}
                maxLength={160}
                placeholder="e.g. Blood test from PHC"
              />
            </Field>
          </DialogBody>
          <DialogFooter>
            <Button variant="outline" onClick={() => setUploadOpen(false)}>
              Cancel
            </Button>
            <Button onClick={submitUpload} loading={isPending('upload-report')}>
              <Upload aria-hidden />
              Attach report
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Panel>
  );
}
