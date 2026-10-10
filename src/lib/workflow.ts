import {
  AUDIT_ACTIONS,
  CASE_STATUS,
  DECISIONS,
  FINAL_ACTIONS,
  ROLES,
  TRIAGE_CATEGORY,
  WORKFLOW_SEQUENCE,
  workflowState,
  type AuditAction,
  type CaseStatus,
  type DecisionKey,
  type FinalAction,
  type RoleKey,
  type TriageCategory,
  type WorkflowState,
} from './constants';
import type { Capability } from './permissions';

/**
 * ============================================================================
 * CASE STATE MACHINE
 * ============================================================================
 * The workflow from the state-flow diagram is implemented as real application
 * state, not as conventions scattered across page components.
 *
 * Every transition declares:
 *   - the state it moves to, and the operator-visible status it produces
 *   - which capability may trigger it (never a hard-coded role check)
 *   - whether a human justification is mandatory
 *   - the audit action recorded when it fires
 *
 * `applyTransition()` (src/lib/caseFlow.ts) is the only code path permitted to
 * change `Case.workflowState` or `Case.status`, so an invalid jump is
 * impossible from the UI and is rejected server-side.
 */

export interface TransitionDef {
  id: string;
  from: WorkflowState[];
  /** Target state. Ignored when `resumeParked` is set. */
  to: WorkflowState;
  /**
   * When true, the target state is `Case.resumeState` (falling back to the
   * health-worker queue), so a request for information returns the case to
   * whichever reviewer asked for it.
   */
  resumeParked?: boolean;
  /** Operational status the queue shows after this transition. */
  status: CaseStatus;
  label: string;
  description: string;
  /** Capability required to trigger this transition. */
  requires: Capability;
  /** Decision recorded on the Review row, when the transition creates one. */
  decision?: DecisionKey;
  /** Human justification is mandatory and lands in the audit log. */
  requiresReason?: boolean;
  auditAction: AuditAction;
  /** Ordering hint for the action panel; lower shows first. */
  order: number;
  /** Priority lane for the action panel UI. */
  group: 'advance' | 'final' | 'exception';
}

const AWAITING = workflowState.AWAITING_INFORMATION;

