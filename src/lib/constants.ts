/**
 * Single source of truth for every enum-like value in the system.
 *
 * The database stores these as plain strings (SQLite has no native enums, and
 * keeping them as strings means the same schema works unchanged on PostgreSQL).
 * Zod schemas in `src/lib/validation.ts` enforce these values on every write,
 * so the app-layer guarantee is as strong as a DB enum.
 */

export const ROLES = {
  PATIENT: 'PATIENT',
  HEALTH_WORKER: 'HEALTH_WORKER',
  NURSE: 'NURSE',
  DOCTOR: 'DOCTOR',
  MEDICAL_OFFICER: 'MEDICAL_OFFICER',
  SYSTEM_ADMIN: 'SYSTEM_ADMIN',
} as const;
export type RoleKey = (typeof ROLES)[keyof typeof ROLES];
export const ALL_ROLES = Object.values(ROLES) as RoleKey[];

export const ROLE_LABELS: Record<RoleKey, string> = {
  PATIENT: 'Patient',
  HEALTH_WORKER: 'Health Worker',
  NURSE: 'Nurse',
  DOCTOR: 'Doctor',
  MEDICAL_OFFICER: 'Medical Officer',
  SYSTEM_ADMIN: 'System Administrator',
};

/** Roles that work inside the clinical dashboard shell. */
export const STAFF_ROLES: RoleKey[] = [
  ROLES.HEALTH_WORKER,
  ROLES.NURSE,
  ROLES.DOCTOR,
  ROLES.MEDICAL_OFFICER,
  ROLES.SYSTEM_ADMIN,
];

export const ROLE_HOME: Record<RoleKey, string> = {
  PATIENT: '/portal',
  HEALTH_WORKER: '/dashboard',
  NURSE: '/dashboard',
  DOCTOR: '/dashboard',
  MEDICAL_OFFICER: '/dashboard',
  SYSTEM_ADMIN: '/dashboard',
};

// ---------------------------------------------------------------- Clinical --

/**
 * Workflow / priority categories. These are operational buckets that route a
 * case to the right human — they are explicitly NOT medical diagnoses.
 */
export const TRIAGE_CATEGORY = {
  URGENT: 'URGENT',
  ORANGE: 'ORANGE',
  REVIEW: 'REVIEW',
  ROUTINE: 'ROUTINE',
  REFERRAL: 'REFERRAL',
} as const;
export type TriageCategory = (typeof TRIAGE_CATEGORY)[keyof typeof TRIAGE_CATEGORY];

export const TRIAGE_CATEGORY_META: Record<
  TriageCategory,
  {
    label: string;
    description: string;
    priority: number;
    tone: ToneKey;
    color: string;
    emoji: string;
    responseTime: string;
    targetUnit: string;
    assignedDoctor: string;
    isEmergency: boolean;
    routingTrack: 'EMERGENCY_DEPARTMENT' | 'OPD_QUEUE_TRIAGE';
  }
