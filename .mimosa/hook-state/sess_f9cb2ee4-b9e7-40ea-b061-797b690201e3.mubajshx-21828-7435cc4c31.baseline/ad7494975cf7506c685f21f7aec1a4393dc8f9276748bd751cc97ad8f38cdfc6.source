import 'server-only';
import { prisma } from './prisma';
import { stringifyJson } from './json';
import { AUDIT_ACTIONS, type AuditAction, type RoleKey } from './constants';

/**
 * AUDIT LOG
 * ---------
 * Every meaningful action is recorded, with the previous and new value where a
 * change was made, so a case has a complete and trustworthy history:
 *
 *   10:21 AM  Patient submitted case
 *   10:22 AM  OCR completed
 *   10:23 AM  Mistral generated structured summary
 *   10:27 AM  Health Worker added information
 *   10:31 AM  Nurse reviewed case
 *   10:35 AM  Doctor reviewed case
 *   10:37 AM  Referral created
 *
 * Design rules:
 *  - Append-only. Nothing in the app updates or deletes an audit row.
 *  - Recording an entry must never break the action it describes, so failures
 *    are logged to the server console instead of being thrown.
 *  - Never store secrets: callers pass values, and `redact` scrubs anything
 *    that looks like a credential.
 */

export interface AuditActor {
  id?: string | null;
  name?: string | null;
  role?: string | null;
}

export interface AuditInput {
  caseId?: string | null;
  actor: AuditActor | null;
  action: AuditAction | string;
  entityType?: string;
  entityId?: string | null;
  summary: string;
  previousValue?: unknown;
  newValue?: unknown;
  metadata?: Record<string, unknown>;
  ipAddress?: string | null;
  userAgent?: string | null;
}

const SECRET_KEY_PATTERN = /(password|secret|token|apikey|api_key|authorization)/i;

function redact(value: unknown): unknown {
  if (value === null || value === undefined) return value;
  if (typeof value !== 'object') return value;
  if (Array.isArray(value)) return value.map(redact);

  const out: Record<string, unknown> = {};
  for (const [key, val] of Object.entries(value as Record<string, unknown>)) {
    out[key] = SECRET_KEY_PATTERN.test(key) ? '[redacted]' : redact(val);
  }
  return out;
}

function toText(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  if (typeof value === 'string') return value.slice(0, 2000);
  try {
    return JSON.stringify(redact(value)).slice(0, 2000);
  } catch {
    return String(value).slice(0, 2000);
  }
}

export async function recordAudit(input: AuditInput): Promise<void> {
  try {
    await prisma.auditLog.create({
      data: {
        caseId: input.caseId ?? null,
        actorId: input.actor?.id ?? null,
        actorName: input.actor?.name ?? 'System',
        actorRole: input.actor?.role ?? 'SYSTEM',
        action: input.action,
        entityType: input.entityType ?? 'Case',
        entityId: input.entityId ?? null,
        summary: input.summary,
        previousValue: toText(input.previousValue),
        newValue: toText(input.newValue),
        metadataJson: stringifyJson(redact(input.metadata ?? {})),
        ipAddress: input.ipAddress ?? null,
        userAgent: input.userAgent?.slice(0, 400) ?? null,
      },
    });
  } catch (error) {
    // Never let audit logging break the user-facing action.
    console.error('[audit] failed to record entry', {
      action: input.action,
      caseId: input.caseId,
      error: error instanceof Error ? error.message : String(error),
    });
  }
}

/** Convenience wrappers for the most common events. */

export async function auditLogin(
  actor: AuditActor,
  meta: { ipAddress?: string | null; userAgent?: string | null; success: boolean },
): Promise<void> {
  await recordAudit({
    actor,
    action: meta.success ? AUDIT_ACTIONS.LOGIN : AUDIT_ACTIONS.LOGIN_FAILED,
    entityType: 'User',
    entityId: actor.id ?? null,
    summary: meta.success
      ? `${actor.name ?? 'User'} signed in`
      : `Failed sign-in attempt for ${actor.name ?? 'unknown account'}`,
    ipAddress: meta.ipAddress,
    userAgent: meta.userAgent,
  });
}

export async function auditUnauthorizedAccess(
  actor: AuditActor | null,
  resource: string,
  detail?: string,
): Promise<void> {
  await recordAudit({
    actor,
    action: AUDIT_ACTIONS.UNAUTHORIZED_ACCESS_ATTEMPT,
    entityType: 'Access',
    entityId: resource,
    summary: `Blocked an unauthorized access attempt on ${resource}`,
    metadata: { detail },
  });
}

export async function auditAiUnavailable(
  caseId: string,
  actor: AuditActor | null,
  detail: { capability: string; code: string },
): Promise<void> {
  await recordAudit({
    caseId,
    actor,
    action: AUDIT_ACTIONS.AI_UNAVAILABLE,
    summary: `AI processing unavailable during ${detail.capability} — manual review continues`,
    metadata: detail,
  });
}

/**
 * Fetch a case timeline for display. Newest first by default.
 * The audit log is the single source of the chronological history shown in the
 * case detail page's "Audit history" panel.
 */
export async function getCaseAuditTrail(caseId: string, limit = 200) {
  return prisma.auditLog.findMany({
    where: { caseId },
    orderBy: { createdAt: 'desc' },
    take: limit,
    include: { actor: { select: { fullName: true, roleKey: true } } },
  });
}

export async function getRecentAudit(filters: {
  actorId?: string;
  action?: string;
  caseId?: string;
  limit?: number;
} = {}) {
  return prisma.auditLog.findMany({
    where: {
      ...(filters.actorId ? { actorId: filters.actorId } : {}),
      ...(filters.action ? { action: filters.action } : {}),
      ...(filters.caseId ? { caseId: filters.caseId } : {}),
    },
    orderBy: { createdAt: 'desc' },
    take: filters.limit ?? 100,
    include: {
      actor: { select: { fullName: true, roleKey: true } },
      case: { select: { caseCode: true } },
    },
  });
}

export type RoleLabelMap = Record<RoleKey, string>;
