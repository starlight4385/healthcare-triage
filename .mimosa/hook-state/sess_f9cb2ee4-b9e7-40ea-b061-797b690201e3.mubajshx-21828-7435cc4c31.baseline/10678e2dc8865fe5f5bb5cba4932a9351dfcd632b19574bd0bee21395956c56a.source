import type * as React from 'react';
import Link from 'next/link';
import {
  ExternalLink,
  FileText,
  FlaskConical,
  Image as ImageIcon,
  Pill,
  ScanText,
  ShieldCheck,
} from 'lucide-react';
import { getCurrentUser } from '@/lib/auth';
import { listReports } from '@/server/queries';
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
import { Badge } from '@/components/ui/badge';
import { Panel } from '@/components/ui/card';
import { ReportKindBadge } from '@/components/ui/domain-badges';
import { StatCard, SectionHeading } from '@/components/ui/stat-card';
import { NotPermitted } from '@/components/dashboard/shared';
import { cn, formatBytes, formatDateTime } from '@/lib/utils';
import { TONE_CLASSES, type ToneKey } from '@/lib/constants';

export const metadata = { title: 'Reports' };

/**
 * UPLOADED REPORTS
 * ----------------
 * Documents attached to cases. Two facts are always shown together:
 *   1. the original file (always kept, opened through an authenticated route), and
 *   2. the OCR status — text read by a machine is a draft until a human verifies it.
 *
 * A document with no readable text is not a failure of the case; it simply means
 * the reviewer works from the original.
 */

const OCR_TONE: Record<string, { label: string; tone: ToneKey }> = {
  PENDING: { label: 'Not yet read', tone: 'warning' },
  SUCCESS: { label: 'Text extracted', tone: 'routine' },
  FAILED: { label: 'Reading failed', tone: 'urgent' },
  UNAVAILABLE: { label: 'Reader unavailable', tone: 'neutral' },
};

const KIND_ICON: Record<string, React.ElementType> = {
  LAB_REPORT: FlaskConical,
  IMAGE: ImageIcon,
  PRESCRIPTION: Pill,
  DISCHARGE_SUMMARY: FileText,
  OTHER: FileText,
};

