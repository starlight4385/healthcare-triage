import 'server-only';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { canAccessCase, requireCapability, type AuthUser } from '@/lib/auth';
import { auditUnauthorizedAccess, recordAudit, type AuditActor } from '@/lib/audit';
import { AUDIT_ACTIONS, OCR_STATUS } from '@/lib/constants';
import { parseJson, stringifyJson } from '@/lib/json';
import {
  forbidden,
  getClientIp,
  getUserAgent,
  notFound,
  ok,
  parseBody,
  withApi,
} from '@/lib/api';

/**
 * POST /api/reports/[id]/verify
 *
 * A human confirms — or corrects — the structured interpretation of a report.
 *
 * WHAT THIS ROUTE MAY AND MAY NOT TOUCH
 *   rawText               the OCR engine's output, stored verbatim. READ-ONLY.
 *   verifiedSummaryJson   the structured view. THE HUMAN'S COLUMN.
 *   verifiedById/At       who took responsibility for that view.
 *
 * A human correction never rewrites the engine's text and never rewrites the
 * original document: the two views sit side by side so a reviewer can always
 * see what the machine read and what a person concluded from it. The previous
 * structured value (an AI suggestion, or an earlier verification) is preserved
 * in the append-only audit entry, so nothing is silently replaced.
 */

const verifySchema = z
  .object({
    /** The human's structured reading of the document. */
    verifiedSummary: z.record(z.string(), z.unknown()).optional(),
    /** Free-text note explaining the confirmation or correction. */
    note: z.string().trim().max(1000).optional(),
  })
  .refine((value) => value.verifiedSummary !== undefined || (value.note ?? '').length > 0, {
    message: 'Provide the verified summary or a note explaining the correction.',
  });

function auditActor(user: AuthUser): AuditActor {
  return { id: user.id, name: user.fullName, role: user.roleKey };
}

export const POST = withApi(
  async (request: Request, { params }: { params: Promise<{ id: string }> }) => {
    const user = await requireCapability('case:correct-ai');
    const { id } = await params;

    const body = await parseBody(request, verifySchema);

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
        'Attempted to verify a report outside the caller’s scope',
      );
      throw forbidden(
        'This report belongs to another facility. You can only verify reports you can access.',
      );
    }

    const previousSummary = parseJson<Record<string, unknown> | null>(
      report.ocrResult?.verifiedSummaryJson,
      null,
    );
    const wasAiSuggestion =
      previousSummary !== null && previousSummary.aiAssisted === true;

    const now = new Date();
    // Fall back to the previously stored structure when the human confirms it
    // without supplying a new one (the AI suggestion lives under `.data`).
    const previousStructure =
      previousSummary && typeof previousSummary.data === 'object' && previousSummary.data !== null
        ? (previousSummary.data as Record<string, unknown>)
        : (previousSummary ?? {});

    const humanView = {
      ...(body.verifiedSummary ?? previousStructure),
      // Set last: these flags describe PROVENANCE and a client payload can
      // never claim that a human verification is still an AI suggestion.
      aiAssisted: false,
      requiresHumanVerification: false,
      verifiedNote: body.note ?? null,
    };

    // The human's structured view is stored in its own column; rawText is
    // deliberately absent from this update and can never be modified here.
    const ocrResult = await prisma.oCRResult.upsert({
      where: { reportId: report.id },
      create: {
        reportId: report.id,
        // No OCR has run yet (for example the provider was unavailable and a
        // human is reading the document directly). The engine text stays EMPTY
        // — an empty string is honest; invented text would not be.
        rawText: '',
        pagesJson: '[]',
        pageCount: 0,
        status: OCR_STATUS.PENDING,
        verifiedSummaryJson: stringifyJson(humanView),
        verifiedById: user.id,
        verifiedAt: now,
      },
      update: {
        verifiedSummaryJson: stringifyJson(humanView),
        verifiedById: user.id,
        verifiedAt: now,
      },
    });

    await recordAudit({
      caseId: report.case.id,
      actor: auditActor(user),
      action: AUDIT_ACTIONS.INFORMATION_CORRECTED,
      entityType: 'OCRResult',
      entityId: ocrResult.id,
      summary: wasAiSuggestion
        ? `${user.fullName} verified the AI-suggested interpretation of "${report.originalName}"`
        : `${user.fullName} recorded a human-verified interpretation of "${report.originalName}"`,
      previousValue: previousSummary,
      newValue: {
        verifiedSummary: body.verifiedSummary ?? null,
        note: body.note ?? null,
        verifiedById: user.id,
        verifiedAt: now.toISOString(),
      },
      metadata: {
        reportId: report.id,
        rawTextUntouched: true,
        previousWasAiSuggestion: wasAiSuggestion,
      },
      ipAddress: getClientIp(request),
      userAgent: getUserAgent(request),
    });

    return ok({
      reportId: report.id,
      ocrResult,
      verifiedSummary: humanView,
      rawTextUnchanged: true,
    });
  },
);

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