export const TRANSITIONS: TransitionDef[] = [
  // ------------------------------------------------- intake ---------------
  {
    id: 'SUBMIT_CASE',
    from: [workflowState.PATIENT_INPUT],
    to: workflowState.CONSENT,
    status: CASE_STATUS.NEW,
    label: 'Submit case',
    description: 'Patient (or a health worker on their behalf) submits the information.',
    requires: 'case:create',
    auditAction: AUDIT_ACTIONS.PATIENT_SUBMITTED,
    order: 10,
    group: 'advance',
  },
  {
    id: 'RECORD_CONSENT',
    from: [workflowState.CONSENT],
    to: workflowState.PROCESSING,
    status: CASE_STATUS.PROCESSING,
    label: 'Record consent and start processing',
    description: 'Consent captured; the processing pipeline starts.',
    requires: 'case:create',
    auditAction: AUDIT_ACTIONS.CONSENT_RECORDED,
    order: 20,
    group: 'advance',
  },

  // ---------------------------------------------- AI pipeline -------------
  {
    id: 'START_AI_EXTRACTION',
    from: [workflowState.PROCESSING],
    to: workflowState.AI_EXTRACTION,
    status: CASE_STATUS.PROCESSING,
    label: 'Run information extraction',
    description: 'OCR, translation and Mistral extraction of structured information.',
    requires: 'ai:process',
    auditAction: AUDIT_ACTIONS.AI_PROCESSING_STARTED,
    order: 30,
    group: 'advance',
  },
  {
    id: 'COMPLETE_AI_EXTRACTION',
    from: [workflowState.PROCESSING, workflowState.AI_EXTRACTION],
    to: workflowState.TRIAGE_CLASSIFICATION,
    status: CASE_STATUS.PROCESSING,
    label: 'Complete extraction',
    description: 'Structured information is stored and ready for classification.',
    requires: 'ai:process',
    auditAction: AUDIT_ACTIONS.AI_EXTRACTION,
    order: 40,
    group: 'advance',
  },
  {
    id: 'COMPLETE_CLASSIFICATION',
    from: [workflowState.TRIAGE_CLASSIFICATION],
    to: workflowState.HEALTH_WORKER_REVIEW,
    status: CASE_STATUS.READY_FOR_REVIEW,
    label: 'Place in triage queue',
    description:
      'The rule engine assigns a workflow category and the case joins the health worker queue.',
    requires: 'ai:process',
    auditAction: AUDIT_ACTIONS.TRIAGE_CATEGORY_CHANGED,
    order: 50,
    group: 'advance',
  },

  // ----------------------------------- Health worker review --------------
  {
    id: 'HW_RECORD_SCREENING',
    from: [workflowState.HEALTH_WORKER_REVIEW],
    to: workflowState.HEALTH_WORKER_REVIEW,
    status: CASE_STATUS.READY_FOR_REVIEW,
    label: 'Record initial screening',
    description: 'Record vitals, observations and any corrected information.',
    requires: 'case:screening',
    auditAction: AUDIT_ACTIONS.REVIEW_COMPLETED,
    order: 60,
    group: 'advance',
  },
  {
    id: 'HW_FORWARD_TO_NURSE',
    from: [workflowState.HEALTH_WORKER_REVIEW],
    to: workflowState.NURSE_REVIEW,
    status: CASE_STATUS.UNDER_NURSE_REVIEW,
    label: 'Send for nurse approval',
    description:
      'Hand the case to a nurse. The nurse reviews and approves it before the case moves on.',
    requires: 'case:submit-to-nurse',
    decision: DECISIONS.FORWARD,
    auditAction: AUDIT_ACTIONS.REVIEW_COMPLETED,
    order: 70,
    group: 'advance',
  },
  {
    id: 'HW_FORWARD_TO_DOCTOR',
    from: [workflowState.HEALTH_WORKER_REVIEW],
    to: workflowState.DOCTOR_REVIEW,
    status: CASE_STATUS.UNDER_DOCTOR_REVIEW,
    label: 'Submit directly to doctor',
    description:
      'Skip the nurse step when facility configuration allows direct doctor review. A reason is required.',
    requires: 'case:submit-to-doctor',
    decision: DECISIONS.FORWARD,
    requiresReason: true,
    auditAction: AUDIT_ACTIONS.REVIEW_COMPLETED,
    order: 80,
    group: 'advance',
  },

  // ------------------------------------------ Nurse review ---------------
  {
    id: 'NURSE_RECORD_REVIEW',
    from: [workflowState.NURSE_REVIEW],
    to: workflowState.NURSE_REVIEW,
    status: CASE_STATUS.UNDER_NURSE_REVIEW,
    label: 'Record nurse review',
    description: 'Add findings, correct extracted information and update the triage note.',
    requires: 'case:nurse-review',
    auditAction: AUDIT_ACTIONS.REVIEW_COMPLETED,
    order: 90,
    group: 'advance',
  },
  {
    id: 'NURSE_FORWARD_TO_DOCTOR',
    from: [workflowState.NURSE_REVIEW],
    to: workflowState.DOCTOR_REVIEW,
    status: CASE_STATUS.UNDER_DOCTOR_REVIEW,
    label: 'Forward to doctor',
    description: 'Send the case for doctor review.',
    requires: 'case:submit-to-doctor',
    decision: DECISIONS.FORWARD,
    auditAction: AUDIT_ACTIONS.REVIEW_COMPLETED,
    order: 100,
    group: 'advance',
  },

  // ----------------------------------------- Doctor review ---------------
  {
    id: 'DOCTOR_RECORD_REVIEW',
    from: [workflowState.DOCTOR_REVIEW],
    to: workflowState.DOCTOR_REVIEW,
    status: CASE_STATUS.UNDER_DOCTOR_REVIEW,
    label: 'Add reviewer note',
    description:
      'Record a clinical/reviewer note. This platform does not diagnose — the note is the professional\'s own record.',
    requires: 'case:doctor-review',
    auditAction: AUDIT_ACTIONS.NOTE_CREATED,
    order: 110,
    group: 'advance',
  },
  {
    id: 'SEND_TO_OVERSIGHT',
    from: [workflowState.DOCTOR_REVIEW],
    to: workflowState.MEDICAL_OFFICER_OVERSIGHT,
    status: CASE_STATUS.UNDER_DOCTOR_REVIEW,
    label: 'Send for medical officer oversight',
    description: 'Route to facility oversight for monitoring and final action.',
    requires: 'case:oversight',
    decision: DECISIONS.FORWARD,
    auditAction: AUDIT_ACTIONS.REVIEW_COMPLETED,
    order: 120,
    group: 'advance',
  },
  {
    id: 'OVERSIGHT_RECORD',
    from: [workflowState.MEDICAL_OFFICER_OVERSIGHT],
    to: workflowState.MEDICAL_OFFICER_OVERSIGHT,
    status: CASE_STATUS.UNDER_DOCTOR_REVIEW,
    label: 'Record oversight note',
    description: 'Facility-level oversight note and monitoring action.',
    requires: 'case:oversight',
    auditAction: AUDIT_ACTIONS.NOTE_CREATED,
    order: 125,
    group: 'advance',
  },

  // ---------------------------------------- Final actions ----------------
  {
    id: 'PREPARE_REFERRAL',
    from: [
      workflowState.DOCTOR_REVIEW,
      workflowState.MEDICAL_OFFICER_OVERSIGHT,
      workflowState.NURSE_REVIEW,
    ],
    to: workflowState.FINAL_ACTION,
    status: CASE_STATUS.REFERRED,
    label: 'Prepare referral',
    description:
      'Draft a referral to a higher facility. The draft is AI-assisted but must be approved by a professional.',
    requires: 'case:refer',
    decision: DECISIONS.REFER,
    requiresReason: true,
    auditAction: AUDIT_ACTIONS.REFERRAL_CREATED,
    order: 130,
    group: 'final',
  },
  {
    id: 'CREATE_FOLLOW_UP',
    from: [
      workflowState.DOCTOR_REVIEW,
      workflowState.NURSE_REVIEW,
      workflowState.MEDICAL_OFFICER_OVERSIGHT,
      workflowState.HEALTH_WORKER_REVIEW,
    ],
    to: workflowState.FINAL_ACTION,
    status: CASE_STATUS.FOLLOW_UP,
    label: 'Create follow-up',
    description: 'Schedule a follow-up task and notify the care team.',
    requires: 'case:follow-up',
    decision: DECISIONS.FOLLOW_UP,
    requiresReason: true,
    auditAction: AUDIT_ACTIONS.FOLLOWUP_CREATED,
    order: 140,
    group: 'final',
  },
  {
    id: 'CONTINUE_AT_FACILITY',
    from: [workflowState.DOCTOR_REVIEW, workflowState.MEDICAL_OFFICER_OVERSIGHT],
    to: workflowState.FINAL_ACTION,
    status: CASE_STATUS.CONTINUE_AT_FACILITY,
    label: 'Continue at facility',
    description: 'The case continues to be managed at this facility.',
    requires: 'case:doctor-review',
    decision: DECISIONS.CLOSE,
    requiresReason: true,
    auditAction: AUDIT_ACTIONS.REVIEW_COMPLETED,
    order: 150,
    group: 'final',
  },
  {
    id: 'CLOSE_CASE',
    from: [
      workflowState.DOCTOR_REVIEW,
      workflowState.NURSE_REVIEW,
      workflowState.MEDICAL_OFFICER_OVERSIGHT,
      workflowState.FINAL_ACTION,
    ],
    to: workflowState.CLOSED,
    status: CASE_STATUS.CLOSED,
    label: 'Close case',
    description: 'Mark the case complete. All history is retained and stays readable.',
    requires: 'case:close',
    decision: DECISIONS.CLOSE,
    requiresReason: true,
    auditAction: AUDIT_ACTIONS.CASE_CLOSED,
    order: 160,
    group: 'final',
  },

  // ------------------------------ Alternate / exception paths ------------
  {
    id: 'REQUEST_INFORMATION',
    from: [
      workflowState.HEALTH_WORKER_REVIEW,
      workflowState.NURSE_REVIEW,
      workflowState.DOCTOR_REVIEW,
      workflowState.MEDICAL_OFFICER_OVERSIGHT,
    ],
    to: AWAITING,
    status: CASE_STATUS.AWAITING_INFORMATION,
    label: 'Request information',
    description:
      'Ask the patient or health worker for missing information. The case leaves the review queue until it is provided.',
    requires: 'case:request-info',
    decision: DECISIONS.REQUEST_INFO,
    requiresReason: true,
    auditAction: AUDIT_ACTIONS.MISSING_INFO_REQUESTED,
    order: 170,
    group: 'exception',
  },
  {
    id: 'RESUME_AFTER_INFORMATION',
    from: [AWAITING],
    to: workflowState.HEALTH_WORKER_REVIEW,
    resumeParked: true,
    status: CASE_STATUS.READY_FOR_REVIEW,
    label: 'Re-enter review',
    description:
      'Information provided — the case returns to the reviewer who asked for it. Nothing recorded earlier is lost.',
    requires: 'case:add-information',
    auditAction: AUDIT_ACTIONS.INFORMATION_ADDED,
    order: 180,
    group: 'advance',
  },
  {
    id: 'ESCALATE',
    from: [
      workflowState.HEALTH_WORKER_REVIEW,
      workflowState.NURSE_REVIEW,
      workflowState.DOCTOR_REVIEW,
      workflowState.MEDICAL_OFFICER_OVERSIGHT,
      AWAITING,
    ],
    to: workflowState.DOCTOR_REVIEW,
    status: CASE_STATUS.UNDER_DOCTOR_REVIEW,
    label: 'Escalate to doctor',
    description: 'Jump the queue and route straight to a doctor. A reason is required.',
    requires: 'case:escalate',
    decision: DECISIONS.ESCALATE,
    requiresReason: true,
    auditAction: AUDIT_ACTIONS.CASE_ESCALATED,
    order: 190,
    group: 'exception',
  },
  {
    id: 'REOPEN_CASE',
    from: [workflowState.CLOSED, workflowState.FINAL_ACTION],
    to: workflowState.DOCTOR_REVIEW,
    status: CASE_STATUS.UNDER_DOCTOR_REVIEW,
    label: 'Reopen case',
    description:
      'Reopen a closed case. The original closure stays in history — nothing is erased.',
    requires: 'case:reopen',
    decision: DECISIONS.REOPEN,
    requiresReason: true,
    auditAction: AUDIT_ACTIONS.CASE_REOPENED,
    order: 200,
    group: 'exception',
  },
];