> = {
  URGENT: {
    label: 'Immediate',
    description: 'Life-threatening emergency (< 5 min). Directly routed to Emergency Department (Bypasses OPD).',
    priority: 1,
    tone: 'urgent',
    color: 'Red',
    emoji: '🔴',
    responseTime: '< 5 min',
    targetUnit: 'Emergency Department',
    assignedDoctor: 'Emergency Medical Team',
    isEmergency: true,
    routingTrack: 'EMERGENCY_DEPARTMENT',
  },
  ORANGE: {
    label: 'Very Urgent',
    description: 'Very urgent acute condition (< 15 min). Directly routed to Emergency Department (Bypasses OPD).',
    priority: 2,
    tone: 'orange',
    color: 'Orange',
    emoji: '🟠',
    responseTime: '< 15 min',
    targetUnit: 'Emergency Department',
    assignedDoctor: 'Emergency Medical Team',
    isEmergency: true,
    routingTrack: 'EMERGENCY_DEPARTMENT',
  },
  REVIEW: {
    label: 'Urgent Review',
    description: 'Urgent clinical evaluation (30–60 min). Routed to OPD Queue Triage (Priority).',
    priority: 3,
    tone: 'review',
    color: 'Yellow',
    emoji: '🟡',
    responseTime: '30–60 min',
    targetUnit: 'OPD Queue Triage (Priority)',
    assignedDoctor: 'Dr. Anjali Menon (OPD Clinician)',
    isEmergency: false,
    routingTrack: 'OPD_QUEUE_TRIAGE',
  },
  ROUTINE: {
    label: 'Routine',
    description: 'Routine primary care (within 4 hrs). Routed to OPD Queue Triage (Standard).',
    priority: 4,
    tone: 'routine',
    color: 'Green',
    emoji: '🟢',
    responseTime: 'Within 4 hrs',
    targetUnit: 'OPD Queue Triage (Standard)',
    assignedDoctor: 'Dr. Anjali Menon (OPD Clinician)',
    isEmergency: false,
    routingTrack: 'OPD_QUEUE_TRIAGE',
  },
  REFERRAL: {
    label: 'Referral',
    description: 'Elective specialist referral. Routed to OPD Queue Triage (Elective / Fast-track).',
    priority: 5,
    tone: 'referral',
    color: 'Blue',
    emoji: '🔵',
    responseTime: 'Elective',
    targetUnit: 'OPD Queue Triage (Elective / Fast-track)',
    assignedDoctor: 'Dr. Anjali Menon (OPD Clinician)',
    isEmergency: false,
    routingTrack: 'OPD_QUEUE_TRIAGE',
  },
};

export const CASE_STATUS = {
  NEW: 'NEW',
  PROCESSING: 'PROCESSING',
  AWAITING_INFORMATION: 'AWAITING_INFORMATION',
  READY_FOR_REVIEW: 'READY_FOR_REVIEW',
  UNDER_NURSE_REVIEW: 'UNDER_NURSE_REVIEW',
  UNDER_DOCTOR_REVIEW: 'UNDER_DOCTOR_REVIEW',
  REFERRED: 'REFERRED',
  FOLLOW_UP: 'FOLLOW_UP',
  CONTINUE_AT_FACILITY: 'CONTINUE_AT_FACILITY',
  CLOSED: 'CLOSED',
} as const;
export type CaseStatus = (typeof CASE_STATUS)[keyof typeof CASE_STATUS];

export const CASE_STATUS_META: Record<CaseStatus, { label: string; tone: ToneKey }> = {
  NEW: { label: 'New', tone: 'new' },
  PROCESSING: { label: 'Processing', tone: 'processing' },
  AWAITING_INFORMATION: { label: 'Awaiting Information', tone: 'warning' },
  READY_FOR_REVIEW: { label: 'Ready for Review', tone: 'review' },
  UNDER_NURSE_REVIEW: { label: 'Under Nurse Review', tone: 'indigo' },
  UNDER_DOCTOR_REVIEW: { label: 'Under Doctor Review', tone: 'indigo' },
  REFERRED: { label: 'Referred', tone: 'referral' },
  FOLLOW_UP: { label: 'Follow-up', tone: 'followup' },
  CONTINUE_AT_FACILITY: { label: 'Continue at Facility', tone: 'routine' },
  CLOSED: { label: 'Closed', tone: 'closed' },
};

/** Queue columns that represent an open, active case. */
export const OPEN_STATUSES: CaseStatus[] = [
  CASE_STATUS.NEW,
  CASE_STATUS.PROCESSING,
  CASE_STATUS.AWAITING_INFORMATION,
  CASE_STATUS.READY_FOR_REVIEW,
  CASE_STATUS.UNDER_NURSE_REVIEW,
  CASE_STATUS.UNDER_DOCTOR_REVIEW,
];

