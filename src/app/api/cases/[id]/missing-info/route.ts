import 'server-only';
import { z } from 'zod';

import { prisma } from '@/lib/prisma';
import { canAccessCase, requireCapability, type AuthUser } from '@/lib/auth';
import { auditUnauthorizedAccess, recordAudit } from '@/lib/audit';
import { ROLE_LABELS, AUDIT_ACTIONS, type RoleKey } from '@/lib/constants';
import {
  badRequest,
  forbidden,
  notFound,
  ok,
  parseBody,
  withApi,
  getClientIp,
  getUserAgent,
} from '@/lib/api';

/**
 * POST /api/cases/[id]/missing-info
 *
 * Records that requested information has been provided.
 *
 * Nothing is overwritten: each item keeps its label, its importance and its
 * request history, and gains the value that was supplied. When asked to, the
 * same value is also APPENDED to the case's running note as new, attributed
 * information — the existing note is never replaced.
 *
 * Every change lands in the audit log with the previous and the new value.
 */

const provideSchema = z.object({
  items: z
    .array(
      z.object({
        id: z.string().trim().min(1, 'An item id is required.'),
        providedValue: z
          .string()
          .trim()
          .min(1, 'Enter the information that was provided.')
          .max(4000, 'That value is too long.'),
        /** Append this value to the case note as attributed information. */
        appendToCase: z.boolean().default(true),
      }),
    )
    .min(1, 'Select at least one item.'),
});

async function loadCase(user: AuthUser, caseId: string) {
  const caseRecord = await prisma.case.findUnique({
    where: { id: caseId },
    select: {
      id: true,
      caseCode: true,
      facilityId: true,
      structuredNote: true,
      patient: { select: { userId: true } },
    },
  });
  if (!caseRecord) throw notFound('That case could not be found.');

  if (
    !canAccessCase(user, {
      facilityId: caseRecord.facilityId,
      patientUserId: caseRecord.patient.userId,
    })
  ) {
    await auditUnauthorizedAccess(
      { id: user.id, name: user.fullName, role: user.roleKey },
      `case ${caseRecord.caseCode}`,
      'Missing-information update attempted from outside the caller’s facility scope.',
    );
    throw forbidden('This case belongs to another facility.');
  }

  return caseRecord;
}

export const POST = withApi(
  async (request: Request, { params }: { params: Promise<{ id: string }> }) => {
    const { id } = await params;
    const user = await requireCapability('case:add-information');
    const body = await parseBody(request, provideSchema);
    const actor = { id: user.id, name: user.fullName, role: user.roleKey };
    const ipAddress = getClientIp(request);
    const userAgent = getUserAgent(request);
    const caseRecord = await loadCase(user, id);

    const ids = body.items.map((item) => item.id);
    const existing = await prisma.missingInfoItem.findMany({
      where: { id: { in: ids }, caseId: id },
    });
    const byId = new Map(existing.map((item) => [item.id, item]));

    for (const item of body.items) {
      if (!byId.has(item.id)) {
        throw badRequest('One of the items does not belong to this case.');
      }
    }

    const now = new Date();
    const updatedItems = [];

    for (const item of body.items) {
      const previous = byId.get(item.id);
      if (!previous) continue;

      const updated = await prisma.missingInfoItem.update({
        where: { id: previous.id },
        data: {
          status: 'PROVIDED',
          providedValue: item.providedValue,
          providedById: user.id,
          providedAt: now,
        },
      });
      updatedItems.push(updated);

      await recordAudit({
        caseId: id,
        actor,
        action: AUDIT_ACTIONS.INFORMATION_ADDED,
        entityType: 'MissingInfoItem',
        entityId: updated.id,
        summary: `Information provided for "${updated.label}"`,
        previousValue: {
          status: previous.status,
          providedValue: previous.providedValue,
        },
        newValue: {
          status: updated.status,
          providedValue: updated.providedValue,
          providedById: updated.providedById,
        },
        metadata: { importance: updated.importance, requestedFrom: updated.requestedFrom },
        ipAddress,
        userAgent,
      });
    }

    // Append (never replace) the supplied values to the case's running note, so
    // a reviewer reading the case sees them in context and attributed.
    const appendable = body.items.filter((item) => item.appendToCase);
    if (appendable.length > 0) {
      const roleLabel = ROLE_LABELS[user.roleKey as RoleKey] ?? user.roleKey;
      const blocks = appendable.map((item) => {
        const label = byId.get(item.id)?.label ?? item.id;
        return `[Information provided — ${user.fullName} (${roleLabel}), ${now.toISOString()}] ${label}: ${item.providedValue}`;
      });
      const appended = blocks.join('\n\n');
      const nextNote = caseRecord.structuredNote?.trim()
        ? `${caseRecord.structuredNote}\n\n${appended}`
        : appended;

      await prisma.case.update({
        where: { id },
        data: { structuredNote: nextNote, lastActivityAt: now },
      });

      await recordAudit({
        caseId: id,
        actor,
        action: AUDIT_ACTIONS.INFORMATION_ADDED,
        entityType: 'Case',
        entityId: id,
        summary: `Provided information appended to the case note (${appendable.length} item(s))`,
        previousValue: { structuredNote: caseRecord.structuredNote },
        newValue: { structuredNote: nextNote },
        metadata: { appendedItems: appendable.map((item) => byId.get(item.id)?.label ?? item.id) },
        ipAddress,
        userAgent,
      });
    }

    return ok({
      caseId: id,
      providedItems: updatedItems,
      appendedToCaseNote: appendable.length,
    });
  },
);

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