// ---------------------------------------------------------------------------

export function transitionsFrom(state: WorkflowState): TransitionDef[] {
  return TRANSITIONS.filter((t) => t.from.includes(state)).sort((a, b) => a.order - b.order);
}

export function getTransition(id: string): TransitionDef | undefined {
  return TRANSITIONS.find((t) => t.id === id);
}

/** Resolve the concrete target state for a transition, honouring resumeState. */
export function resolveTargetState(
  transition: TransitionDef,
  resumeState: string | null | undefined,
): WorkflowState {
  if (transition.resumeParked) {
    return isWorkflowState(resumeState) && resumeState !== AWAITING
      ? resumeState
      : workflowState.HEALTH_WORKER_REVIEW;
  }
  return transition.to;
}

const ALL_STATES: string[] = Object.values(workflowState);

export function isWorkflowState(value: unknown): value is WorkflowState {
  return typeof value === 'string' && ALL_STATES.includes(value);
}

export function canRunTransition(
  transition: TransitionDef,
  state: WorkflowState,
  capabilities: readonly string[],
): { allowed: boolean; reason?: string } {
  if (!transition.from.includes(state)) {
    return {
      allowed: false,
      reason: `Not available while the case is at the ${state.replace(/_/g, ' ').toLowerCase()} stage.`,
    };
  }
  if (!capabilities.includes(transition.requires)) {
    return { allowed: false, reason: 'Your role does not have permission to perform this action.' };
  }
  return { allowed: true };
}

