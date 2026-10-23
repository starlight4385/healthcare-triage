import 'server-only';
import { prisma } from '@/lib/prisma';
import { canAccessCase, requireCapability, type AuthUser } from '@/lib/auth';
import {
  auditAiUnavailable,
  auditUnauthorizedAccess,
  recordAudit,
  type AuditActor,
} from '@/lib/audit';
import { AI_UNAVAILABLE_MESSAGE, AUDIT_ACTIONS, OCR_STATUS } from '@/lib/constants';
import { parseJson, stringifyJson } from '@/lib/json';
import { readStoredFile } from '@/lib/uploads';
import { runOcr } from '@/services/ocrService';
import {
  isMistralConfigured,
  MistralUnavailableError,
  summarizeReport,
  type AiResult,
  type StructuredReport,
} from '@/services/mistralService';
import { isGroqConfigured } from '@/services/groqService';
import {
  ERROR_CODES,
  failure,
  forbidden,
  getClientIp,
  getUserAgent,
  notFound,
  ok,
  withApi,
} from '@/lib/api';

/**
 * POST /api/reports/[id]/ocr
 *
 * Runs the OCR pipeline stage over an already-stored report:
 *
 *   stored file → Mistral OCR (verbatim text) → optional AI structuring
 *
 * INVARIANTS
 *  - The original file is never modified; `rawText` is stored exactly as the
 *    engine returned it and is never edited by a human (see the verify route,
 *    which writes the human's view to a separate column).
 *  - Nothing is ever fabricated. If the provider is unavailable the route
 *    returns 503 with the exact required copy and the report stays readable.
 *  - Re-running OCR on a report that already succeeded is idempotent: the
 *    existing result is returned rather than replaced, so a stored OCR text
 *    cannot silently change under a reviewer.
 */

function auditActor(user: AuthUser): AuditActor {
  return { id: user.id, name: user.fullName, role: user.roleKey };
}

interface StructuredSummaryPayload {
  aiAssisted: true;
  requiresHumanVerification: true;
  model: string | null;
  promptVersion: string;
  generatedAt: string;
  safetyViolations: { reason: string; excerpt: string }[];
  data: StructuredReport;
}

