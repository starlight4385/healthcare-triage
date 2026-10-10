import 'server-only';

import { prisma } from '@/lib/prisma';
import { canAccessCase, requireCapability, type AuthUser } from '@/lib/auth';
import { auditUnauthorizedAccess, recordAudit } from '@/lib/audit';
import { applyTransition } from '@/lib/caseFlow';
import { requestInfoSchema } from '@/lib/validation';
import { canRunTransition, getTransition } from '@/lib/workflow';
import { AUDIT_ACTIONS, ROLES, TRIAGE_CATEGORY, type WorkflowState } from '@/lib/constants';
import {
  badRequest,
  forbidden,
  invalidTransition,
  notFound,
  ok,
  parseBody,
  withApi,
  getClientIp,
  getUserAgent,
} from '@/lib/api';

/**
 * POST /api/cases/[id]/request-info
 *
 * Asks the patient (or a health worker) for the information a reviewer needs.
 *
 * Two things happen, in this order:
 *  1. The requested items are recorded as MissingInfoItem rows in REQUESTED
 *     state, so the request has a durable, trackable home.
 *  2. REQUEST_INFORMATION parks the case through applyTransition, which records
 *     the reviewer decision, the audit entry and the parked resume state.
 *
 * The transition is validated BEFORE any row is written, so an illegal request
 * leaves the case untouched.
 */

async function loadCase(user: AuthUser, caseId: string) {
  const caseRecord = await prisma.case.findUnique({
    where: { id: caseId },
    select: {
      id: true,
      caseCode: true,
      facilityId: true,
      workflowState: true,
      triageCategory: true,
      patient: { select: { id: true, userId: true, fullName: true } },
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
      'Information request made from outside the caller’s facility scope.',
    );
    throw forbidden('This case belongs to another facility.');
  }

  return caseRecord;
}

export const POST = withApi(
  async (request: Request, { params }: { params: Promise<{ id: string }> }) => {
    const { id } = await params;
    const user = await requireCapability('case:request-info');
    const body = await parseBody(request, requestInfoSchema);
    const actor = { id: user.id, name: user.fullName, role: user.roleKey };
    const caseRecord = await loadCase(user, id);
    const ipAddress = getClientIp(request);
    const userAgent = getUserAgent(request);

    // Fail before writing anything if the case cannot be parked right now.
    const transition = getTransition('REQUEST_INFORMATION');
    if (!transition) throw badRequest('The information request transition is not configured.');
    const availability = canRunTransition(
      transition,
      caseRecord.workflowState as WorkflowState,
      user.capabilities,
    );
    if (!availability.allowed) {
      throw invalidTransition(availability.reason ?? 'This case cannot accept an information request yet.');
    }

    const now = new Date();
    const existingItems = await prisma.missingInfoItem.findMany({ where: { caseId: id } });
    const byId = new Map(existingItems.map((item) => [item.id, item]));
    const byLabel = new Map(existingItems.map((item) => [item.label.trim().toLowerCase(), item]));

    const requested: { id: string; label: string; importance: string; status: string }[] = [];
    const skipped: { id: string; label: string; reason: string }[] = [];

    for (const item of body.items) {
      if (item.id && !byId.has(item.id)) {
        throw badRequest('One of the requested items does not belong to this case.');
      }
      const target = item.id ? byId.get(item.id) : byLabel.get(item.label.trim().toLowerCase());

      if (target && target.status === 'PROVIDED') {
        // Already answered: re-opening it would discard the record that it was
        // provided, so it is reported back instead.
        skipped.push({ id: target.id, label: target.label, reason: 'already-provided' });
        continue;
      }

      if (target) {
        const updated = await prisma.missingInfoItem.update({
          where: { id: target.id },
          data: {
            label: item.label,
            detail: item.detail ?? target.detail,
            importance: item.importance,
            status: 'REQUESTED',
            requestedFrom: body.targetRole,
            requestedAt: now,
          },
        });
        requested.push({
          id: updated.id,
          label: updated.label,
          importance: updated.importance,
          status: updated.status,
        });
      } else {
        const created = await prisma.missingInfoItem.create({
          data: {
            caseId: id,
            label: item.label,
            detail: item.detail ?? null,
            importance: item.importance,
            source: 'HUMAN',
            status: 'REQUESTED',
            requestedFrom: body.targetRole,
            requestedAt: now,
            createdById: user.id,
          },
        });
        requested.push({
          id: created.id,
          label: created.label,
          importance: created.importance,
          status: created.status,
        });
      }
    }

    const summaryOfItems = requested.map((item) => item.label).join('; ');
    const reason =
      body.note?.trim() ||
      `Additional information requested: ${summaryOfItems || 'see the missing information list'}`;

    const result = await applyTransition({
      caseId: id,
      transitionId: 'REQUEST_INFORMATION',
      actor: user,
      reason,
      notes: body.note ?? null,
      ipAddress,
      userAgent,
    });

    // Tell the people who have to act on it. A patient without a portal
    // account is reached through the health workers at the facility instead.
    const patientUserId = body.targetRole === 'PATIENT' ? caseRecord.patient.userId : null;
    const severity =
      caseRecord.triageCategory === TRIAGE_CATEGORY.URGENT ? 'HIGH' : 'NORMAL';

    if (patientUserId) {
      await prisma.notification.create({
        data: {
          userId: patientUserId,
          caseId: id,
          title: `More information needed for case ${caseRecord.caseCode}`,
          message: `${user.fullName} has asked for: ${summaryOfItems}. Please provide it through the patient portal.`,
          type: 'ACTION_REQUIRED',
          severity,
          link: `/portal/cases/${id}`,
        },
      });
    } else {
      await prisma.notification.create({
        data: {
          roleKey: ROLES.HEALTH_WORKER,
          facilityId: caseRecord.facilityId,
          caseId: id,
          title: `Information needed for case ${caseRecord.caseCode}`,
          message: `Please collect the following from the patient: ${summaryOfItems}.`,
          type: 'ACTION_REQUIRED',
          severity,
          link: `/cases/${id}`,
        },
      });
    }

    await recordAudit({
      caseId: id,
      actor,
      action: AUDIT_ACTIONS.MISSING_INFO_REQUESTED,
      entityType: 'MissingInfoItem',
      entityId: id,
      summary: `${user.fullName} requested ${requested.length} item(s) of information from the ${body.targetRole
        .replace(/_/g, ' ')
        .toLowerCase()}`,
      newValue: { items: requested },
      metadata: {
        requestedFrom: body.targetRole,
        note: body.note ?? null,
        skipped,
        transitionId: transition.id,
      },
      ipAddress,
      userAgent,
    });

    return ok({
      caseId: id,
      caseCode: result.caseCode,
      requestedItems: requested,
      skipped,
      transition: {
        id: result.transition.id,
        fromState: result.fromState,
        toState: result.toState,
        fromStatus: result.fromStatus,
        toStatus: result.toStatus,
      },
    });
  },
);

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
