import 'server-only';
import { prisma } from '@/lib/prisma';
import { canAccessCase, requireCapability, requireUser, type AuthUser } from '@/lib/auth';
import { recordAudit, auditUnauthorizedAccess, type AuditActor } from '@/lib/audit';
import { AUDIT_ACTIONS } from '@/lib/constants';
import { storeUpload } from '@/lib/uploads';
import { uploadMetaSchema } from '@/lib/validation';
import { listReports } from '@/server/queries';
import {
  badRequest,
  created,
  forbidden,
  getClientIp,
  getUserAgent,
  notFound,
  ok,
  withApi,
} from '@/lib/api';

/**
 * GET  /api/reports   — reports visible to the caller, newest first.
 * POST /api/reports   — upload a report against a case (multipart/form-data).
 *
 * UPLOAD PIPELINE (stage 1 of 3)
 *   upload → validate (size / MIME / magic bytes / generated filename) →
 *   store outside the web root → OCR (POST /api/reports/[id]/ocr) →
 *   human verification (POST /api/reports/[id]/verify).
 *
 * The client's filename is never used as a path: `storeUpload` writes the file
 * as `<uuid>.<ext>` and that generated name is the only handle ever used to
 * reopen it. The original name is kept for display only.
 *
 * The OCR status starts as PENDING. Nothing is transcribed here — running OCR
 * is an explicit second call, so the upload can never appear to contain
 * AI-generated text that does not exist.
 */

function auditActor(user: AuthUser): AuditActor {
  return { id: user.id, name: user.fullName, role: user.roleKey };
}

export const GET = withApi(async () => {
  const user = await requireUser();
  const reports = await listReports(user);
  return ok({ reports, count: reports.length });
});

const asText = (value: FormDataEntryValue | null): string | undefined =>
  typeof value === 'string' && value.trim() !== '' ? value : undefined;

export const POST = withApi(async (request: Request) => {
  const user = await requireCapability('ocr:run');

  const form = await request.formData().catch(() => null);
  if (!form) {
    throw badRequest('Upload the report as multipart form data.');
  }

  const file = form.get('file');
  if (!(file instanceof File)) {
    throw badRequest('Attach the report file in the "file" field.');
  }

  // `caseId` is passed as '' so a missing value produces the schema's own
  // human-readable "A case is required." message rather than a type error.
  const meta = uploadMetaSchema.parse({
    caseId: asText(form.get('caseId')) ?? '',
    kind: asText(form.get('kind')),
    label: asText(form.get('label')),
  });

  const caseRecord = await prisma.case.findUnique({
    where: { id: meta.caseId },
    select: {
      id: true,
      caseCode: true,
      facilityId: true,
      patient: { select: { userId: true } },
    },
  });
  if (!caseRecord) throw notFound('That case could not be found.');

  if (
    !canAccessCase(user, {
      facilityId: caseRecord.facilityId,
      patientUserId: caseRecord.patient?.userId ?? null,
    })
  ) {
    await auditUnauthorizedAccess(
      auditActor(user),
      `case:${caseRecord.caseCode}`,
      'Attempted to upload a report to a case outside the caller’s scope',
    );
    throw forbidden(
      'This case belongs to another facility. You can only add reports to cases you can access.',
    );
  }

  // Validation and disk write happen in one place (src/lib/uploads.ts).
  const stored = await storeUpload(file);

  const report = await prisma.uploadedReport.create({
    data: {
      caseId: caseRecord.id,
      kind: meta.kind,
      originalName: file.name || 'report',
      // The generated name is the stored handle; the original name is display-only.
      fileName: stored.fileName,
      mimeType: stored.mimeType,
      sizeBytes: stored.sizeBytes,
      sha256: stored.sha256,
      storagePath: stored.base64Data || stored.fileName,
      uploadedById: user.id,
      uploadedRole: user.roleKey,
      label: meta.label ?? null,
      ocrStatus: 'PENDING',
    },
  });

  await prisma.case.update({
    where: { id: caseRecord.id },
    data: { lastActivityAt: new Date() },
  });

  await recordAudit({
    caseId: caseRecord.id,
    actor: auditActor(user),
    action: AUDIT_ACTIONS.REPORT_UPLOADED,
    entityType: 'UploadedReport',
    entityId: report.id,
    summary: `${user.fullName} uploaded ${report.kind.replace(/_/g, ' ').toLowerCase()} "${report.originalName}"`,
    newValue: {
      id: report.id,
      kind: report.kind,
      originalName: report.originalName,
      label: report.label,
      sizeBytes: report.sizeBytes,
      sha256: report.sha256,
      ocrStatus: report.ocrStatus,
    },
    metadata: {
      fileName: stored.fileName,
      mimeType: stored.mimeType,
      // We record a hash, never the document contents.
      integrity: 'sha256',
    },
    ipAddress: getClientIp(request),
    userAgent: getUserAgent(request),
  });

  return created({ report });
});

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