export const POST = withApi(
  async (request: Request, { params }: { params: Promise<{ id: string }> }) => {
    const user = await requireCapability('ocr:run');
    const { id } = await params;

    const report = await prisma.uploadedReport.findUnique({
      where: { id },
      include: {
        ocrResult: true,
        case: {
          select: {
            id: true,
            caseCode: true,
            facilityId: true,
            patient: { select: { userId: true } },
          },
        },
      },
    });
    if (!report) throw notFound('That report could not be found.');

    if (
      !canAccessCase(user, {
        facilityId: report.case.facilityId,
        patientUserId: report.case.patient?.userId ?? null,
      })
    ) {
      await auditUnauthorizedAccess(
        auditActor(user),
        `report:${report.id}`,
        'Attempted to run OCR on a report outside the caller’s scope',
      );
      throw forbidden(
        'This report belongs to another facility. You can only process reports you can access.',
      );
    }

    // Idempotent: an already-successful OCR result is returned unchanged.
    if (report.ocrResult && report.ocrResult.status === OCR_STATUS.SUCCESS) {
      return ok({
        reportId: report.id,
        ocrStatus: report.ocrStatus,
        ocrResult: report.ocrResult,
        alreadyProcessed: true,
        structuredSummary: parseJson<Record<string, unknown> | null>(
          report.ocrResult.verifiedSummaryJson,
          null,
        ),
      });
    }

    let buffer: Buffer;
    try {
      buffer = await readStoredFile(report.fileName);
    } catch {
      return failure(
        404,
        ERROR_CODES.NOT_FOUND,
        'The document file could not be accessed. Please re-upload the document.',
      );
    }

    const outcome = await runOcr(buffer, report.mimeType);
    const now = new Date();

    // Unavailable is never a result: no text is invented and the reviewer is
    // told, in the required words, to continue manually.
    if (outcome.status === 'UNAVAILABLE') {
      await prisma.uploadedReport.update({
        where: { id: report.id },
        data: { ocrStatus: OCR_STATUS.UNAVAILABLE },
      });
      await auditAiUnavailable(report.case.id, auditActor(user), {
        capability: 'ocr:run',
        code: outcome.errorCode ?? 'NOT_CONFIGURED',
      });
      await recordAudit({
        caseId: report.case.id,
        actor: auditActor(user),
        action: AUDIT_ACTIONS.OCR_FAILED,
        entityType: 'UploadedReport',
        entityId: report.id,
        summary: `Report OCR could not run — manual review continues for "${report.originalName}"`,
        newValue: { ocrStatus: OCR_STATUS.UNAVAILABLE },
        metadata: { errorCode: outcome.errorCode ?? null, provider: outcome.model ?? 'OCR' },
        ipAddress: getClientIp(request),
        userAgent: getUserAgent(request),
      });

      return failure(503, ERROR_CODES.AI_UNAVAILABLE, AI_UNAVAILABLE_MESSAGE);
    }

    const isSuccess = outcome.status === 'SUCCESS';
    const ocrData = {
      engine: outcome.model ?? 'OCR_ENGINE',
      model: outcome.model ?? null,
      // Stored verbatim. Never trimmed, re-worded or "cleaned up".
      rawText: outcome.text,
      pagesJson: stringifyJson(outcome.pages),
      pageCount: outcome.pageCount,
      status: isSuccess ? OCR_STATUS.SUCCESS : OCR_STATUS.FAILED,
      errorCode: outcome.errorCode ?? null,
      errorMessage: outcome.errorMessage ?? null,
      processedAt: now,
    };

    const ocrResult = await prisma.oCRResult.upsert({
      where: { reportId: report.id },
      create: { reportId: report.id, ...ocrData },
      update: ocrData,
    });

    await prisma.uploadedReport.update({
      where: { id: report.id },
      data: { ocrStatus: isSuccess ? OCR_STATUS.SUCCESS : OCR_STATUS.FAILED },
    });

    await prisma.case.update({
      where: { id: report.case.id },
      data: { lastActivityAt: now },
    });

    if (!isSuccess) {
      await recordAudit({
        caseId: report.case.id,
        actor: auditActor(user),
        action: AUDIT_ACTIONS.OCR_FAILED,
        entityType: 'OCRResult',
        entityId: ocrResult.id,
        summary: `Report OCR failed for "${report.originalName}"`,
        newValue: { status: ocrData.status, errorCode: ocrData.errorCode },
        metadata: { provider: 'MISTRAL_OCR', errorMessage: outcome.errorMessage ?? null },
        ipAddress: getClientIp(request),
        userAgent: getUserAgent(request),
      });

      return ok({
        reportId: report.id,
        ocrStatus: OCR_STATUS.FAILED,
        ocrResult,
        structuredSummary: null,
        warning: outcome.errorMessage ?? AI_UNAVAILABLE_MESSAGE,
      });
    }

    /**
     * Optional AI structuring of the verified-unreadable text.
     *
     * The structured view is written to `verifiedSummaryJson` as an explicitly
     * flagged AI SUGGESTION: `verifiedById`/`verifiedAt` stay null until a human
     * confirms or corrects it (POST /api/reports/[id]/verify). `rawText` is the
     * source of truth and is never touched by this step.
     */
    let structuredSummary: StructuredSummaryPayload | null = null;
    const canStructure = (isMistralConfigured() || isGroqConfigured()) && outcome.text.trim().length > 0;
    if (isSuccess && canStructure) {
      try {
        let summary: AiResult<StructuredReport>;
        if (isGroqConfigured()) {
          const { summarizeReport: summarizeReportGroq } = await import('@/services/groqService');
          summary = await summarizeReportGroq(outcome.text, {
            reportLabel: report.label ?? report.originalName,
          });
        } else {
          summary = await summarizeReport(outcome.text, {
            reportLabel: report.label ?? report.originalName,
          });
        }
        structuredSummary = {
          aiAssisted: true,
          requiresHumanVerification: true,
          model: summary.meta.model ?? (isGroqConfigured() ? 'qwen/qwen3.8-27b' : null),
          promptVersion: summary.meta.promptVersion,
          generatedAt: summary.meta.generatedAt,
          safetyViolations: summary.meta.safety.violations,
          data: summary.data,
        };

        await prisma.oCRResult.update({
          where: { reportId: report.id },
          data: {
            verifiedSummaryJson: stringifyJson(structuredSummary),
            // A machine suggestion is not a verification.
            verifiedById: null,
            verifiedAt: null,
          },
        });

        await recordAudit({
          caseId: report.case.id,
          actor: auditActor(user),
          action: AUDIT_ACTIONS.AI_SUMMARY_GENERATED,
          entityType: 'OCRResult',
          entityId: ocrResult.id,
          summary: `AI structured the OCR text of "${report.originalName}" — awaiting human verification`,
          newValue: { requiresHumanVerification: true, model: structuredSummary.model },
          metadata: {
            reportLabel: report.label ?? report.originalName,
            safetyViolations: structuredSummary.safetyViolations.length,
          },
          ipAddress: getClientIp(request),
          userAgent: getUserAgent(request),
        });
      } catch (error) {
        if (!(error instanceof MistralUnavailableError)) throw error;
        // OCR text is stored; only the optional structuring step is missing.
        await recordAudit({
          caseId: report.case.id,
          actor: auditActor(user),
          action: AUDIT_ACTIONS.AI_UNAVAILABLE,
          entityType: 'OCRResult',
          entityId: ocrResult.id,
          summary:
            'AI structuring of the OCR text was unavailable — the raw text is stored and manual review continues',
          metadata: { capability: 'ocr:run', code: error.code, stage: 'summarizeReport' },
        });
      }
    }

    await recordAudit({
      caseId: report.case.id,
      actor: auditActor(user),
      action: AUDIT_ACTIONS.OCR_COMPLETED,
      entityType: 'OCRResult',
      entityId: ocrResult.id,
      summary: `OCR completed for "${report.originalName}" (${outcome.pageCount} page${
        outcome.pageCount === 1 ? '' : 's'
      })`,
      newValue: {
        status: OCR_STATUS.SUCCESS,
        pageCount: outcome.pageCount,
        characters: outcome.text.length,
      },
      metadata: {
        provider: 'MISTRAL_OCR',
        model: outcome.model ?? null,
        structuredSummaryGenerated: structuredSummary !== null,
      },
      ipAddress: getClientIp(request),
      userAgent: getUserAgent(request),
    });

    return ok({
      reportId: report.id,
      ocrStatus: OCR_STATUS.SUCCESS,
      ocrResult: {
        ...ocrResult,
        verifiedSummaryJson: structuredSummary
          ? stringifyJson(structuredSummary)
          : ocrResult.verifiedSummaryJson,
      },
      structuredSummary,
      structuredSummaryIsAiSuggestion: structuredSummary !== null,
    });
  },
);

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