export const workflowState = {
  START: 'START',
  PATIENT_INPUT: 'PATIENT_INPUT',
  CONSENT: 'CONSENT',
  PROCESSING: 'PROCESSING',
  AI_EXTRACTION: 'AI_EXTRACTION',
  TRIAGE_CLASSIFICATION: 'TRIAGE_CLASSIFICATION',
  HEALTH_WORKER_REVIEW: 'HEALTH_WORKER_REVIEW',
  NURSE_REVIEW: 'NURSE_REVIEW',
  DOCTOR_REVIEW: 'DOCTOR_REVIEW',
  MEDICAL_OFFICER_OVERSIGHT: 'MEDICAL_OFFICER_OVERSIGHT',
  /**
   * Parked state: a reviewer has asked for more information and the case waits
   * for the patient / health worker. `Case.resumeState` remembers where to put
   * the case back so a request from the doctor returns to the doctor.
   */
  AWAITING_INFORMATION: 'AWAITING_INFORMATION',
  FINAL_ACTION: 'FINAL_ACTION',
  CLOSED: 'CLOSED',
} as const;
export type WorkflowState = (typeof workflowState)[keyof typeof workflowState];

export const WORKFLOW_STATE_LABELS: Record<WorkflowState, string> = {
  START: 'Start',
  PATIENT_INPUT: 'Patient Input',
  CONSENT: 'Consent',
  PROCESSING: 'Processing',
  AI_EXTRACTION: 'AI Extraction',
  TRIAGE_CLASSIFICATION: 'Triage Classification',
  HEALTH_WORKER_REVIEW: 'Health Worker Review',
  NURSE_REVIEW: 'Nurse Review',
  DOCTOR_REVIEW: 'Doctor Review',
  MEDICAL_OFFICER_OVERSIGHT: 'Medical Officer Oversight',
  AWAITING_INFORMATION: 'Awaiting Information',
  FINAL_ACTION: 'Final Action',
  CLOSED: 'Closed',
};

/** Ordered list used to render the workflow stepper. */
export const WORKFLOW_SEQUENCE: WorkflowState[] = [
  'PATIENT_INPUT',
  'CONSENT',
  'PROCESSING',
  'AI_EXTRACTION',
  'TRIAGE_CLASSIFICATION',
  'HEALTH_WORKER_REVIEW',
  'NURSE_REVIEW',
  'DOCTOR_REVIEW',
  'MEDICAL_OFFICER_OVERSIGHT',
  'FINAL_ACTION',
];

export const FINAL_ACTIONS = {
  FOLLOW_UP: 'FOLLOW_UP',
  CONTINUE_AT_FACILITY: 'CONTINUE_AT_FACILITY',
  REFERRAL: 'REFERRAL',
  CLOSE_CASE: 'CLOSE_CASE',
} as const;
export type FinalAction = (typeof FINAL_ACTIONS)[keyof typeof FINAL_ACTIONS];

export const FINAL_ACTION_LABELS: Record<FinalAction, string> = {
  FOLLOW_UP: 'Follow-up',
  CONTINUE_AT_FACILITY: 'Continue at facility',
  REFERRAL: 'Referral to higher facility',
  CLOSE_CASE: 'Close case',
};

// ---------------------------------------------------------------- Urgency --

export const URGENCY_SEVERITY = {
  CRITICAL: 'CRITICAL',
  HIGH: 'HIGH',
  MODERATE: 'MODERATE',
} as const;
export type UrgencySeverity = (typeof URGENCY_SEVERITY)[keyof typeof URGENCY_SEVERITY];

export const URGENCY_SEVERITY_TONE: Record<UrgencySeverity, ToneKey> = {
  CRITICAL: 'critical',
  HIGH: 'urgent',
  MODERATE: 'warning',
};

export const FLAG_SOURCE = {
  RULE_ENGINE: 'RULE_ENGINE',
  AI_ASSISTED: 'AI_ASSISTED',
} as const;
export type FlagSource = (typeof FLAG_SOURCE)[keyof typeof FLAG_SOURCE];

// ------------------------------------------------------------- Provenance --

/** Where a piece of case information came from. Drives the provenance badges. */
export const SOURCE = {
  PATIENT: 'PATIENT',
  AI_EXTRACTION: 'AI_EXTRACTION',
  HEALTH_WORKER: 'HEALTH_WORKER',
  NURSE: 'NURSE',
  DOCTOR: 'DOCTOR',
  MEDICAL_OFFICER: 'MEDICAL_OFFICER',
} as const;
export type SourceKey = (typeof SOURCE)[keyof typeof SOURCE];

