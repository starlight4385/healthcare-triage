import 'server-only';
import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { canAccessCase, requireUser, type AuthUser } from '@/lib/auth';
import { auditUnauthorizedAccess, type AuditActor } from '@/lib/audit';
import { contentDisposition, readStoredFile } from '@/lib/uploads';
import { forbidden, notFound, withApi } from '@/lib/api';

/**
 * GET /api/reports/[id]/file
 *
 * Serves the stored document. Files live outside the public directory, so this
 * authenticated route is the ONLY way to read one: the storage filename is a
 * server-generated UUID and access control runs on every request.
 *
 * ACCESS CONTROL GOES THROUGH THE CASE
 * A report has no access rules of its own — it inherits the case's. The report
 * is loaded, its case is resolved, and `canAccessCase` decides. A caller who
 * cannot see the case cannot see its documents either.
 *
 * CACHE POLICY
 * `private, no-store` keeps a clinical document out of shared caches and out of
 * the browser's back/forward cache, so a signed-out workstation cannot re-open
 * the previous patient's file.
 */

function auditActor(user: AuthUser): AuditActor {
  return { id: user.id, name: user.fullName, role: user.roleKey };
}

export const GET = withApi(
  async (_request: Request, { params }: { params: Promise<{ id: string }> }) => {
    const user = await requireUser();
    const { id } = await params;

    const report = await prisma.uploadedReport.findUnique({
      where: { id },
      select: {
        id: true,
        fileName: true,
        originalName: true,
        mimeType: true,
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
        'Attempted to download a report attached to a case outside the caller’s scope',
      );
      throw forbidden(
        'This report belongs to another facility. You can only open documents for cases you can access.',
      );
    }

    const buffer = await readStoredFile(report.fileName);

    return new NextResponse(new Uint8Array(buffer), {
      status: 200,
      headers: {
        'Content-Type': report.mimeType,
        'Content-Length': String(buffer.length),
        // `inline` so a PDF or photo opens in the viewer; the filename is
        // sanitised by contentDisposition before it reaches the header.
        'Content-Disposition': contentDisposition(report.originalName, true),
        'Cache-Control': 'private, no-store',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  },
);

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
