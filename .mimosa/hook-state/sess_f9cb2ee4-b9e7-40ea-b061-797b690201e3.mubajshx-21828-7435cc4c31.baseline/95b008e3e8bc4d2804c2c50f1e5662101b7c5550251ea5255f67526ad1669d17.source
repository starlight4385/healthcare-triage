import 'server-only';
import { requireCapability } from '@/lib/auth';
import { getRecentAudit } from '@/lib/audit';
import { AUDIT_ACTION_LABELS } from '@/lib/constants';
import { parseJsonObject } from '@/lib/json';
import { auditQuerySchema } from '@/lib/validation';
import { ok, parseQuery, withApi } from '@/lib/api';

/**
 * GET /api/audit-logs?caseId=&actorId=&action=&take=
 *
 * The governance view: who did what, when, and with the previous/new value for
 * every change. Audit rows are append-only — there is no endpoint in this app
 * that updates or deletes one.
 *
 * `audit:read` is held by the medical officer and administrator roles only.
 */

export const GET = withApi(async (request: Request) => {
  await requireCapability('audit:read');

  const { caseId, actorId, action, take } = parseQuery(request, auditQuerySchema);

  const logs = await getRecentAudit({
    caseId,
    actorId,
    action,
    limit: take ?? 100,
  });

  return ok({
    logs: logs.map((log) => ({
      id: log.id,
      caseId: log.caseId,
      caseCode: log.case?.caseCode ?? null,
      action: log.action,
      actionLabel: AUDIT_ACTION_LABELS[log.action] ?? log.action,
      actor: {
        id: log.actorId,
        // The denormalised values always exist, so a deleted account still has
        // an attributable history; the relation adds the current display name.
        name: log.actorName,
        role: log.actorRole,
        fullName: log.actor?.fullName ?? null,
        roleKey: log.actor?.roleKey ?? null,
      },
      entityType: log.entityType,
      entityId: log.entityId,
      summary: log.summary,
      previousValue: log.previousValue,
      newValue: log.newValue,
      metadata: parseJsonObject<Record<string, unknown>>(log.metadataJson),
      ipAddress: log.ipAddress,
      userAgent: log.userAgent,
      createdAt: log.createdAt,
    })),
    count: logs.length,
    filters: { caseId: caseId ?? null, actorId: actorId ?? null, action: action ?? null, take: take ?? 100 },
  });
});

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
