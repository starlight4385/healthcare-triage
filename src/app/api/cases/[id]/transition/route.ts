import 'server-only';

import { requireUser } from '@/lib/auth';
import { applyTransition } from '@/lib/caseFlow';
import { transitionSchema } from '@/lib/validation';
import { ok, parseBody, withApi, getClientIp, getUserAgent } from '@/lib/api';

/**
 * POST /api/cases/[id]/transition
 *
 * The single entry point for moving a case through the workflow.
 *
 * Everything the state machine needs is enforced inside applyTransition():
 *  - the transition must exist and must be legal from the case's current state
 *    (otherwise a 409 INVALID_TRANSITION, passed straight through by withApi);
 *  - the actor must hold the capability the transition declares;
 *  - the case must be inside the actor's facility scope;
 *  - a transition that requires a justification refuses to fire without one.
 *
 * No handler writes Case.status or Case.workflowState directly.
 */
export const POST = withApi(
  async (request: Request, { params }: { params: Promise<{ id: string }> }) => {
    const { id } = await params;
    const user = await requireUser();
    const body = await parseBody(request, transitionSchema);

    const result = await applyTransition({
      caseId: id,
      transitionId: body.transitionId,
      actor: user,
      reason: body.reason ?? null,
      notes: body.notes ?? null,
      findings: body.findings ?? null,
      decisionNote: body.decisionNote ?? null,
      timeSpentSeconds: body.timeSpentSeconds ?? null,
      followUp: body.followUp ?? null,
      ipAddress: getClientIp(request),
      userAgent: getUserAgent(request),
    });

    return ok({
      caseId: result.caseId,
      caseCode: result.caseCode,
      fromState: result.fromState,
      toState: result.toState,
      fromStatus: result.fromStatus,
      toStatus: result.toStatus,
      transition: {
        id: result.transition.id,
        label: result.transition.label,
        group: result.transition.group,
        auditAction: result.transition.auditAction,
      },
      reviewId: result.reviewId ?? null,
      followUpId: result.followUpId ?? null,
    });
  },
);

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