export const SOURCE_LABELS: Record<string, string> = {
  PATIENT: 'Patient-reported',
  AI_EXTRACTION: 'AI-extracted — verify',
  HEALTH_WORKER: 'Health worker',
  NURSE: 'Nurse',
  DOCTOR: 'Doctor',
  MEDICAL_OFFICER: 'Medical officer',
};

// ------------------------------------------------------------- Facilities --

export const FACILITY_TYPES = {
  GOVERNMENT_HOSPITAL: 'GOVERNMENT_HOSPITAL',
  PHC: 'PHC',
  CAMPUS_CLINIC: 'CAMPUS_CLINIC',
  INDUSTRIAL_HEALTH_UNIT: 'INDUSTRIAL_HEALTH_UNIT',
  COMPANY_CLINIC: 'COMPANY_CLINIC',
  PUBLIC_HEALTH_CAMP: 'PUBLIC_HEALTH_CAMP',
} as const;
export type FacilityType = (typeof FACILITY_TYPES)[keyof typeof FACILITY_TYPES];

export const FACILITY_TYPE_LABELS: Record<FacilityType, string> = {
  GOVERNMENT_HOSPITAL: 'Government Hospital',
  PHC: 'Primary Health Centre',
  CAMPUS_CLINIC: 'Campus Health Centre',
  INDUSTRIAL_HEALTH_UNIT: 'Industrial Health Unit',
  COMPANY_CLINIC: 'Company Clinic',
  PUBLIC_HEALTH_CAMP: 'Public Health Camp',
};

export const FACILITY_LEVELS = {
  PRIMARY: 'PRIMARY',
  SECONDARY: 'SECONDARY',
  TERTIARY: 'TERTIARY',
} as const;
export type FacilityLevel = (typeof FACILITY_LEVELS)[keyof typeof FACILITY_LEVELS];

// ------------------------------------------------------------- Languages --

export const LANGUAGES = {
  en: { label: 'English', native: 'English', locale: 'en-IN', speech: 'en-IN' },
  hi: { label: 'Hindi', native: 'हिन्दी', locale: 'hi-IN', speech: 'hi-IN' },
  or: { label: 'Odia', native: 'ଓଡ଼ିଆ', locale: 'or-IN', speech: 'or-IN' },
  bn: { label: 'Bengali', native: 'বাংলা', locale: 'bn-IN', speech: 'bn-IN' },
  mr: { label: 'Marathi', native: 'मराठी', locale: 'mr-IN', speech: 'mr-IN' },
  ta: { label: 'Tamil', native: 'தமிழ்', locale: 'ta-IN', speech: 'ta-IN' },
  te: { label: 'Telugu', native: 'తెలుగు', locale: 'te-IN', speech: 'te-IN' },
  kn: { label: 'Kannada', native: 'ಕನ್ನಡ', locale: 'kn-IN', speech: 'kn-IN' },
  gu: { label: 'Gujarati', native: 'ગુજરાતી', locale: 'gu-IN', speech: 'gu-IN' },
  pa: { label: 'Punjabi', native: 'ਪੰਜਾਬੀ', locale: 'pa-IN', speech: 'pa-IN' },
} as const;

export type LanguageCode = keyof typeof LANGUAGES;

export const LANGUAGE_CODES = Object.keys(LANGUAGES) as LanguageCode[];

export function languageLabel(code: string, native = false): string {
  const entry = (LANGUAGES as Record<string, { label: string; native: string }>)[code];
  if (!entry) return code.toUpperCase();
  return native ? entry.native : entry.label;
}

// ------------------------------------------------------------------ Cases --

export const REPORT_KINDS = {
  LAB_REPORT: 'Lab report',
  IMAGE: 'Image / photo',
  PRESCRIPTION: 'Prescription',
  DISCHARGE_SUMMARY: 'Discharge summary',
  OTHER: 'Other document',
} as const;

export const OCR_STATUS = {
  PENDING: 'PENDING',
  SUCCESS: 'SUCCESS',
  FAILED: 'FAILED',
  UNAVAILABLE: 'UNAVAILABLE',
} as const;

export const AI_REVIEW_BANNER = 'AI-generated — requires human review';
export const AI_ASSISTED_LABEL = 'AI-assisted';
export const AI_UNAVAILABLE_MESSAGE =
  'AI processing is temporarily unavailable. Please continue with manual review.';