export default async function ReportsPage() {
  const user = await getCurrentUser();
  if (!user) return null;

  if (!user.capabilities.includes('case:read:facility') && !user.capabilities.includes('case:read:all')) {
    return <NotPermitted capability="case:read:facility" />;
  }

  const reports = await listReports(user);

  const extracted = reports.filter((report) => report.ocrResult?.status === 'SUCCESS').length;
  const pending = reports.filter(
    (report) => !report.ocrResult || report.ocrResult.status === 'PENDING',
  ).length;
  const unavailable = reports.filter(
    (report) => report.ocrResult?.status === 'UNAVAILABLE' || report.ocrResult?.status === 'FAILED',
  ).length;

  return (
    <div className="space-y-5">
      <SectionHeading
        eyebrow={`${user.facilityName ?? 'All facilities'} · Documents`}
        title="Reports"
        description="Documents attached to the cases you can access. The original file is always kept, whatever the text-extraction result, and text read by a machine is a draft until a reviewer verifies it."
      />

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          label="Documents"
          value={reports.length}
          hint="Uploaded across your scope"
          icon={<FileText />}
          tone="indigo"
        />
        <StatCard
          label="Text extracted"
          value={extracted}
          hint="Read by OCR, awaiting or holding human verification"
          icon={<ScanText />}
          tone="routine"
        />
        <StatCard
          label="Not yet read"
          value={pending}
          hint="Still queued for OCR"
          icon={<ScanText />}
          tone="warning"
        />
        <StatCard
          label="Reader unavailable"
          value={unavailable}
          hint="Falls back to manual review of the original"
          icon={<ScanText />}
          tone="neutral"
        />
      </div>

      <TableFrame>
        <Table>
          <TableHeader sticky>
            <TableRow>
              <TableHead>File</TableHead>
              <TableHead>Kind</TableHead>
              <TableHead numeric>Size</TableHead>
              <TableHead>Case</TableHead>
              <TableHead>Patient</TableHead>
              <TableHead>Uploaded by</TableHead>
              <TableHead>OCR</TableHead>
              <TableHead className="text-right">Open</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {reports.length === 0 ? (
              <TableEmpty
                colSpan={8}
                icon={<FileText className="size-5" />}
                title="No documents uploaded"
              >
                Lab reports, prescriptions and photographs attached to a case appear here. The original
                file is always kept, whatever the OCR result.
              </TableEmpty>
            ) : (
              reports.map((report) => {
                const ocr = report.ocrResult ? OCR_TONE[report.ocrResult.status] : OCR_TONE.PENDING;
                const KindIcon = KIND_ICON[report.kind] ?? FileText;
                return (
                  <TableRow key={report.id}>
                    <TableCell className="max-w-72">
                      <span className="flex items-start gap-2.5">
                        <span
                          aria-hidden
                          className={cn(
                            'flex size-9 shrink-0 items-center justify-center rounded-lg ring-1 ring-inset [&_svg]:size-4',
                            TONE_CLASSES.review.badge,
                          )}
                        >
                          <KindIcon />
                        </span>
                        <span className="min-w-0">
                          <span
                            className="block truncate text-sm font-medium"
                            title={report.originalName}
                          >
                            {report.originalName}
                          </span>
                          <span className="mt-0.5 block text-[11px] text-muted-foreground">
                            {report.label ? `${report.label} · ` : ''}
                            {formatDateTime(report.createdAt)}
                          </span>
                        </span>
                      </span>
                    </TableCell>
                    <TableCell>
                      <ReportKindBadge kind={report.kind} />
                    </TableCell>
                    <TableCell numeric className="text-xs">
                      {formatBytes(report.sizeBytes)}
                    </TableCell>
                    <TableCell>
                      <Link
                        href={`/cases/${report.case.id}`}
                        className="font-mono text-xs font-semibold text-primary hover:underline"
                      >
                        {report.case.caseCode}
                      </Link>
                    </TableCell>
                    <TableCell className="text-sm">{report.case.patient?.fullName ?? '—'}</TableCell>
                    <TableCell className="text-xs text-muted-foreground">
                      {report.uploadedBy?.fullName ?? '—'}
                    </TableCell>
                    <TableCell>
                      <Badge
                        tone={ocr?.tone ?? 'neutral'}
                        dot
                        title={
                          report.ocrResult?.processedAt
                            ? `Processed ${formatDateTime(report.ocrResult.processedAt)}`
                            : undefined
                        }
                      >
                        {ocr?.label ?? 'Unknown'}
                      </Badge>
                      {report.ocrResult?.pageCount ? (
                        <span className="mt-1 block text-[11px] text-muted-foreground tabular-nums">
                          {report.ocrResult.pageCount} page{report.ocrResult.pageCount === 1 ? '' : 's'}
                        </span>
                      ) : null}
                    </TableCell>
                    <TableCell className="text-right">
                      <a
                        href={`/api/reports/${report.id}/file`}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-border bg-card px-3 text-xs font-medium text-primary shadow-xs transition-colors duration-150 hover:bg-secondary hover:border-[var(--ring)]/40"
                      >
                        <ExternalLink className="size-3.5" aria-hidden />
                        Open
                      </a>
                    </TableCell>
                  </TableRow>
                );
              })
            )}
          </TableBody>
        </Table>
      </TableFrame>

      <Panel title="How documents are handled" tone="muted" icon={<ShieldCheck />}>
        <ul className="space-y-1.5 text-xs leading-relaxed text-muted-foreground">
          <li>
            Documents are served through an authenticated route, never from a public folder: the file is
            released only after the case&apos;s access rules have been applied.
          </li>
          <li>
            Text read by OCR is a draft until a reviewer verifies it, and the original file is never
            modified or replaced by the extracted text.
          </li>
          <li>
            When the reader is unavailable, the case continues with manual review of the original — the
            document is not a failure of the case.
          </li>
        </ul>
      </Panel>
    </div>
  );
}