/** Workflow states that mean the case is finished and archived. */
export const TERMINAL_STATES: WorkflowState[] = [workflowState.CLOSED];

export function isTerminal(state: WorkflowState): boolean {
  return TERMINAL_STATES.includes(state);
}

/**
 * Triage categories are ordered. A rule-engine result and an AI suggestion are
 * merged by taking the more cautious (higher) of the two — the AI can never
 * lower a category that the deterministic safety layer raised.
 */
export const CATEGORY_RANK: Record<TriageCategory, number> = {
  URGENT: 5,
  ORANGE: 4,
  REVIEW: 3,
  REFERRAL: 2,
  ROUTINE: 1,
};

export function maxCategory(a: TriageCategory, b: TriageCategory): TriageCategory {
  return CATEGORY_RANK[a] >= CATEGORY_RANK[b] ? a : b;
}

export const CATEGORY_TO_PRIORITY: Record<TriageCategory, number> = {
  URGENT: 1,
  ORANGE: 2,
  REVIEW: 3,
  ROUTINE: 4,
  REFERRAL: 5,
};

export const FINAL_ACTION_TO_STATUS: Record<FinalAction, CaseStatus> = {
  [FINAL_ACTIONS.FOLLOW_UP]: CASE_STATUS.FOLLOW_UP,
  [FINAL_ACTIONS.CONTINUE_AT_FACILITY]: CASE_STATUS.CONTINUE_AT_FACILITY,
  [FINAL_ACTIONS.REFERRAL]: CASE_STATUS.REFERRED,
  [FINAL_ACTIONS.CLOSE_CASE]: CASE_STATUS.CLOSED,
};

/** Which role owns a case at a given workflow state. */
export const STATE_OWNER_ROLE: Partial<Record<WorkflowState, RoleKey>> = {
  HEALTH_WORKER_REVIEW: ROLES.HEALTH_WORKER,
  NURSE_REVIEW: ROLES.NURSE,
  DOCTOR_REVIEW: ROLES.DOCTOR,
  MEDICAL_OFFICER_OVERSIGHT: ROLES.MEDICAL_OFFICER,
};

/** Progress index for the stepper; -1 for off-path (parked) states. */
export function sequenceIndex(state: WorkflowState): number {
  if (state === AWAITING) return -1;
  if (state === workflowState.CLOSED) return WORKFLOW_SEQUENCE.length;
  return WORKFLOW_SEQUENCE.indexOf(state);
}

export function defaultCategoryFromFlags(
  hasCritical: boolean,
  hasModerate: boolean,
): TriageCategory {
  if (hasCritical) return TRIAGE_CATEGORY.URGENT;
  if (hasModerate) return TRIAGE_CATEGORY.REVIEW;
  return TRIAGE_CATEGORY.ROUTINE;
}