export const TRIAGE_DISCLAIMER =
  'Educational prototype for triage-support purposes only. This system does not diagnose, prescribe treatment, or replace qualified healthcare professionals.';
export const URGENCY_SIGNAL_STATEMENT =
  'Urgency signal detected — requires qualified professional review.';

export const DECISIONS = {
  FORWARD: 'FORWARD',
  REQUEST_INFO: 'REQUEST_INFO',
  REFER: 'REFER',
  FOLLOW_UP: 'FOLLOW_UP',
  CLOSE: 'CLOSE',
  ESCALATE: 'ESCALATE',
  REOPEN: 'REOPEN',
  ACKNOWLEDGE: 'ACKNOWLEDGE',
} as const;
export type DecisionKey = (typeof DECISIONS)[keyof typeof DECISIONS];

export const DECISION_LABELS: Record<DecisionKey, string> = {
  FORWARD: 'Forward to next reviewer',
  REQUEST_INFO: 'Request more information',
  REFER: 'Prepare referral',
  FOLLOW_UP: 'Create follow-up',
  CLOSE: 'Close case',
  ESCALATE: 'Escalate',
  REOPEN: 'Reopen case',
  ACKNOWLEDGE: 'Acknowledge',
};

export const AUDIT_ACTIONS = {
  LOGIN: 'LOGIN',
  LOGOUT: 'LOGOUT',
  LOGIN_FAILED: 'LOGIN_FAILED',
  UNAUTHORIZED_ACCESS_ATTEMPT: 'UNAUTHORIZED_ACCESS_ATTEMPT',
  CASE_CREATED: 'CASE_CREATED',
  PATIENT_SUBMITTED: 'PATIENT_SUBMITTED',
  CONSENT_RECORDED: 'CONSENT_RECORDED',
  AI_PROCESSING_STARTED: 'AI_PROCESSING_STARTED',
  AI_EXTRACTION: 'AI_EXTRACTION',
  AI_SUMMARY_GENERATED: 'AI_SUMMARY_GENERATED',
  AI_SUMMARY_EDITED: 'AI_SUMMARY_EDITED',
  AI_SUMMARY_ACCEPTED: 'AI_SUMMARY_ACCEPTED',
  AI_UNAVAILABLE: 'AI_UNAVAILABLE',
  TRANSLATION_COMPLETED: 'TRANSLATION_COMPLETED',
  VOICE_TRANSCRIBED: 'VOICE_TRANSCRIBED',
  OCR_COMPLETED: 'OCR_COMPLETED',
  OCR_FAILED: 'OCR_FAILED',
  REPORT_UPLOADED: 'REPORT_UPLOADED',
  INFORMATION_ADDED: 'INFORMATION_ADDED',
  INFORMATION_CORRECTED: 'INFORMATION_CORRECTED',
  MISSING_INFO_REQUESTED: 'MISSING_INFO_REQUESTED',
  FOLLOWUP_QUESTION_ASKED: 'FOLLOWUP_QUESTION_ASKED',
  QUESTION_ANSWERED: 'QUESTION_ANSWERED',
  NOTE_CREATED: 'NOTE_CREATED',
  REVIEW_COMPLETED: 'REVIEW_COMPLETED',
  TRIAGE_CATEGORY_CHANGED: 'TRIAGE_CATEGORY_CHANGED',
  PRIORITY_CHANGED: 'PRIORITY_CHANGED',
  ASSIGNMENT_CHANGED: 'ASSIGNMENT_CHANGED',
  URGENCY_FLAG_ACKNOWLEDGED: 'URGENCY_FLAG_ACKNOWLEDGED',
  STATUS_CHANGED: 'STATUS_CHANGED',
  WORKFLOW_TRANSITION: 'WORKFLOW_TRANSITION',
  CASE_ESCALATED: 'CASE_ESCALATED',
  CASE_REOPENED: 'CASE_REOPENED',
  CASE_CLOSED: 'CASE_CLOSED',
  REFERRAL_DRAFT_GENERATED: 'REFERRAL_DRAFT_GENERATED',
  REFERRAL_CREATED: 'REFERRAL_CREATED',
  REFERRAL_APPROVED: 'REFERRAL_APPROVED',
  REFERRAL_SENT: 'REFERRAL_SENT',
  REFERRAL_ACKNOWLEDGED: 'REFERRAL_ACKNOWLEDGED',
  FOLLOWUP_CREATED: 'FOLLOWUP_CREATED',
  FOLLOWUP_COMPLETED: 'FOLLOWUP_COMPLETED',
  USER_CREATED: 'USER_CREATED',
  USER_UPDATED: 'USER_UPDATED',
  USER_DISABLED: 'USER_DISABLED',
  PROFILE_UPDATED: 'PROFILE_UPDATED',
  PASSWORD_CHANGED: 'PASSWORD_CHANGED',
  FACILITY_CREATED: 'FACILITY_CREATED',
  FACILITY_UPDATED: 'FACILITY_UPDATED',
  SETTINGS_UPDATED: 'SETTINGS_UPDATED',
  ROLE_PERMISSIONS_UPDATED: 'ROLE_PERMISSIONS_UPDATED',
  DEMO_ROLE_SWITCHED: 'DEMO_ROLE_SWITCHED',
} as const;
export type AuditAction = (typeof AUDIT_ACTIONS)[keyof typeof AUDIT_ACTIONS];

