import { ROLES, type RoleKey } from './constants';

/**
 * Capability-based access control.
 *
 * Routes and API handlers never branch on `role === 'DOCTOR'`. They ask
 * `can(role, 'case:refer')`. Two payoffs:
 *   1. The admin permission editor can change behaviour without a code change
 *      (Permissions are seeded per role and stored in the Role table).
 *   2. There is exactly one place to audit "who is allowed to do what".
 */
export const CAPABILITIES = {
  // Case lifecycle
  'case:create': 'Create patient cases',
  'case:read:facility': 'View cases at own facility',
  'case:read:all': 'View cases across all facilities',
  'case:update:demographics': 'Edit patient demographic details',
  'case:add-information': 'Add information to a case',
  'case:correct-ai': 'Correct AI-extracted information',
  'case:screening': 'Record initial screening at intake',
  'case:submit-to-nurse': 'Submit a screened case to a nurse',
  'case:submit-to-doctor': 'Submit a case directly to a doctor',
  'case:nurse-review': 'Record a nurse review',
  'case:doctor-review': 'Record a doctor review',
  'case:change-triage': 'Change the triage category or priority',
  'case:request-info': 'Request additional information',
  'case:escalate': 'Escalate a case',
  'case:refer': 'Prepare a referral',
  'case:approve-referral': 'Approve and send a referral',
  'case:follow-up': 'Create a follow-up',
  'case:close': 'Close a case',
  'case:reopen': 'Reopen a closed case',
  'case:oversight': 'Medical officer oversight actions',
  'case:assign': 'Assign or reassign a case',
  'case:acknowledge-flag': 'Acknowledge urgency flags',

  // AI + processing
  'ai:process': 'Run AI-assisted processing',
  'ai:accept': 'Accept or edit AI-assisted output',
  'ocr:run': 'Run OCR on an uploaded report',
  'voice:transcribe': 'Transcribe voice input',

  // Insights and governance
  'analytics:read': 'View aggregated facility analytics',
  'audit:read': 'View audit logs',
  'notification:read': 'View own notifications',

  // Administration
  'user:manage': 'Create, disable and assign users',
  'facility:manage': 'Manage facilities',
  'role:manage': 'Manage role permissions',
  'settings:manage': 'Manage system settings',
} as const;

export type Capability = keyof typeof CAPABILITIES;
export const ALL_CAPABILITIES = Object.keys(CAPABILITIES) as Capability[];

export const CAPABILITY_GROUPS: { group: string; items: Capability[] }[] = [
  {
    group: 'Case lifecycle',
    items: [
      'case:create',
      'case:read:facility',
      'case:read:all',
      'case:update:demographics',
      'case:add-information',
      'case:correct-ai',
      'case:screening',
      'case:submit-to-nurse',
      'case:submit-to-doctor',
      'case:nurse-review',
      'case:doctor-review',
      'case:change-triage',
      'case:request-info',
      'case:escalate',
      'case:refer',
      'case:approve-referral',
      'case:follow-up',
      'case:close',
      'case:reopen',
      'case:oversight',
      'case:assign',
      'case:acknowledge-flag',
    ],
  },
  {
    group: 'AI and processing',
    items: ['ai:process', 'ai:accept', 'ocr:run', 'voice:transcribe'],
  },
  {
    group: 'Insights and governance',
    items: ['analytics:read', 'audit:read', 'notification:read'],
  },
  {
    group: 'Administration',
    items: ['user:manage', 'facility:manage', 'role:manage', 'settings:manage'],
  },
];

/**
 * Patient capabilities — deliberately empty of any case-creation power.
 *
 * As of the 2026-10-09 workflow change, tickets are created EXCLUSIVELY by
 * health workers (assisted intake at the camp/clinic), and a nurse approves
 * each case by reviewing it. Patients no longer self-submit and no longer
 * have a portal: the PATIENT role remains in the data model for historical
 * rows, but a signed-in patient can do nothing through the UI. Every case
 * route still understands patient ownership so legacy rows stay readable
 * from the staff side.
 */
const PATIENT: Capability[] = ['notification:read'];

const HW: Capability[] = [
  'case:create',
  'case:read:facility',
  'case:update:demographics',
  'case:add-information',
  'case:correct-ai',
  'case:screening',
  'case:submit-to-nurse',
  'case:submit-to-doctor',
  'case:change-triage',
  'case:request-info',
  'case:escalate',
  'case:acknowledge-flag',
  'ai:process',
  'ai:accept',
  'ocr:run',
  'voice:transcribe',
  'notification:read',
];

const NURSE: Capability[] = [
  'case:read:facility',
  'case:add-information',
  'case:correct-ai',
  'case:nurse-review',
  'case:change-triage',
  'case:request-info',
  'case:escalate',
  'case:submit-to-doctor',
  'case:follow-up',
  'case:acknowledge-flag',
  'ai:process',
  'ai:accept',
  'ocr:run',
  'notification:read',
];

const DOCTOR: Capability[] = [
  'case:read:facility',
  'case:add-information',
  'case:correct-ai',
  'case:doctor-review',
  'case:change-triage',
  'case:request-info',
  'case:escalate',
  'case:refer',
  'case:approve-referral',
  'case:follow-up',
  'case:close',
  'case:reopen',
  'case:acknowledge-flag',
  'ai:process',
  'ai:accept',
  'ocr:run',
  'notification:read',
];

const MEDICAL_OFFICER: Capability[] = [
  'case:read:all',
  'case:add-information',
  'case:oversight',
  'case:assign',
  'case:escalate',
  'case:change-triage',
  'case:refer',
  'case:approve-referral',
  'case:follow-up',
  'case:close',
  'case:acknowledge-flag',
  'analytics:read',
  'audit:read',
  'notification:read',
];

const SYSTEM_ADMIN: Capability[] = [
  'case:read:all',
  'analytics:read',
  'audit:read',
  'user:manage',
  'facility:manage',
  'role:manage',
  'settings:manage',
  'notification:read',
];

/**
 * Default capability set per role. Seeded into the Role table; the admin
 * permissions screen writes back here so behaviour can be tuned at runtime.
 */
export const DEFAULT_ROLE_CAPABILITIES: Record<RoleKey, Capability[]> = {
  PATIENT,
  HEALTH_WORKER: HW,
  NURSE,
  DOCTOR,
  MEDICAL_OFFICER,
  SYSTEM_ADMIN,
};

export function can(capabilities: readonly string[], capability: Capability): boolean {
  return capabilities.includes(capability);
}

export function canAny(capabilities: readonly string[], required: Capability[]): boolean {
  return required.some((c) => capabilities.includes(c));
}

export function canAll(capabilities: readonly string[], required: Capability[]): boolean {
  return required.every((c) => capabilities.includes(c));
}

/**
 * Roles that may be assigned a case, in escalation order. Used by the case
 * action panel and by the workflow state machine.
 */
export const REVIEW_STAGE_ORDER: RoleKey[] = [
  ROLES.HEALTH_WORKER,
  ROLES.NURSE,
  ROLES.DOCTOR,
  ROLES.MEDICAL_OFFICER,
];

export function nextStageRole(role: RoleKey): RoleKey | null {
  const idx = REVIEW_STAGE_ORDER.indexOf(role);
  if (idx < 0 || idx >= REVIEW_STAGE_ORDER.length - 1) return null;
  return REVIEW_STAGE_ORDER[idx + 1];
}