export const AUDIT_ACTION_LABELS: Record<string, string> = {
  LOGIN: 'Signed in',
  LOGOUT: 'Signed out',
  LOGIN_FAILED: 'Failed sign-in attempt',
  UNAUTHORIZED_ACCESS_ATTEMPT: 'Blocked unauthorized access',
  CASE_CREATED: 'Case created',
  PATIENT_SUBMITTED: 'Patient submitted case',
  CONSENT_RECORDED: 'Consent recorded',
  AI_PROCESSING_STARTED: 'AI processing started',
  AI_EXTRACTION: 'AI extracted structured information',
  AI_SUMMARY_GENERATED: 'AI summary generated',
  AI_SUMMARY_EDITED: 'AI summary edited by reviewer',
  AI_SUMMARY_ACCEPTED: 'AI summary accepted by reviewer',
  AI_UNAVAILABLE: 'AI processing unavailable',
  TRANSLATION_COMPLETED: 'Translation completed',
  VOICE_TRANSCRIBED: 'Voice input transcribed',
  OCR_COMPLETED: 'Report OCR completed',
  OCR_FAILED: 'Report OCR failed',
  REPORT_UPLOADED: 'Report uploaded',
  INFORMATION_ADDED: 'Information added',
  INFORMATION_CORRECTED: 'Information corrected',
  MISSING_INFO_REQUESTED: 'Additional information requested',
  FOLLOWUP_QUESTION_ASKED: 'Follow-up question asked',
  QUESTION_ANSWERED: 'Follow-up question answered',
  NOTE_CREATED: 'Review note created',
  REVIEW_COMPLETED: 'Review completed',
  TRIAGE_CATEGORY_CHANGED: 'Triage category changed',
  PRIORITY_CHANGED: 'Priority changed',
  ASSIGNMENT_CHANGED: 'Assignment changed',
  URGENCY_FLAG_ACKNOWLEDGED: 'Urgency flag acknowledged',
  STATUS_CHANGED: 'Status changed',
  WORKFLOW_TRANSITION: 'Workflow transition',
  CASE_ESCALATED: 'Case escalated',
  CASE_REOPENED: 'Case reopened',
  CASE_CLOSED: 'Case closed',
  REFERRAL_DRAFT_GENERATED: 'Referral draft generated (AI-assisted)',
  REFERRAL_CREATED: 'Referral created',
  REFERRAL_APPROVED: 'Referral approved by professional',
  REFERRAL_SENT: 'Referral sent',
  REFERRAL_ACKNOWLEDGED: 'Referral acknowledged',
  FOLLOWUP_CREATED: 'Follow-up created',
  FOLLOWUP_COMPLETED: 'Follow-up completed',
  USER_CREATED: 'User account created',
  USER_UPDATED: 'User account updated',
  USER_DISABLED: 'User account disabled',
  PROFILE_UPDATED: 'Profile updated',
  PASSWORD_CHANGED: 'Password changed',
  FACILITY_CREATED: 'Facility created',
  FACILITY_UPDATED: 'Facility updated',
  SETTINGS_UPDATED: 'System settings updated',
  ROLE_PERMISSIONS_UPDATED: 'Role permissions updated',
  DEMO_ROLE_SWITCHED: 'Demo role switched',
};

// ------------------------------------------------------------------ Theme --

export type ToneKey =
  | 'routine'
  | 'review'
  | 'orange'
  | 'urgent'
  | 'referral'
  | 'followup'
  | 'closed'
  | 'new'
  | 'processing'
  | 'warning'
  | 'critical'
  | 'indigo'
  | 'neutral';

export type ToneClassSet = {
  badge: string;
  dot: string;
  soft: string;
  text: string;
  solid: string;
};

/**
 * Tailwind class sets per semantic tone — one consistent colour system.
 *
 * Every tone carries dark-mode variants alongside the light ones, because this
 * is the single place colour *meaning* is defined: a triage category must be
 * the same colour everywhere it appears, in either theme.
 *
 * `badge` is a pill (bg + text + inset ring), `dot` is the indicator circle,
 * `soft` is a tinted panel background, `text` is a standalone text colour, and
 * `solid` is a saturated fill used for decorative washes.
 */
export const TONE_CLASSES: Record<ToneKey, ToneClassSet> = {
  routine: {
    badge: 'bg-emerald-50 text-emerald-700 ring-emerald-600/20 dark:bg-emerald-500/10 dark:text-emerald-300 dark:ring-emerald-400/25',
    dot: 'bg-emerald-500 dark:bg-emerald-400',
    soft: 'bg-emerald-50 border-emerald-200 dark:bg-emerald-500/10 dark:border-emerald-500/25',
    text: 'text-emerald-700 dark:text-emerald-300',
    solid: 'bg-emerald-500',
  },
  review: {
    badge: 'bg-amber-50 text-amber-800 ring-amber-600/25 dark:bg-amber-500/10 dark:text-amber-300 dark:ring-amber-400/25',
    dot: 'bg-amber-500 dark:bg-amber-400',
    soft: 'bg-amber-50 border-amber-200 dark:bg-amber-500/10 dark:border-amber-500/25',
    text: 'text-amber-800 dark:text-amber-300',
    solid: 'bg-amber-500',
  },
  orange: {
    badge: 'bg-orange-50 text-orange-800 ring-orange-600/25 dark:bg-orange-500/10 dark:text-orange-300 dark:ring-orange-400/25',
    dot: 'bg-orange-500 dark:bg-orange-400',
    soft: 'bg-orange-50 border-orange-200 dark:bg-orange-500/10 dark:border-orange-500/25',
    text: 'text-orange-800 dark:text-orange-300',
    solid: 'bg-orange-500',
  },
  urgent: {
    badge: 'bg-red-50 text-red-700 ring-red-600/20 dark:bg-red-500/10 dark:text-red-300 dark:ring-red-400/25',
    dot: 'bg-red-500 dark:bg-red-400',
    soft: 'bg-red-50 border-red-200 dark:bg-red-500/10 dark:border-red-500/25',
    text: 'text-red-700 dark:text-red-300',
    solid: 'bg-red-500',
  },
  critical: {
    badge: 'bg-red-100 text-red-800 ring-red-700/30 dark:bg-red-500/15 dark:text-red-200 dark:ring-red-400/35',
    dot: 'bg-red-600 dark:bg-red-400',
    soft: 'bg-red-50 border-red-300 dark:bg-red-500/15 dark:border-red-500/30',
    text: 'text-red-800 dark:text-red-200',
    solid: 'bg-red-600',
  },
  referral: {
    badge: 'bg-blue-50 text-blue-700 ring-blue-600/20 dark:bg-blue-500/10 dark:text-blue-300 dark:ring-blue-400/25',
    dot: 'bg-blue-500 dark:bg-blue-400',
    soft: 'bg-blue-50 border-blue-200 dark:bg-blue-500/10 dark:border-blue-500/25',
    text: 'text-blue-700 dark:text-blue-300',
    solid: 'bg-blue-500',
  },
  followup: {
    badge: 'bg-amber-50 text-amber-700 ring-amber-600/20 dark:bg-amber-500/10 dark:text-amber-300 dark:ring-amber-400/25',
    dot: 'bg-amber-500 dark:bg-amber-400',
    soft: 'bg-amber-50 border-amber-200 dark:bg-amber-500/10 dark:border-amber-500/25',
    text: 'text-amber-700 dark:text-amber-300',
    solid: 'bg-amber-500',
  },
  closed: {
    badge: 'bg-slate-100 text-slate-600 ring-slate-500/20 dark:bg-slate-500/15 dark:text-slate-300 dark:ring-slate-400/25',
    dot: 'bg-slate-400',
    soft: 'bg-slate-50 border-slate-200 dark:bg-slate-500/10 dark:border-slate-500/25',
    text: 'text-slate-600 dark:text-slate-300',
    solid: 'bg-slate-500',
  },
  new: {
    badge: 'bg-blue-50 text-blue-700 ring-blue-600/20 dark:bg-blue-500/10 dark:text-blue-300 dark:ring-blue-400/25',
    dot: 'bg-blue-500 dark:bg-blue-400',
    soft: 'bg-blue-50 border-blue-200 dark:bg-blue-500/10 dark:border-blue-500/25',
    text: 'text-blue-700 dark:text-blue-300',
    solid: 'bg-blue-500',
  },
  processing: {
    badge: 'bg-cyan-50 text-cyan-700 ring-cyan-600/20 dark:bg-cyan-500/10 dark:text-cyan-300 dark:ring-cyan-400/25',
    dot: 'bg-cyan-500 dark:bg-cyan-400',
    soft: 'bg-cyan-50 border-cyan-200 dark:bg-cyan-500/10 dark:border-cyan-500/25',
    text: 'text-cyan-700 dark:text-cyan-300',
    solid: 'bg-cyan-500',
  },
  warning: {
    badge: 'bg-orange-50 text-orange-700 ring-orange-600/20 dark:bg-orange-500/10 dark:text-orange-300 dark:ring-orange-400/25',
    dot: 'bg-orange-500 dark:bg-orange-400',
    soft: 'bg-orange-50 border-orange-200 dark:bg-orange-500/10 dark:border-orange-500/25',
    text: 'text-orange-700 dark:text-orange-300',
    solid: 'bg-orange-500',
  },
  indigo: {
    badge: 'bg-indigo-50 text-indigo-700 ring-indigo-600/20 dark:bg-indigo-500/10 dark:text-indigo-300 dark:ring-indigo-400/25',
    dot: 'bg-indigo-500 dark:bg-indigo-400',
    soft: 'bg-indigo-50 border-indigo-200 dark:bg-indigo-500/10 dark:border-indigo-500/25',
    text: 'text-indigo-700 dark:text-indigo-300',
    solid: 'bg-indigo-500',
  },
  neutral: {
    badge: 'bg-slate-100 text-slate-700 ring-slate-500/20 dark:bg-slate-500/15 dark:text-slate-300 dark:ring-slate-400/25',
    dot: 'bg-slate-400',
    soft: 'bg-slate-50 border-slate-200 dark:bg-slate-500/10 dark:border-slate-500/25',
    text: 'text-slate-700 dark:text-slate-300',
    solid: 'bg-slate-500',
  },
};

export const MAX_UPLOAD_BYTES = 15 * 1024 * 1024; // 15 MB
export const ALLOWED_UPLOAD_MIME = [
  'application/pdf',
  'image/jpeg',
  'image/png',
  'image/webp',
];
export const ALLOWED_AUDIO_MIME = [
  'audio/mpeg',
  'audio/mp3',
  'audio/wav',
  'audio/x-wav',
  'audio/webm',
  'audio/ogg',
  'audio/mp4',
  'audio/m4a',
  'audio/x-m4a',
  'video/webm', // MediaRecorder often reports webm as video/*
];
export const MAX_AUDIO_BYTES = 20 * 1024 * 1024;
