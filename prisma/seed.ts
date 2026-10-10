/**
 * ============================================================================
 * SEED — synthetic demo data for the AI-Assisted Healthcare Triage prototype
 * ============================================================================
 *
 * Run with:  npx tsx prisma/seed.ts      (or: npm run db:seed)
 *
 * DESIGN NOTES
 *  - IDEMPOTENT. Roles / facilities / users / settings are upserted by their
 *    unique key. Only the synthetic case data (patients + cases + everything
 *    hanging off a case) is deleted and recreated. User accounts are never
 *    deleted, so an operator who changed a password keeps it.
 *  - NO PASSWORD LITERAL. The password comes from `process.env.DEMO_PASSWORD`;
 *    when that is unset a fresh random one is generated and printed once at the
 *    end so the operator can sign in.
 *  - NO NETWORK. The seed never calls Mistral or any other AI service, so it
 *    runs with an empty MISTRAL_API_KEY. Anything AI-shaped here is a
 *    PRE-STORED FIXTURE, labelled `seed-fixture (pre-generated demo data)`, and
 *    is never presented as a live model result.
 *  - REAL RULE ENGINE. Urgency flags are produced by actually running
 *    `runTriageRules()` from src/lib/triageRules.ts over the narrative and the
 *    structured note — the demo flags are genuinely produced by the safety
 *    layer, not invented.
 *  - NOTHING CLINICAL IS INVENTED. Categories are workflow/priority buckets.
 *    Notes are observational and administrative: no diagnoses, no medicines,
 *    no dosages.
 *  - IMPORTANT: src/lib/auth.ts imports `next/headers` + `server-only`, so it
 *    cannot be imported from a plain tsx script. Passwords are hashed with
 *    bcryptjs directly (cost 12), which is the same algorithm the app uses.
 *
 * Files referenced by `UploadedReport.fileName` are NOT written to disk — the
 * names follow the `<uuid>.<ext>` shape that `safeStoredPath()` allow-lists, so
 * the download route simply 404s for them. The OCR text is what the review
 * screens display, and that is realistic.
 */

import { createHash, randomUUID } from 'node:crypto';
import bcrypt from 'bcryptjs';
import { PrismaClient } from '@prisma/client';

import {
  AUDIT_ACTIONS,
  CASE_STATUS,
  DECISIONS,
  FACILITY_TYPES,
  OCR_STATUS,
  REPORT_KINDS,
  ROLES,
  ROLE_HOME,
  ROLE_LABELS,
  TRIAGE_CATEGORY,
  TRIAGE_CATEGORY_META,
  workflowState,
  type CaseStatus,
  type RoleKey,
  type TriageCategory,
  type WorkflowState,
} from '../src/lib/constants';
import { DEFAULT_ROLE_CAPABILITIES } from '../src/lib/permissions';
import { runTriageRules, type RuleMatch } from '../src/lib/triageRules';
import { CATEGORY_TO_PRIORITY } from '../src/lib/workflow';
import { stringifyJson } from '../src/lib/json';
import { DEMO_ACCOUNTS, DEMO_PATIENT } from '../src/lib/demo';

const prisma = new PrismaClient();

const NOW = Date.now();
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

// ---------------------------------------------------------------------------
// Time helpers — every timestamp is a relative offset from "now", so the
// analytics time series always looks alive whenever the seed is run.
// ---------------------------------------------------------------------------

/** A moment `days` ago, on the clock time `hour:minute` (clinic hours). */
function pastMoment(days: number, hour: number, minute = 0): Date {
  if (days < 1) return new Date(NOW - days * DAY);
  const d = new Date(NOW - days * DAY);
  d.setHours(hour, minute, 0, 0);
  if (d.getTime() > NOW - 30 * MINUTE) d.setTime(d.getTime() - DAY);
  return d;
}

/**
 * Monotonic clock for one case: every `tick()` returns a strictly later time
 * than the previous one and never returns a future timestamp. That keeps the
 * append-only audit trail in a coherent order.
 */
class CaseClock {
  private t: number;
  constructor(start: Date) {
    this.t = start.getTime();
  }
  tick(minutes = 1): Date {
    const cap = NOW - 5 * MINUTE;
    let next = this.t + Math.max(minutes, 1) * MINUTE;
    if (next > cap) next = Math.min(cap, this.t + MINUTE);
    this.t = next;
    return new Date(this.t);
  }
  at(): Date {
    return new Date(this.t);
  }
}

function sha256(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

/** Deterministic 12-digit synthetic Indian mobile number. */
function syntheticPhone(seed: number): string {
  const digits = String(900000000 + seed * 137 % 99999999).padStart(9, '0');
  return `+91 ${digits.slice(0, 5)} ${digits.slice(5, 10)}`;
}

// ---------------------------------------------------------------------------
// Static vocabulary
// ---------------------------------------------------------------------------

const ROLE_DESCRIPTIONS: Record<RoleKey, string> = {
  PATIENT: 'Historical role — patients no longer have accounts; a health worker opens cases on their behalf and a nurse approves them.',
  HEALTH_WORKER: 'Records the patient story, screens the case and owns the triage queue.',
  NURSE: 'Reviews screened cases, records observations and forwards to a doctor.',
  DOCTOR: 'Reviews a case and records the final action for it.',
  MEDICAL_OFFICER: 'Facility oversight: assignment, escalation and reporting.',
  SYSTEM_ADMIN: 'Users, facilities, role permissions, settings and audit access.',
};

interface FacilitySeed {
  code: string;
  name: string;
  type: string;
  level: string;
  district: string;
  state: string;
  address: string;
  contactPhone: string;
  contactEmail: string;
}

const FACILITIES: FacilitySeed[] = [
  {
    code: 'PHC-BBSR',
    name: 'PHC Bhubaneswar',
    type: FACILITY_TYPES.PHC,
    level: 'PRIMARY',
    district: 'Khordha',
    state: 'Odisha',
    address: 'Unit-III, Kharavela Nagar, Bhubaneswar',
    contactPhone: '+91 674 250 1101',
    contactEmail: 'phc.bhubaneswar@odisha-health.demo',
  },
  {
    code: 'CHC-CAMPUS',
    name: 'Campus Health Centre',
    type: FACILITY_TYPES.CAMPUS_CLINIC,
    level: 'PRIMARY',
    district: 'Khordha',
    state: 'Odisha',
    address: 'University Campus, Jatni Road, Bhubaneswar',
    contactPhone: '+91 674 250 1102',
    contactEmail: 'health.centre@campus.demo',
  },
  {
    code: 'IHU-KALINGA',
    name: 'Kalinga Industrial Health Unit',
    type: FACILITY_TYPES.INDUSTRIAL_HEALTH_UNIT,
    level: 'PRIMARY',
    district: 'Khordha',
    state: 'Odisha',
    address: 'Kalinga Industrial Estate, Jatni',
    contactPhone: '+91 674 250 1103',
    contactEmail: 'health.unit@kalinga-industries.demo',
  },
  {
    code: 'DH-KHORDHA',
    name: 'District Hospital Khordha',
    type: FACILITY_TYPES.GOVERNMENT_HOSPITAL,
    level: 'SECONDARY',
    district: 'Khordha',
    state: 'Odisha',
    address: 'Hospital Road, Khordha',
    contactPhone: '+91 6755 220 110',
    contactEmail: 'dh.khordha@odisha-health.demo',
  },
  {
    code: 'CHC-BALASORE',
    name: 'Company Clinic, Balasore Plant',
    type: FACILITY_TYPES.COMPANY_CLINIC,
    level: 'PRIMARY',
    district: 'Balasore',
    state: 'Odisha',
    address: 'Plant Site, Balasore Industrial Area',
    contactPhone: '+91 6782 240 1104',
    contactEmail: 'clinic.balasore@company.demo',
  },
  {
    code: 'PHC-CAMP-PURI',
    name: 'Public Health Camp, Puri',
    type: FACILITY_TYPES.PUBLIC_HEALTH_CAMP,
    level: 'PRIMARY',
    district: 'Puri',
    state: 'Odisha',
    address: 'Block Office Ground, Nimapada, Puri',
    contactPhone: '+91 6752 250 1105',
    contactEmail: 'camp.puri@odisha-health.demo',
  },
  {
    code: 'MKCGMCH',
    name: 'MKCG Medical College & Hospital',
    type: FACILITY_TYPES.GOVERNMENT_HOSPITAL,
    level: 'TERTIARY',
    district: 'Ganjam',
    state: 'Odisha',
    address: 'Medical College Road, Berhampur, Ganjam',
    contactPhone: '+91 680 229 2200',
    contactEmail: 'mkcgmch@odisha-health.demo',
  },
];

interface UserSeed {
  email: string;
  fullName: string;
  roleKey: RoleKey;
  designation: string;
  facilityCode: string;
  preferredLanguage: string;
  registrationNo?: string;
  phone: string;
  isDemoUser: boolean;
}

const USERS: UserSeed[] = [
  ...DEMO_ACCOUNTS.map((a) => ({
    email: a.email,
    fullName: a.fullName,
    roleKey: a.roleKey as RoleKey,
    designation: a.designation,
    facilityCode: a.facilityCode,
    preferredLanguage: a.preferredLanguage,
    registrationNo: a.registrationNo,
    phone: a.phone ?? '+91 90000 19999',
    isDemoUser: true,
  })),
  {
    email: DEMO_PATIENT.email,
    fullName: DEMO_PATIENT.fullName,
    roleKey: ROLES.PATIENT,
    designation: 'Patient (intake handled by health worker)',
    facilityCode: 'PHC-BBSR',
    preferredLanguage: 'or',
    phone: '+91 90000 10007',
    isDemoUser: true,
  },
  // Two ordinary (non-demo) staff so the permissions and assignment screens
  // have realistic data beyond the demo switcher accounts.
  {
    email: 'nurse.lata@dh.triage',
    fullName: 'Lata Panda',
    roleKey: ROLES.NURSE,
    designation: 'Staff Nurse, Triage',
    facilityCode: 'DH-KHORDHA',
    preferredLanguage: 'en',
    registrationNo: 'ONC-2016-33127',
    phone: '+91 90000 20001',
    isDemoUser: false,
  },
  {
    email: 'dr.iqbal@dh.triage',
    fullName: 'Dr. Imran Iqbal',
    roleKey: ROLES.DOCTOR,
    designation: 'Medical Officer (MBBS)',
    facilityCode: 'DH-KHORDHA',
    preferredLanguage: 'en',
    registrationNo: 'OMC-2012-18754',
    phone: '+91 90000 20002',
    isDemoUser: false,
  },
];

const SETTINGS: {
  key: string;
  value: unknown;
  category: string;
  label: string;
  description: string;
}[] = [
  {
    key: 'retention.days',
    value: 90,
    category: 'RETENTION',
    label: 'Data retention window (days)',
    description:
      'Synthetic case data older than this many days is eligible for the retention cleanup job.',
  },
  {
    key: 'ai.enabled',
    value: true,
    category: 'AI',
    label: 'AI-assisted processing enabled',
    description:
      'When off, intake still works and the deterministic rule engine still runs; only Mistral-assisted steps are skipped.',
  },
  {
    key: 'language.supported',
    value: ['en', 'hi', 'or', 'bn'],
    category: 'LANGUAGE',
    label: 'Languages offered to patients',
    description: 'Languages shown in the patient intake language picker.',
  },
  {
    key: 'security.sessionHours',
    value: 8,
    category: 'SECURITY',
    label: 'Session lifetime (hours)',
    description: 'How long a signed-in session stays valid before re-authentication.',
  },
  {
    key: 'triage.rulesDisabled',
    value: [],
    category: 'TRIAGE',
    label: 'Disabled warning-sign rules',
    description:
      'Rule ids switched off from the deterministic safety layer. Empty means every configured rule is active.',
  },
  {
    key: 'triage.autoUrgentNotification',
    value: true,
    category: 'TRIAGE',
    label: 'Notify on urgent classification',
    description:
      'Notify the reviewing team when the safety layer classifies a case as URGENT.',
  },
];

// ---------------------------------------------------------------------------
// Patients
// ---------------------------------------------------------------------------

interface PatientSeed {
  code: string;
  fullName: string;
  age: number;
  ageUnit?: string;
  gender: string;
  preferredLanguage: string;
  phone: string;
  village: string;
  district: string;
  facilityCode: string;
  bloodGroup?: string;
  guardianName?: string;
  relationship?: string;
}

const PATIENTS: PatientSeed[] = [
  {
    code: 'PT-2026-0001',
    fullName: 'Sunita Behera',
    age: 34,
    gender: 'FEMALE',
    preferredLanguage: 'or',
    phone: syntheticPhone(101),
    village: 'Baramunda',
    district: 'Khordha',
    facilityCode: 'PHC-BBSR',
    bloodGroup: 'B+',
  },
  {
    code: 'PT-2026-0002',
    fullName: 'Ramesh Sahoo',
    age: 58,
    gender: 'MALE',
    preferredLanguage: 'or',
    phone: syntheticPhone(102),
    village: 'Jatni',
    district: 'Khordha',
    facilityCode: 'IHU-KALINGA',
    bloodGroup: 'O+',
  },
  {
    code: 'PT-2026-0003',
    fullName: 'Bibhuti Mohanty',
    age: 71,
    gender: 'MALE',
    preferredLanguage: 'or',
    phone: syntheticPhone(103),
    village: 'Balipatna',
    district: 'Khordha',
    facilityCode: 'DH-KHORDHA',
    bloodGroup: 'A+',
  },
  {
    code: 'PT-2026-0004',
    fullName: 'Anita Pradhan',
    age: 27,
    gender: 'FEMALE',
    preferredLanguage: 'or',
    phone: syntheticPhone(104),
    village: 'Nimapada',
    district: 'Puri',
    facilityCode: 'PHC-CAMP-PURI',
    bloodGroup: 'B+',
  },
  {
    code: 'PT-2026-0005',
    fullName: 'Sk. Imran Ali',
    age: 41,
    gender: 'MALE',
    preferredLanguage: 'or',
    phone: syntheticPhone(105),
    village: 'Hanspal',
    district: 'Khordha',
    facilityCode: 'PHC-BBSR',
    bloodGroup: 'AB+',
  },
  {
    code: 'PT-2026-0006',
    fullName: 'Mamata Jena',
    age: 19,
    gender: 'FEMALE',
    preferredLanguage: 'or',
    phone: syntheticPhone(106),
    village: 'Jatni',
    district: 'Khordha',
    facilityCode: 'CHC-CAMPUS',
    bloodGroup: 'O-',
  },
  {
    code: 'PT-2026-0007',
    fullName: 'Dipak Nayak',
    age: 46,
    gender: 'MALE',
    preferredLanguage: 'hi',
    phone: syntheticPhone(107),
    village: 'Sahadevkhunta',
    district: 'Balasore',
    facilityCode: 'CHC-BALASORE',
    bloodGroup: 'B+',
  },
  {
    code: 'PT-2026-0008',
    fullName: 'Sasmita Rout',
    age: 30,
    gender: 'FEMALE',
    preferredLanguage: 'or',
    phone: syntheticPhone(108),
    village: 'Motiganj',
    district: 'Balasore',
    facilityCode: 'CHC-BALASORE',
    bloodGroup: 'A+',
  },
  {
    code: 'PT-2026-0009',
    fullName: 'Baby of Kabita Sahu',
    age: 2,
    ageUnit: 'months',
    gender: 'MALE',
    preferredLanguage: 'or',
    phone: syntheticPhone(109),
    village: 'Nimapada',
    district: 'Puri',
    facilityCode: 'PHC-BBSR',
    guardianName: 'Kabita Sahu',
    relationship: 'MOTHER',
  },
  {
    code: 'PT-2026-0010',
    fullName: 'Kabita Sahu',
    age: 24,
    gender: 'FEMALE',
    preferredLanguage: 'en',
    phone: syntheticPhone(110),
    village: 'Nimapada',
    district: 'Puri',
    facilityCode: 'PHC-CAMP-PURI',
    bloodGroup: 'O+',
  },
  {
    code: 'PT-2026-0011',
    fullName: 'Harijan Das',
    age: 63,
    gender: 'MALE',
    preferredLanguage: 'or',
    phone: syntheticPhone(111),
    village: 'Kaipadar',
    district: 'Khordha',
    facilityCode: 'DH-KHORDHA',
    bloodGroup: 'B+',
  },
  {
    code: 'PT-2026-0012',
    fullName: 'Puja Mishra',
    age: 22,
    gender: 'FEMALE',
    preferredLanguage: 'hi',
    phone: syntheticPhone(112),
    village: 'Azimabad',
    district: 'Balasore',
    facilityCode: 'CHC-CAMPUS',
    bloodGroup: 'A+',
  },
  {
    code: 'PT-2026-0013',
    fullName: 'Subrat Barik',
    age: 37,
    gender: 'MALE',
    preferredLanguage: 'or',
    phone: syntheticPhone(113),
    village: 'Jatni',
    district: 'Khordha',
    facilityCode: 'IHU-KALINGA',
    bloodGroup: 'O+',
  },
  {
    code: 'PT-2026-0014',
    fullName: 'Rukmini Palei',
    age: 80,
    gender: 'FEMALE',
    preferredLanguage: 'or',
    phone: syntheticPhone(114),
    village: 'Gop',
    district: 'Puri',
    facilityCode: 'PHC-CAMP-PURI',
    bloodGroup: 'B+',
  },
  {
    code: 'PT-2026-0015',
    fullName: 'Anil Kumar Jena',
    age: 52,
    gender: 'MALE',
    preferredLanguage: 'hi',
    phone: syntheticPhone(115),
    village: 'Kharavela Nagar',
    district: 'Khordha',
    facilityCode: 'CHC-CAMPUS',
    bloodGroup: 'AB-',
  },
  {
    code: 'PT-2026-0016',
    fullName: 'Moumita Ghosh',
    age: 29,
    gender: 'FEMALE',
    preferredLanguage: 'bn',
    phone: syntheticPhone(116),
    village: 'Itapakhya',
    district: 'Balasore',
    facilityCode: 'CHC-CAMPUS',
    bloodGroup: 'O+',
  },
  {
    code: 'PT-2026-0017',
    fullName: 'Sujit Mondal',
    age: 44,
    gender: 'MALE',
    preferredLanguage: 'bn',
    phone: syntheticPhone(117),
    village: 'Remuna',
    district: 'Balasore',
    facilityCode: 'CHC-BALASORE',
    bloodGroup: 'A+',
  },
  {
    code: 'PT-2026-0018',
    fullName: 'Lakshmi Sahu',
    age: 55,
    gender: 'FEMALE',
    preferredLanguage: 'hi',
    phone: syntheticPhone(118),
    village: 'Retanga',
    district: 'Khordha',
    facilityCode: 'DH-KHORDHA',
    bloodGroup: 'B+',
  },
  {
    code: 'PT-2026-0019',
    fullName: 'Deepak Behera',
    age: 8,
    gender: 'MALE',
    preferredLanguage: 'or',
    phone: syntheticPhone(119),
    village: 'Baramunda',
    district: 'Khordha',
    facilityCode: 'PHC-BBSR',
    bloodGroup: 'B+',
    guardianName: 'Sunita Behera',
    relationship: 'MOTHER',
  },
  {
    code: 'PT-2026-0020',
    fullName: 'Sneha Rani Swain',
    age: 4,
    gender: 'FEMALE',
    preferredLanguage: 'or',
    phone: syntheticPhone(120),
    village: 'Baramunda',
    district: 'Khordha',
    facilityCode: 'PHC-BBSR',
    bloodGroup: 'O+',
    guardianName: 'Pramila Swain',
    relationship: 'MOTHER',
  },
  {
    code: 'PT-2026-0021',
    fullName: 'Sanjukta Das',
    age: 68,
    gender: 'FEMALE',
    preferredLanguage: 'or',
    phone: syntheticPhone(121),
    village: 'Chandrasekharpur',
    district: 'Khordha',
    facilityCode: 'DH-KHORDHA',
    bloodGroup: 'A+',
  },
];

const CONSENT_TEXT =
  'I agree that the information I have given here may be recorded and shared with the health workers, nurses and doctors who are involved in my care. I understand that this is an educational prototype: it helps a person review my case and it does not diagnose me, prescribe treatment, or replace advice from a qualified healthcare professional. I understand that I can ask for my information to be withdrawn at any time.';

const CONSENT_VERSION = '1.0';

// ---------------------------------------------------------------------------
// Case fixture types
// ---------------------------------------------------------------------------

type SymptomSource = 'PATIENT' | 'AI_EXTRACTION' | 'HEALTH_WORKER' | 'NURSE' | 'DOCTOR';

interface SymptomSeed {
  name: string;
  duration?: string;
  severity?: 'MILD' | 'MODERATE' | 'SEVERE' | 'UNKNOWN';
  onset?: string;
  notes?: string;
  source: SymptomSource;
  originalText?: string;
  confidence?: number;
  verifiedByEmail?: string;
}

interface TimelineSeed {
  eventDate: string;
  label: string;
  description?: string;
  source?: string;
  confidence?: number;
  isVerified?: boolean;
}

interface MissingInfoSeed {
  label: string;
  detail?: string;
  importance?: 'CRITICAL' | 'IMPORTANT' | 'OPTIONAL';
  status: 'OPEN' | 'REQUESTED' | 'PROVIDED' | 'DISMISSED';
  requestedFrom?: string;
  providedValue?: string;
  byEmail?: string;
}

interface QuestionSeed {
  question: string;
  rationale?: string;
  status: 'PENDING' | 'ASKED' | 'ANSWERED' | 'DISMISSED';
  answer?: string;
  byEmail?: string;
}

interface ReviewSeed {
  byEmail: string;
  decision: string;
  notes: string;
  findings?: string;
  decisionNote?: string;
  /** Minutes after the previous event on this case. */
  gapMinutes: number;
  timeSpentSeconds: number;
  categoryBefore?: TriageCategory;
  categoryAfter?: TriageCategory;
  isAddendum?: boolean;
}

interface ReportSeed {
  kind: string;
  originalName: string;
  mimeType: string;
  extension: string;
  sizeBytes: number;
  label: string;
  uploadedByEmail: string;
  gapMinutes: number;
  rawText: string;
  verifiedSummary?: {
    reportType: string;
    collectedDate: string | null;
    facilityName: string | null;
    measurements: {
      name: string;
      value: string | null;
      unit: string | null;
      referenceRange: string | null;
      flag: 'LOW' | 'HIGH' | 'NORMAL' | 'UNKNOWN';
    }[];
    observations: string[];
    summary: string;
    uncertainFields: string[];
  };
  verifiedByEmail?: string;
}

interface ReferralSeed {
  toFacilityCode: string;
  reason: string;
  clinicalSummary: string;
  urgency: 'ROUTINE' | 'URGENT' | 'EMERGENCY';
  status: 'DRAFT' | 'AI_DRAFTED' | 'PENDING_REVIEW' | 'APPROVED' | 'SENT' | 'ACKNOWLEDGED';
  draftText: string;
  finalText?: string;
  createdByEmail: string;
  approvedByEmail?: string;
  gapMinutes: number;
}

interface FollowUpSeed {
  /** Negative = already past due. */
  dueInDays: number;
  reason: string;
  instructions: string;
  assignedToEmail: string;
  createdByEmail: string;
  status: 'SCHEDULED' | 'DUE' | 'COMPLETED' | 'MISSED' | 'CANCELLED';
  gapMinutes: number;
  completedByEmail?: string;
  completionNote?: string;
}

interface CaseSeed {
  code: string;
  patientCode: string;
  facilityCode: string;
  status: CaseStatus;
  category: TriageCategory;
  state: WorkflowState;
  resumeState?: WorkflowState;
  createdVia: string;
  createdByEmail: string;
  assignedToEmail?: string;
  assignedRole?: RoleKey;
  /** Days ago the patient submitted; under 1 day is treated as "hours ago". */
  daysAgo: number;
  hour?: number;
  minute?: number;
  complaint: string;
  narrative: string;
  originalLanguage: string;
  translatedText?: string;
  note?: string;
  /** Cases past the processing stage carry an AI summary + rule-engine assessment. */
  pipeline?: boolean;
  /**
   * Set false when the case has not reached the classification step yet, so the
   * assessment and flags would be ahead of the workflow state.
   */
  assessed?: boolean;
  summaryText?: string;
  summaryStatus?: 'GENERATED' | 'ACCEPTED';
  summaryAcceptedByEmail?: string;
  aiSuggestedCategory?: TriageCategory;
  /** Adds an AI_ASSISTED assessment row whose category was merged with the rules. */
  aiMergeAssessment?: boolean;
  override?: {
    byEmail: string;
    previousCategory: TriageCategory;
    note: string;
    gapMinutes: number;
  };
  acknowledgeFlags?: { codes: string[]; byEmail: string; note: string; gapMinutes: number }[];
  symptoms: SymptomSeed[];
  timeline: TimelineSeed[];
  missingInfo?: MissingInfoSeed[];
  questions?: QuestionSeed[];
  reviews?: ReviewSeed[];
  reports?: ReportSeed[];
  referral?: ReferralSeed;
  followUps?: FollowUpSeed[];
}

// ---------------------------------------------------------------------------
// Case fixtures — 20 cases across every status, facility and category
// ---------------------------------------------------------------------------

const CASES: CaseSeed[] = [
  // ---------------------------------------------------------------- NEW ----
  {
    code: 'TRI-2026-0001',
    patientCode: 'PT-2026-0019',
    facilityCode: 'PHC-BBSR',
    status: CASE_STATUS.NEW,
    category: TRIAGE_CATEGORY.REVIEW,
    state: workflowState.CONSENT,
    createdVia: 'HEALTH_WORKER',
    createdByEmail: 'asha.patnaik@demo.triage',
    daysAgo: 0.05,
    complaint: 'Cough and cold in a child, 3 days',
    narrative:
      'ମୋ ପୁଅକୁ ତିନି ଦିନ ହେବ କାଶ ଓ ଥଣ୍ଡା ଲାଗିଛି। ଜ୍ୱର ନାହିଁ, ସେ ଖେଳୁଛି ଏବଂ ଖାଉଛି। ରାତିରେ କାଶ ଅଧିକ ହେଉଛି। ଆମେ ଆଜି ସକାଳେ ପ୍ରାଥମିକ ସ୍ୱାସ୍ଥ୍ୟ କେନ୍ଦ୍ରକୁ ଆସିଛୁ।',
    originalLanguage: 'or',
    translatedText:
      'My son has had a cough and cold for three days. He has no fever, he is playing and eating. The cough is worse at night. We have come to the primary health centre this morning.',
    note: undefined,
    // Intake-only case: the deterministic safety layer and the AI pipeline run
    // after consent is recorded, so this case has no assessment or flags yet.
    symptoms: [
      { name: 'Cough', duration: '3 days', severity: 'MILD', source: 'PATIENT' },
      { name: 'Runny nose', duration: '3 days', severity: 'MILD', source: 'PATIENT' },
      { name: 'Night-time cough', duration: '2 days', severity: 'MILD', source: 'PATIENT' },
    ],
    timeline: [
      {
        eventDate: '3 days ago',
        label: 'Cough and cold started',
        description: 'Mother reports the cough started three days ago.',
        source: 'PATIENT',
      },
      {
        eventDate: '2 days ago',
        label: 'Cough worse at night',
        source: 'PATIENT',
      },
      { eventDate: 'today', label: 'Brought to PHC Bhubaneswar', source: 'PATIENT' },
    ],
    missingInfo: [
      {
        label: 'Whether anyone else at home is unwell',
        detail: 'Helps the health worker record the household picture at intake.',
        importance: 'OPTIONAL',
        status: 'OPEN',
      },
      {
        label: 'Child weight from the last growth card',
        detail: 'Recorded if the family has the growth card with them.',
        importance: 'IMPORTANT',
        status: 'OPEN',
      },
    ],
    questions: [
      {
        question: 'ପିଲାଟି ରାତିରେ ଠିକ୍ ଭାବରେ ଶୋଇପାରୁଛି କି?',
        rationale: 'Night-time symptoms change how the queue is ordered.',
        status: 'PENDING',
      },
      {
        question: 'ଘରେ ଅନ୍ୟ କେହି ଅସୁସ୍ଥ ଅଛନ୍ତି କି?',
        rationale: 'Household context is recorded at screening.',
        status: 'PENDING',
      },
    ],
  },

  // ----------------------------------------------------------- PROCESSING --
  {
    code: 'TRI-2026-0002',
    patientCode: 'PT-2026-0002',
    facilityCode: 'IHU-KALINGA',
    status: CASE_STATUS.PROCESSING,
    category: TRIAGE_CATEGORY.URGENT,
    state: workflowState.TRIAGE_CLASSIFICATION,
    createdVia: 'HEALTH_WORKER',
    createdByEmail: 'worker.ravi@demo.triage',
    assignedRole: ROLES.HEALTH_WORKER,
    daysAgo: 0.35,
    complaint: 'Chest discomfort and breathlessness for two days',
    narrative:
      'ଦୁଇ ଦିନ ହେବ ମୋ ଛାତିରେ ଯନ୍ତ୍ରଣା ହେଉଛି ଏବଂ ଶ୍ୱାସ କଷ୍ଟ ହେଉଛି। କାରଖାନାରେ କାମ କଲାବେଳେ ଅଧିକ ଅସୁବିଧା ହେଉଛି ଏବଂ ବିଶ୍ରାମ ନେଲେ କିଛି ଭଲ ଲାଗୁଛି। ମୁଁ ମେସିନ ଚଲାଉଛି। ଆଜି ସକାଳେ ଘରୁ ଆସିଛି।',
    originalLanguage: 'or',
    translatedText:
      'For two days I have had pain in my chest and difficulty breathing. It is worse when I work at the factory and eases a little when I rest. I operate a machine. I came from home this morning.',
    note: 'Industrial worker, 58. Reports chest discomfort and breathlessness beginning two days ago, worse on exertion. No prior record at this health unit. Screening observations recorded at the unit; waiting for the classification step to finish.',
    pipeline: true,
    summaryText:
      'A 58-year-old machine operator at an industrial unit reports two days of chest discomfort and breathlessness, described as worse during work and easier at rest. The deterministic safety layer matched two configured warning-sign rules (chest pain and difficulty breathing) and classified the case as URGENT. Screening observations were recorded at the unit. Awaiting health worker review.',
    summaryStatus: 'GENERATED',
    symptoms: [
      {
        name: 'Chest discomfort',
        duration: '2 days',
        severity: 'MODERATE',
        onset: 'gradual',
        source: 'AI_EXTRACTION',
        originalText: 'ମୋ ଛାତିରେ ଯନ୍ତ୍ରଣା ହେଉଛି',
        confidence: 0.92,
      },
      {
        name: 'Breathlessness',
        duration: '2 days',
        severity: 'MODERATE',
        source: 'AI_EXTRACTION',
        originalText: 'ଶ୍ୱାସ କଷ୍ଟ ହେଉଛି',
        confidence: 0.9,
      },
      {
        name: 'Discomfort worse on exertion',
        duration: '2 days',
        source: 'AI_EXTRACTION',
        originalText: 'କାମ କଲାବେଳେ ଅଧିକ ଅସୁବିଧା ହେଉଛି',
        confidence: 0.78,
      },
    ],
    timeline: [
      { eventDate: '2 days ago', label: 'Discomfort first noticed', source: 'AI_EXTRACTION', confidence: 0.8 },
      { eventDate: 'this morning', label: 'Worse during the morning shift', source: 'AI_EXTRACTION', confidence: 0.75 },
      { eventDate: 'today', label: 'Came to the industrial health unit', source: 'PATIENT' },
    ],
    missingInfo: [
      {
        label: 'Any previous readings or records at this unit',
        detail: 'No earlier record exists for this worker at the unit.',
        importance: 'IMPORTANT',
        status: 'OPEN',
      },
      {
        label: 'Whether the discomfort changes with rest or position',
        detail: 'Reported as easier at rest; position not described.',
        importance: 'IMPORTANT',
        status: 'REQUESTED',
        requestedFrom: 'PATIENT',
      },
    ],
    questions: [
      {
        question: 'ଯନ୍ତ୍ରଣା କେଉଁ ଅବସ୍ଥାରେ ଅଧିକ ହୁଏ — ଚାଲିବା, ଶୋଇବା କିମ୍ବା କାମ କରିବା ସମୟରେ?',
        rationale: 'The exact pattern is recorded for the reviewer.',
        status: 'ASKED',
        byEmail: 'worker.ravi@demo.triage',
      },
      {
        question: 'ଏହି ଅସୁବିଧା ପୂର୍ବରୁ କେବେ ହୋଇଥିଲା କି?',
        rationale: 'Previous episodes change how the reviewer reads the timeline.',
        status: 'PENDING',
      },
    ],
  },
  {
    code: 'TRI-2026-0003',
    patientCode: 'PT-2026-0006',
    facilityCode: 'CHC-CAMPUS',
    status: CASE_STATUS.PROCESSING,
    category: TRIAGE_CATEGORY.ROUTINE,
    state: workflowState.AI_EXTRACTION,
    createdVia: 'PATIENT_SELF',
    createdByEmail: 'asha.patnaik@demo.triage',
    daysAgo: 0.15,
    complaint: 'Headache for two days in a hostel student',
    narrative:
      'ମୁଁ ଛାତ୍ରାବାସରେ ରହୁଛି। ଦୁଇ ଦିନ ହେବ ମୁଣ୍ଡ ବିନ୍ଧା ହେଉଛି ଏବଂ ପାଠ ପଢ଼ିବାରେ ଅସୁବିଧା ହେଉଛି। ପରୀକ୍ଷା ସମୟ ହେତୁ ଚିନ୍ତା ହେଉଛି। ଜ୍ୱର ନାହିଁ ଏବଂ ଶ୍ୱାସ ଠିକ୍ ଅଛି।',
    originalLanguage: 'or',
    translatedText:
      'I stay in the hostel. I have had a headache for two days and it is difficult to study. I am worried because of the exams. There is no fever and my breathing is fine.',
    note: 'Campus student, 19, self-submitted through the patient intake form and later verified at the health centre. Structure extraction is running.',
    pipeline: true,
    // Still at the extraction step: the classification has not run yet, so this
    // case deliberately has no assessment and no flags yet.
    assessed: false,
    summaryText:
      'A 19-year-old campus resident reports a two-day headache with difficulty concentrating, and mentions exam-related worry. No fever or breathing difficulty reported. The safety layer evaluated the configured warning-sign rules and found no matches, so the case is in the routine queue. Awaiting health worker review.',
    summaryStatus: 'GENERATED',
    symptoms: [
      {
        name: 'Headache',
        duration: '2 days',
        severity: 'MILD',
        source: 'AI_EXTRACTION',
        originalText: 'ମୁଣ୍ଡ ବିନ୍ଧା ହେଉଛି',
        confidence: 0.88,
      },
      {
        name: 'Difficulty concentrating',
        duration: '2 days',
        source: 'AI_EXTRACTION',
        originalText: 'ପାଠ ପଢ଼ିବାରେ ଅସୁବିଧା',
        confidence: 0.7,
      },
    ],
    timeline: [
      { eventDate: '2 days ago', label: 'Headache started', source: 'AI_EXTRACTION', confidence: 0.8 },
      { eventDate: 'yesterday', label: 'Difficulty studying reported', source: 'PATIENT' },
      { eventDate: 'today', label: 'Submitted through the campus health centre', source: 'PATIENT' },
    ],
    missingInfo: [
      {
        label: 'Sleep pattern during exam week',
        detail: 'Not reported at intake.',
        importance: 'OPTIONAL',
        status: 'OPEN',
      },
      {
        label: 'Whether the headache is one-sided or all over',
        detail: 'Description not given.',
        importance: 'IMPORTANT',
        status: 'OPEN',
      },
    ],
    questions: [
      {
        question: 'ମୁଣ୍ଡ ବିନ୍ଧା ଦିନସାରା ରହୁଛି କି କେବେ କେବେ ଆସୁଛି?',
        rationale: 'The pattern is recorded for the reviewer.',
        status: 'PENDING',
      },
      {
        question: 'ଦିନକୁ କେତେ ଘଣ୍ଟା ଶୋଉଛନ୍ତି?',
        rationale: 'Context for the reviewer; not an assessment.',
        status: 'PENDING',
      },
    ],
  },

  // ------------------------------------------------- AWAITING INFORMATION --
  {
    code: 'TRI-2026-0004',
    patientCode: 'PT-2026-0004',
    facilityCode: 'PHC-CAMP-PURI',
    status: CASE_STATUS.AWAITING_INFORMATION,
    category: TRIAGE_CATEGORY.REVIEW,
    state: workflowState.AWAITING_INFORMATION,
    resumeState: workflowState.HEALTH_WORKER_REVIEW,
    createdVia: 'HEALTH_WORKER',
    createdByEmail: 'asha.patnaik@demo.triage',
    assignedToEmail: 'asha.patnaik@demo.triage',
    assignedRole: ROLES.HEALTH_WORKER,
    daysAgo: 5.2,
    hour: 10,
    minute: 20,
    complaint: 'Itchy rash on arms and legs for three days',
    narrative:
      'ତିନି ଦିନ ହେବ ମୋ ବାହୁ ଓ ଗୋଡ଼ରେ ଦାଗ ଦେଖାଯାଉଛି ଏବଂ କୁଣ୍ଡେଇ ହେଉଛି। ଜ୍ୱର ନାହିଁ, ଖାଇବାରେ ଅସୁବିଧା ନାହିଁ। ମୁଁ ଏଥିପାଇଁ ପୂର୍ବରୁ କୌଣସି ଚିକିତ୍ସା ନେଇନାହିଁ।',
    originalLanguage: 'or',
    translatedText:
      'For three days I have had marks on my arms and legs and they itch. There is no fever and I am eating normally. I have not taken any treatment for this before.',
    note: 'Campatient seen at the Puri public health camp. Rash reported on both arms and legs with itching; no fever or breathing difficulty reported. A photograph of the affected area and the date it first appeared were requested from the family on 12 August and have not yet been received.',
    pipeline: true,
    summaryText:
      'A 27-year-old woman seen at a public health camp reports an itchy rash on both arms and legs for three days, with no fever. The safety layer found no matches among the configured warning-sign rules; the nurse recorded that the description alone is thin for a decision and raised the category to REVIEW. A photograph of the affected area was requested and the case is parked awaiting that information.',
    summaryStatus: 'GENERATED',
    override: {
      byEmail: 'nurse.rekha@demo.triage',
      previousCategory: TRIAGE_CATEGORY.ROUTINE,
      note: 'Description is limited and the area cannot be seen at the camp. Placed in the review queue until the photograph arrives.',
      gapMinutes: 200,
    },
    symptoms: [
      {
        name: 'Rash on arms and legs',
        duration: '3 days',
        severity: 'MODERATE',
        source: 'AI_EXTRACTION',
        originalText: 'ବାହୁ ଓ ଗୋଡ଼ରେ ଦାଗ',
        confidence: 0.86,
      },
      {
        name: 'Itching',
        duration: '3 days',
        severity: 'MODERATE',
        source: 'AI_EXTRACTION',
        originalText: 'କୁଣ୍ଡେଇ ହେଉଛି',
        confidence: 0.82,
      },
      {
        name: 'Rash described as spread over both arms and legs',
        source: 'NURSE',
        notes: 'Seen at the camp; extent recorded by the nurse.',
        verifiedByEmail: 'nurse.rekha@demo.triage',
      },
    ],
    timeline: [
      { eventDate: '3 days ago', label: 'Marks first seen', source: 'AI_EXTRACTION', confidence: 0.7 },
      { eventDate: '2 days ago', label: 'Itching increased', source: 'PATIENT' },
      { eventDate: 'today', label: 'Seen at the health camp', source: 'HEALTH_WORKER' },
    ],
    missingInfo: [
      {
        label: 'Photograph of the affected area',
        detail: 'Requested from the family at the camp; not yet received.',
        importance: 'IMPORTANT',
        status: 'REQUESTED',
        requestedFrom: 'PATIENT',
      },
      {
        label: 'Date the marks first appeared',
        detail: 'Reported as about three days before the camp; exact date not confirmed.',
        importance: 'IMPORTANT',
        status: 'PROVIDED',
        providedValue: 'Reported as 10 August by the family.',
        byEmail: 'asha.patnaik@demo.triage',
      },
      {
        label: 'Whether any new soap or detergent was used at home',
        detail: 'Asked to record household context.',
        importance: 'OPTIONAL',
        status: 'OPEN',
      },
    ],
    questions: [
      {
        question: 'ଦାଗ କେଉଁ ଦିନ ପ୍ରଥମେ ଦେଖିଲେ ଏବଂ ଏହା ବଢ଼ୁଛି କି କମୁଛି?',
        rationale: 'The spread over time is recorded for the reviewer.',
        status: 'ASKED',
        byEmail: 'asha.patnaik@demo.triage',
      },
      {
        question: 'ଦାଗର ଫଟୋ ପଠାଇପାରିବେ କି?',
        rationale: 'The camp cannot view the area directly.',
        status: 'PENDING',
      },
    ],
    reviews: [
      {
        byEmail: 'nurse.rekha@demo.triage',
        decision: DECISIONS.REQUEST_INFO,
        notes:
          'Reviewed the intake information at the PHC. The rash is described but cannot be seen and no photograph has arrived. Requested a photograph and the date the marks appeared before the case is reviewed again.',
        findings: 'No fever, no breathing difficulty reported. Description limited.',
        gapMinutes: 380,
        timeSpentSeconds: 240,
        categoryBefore: TRIAGE_CATEGORY.ROUTINE,
        categoryAfter: TRIAGE_CATEGORY.REVIEW,
      },
    ],
  },

  // --------------------------------------------------- READY FOR REVIEW ----
  {
    code: 'TRI-2026-0005',
    patientCode: 'PT-2026-0013',
    facilityCode: 'IHU-KALINGA',
    status: CASE_STATUS.READY_FOR_REVIEW,
    category: TRIAGE_CATEGORY.REVIEW,
    state: workflowState.HEALTH_WORKER_REVIEW,
    createdVia: 'HEALTH_WORKER',
    createdByEmail: 'worker.ravi@demo.triage',
    assignedToEmail: 'worker.ravi@demo.triage',
    assignedRole: ROLES.HEALTH_WORKER,
    daysAgo: 0.8,
    complaint: 'Fall at the plant with injury to the left leg',
    narrative:
      'ଆଜି ସକାଳେ କାରଖାନାରେ ମୁଁ ସିଡ଼ିରୁ ଖସିପଡ଼ିଲି ଏବଂ ମୋ ବାଆଁ ଗୋଡ଼ରେ ଆଘାତ ଲାଗିଲା। ଚାଲିବାରେ ଅସୁବିଧା ହେଉଛି ଏବଂ ଫୁଲା ଅଛି। ଚର୍ମରେ କୌଣସି କଟା ଦାଗ ନାହିଁ।',
    originalLanguage: 'or',
    translatedText:
      'This morning at the factory I slipped from a ladder and hurt my left leg. Walking is difficult and there is swelling. There are no cuts on the skin.',
    note: 'Fall from the second step of a ladder at the Kalinga plant this morning. Injury to the left leg reported, swelling noted, able to stand with support. Seated in the health unit; case submitted for review.',
    pipeline: true,
    summaryText:
      'A 37-year-old plant worker reports a fall from a ladder at the industrial unit this morning, with injury and swelling of the left leg and difficulty walking. The safety layer matched the injury/accident rule and set the category to REVIEW. No cuts or bleeding were described. The case is in the health worker queue at the industrial health unit.',
    summaryStatus: 'ACCEPTED',
    summaryAcceptedByEmail: 'worker.ravi@demo.triage',
    symptoms: [
      {
        name: 'Injury to the left leg',
        duration: 'a few hours',
        severity: 'MODERATE',
        onset: 'sudden',
        source: 'AI_EXTRACTION',
        originalText: 'ମୋ ବାଆଁ ଗୋଡ଼ରେ ଆଘାତ ଲାଗିଲା',
        confidence: 0.9,
      },
      {
        name: 'Swelling of the left leg',
        severity: 'MODERATE',
        source: 'AI_EXTRACTION',
        originalText: 'ଫୁଲା ଅଛି',
        confidence: 0.85,
      },
      {
        name: 'Difficulty walking',
        source: 'AI_EXTRACTION',
        originalText: 'ଚାଲିବାରେ ଅସୁବିଧା ହେଉଛି',
        confidence: 0.83,
      },
      {
        name: 'Left leg swelling confirmed at the health unit',
        source: 'HEALTH_WORKER',
        notes: 'Observed at the unit; worker able to stand with support.',
        verifiedByEmail: 'worker.ravi@demo.triage',
      },
    ],
    timeline: [
      { eventDate: 'this morning', label: 'Slipped from a ladder at the plant', source: 'PATIENT' },
      { eventDate: 'after the fall', label: 'Swelling noticed on the left leg', source: 'AI_EXTRACTION', confidence: 0.8 },
      { eventDate: 'today', label: 'Brought to the industrial health unit', source: 'HEALTH_WORKER' },
    ],
    missingInfo: [
      {
        label: 'Whether the worker can put weight on the leg',
        detail: 'Reported as able to stand with support.',
        importance: 'IMPORTANT',
        status: 'PROVIDED',
        providedValue: 'Able to stand with support, cannot walk unaided.',
        byEmail: 'worker.ravi@demo.triage',
      },
      {
        label: 'Safety incident report number from the plant',
        detail: 'Requested from the shift supervisor.',
        importance: 'OPTIONAL',
        status: 'OPEN',
      },
    ],
    questions: [
      {
        question: 'ଗୋଡ଼ରେ ଓଜନ ଦେଇ ଠିଆ ହୋଇପାରୁଛନ୍ତି କି?',
        rationale: 'Recorded so the reviewer knows how the worker is moving.',
        status: 'ANSWERED',
        answer: 'ସହାୟତାରେ ଠିଆ ହୋଇପାରୁଛି, ଏକା ଚାଲିପାରୁନାହିଁ।',
        byEmail: 'worker.ravi@demo.triage',
      },
      {
        question: 'ଘଟଣା ସମୟରେ ଆଉ କାହା ସହିତ କିଛି ଘଟିଲା କି?',
        rationale: 'Workplace context for the incident record.',
        status: 'PENDING',
      },
    ],
    reviews: [
      {
        byEmail: 'worker.ravi@demo.triage',
        decision: DECISIONS.ACKNOWLEDGE,
        notes:
          'Screening recorded at the industrial health unit: worker seated, left leg swelling noted, able to stand with support. Case placed in the health worker queue for review.',
        findings: 'Swelling on the left leg noted. No cuts described.',
        gapMinutes: 150,
        timeSpentSeconds: 180,
      },
    ],
    reports: [
      {
        kind: REPORT_KINDS.IMAGE,
        originalName: 'left_leg_after_fall.jpg',
        mimeType: 'image/jpeg',
        extension: 'jpg',
        sizeBytes: 486_233,
        label: 'Photograph of the left leg taken at the unit',
        uploadedByEmail: 'worker.ravi@demo.triage',
        gapMinutes: 40,
        rawText:
          '[Photograph: left lower leg, lateral view. Swelling visible over the shin area. No open wound visible in the photograph. Skin intact. Lighting is uneven at the lower edge of the frame.]\n\nImage recorded at the Kalinga Industrial Health Unit. No measurement scale in the frame.',
        verifiedSummary: {
          reportType: 'Clinical photograph',
          collectedDate: 'Today, at the industrial health unit',
          facilityName: 'Kalinga Industrial Health Unit',
          measurements: [],
          observations: [
            'Swelling over the shin area of the left leg.',
            'No open wound visible in the photograph.',
            'No measurement scale in the frame — size cannot be judged from the image.',
          ],
          summary:
            'Photograph shows swelling over the left shin with intact skin. No wound visible. Reviewer should note that no scale is present.',
          uncertainFields: ['Size of the swelling (no scale in frame)'],
        },
      },
    ],
  },
  {
    code: 'TRI-2026-0006',
    patientCode: 'PT-2026-0007',
    facilityCode: 'CHC-BALASORE',
    status: CASE_STATUS.READY_FOR_REVIEW,
    category: TRIAGE_CATEGORY.URGENT,
    state: workflowState.HEALTH_WORKER_REVIEW,
    createdVia: 'HEALTH_WORKER',
    createdByEmail: 'worker.ravi@demo.triage',
    assignedToEmail: 'worker.ravi@demo.triage',
    assignedRole: ROLES.HEALTH_WORKER,
    daysAgo: 1.2,
    hour: 11,
    minute: 5,
    complaint: 'Chest pain and sweating during a shift',
    narrative:
      'पिछले तीन घंटे से मेरे सीने में दर्द हो रहा है और पसीना आ रहा है। सीने में जकड़न भी लग रही है। मैं प्लांट में काम करता हूँ और ड्यूटी के बीच में यह तकलीफ शुरू हुई। मुझे डर लग रहा है।',
    originalLanguage: 'hi',
    translatedText:
      'For the last three hours I have had pain in my chest and I am sweating. There is also tightness in my chest. I work at the plant and this started during my shift. I am frightened.',
    note: 'Presented at the company clinic during a shift. Chest discomfort and sweating reported, beginning about three hours ago. Resting and not walking around. Nurse informed immediately; case submitted for review.',
    pipeline: true,
    summaryText:
      'A 46-year-old worker at the Balasore plant reports three hours of chest pain with sweating, which began during his shift. The safety layer matched the chest pain warning-sign rule and classified the case as URGENT; the health worker record notes that the nurse was informed immediately. Awaiting health worker review in the queue.',
    summaryStatus: 'ACCEPTED',
    summaryAcceptedByEmail: 'worker.ravi@demo.triage',
    symptoms: [
      {
        name: 'Pain in the chest',
        duration: '3 hours',
        severity: 'SEVERE',
        onset: 'sudden',
        source: 'AI_EXTRACTION',
        originalText: 'सीने में दर्द हो रहा है',
        confidence: 0.94,
      },
      {
        name: 'Sweating',
        duration: '3 hours',
        source: 'AI_EXTRACTION',
        originalText: 'पसीना आ रहा है',
        confidence: 0.9,
      },
      {
        name: 'Tightness in the chest',
        duration: '3 hours',
        source: 'AI_EXTRACTION',
        originalText: 'सीने में जकड़न भी लग रही है',
        confidence: 0.88,
      },
      {
        name: 'Reports feeling frightened',
        source: 'HEALTH_WORKER',
        notes: 'Recorded at the clinic desk; worker is resting.',
      },
    ],
    timeline: [
      { eventDate: '3 hours ago', label: 'Pain in the chest started during the shift', source: 'PATIENT' },
      { eventDate: '2 hours ago', label: 'Sweating reported', source: 'AI_EXTRACTION', confidence: 0.8 },
      { eventDate: 'today', label: 'Came to the company clinic', source: 'PATIENT' },
    ],
    missingInfo: [
      {
        label: 'Whether the pain travels to the arm, neck or back',
        detail: 'Not described at intake.',
        importance: 'CRITICAL',
        status: 'REQUESTED',
        requestedFrom: 'PATIENT',
      },
      {
        label: 'Any previous clinic visits for the same complaint',
        detail: 'No record found at this clinic.',
        importance: 'IMPORTANT',
        status: 'OPEN',
      },
    ],
    questions: [
      {
        question: 'दर्द कहीं और भी जा रहा है — बाएँ हाथ, गर्दन या पीठ में?',
        rationale: 'The spread of the discomfort is recorded for the reviewer.',
        status: 'ASKED',
        byEmail: 'worker.ravi@demo.triage',
      },
      {
        question: 'दर्द शुरू होने से पहले क्या आपने कोई असामान्य काम किया था?',
        rationale: 'Context before the episode started.',
        status: 'PENDING',
      },
    ],
    reviews: [
      {
        byEmail: 'worker.ravi@demo.triage',
        decision: DECISIONS.ACKNOWLEDGE,
        notes:
          'Screening recorded at the company clinic: worker resting, pain and sweating reported, started about three hours ago. Nurse informed immediately. Case queued for review.',
        findings: 'Observed resting at the clinic desk. Safety layer flagged chest pain as URGENT.',
        gapMinutes: 120,
        timeSpentSeconds: 210,
      },
    ],
  },
  {
    code: 'TRI-2026-0007',
    patientCode: 'PT-2026-0016',
    facilityCode: 'CHC-CAMPUS',
    status: CASE_STATUS.READY_FOR_REVIEW,
    category: TRIAGE_CATEGORY.REVIEW,
    state: workflowState.HEALTH_WORKER_REVIEW,
    createdVia: 'PATIENT_SELF',
    createdByEmail: 'asha.patnaik@demo.triage',
    assignedToEmail: 'asha.patnaik@demo.triage',
    assignedRole: ROLES.HEALTH_WORKER,
    daysAgo: 2.1,
    hour: 9,
    minute: 40,
    complaint: 'Fever for five days with body ache',
    narrative:
      'আমার পাঁচ দিন ধরে জ্বর আছে আর শরীর ব্যথা করছে। গতকাল থেকে গলা ব্যথা বেড়েছে। আমি ক্যাম্পাসের হোস্টেলে থাকি এবং খাওয়া কমে গেছে।',
    originalLanguage: 'bn',
    translatedText:
      'I have had fever for five days and my body aches. Since yesterday my throat pain has increased. I live in the campus hostel and I am eating less.',
    note: 'Campus student. Reports fever for 5 days with body ache and sore throat, appetite reduced. No breathing difficulty reported. Temperature recorded at the health centre. Case submitted for review.',
    pipeline: true,
    summaryText:
      'A 29-year-old campus resident reports five days of fever with body ache and a sore throat that has worsened since yesterday, and reduced appetite. The safety layer matched the prolonged-fever rule and set the category to REVIEW. No breathing difficulty was reported. The case is in the health worker queue.',
    summaryStatus: 'ACCEPTED',
    summaryAcceptedByEmail: 'asha.patnaik@demo.triage',
    symptoms: [
      {
        name: 'Fever',
        duration: '5 days',
        severity: 'MODERATE',
        source: 'AI_EXTRACTION',
        originalText: 'পাঁচ দিন ধরে জ্বর আছে',
        confidence: 0.91,
      },
      {
        name: 'Body ache',
        duration: '5 days',
        severity: 'MODERATE',
        source: 'AI_EXTRACTION',
        originalText: 'শরীর ব্যথা করছে',
        confidence: 0.86,
      },
      {
        name: 'Sore throat',
        duration: '2 days',
        severity: 'MODERATE',
        source: 'AI_EXTRACTION',
        originalText: 'গলা ব্যথা বেড়েছে',
        confidence: 0.84,
      },
      {
        name: 'Reduced appetite',
        source: 'NURSE',
        notes: 'Reported at the health centre.',
        verifiedByEmail: 'nurse.lata@dh.triage',
      },
    ],
    timeline: [
      { eventDate: '5 days ago', label: 'Fever started', source: 'AI_EXTRACTION', confidence: 0.82 },
      { eventDate: 'yesterday', label: 'Throat pain increased', source: 'PATIENT' },
      { eventDate: 'today', label: 'Came to the campus health centre', source: 'PATIENT' },
    ],
    missingInfo: [
      {
        label: 'Whether the fever comes down between readings',
        detail: 'Not described at intake.',
        importance: 'IMPORTANT',
        status: 'PROVIDED',
        providedValue: 'Reported as coming down after rest, then rising again in the evening.',
        byEmail: 'nurse.lata@dh.triage',
      },
      {
        label: 'Any other student in the hostel with the same complaint',
        detail: 'Asked for the hostel record.',
        importance: 'OPTIONAL',
        status: 'OPEN',
      },
    ],
    questions: [
      {
        question: 'জ্বর কি দিনে কমে আবার রাতে বাড়ে?',
        rationale: 'The pattern is recorded for the reviewer.',
        status: 'ANSWERED',
        answer: 'হ্যাঁ, বিকেলে আবার বাড়ে।',
        byEmail: 'asha.patnaik@demo.triage',
      },
      {
        question: 'হোস্টেলে আর কারও একই রকম সমস্যা আছে কি?',
        rationale: 'Hostel context is recorded at screening.',
        status: 'PENDING',
      },
    ],
    reviews: [
      {
        byEmail: 'asha.patnaik@demo.triage',
        decision: DECISIONS.ACKNOWLEDGE,
        notes:
          'Screening recorded at the campus health centre. Fever pattern confirmed with the student, appetite reduced, no breathing difficulty reported. Case queued for review.',
        findings: 'Student is walking and talking normally at the centre.',
        gapMinutes: 90,
        timeSpentSeconds: 200,
      },
    ],
    reports: [
      {
        kind: REPORT_KINDS.LAB_REPORT,
        originalName: 'CBC_report_Aug2026.pdf',
        mimeType: 'application/pdf',
        extension: 'pdf',
        sizeBytes: 218_774,
        label: 'Blood count report from the campus centre',
        uploadedByEmail: 'asha.patnaik@demo.triage',
        gapMinutes: 55,
        rawText:
          'CAMPUS HEALTH CENTRE — HAEMATOLOGY LABORATORY\nPatient: (name withheld in demo data)   Age/Sex: 29 / Female\nSample: Whole blood (EDTA)   Collected: this week\n\nCOMPLETE BLOOD COUNT\nHaemoglobin            9.2 g/dL        (Reference 12.0 - 15.0)   LOW\nTotal WBC count        11200 /uL        (Reference 4000 - 11000)  HIGH\nPlatelet count         1.9 lakh/uL     (Reference 1.5 - 4.5 lakh/uL)\nPacked cell volume     31 %            (Reference 36 - 46)       LOW\nMCV                    78 fL           (Reference 80 - 100)      LOW\nDifferential: Neutrophils 72 %, Lymphocytes 22 %, Eosinophils 4 %\n\nRemarks: Report generated at the campus laboratory. Values flagged above are outside the printed reference range and should be read with the clinical picture by the treating professional.',
        verifiedSummary: {
          reportType: 'Complete blood count',
          collectedDate: 'This week (exact date not printed on the slip)',
          facilityName: 'Campus Health Centre',
          measurements: [
            { name: 'Haemoglobin', value: '9.2', unit: 'g/dL', referenceRange: '12.0 - 15.0', flag: 'LOW' },
            { name: 'Total WBC count', value: '11200', unit: '/uL', referenceRange: '4000 - 11000', flag: 'HIGH' },
            { name: 'Platelet count', value: '1.9', unit: 'lakh/uL', referenceRange: '1.5 - 4.5', flag: 'NORMAL' },
            { name: 'Packed cell volume', value: '31', unit: '%', referenceRange: '36 - 46', flag: 'LOW' },
            { name: 'MCV', value: '78', unit: 'fL', referenceRange: '80 - 100', flag: 'LOW' },
            { name: 'Neutrophils', value: '72', unit: '%', referenceRange: '40 - 70', flag: 'HIGH' },
          ],
          observations: [
            'Haemoglobin below the printed reference range.',
            'Total WBC count just above the printed reference range.',
          ],
          summary:
            'Blood count slip entered into the record. Haemoglobin and packed cell volume are below the printed reference range and the WBC count is slightly above it. Values are stored verbatim; the reviewer reads them alongside the case.',
          uncertainFields: ['Collection date is not printed legibly on the slip'],
        },
        verifiedByEmail: 'nurse.lata@dh.triage',
      },
    ],
  },

  // -------------------------------------------------- UNDER NURSE REVIEW ---
  {
    code: 'TRI-2026-0008',
    patientCode: 'PT-2026-0020',
    facilityCode: 'PHC-BBSR',
    status: CASE_STATUS.UNDER_NURSE_REVIEW,
    category: TRIAGE_CATEGORY.REVIEW,
    state: workflowState.NURSE_REVIEW,
    createdVia: 'HEALTH_WORKER',
    createdByEmail: 'asha.patnaik@demo.triage',
    assignedToEmail: 'nurse.rekha@demo.triage',
    assignedRole: ROLES.NURSE,
    daysAgo: 2.4,
    hour: 8,
    minute: 30,
    complaint: 'Vomiting in a child, not keeping fluids down',
    narrative:
      'ଗତକାଲି ରାତିରୁ ମୋ ଝିଅ ବାରମ୍ବାର ବାନ୍ତି କରୁଛି। ପାଣି ପିଇଲେ ମଧ୍ୟ ବାନ୍ତି ହେଉଛି। ସେ ଦୁର୍ବଳ ଲାଗୁଛି ଏବଂ ଖେଳୁନାହିଁ।',
    originalLanguage: 'or',
    translatedText:
      'Since last night my daughter has been vomiting repeatedly. Even when she drinks water she vomits. She seems weak and is not playing.',
    note: 'Child, 4 years. Mother reports continuous vomiting since last night; fluids are not being retained. Child is quiet and less active than usual. Referred to the nurse at PHC Bhubaneswar for review.',
    pipeline: true,
    summaryText:
      'A 4-year-old child brought by her mother reports repeated vomiting since last night, with fluids not being retained, reduced activity and weakness. The safety layer matched the dehydration warning-sign rule and set the category to REVIEW. The case is with the nurse at PHC Bhubaneswar.',
    summaryStatus: 'ACCEPTED',
    summaryAcceptedByEmail: 'asha.patnaik@demo.triage',
    symptoms: [
      {
        name: 'Repeated vomiting',
        duration: 'since last night',
        severity: 'MODERATE',
        source: 'AI_EXTRACTION',
        originalText: 'ବାରମ୍ବାର ବାନ୍ତି କରୁଛି',
        confidence: 0.9,
      },
      {
        name: 'Fluids not retained',
        duration: 'since last night',
        source: 'AI_EXTRACTION',
        originalText: 'ପାଣି ପିଇଲେ ମଧ୍ୟ ବାନ୍ତି ହେଉଛି',
        confidence: 0.85,
      },
      {
        name: 'Less active than usual',
        source: 'AI_EXTRACTION',
        originalText: 'ଖେଳୁନାହିଁ',
        confidence: 0.8,
      },
      {
        name: 'Child awake and responsive on arrival',
        source: 'NURSE',
        notes: 'Observed at the PHC on arrival; recorded for the review.',
        verifiedByEmail: 'nurse.rekha@demo.triage',
      },
    ],
    timeline: [
      { eventDate: 'last night', label: 'Vomiting started', source: 'PATIENT' },
      { eventDate: 'this morning', label: 'Fluids not staying down', source: 'AI_EXTRACTION', confidence: 0.8 },
      { eventDate: 'today', label: 'Brought to PHC Bhubaneswar', source: 'HEALTH_WORKER' },
    ],
    missingInfo: [
      {
        label: 'Number of vomiting episodes since last night',
        detail: 'Count not given by the mother.',
        importance: 'IMPORTANT',
        status: 'REQUESTED',
        requestedFrom: 'PATIENT',
      },
      {
        label: 'Whether the child has passed urine this morning',
        detail: 'Asked at the desk; answer not yet recorded.',
        importance: 'IMPORTANT',
        status: 'REQUESTED',
        requestedFrom: 'PATIENT',
      },
    ],
    questions: [
      {
        question: 'ରାତିରୁ କେତେଥର ବାନ୍ତି ହୋଇଛି?',
        rationale: 'Episode count is recorded for the reviewer.',
        status: 'ASKED',
        byEmail: 'nurse.rekha@demo.triage',
      },
      {
        question: 'ପିଲା ଆଜି ସକାଳେ ପରିସ୍ରା କରିଛି କି?',
        rationale: 'Recorded as an observation, not an assessment.',
        status: 'PENDING',
      },
    ],
    reviews: [
      {
        byEmail: 'asha.patnaik@demo.triage',
        decision: DECISIONS.ACKNOWLEDGE,
        notes:
          'Screening recorded at PHC Bhubaneswar. Mother reports repeated vomiting overnight and fluids not staying down. Child quiet but responsive. Forwarded to the nurse.',
        findings: 'Child awake and responsive; sitting with the mother.',
        gapMinutes: 75,
        timeSpentSeconds: 190,
      },
      {
        byEmail: 'asha.patnaik@demo.triage',
        decision: DECISIONS.FORWARD,
        notes: 'Screening complete. Handing the case to the nurse for review.',
        gapMinutes: 30,
        timeSpentSeconds: 60,
      },
    ],
  },
  {
    code: 'TRI-2026-0009',
    patientCode: 'PT-2026-0009',
    facilityCode: 'PHC-BBSR',
    status: CASE_STATUS.UNDER_NURSE_REVIEW,
    category: TRIAGE_CATEGORY.URGENT,
    state: workflowState.NURSE_REVIEW,
    createdVia: 'HEALTH_WORKER',
    createdByEmail: 'asha.patnaik@demo.triage',
    assignedToEmail: 'nurse.rekha@demo.triage',
    assignedRole: ROLES.NURSE,
    daysAgo: 0.9,
    complaint: 'Fever in a two-month-old baby, feeding less',
    narrative:
      'ମୋ ଛୁଆ ଦୁଇ ମାସର। ଗତକାଲି ସନ୍ଧ୍ୟାରୁ ତା ଦେହରେ ଜ୍ୱର ଅଛି ଏବଂ ଶରୀର ଗରମ ଲାଗୁଛି। ସେ ଦୁଧ କମ୍ ପିଉଛି ଏବଂ ବହୁତ ଶୋଇଛି।',
    originalLanguage: 'or',
    translatedText:
      'My baby is two months old. Since yesterday evening the baby has had a fever and the body feels hot. The baby is drinking less milk and sleeping a lot.',
    note: 'Infant, 2 months. Mother reports the baby has been hot to touch since yesterday evening and is not feeding well; the baby is sleeping more than usual. Baby examined at the PHC; nurse review in progress.',
    pipeline: true,
    summaryText:
      'A two-month-old infant brought by the mother is reported to have been hot since yesterday evening, feeding less and sleeping more than usual. The safety layer matched two configured warning-sign rules (fever in an infant under three months, and poor feeding in an infant) and classified the case as URGENT. Nurse review is in progress at PHC Bhubaneswar.',
    summaryStatus: 'ACCEPTED',
    summaryAcceptedByEmail: 'asha.patnaik@demo.triage',
    symptoms: [
      {
        name: 'Fever reported in an infant under three months',
        duration: 'since yesterday evening',
        severity: 'MODERATE',
        source: 'AI_EXTRACTION',
        originalText: 'ତା ଦେହରେ ଜ୍ୱର ଅଛି',
        confidence: 0.9,
      },
      {
        name: 'Feeding less than usual',
        duration: 'since last night',
        source: 'AI_EXTRACTION',
        originalText: 'ଦୁଧ କମ୍ ପିଉଛି',
        confidence: 0.87,
      },
      {
        name: 'Sleeping more than usual',
        duration: 'since last night',
        source: 'AI_EXTRACTION',
        originalText: 'ବହୁତ ଶୋଇଛି',
        confidence: 0.8,
      },
      {
        name: 'Baby examined by the nurse on arrival',
        source: 'NURSE',
        notes: 'Observation recorded at the PHC; baby awake during the examination.',
        verifiedByEmail: 'nurse.rekha@demo.triage',
      },
    ],
    timeline: [
      { eventDate: 'yesterday evening', label: 'Baby felt hot to touch', source: 'PATIENT' },
      { eventDate: 'last night', label: 'Feeding reduced', source: 'AI_EXTRACTION', confidence: 0.82 },
      { eventDate: 'today', label: 'Brought to PHC Bhubaneswar', source: 'HEALTH_WORKER' },
    ],
    missingInfo: [
      {
        label: 'Whether the baby has fed in the last six hours',
        detail: 'Reported as feeding less; last feed time not recorded.',
        importance: 'CRITICAL',
        status: 'REQUESTED',
        requestedFrom: 'PATIENT',
      },
      {
        label: 'Whether the baby has passed urine since last night',
        detail: 'Asked at the desk.',
        importance: 'IMPORTANT',
        status: 'PROVIDED',
        providedValue: 'Mother reports one wet cloth this morning.',
        byEmail: 'nurse.rekha@demo.triage',
      },
    ],
    questions: [
      {
        question: 'ଶେଷ ଥର କେବେ ଦୁଧ ପିଇଛି ଏବଂ କେତେ ସମୟ ଧରି ପିଉଛି?',
        rationale: 'Feed record is needed by the reviewer.',
        status: 'ANSWERED',
        answer: 'ଆଜି ସକାଳେ ଅଳ୍ପ ପିଇଛି, ପୂର୍ବ ପରି ପିଉନାହିଁ।',
        byEmail: 'nurse.rekha@demo.triage',
      },
      {
        question: 'ଛୁଆର ଶରୀର କେବେ ଗରମ ଲାଗିଲା?',
        rationale: 'Onset time is recorded for the reviewer.',
        status: 'ASKED',
        byEmail: 'asha.patnaik@demo.triage',
      },
    ],
    acknowledgeFlags: [
      {
        codes: ['WARNING_SIGN_INFANT_FEVER', 'WARNING_SIGN_INFANT_FEEDING'],
        byEmail: 'nurse.rekha@demo.triage',
        note: 'Seen and acted on — baby examined on arrival and kept for nurse review; doctor informed.',
        gapMinutes: 60,
      },
    ],
    reviews: [
      {
        byEmail: 'asha.patnaik@demo.triage',
        decision: DECISIONS.ACKNOWLEDGE,
        notes:
          'Screening recorded at PHC Bhubaneswar. Mother reports the baby has been hot since yesterday evening, feeding less and sleeping more. Baby undressed and examined with the mother present; forwarded to the nurse.',
        findings: 'Baby awake during examination; feeding history taken from the mother.',
        gapMinutes: 50,
        timeSpentSeconds: 220,
      },
      {
        byEmail: 'asha.patnaik@demo.triage',
        decision: DECISIONS.FORWARD,
        notes: 'Infant case handed directly to the nurse. Doctor informed at the same time.',
        gapMinutes: 20,
        timeSpentSeconds: 45,
      },
    ],
  },

  // ------------------------------------------------- UNDER DOCTOR REVIEW ---
  {
    code: 'TRI-2026-0010',
    patientCode: 'PT-2026-0012',
    facilityCode: 'CHC-CAMPUS',
    status: CASE_STATUS.UNDER_DOCTOR_REVIEW,
    category: TRIAGE_CATEGORY.REVIEW,
    state: workflowState.DOCTOR_REVIEW,
    createdVia: 'PATIENT_KIOSK',
    createdByEmail: 'asha.patnaik@demo.triage',
    assignedToEmail: 'dr.iqbal@dh.triage',
    assignedRole: ROLES.DOCTOR,
    daysAgo: 4.3,
    hour: 14,
    minute: 15,
    complaint: 'Cough and cold for four days, worse at night',
    narrative:
      'चार दिन से खांसी और जुकाम है। रात में खांसी बढ़ जाती है जिससे सोना मुश्किल होता है। बुखार नहीं है। मैं कैंपस की मेस में काम करती हूँ।',
    originalLanguage: 'hi',
    translatedText:
      'I have had a cough and cold for four days. The cough gets worse at night and it is difficult to sleep. There is no fever. I work in the campus mess.',
    note: 'Campus mess staff, 22. Cough and cold for four days, worse at night. No fever or breathlessness reported. Nurse recorded observations and forwarded the case for doctor review.',
    pipeline: true,
    summaryText:
      'A 22-year-old campus mess worker reports four days of cough and cold with night-time worsening and disturbed sleep, and no fever. The safety layer found no matches among the configured warning-sign rules; the nurse recorded that the case still needs a clinician look and raised it to REVIEW. The case is with the doctor.',
    summaryStatus: 'ACCEPTED',
    summaryAcceptedByEmail: 'nurse.rekha@demo.triage',
    override: {
      byEmail: 'nurse.rekha@demo.triage',
      previousCategory: TRIAGE_CATEGORY.ROUTINE,
      note: 'Night-time symptoms are disturbing sleep and the patient works in food handling. Placed in the review queue for a clinician decision.',
      gapMinutes: 260,
    },
    symptoms: [
      {
        name: 'Cough',
        duration: '4 days',
        severity: 'MODERATE',
        source: 'AI_EXTRACTION',
        originalText: 'चार दिन से खांसी',
        confidence: 0.9,
      },
      {
        name: 'Runny nose',
        duration: '4 days',
        severity: 'MILD',
        source: 'AI_EXTRACTION',
        originalText: 'जुकाम है',
        confidence: 0.85,
      },
      {
        name: 'Cough worse at night',
        duration: '4 days',
        source: 'AI_EXTRACTION',
        originalText: 'रात में खांसी बढ़ जाती है',
        confidence: 0.8,
      },
    ],
    timeline: [
      { eventDate: '4 days ago', label: 'Cough and cold started', source: 'AI_EXTRACTION', confidence: 0.8 },
      { eventDate: 'at night', label: 'Cough becomes worse', source: 'PATIENT' },
      { eventDate: 'today', label: 'Visited the campus health centre', source: 'PATIENT' },
    ],
    missingInfo: [
      {
        label: 'Whether the cough brings up anything',
        detail: 'Not described at intake.',
        importance: 'IMPORTANT',
        status: 'PROVIDED',
        providedValue: 'Reported as a dry cough.',
        byEmail: 'nurse.rekha@demo.triage',
      },
      {
        label: 'Whether anyone at the mess is unwell',
        detail: 'Asked for the workplace record.',
        importance: 'OPTIONAL',
        status: 'OPEN',
      },
    ],
    questions: [
      {
        question: 'खांसी में कुछ निकलता है या सूखी खांसी है?',
        rationale: 'Recorded for the reviewer.',
        status: 'ANSWERED',
        answer: 'सूखी खांसी है।',
        byEmail: 'nurse.rekha@demo.triage',
      },
      {
        question: 'रात में सोने के लिए कुछ करना पड़ता है?',
        rationale: 'Sleep impact is recorded for the reviewer.',
        status: 'PENDING',
      },
    ],
    reviews: [
      {
        byEmail: 'asha.patnaik@demo.triage',
        decision: DECISIONS.ACKNOWLEDGE,
        notes: 'Screening note recorded at the campus health centre.',
        findings: 'Cough and cold reported; no fever.',
        gapMinutes: 120,
        timeSpentSeconds: 180,
      },
      {
        byEmail: 'nurse.rekha@demo.triage',
        decision: DECISIONS.FORWARD,
        notes:
          'Reviewed the intake information. Dry cough, worse at night, no fever reported. Recorded observations and forwarded to the doctor for a decision.',
        findings: 'Chest clear on listening as recorded by the nurse.',
        gapMinutes: 300,
        timeSpentSeconds: 260,
        categoryBefore: TRIAGE_CATEGORY.ROUTINE,
        categoryAfter: TRIAGE_CATEGORY.REVIEW,
      },
    ],
    reports: [
      {
        kind: REPORT_KINDS.LAB_REPORT,
        originalName: 'fasting_glucose_report.pdf',
        mimeType: 'application/pdf',
        extension: 'pdf',
        sizeBytes: 143_882,
        label: 'Blood sugar slip brought by the patient',
        uploadedByEmail: 'nurse.rekha@demo.triage',
        gapMinutes: 210,
        rawText:
          'CAMPUS HEALTH CENTRE — BIOCHEMISTRY\nPatient: (name withheld in demo data)   Age/Sex: 22 / Female\nSample: Fluoride plasma, fasting\n\nFasting plasma glucose     168 mg/dL     (Reference 70 - 110 mg/dL)   HIGH\nPost-prandial glucose        204 mg/dL     (Reference 70 - 140 mg/dL)   HIGH\n\nNote printed on the slip: single reading on the day of collection; a repeat sample on another day is advised before any conclusion is drawn.',
        verifiedSummary: {
          reportType: 'Blood glucose slip',
          collectedDate: 'This week',
          facilityName: 'Campus Health Centre',
          measurements: [
            { name: 'Fasting plasma glucose', value: '168', unit: 'mg/dL', referenceRange: '70 - 110', flag: 'HIGH' },
            { name: 'Post-prandial glucose', value: '204', unit: 'mg/dL', referenceRange: '70 - 140', flag: 'HIGH' },
          ],
          observations: [
            'Both glucose readings are above the printed reference range.',
            'The slip itself advises a repeat sample on another day.',
          ],
          summary:
            'Two glucose readings recorded above the printed reference range. The slip notes that a repeat sample is advised. Values are stored as printed; the reviewer interprets them.',
          uncertainFields: [],
        },
        verifiedByEmail: 'nurse.rekha@demo.triage',
      },
    ],
  },
  {
    code: 'TRI-2026-0011',
    patientCode: 'PT-2026-0003',
    facilityCode: 'DH-KHORDHA',
    status: CASE_STATUS.UNDER_DOCTOR_REVIEW,
    category: TRIAGE_CATEGORY.URGENT,
    state: workflowState.DOCTOR_REVIEW,
    createdVia: 'HEALTH_WORKER',
    createdByEmail: 'nurse.lata@dh.triage',
    assignedToEmail: 'dr.iqbal@dh.triage',
    assignedRole: ROLES.DOCTOR,
    daysAgo: 5.6,
    hour: 9,
    minute: 10,
    complaint: 'Fainting episode in an older adult, now weak and dizzy',
    narrative:
      'ଗତକାଲି ସକାଳେ ମୁଁ ପାଣି ଆଣିବାକୁ ଯିବା ସମୟରେ ଅଚେତ ହୋଇ ପଡ଼ିଗଲି। ପରିବାର ଲୋକେ ମୋତେ ଉଠାଇଲେ। ଏବେ ମୋ ଦେହ ଦୁର୍ବଳ ଲାଗୁଛି ଏବଂ ମୁଣ୍ଡ ଘୂରୁଛି।',
    originalLanguage: 'or',
    translatedText:
      'Yesterday morning, while I was going to fetch water, I fell unconscious. My family lifted me up. Now I feel weak and my head is spinning.',
    note: 'Older adult, 71. Family reports an episode of loss of consciousness yesterday morning, recovered at home. Now reports weakness and dizziness on standing. Reviewed at the district hospital and forwarded to the doctor.',
    pipeline: true,
    summaryText:
      'A 71-year-old man reports an episode of loss of consciousness yesterday morning while walking, recovered at home, and now reports weakness and dizziness on standing. The safety layer matched the altered-consciousness rule and an older-adult signal, and classified the case as URGENT. The case is with the doctor at District Hospital Khordha.',
    summaryStatus: 'ACCEPTED',
    summaryAcceptedByEmail: 'nurse.lata@dh.triage',
    symptoms: [
      {
        name: 'Episode of loss of consciousness',
        duration: 'yesterday morning',
        severity: 'SEVERE',
        onset: 'sudden',
        source: 'AI_EXTRACTION',
        originalText: 'ମୁଁ ଅଚେତ ହୋଇ ପଡ଼ିଗଲି',
        confidence: 0.93,
      },
      {
        name: 'Weakness',
        duration: 'since yesterday',
        severity: 'MODERATE',
        source: 'AI_EXTRACTION',
        originalText: 'ଦେହ ଦୁର୍ବଳ ଲାଗୁଛି',
        confidence: 0.86,
      },
      {
        name: 'Dizziness on standing',
        duration: 'since yesterday',
        source: 'AI_EXTRACTION',
        originalText: 'ମୁଣ୍ଡ ଘୂରୁଛି',
        confidence: 0.84,
      },
      {
        name: 'Walking with family support at the hospital',
        source: 'NURSE',
        notes: 'Observed on arrival; recorded for the review.',
        verifiedByEmail: 'nurse.lata@dh.triage',
      },
    ],
    timeline: [
      { eventDate: 'yesterday morning', label: 'Fell unconscious while walking', source: 'PATIENT' },
      { eventDate: 'yesterday afternoon', label: 'Weakness reported at home', source: 'AI_EXTRACTION', confidence: 0.78 },
      { eventDate: 'today', label: 'Brought to District Hospital Khordha', source: 'HEALTH_WORKER' },
    ],
    missingInfo: [
      {
        label: 'How long the unconscious episode lasted',
        detail: 'Family reports a short episode; exact duration not known.',
        importance: 'IMPORTANT',
        status: 'REQUESTED',
        requestedFrom: 'PATIENT',
      },
      {
        label: 'Whether anything like this happened before',
        detail: 'Family reports it has not happened before; recorded for the reviewer.',
        importance: 'IMPORTANT',
        status: 'PROVIDED',
        providedValue: 'Family reports no previous episode.',
        byEmail: 'nurse.lata@dh.triage',
      },
    ],
    questions: [
      {
        question: 'ଚେତା ହରାଇବା ସମୟରେ କେତେ ସମୟ ଲାଗିଲା?',
        rationale: 'Duration is needed by the reviewer.',
        status: 'ASKED',
        byEmail: 'nurse.lata@dh.triage',
      },
      {
        question: 'ଆଜି ସକାଳେ କିଛି ଖାଇଛନ୍ତି କି?',
        rationale: 'Recorded as context for the reviewer.',
        status: 'ANSWERED',
        answer: 'ସକାଳରୁ ଚା ଓ ଅଳ୍ପ ରୁଟି ଖାଇଛନ୍ତି।',
        byEmail: 'nurse.lata@dh.triage',
      },
    ],
    acknowledgeFlags: [
      {
        codes: ['WARNING_SIGN_CONSCIOUSNESS'],
        byEmail: 'nurse.lata@dh.triage',
        note: 'Seen and acted on — patient brought in for examination and kept under observation at the district hospital.',
        gapMinutes: 90,
      },
    ],
    reviews: [
      {
        byEmail: 'nurse.lata@dh.triage',
        decision: DECISIONS.ACKNOWLEDGE,
        notes:
          'Screening recorded on arrival at the district hospital. Family describes the unconscious episode and recovery at home. Patient kept seated; observations recorded.',
        findings: 'Patient walks with family support. Alert and answering questions.',
        gapMinutes: 140,
        timeSpentSeconds: 240,
      },
      {
        byEmail: 'nurse.lata@dh.triage',
        decision: DECISIONS.FORWARD,
        notes:
          'Nurse review completed: episode history taken from the family, observations recorded, medicines list from home noted. Forwarded to the doctor for a decision.',
        findings: 'No injury from the fall reported by the family.',
        gapMinutes: 260,
        timeSpentSeconds: 300,
      },
    ],
    reports: [
      {
        kind: REPORT_KINDS.LAB_REPORT,
        originalName: 'DHK_lab_slip_Aug2026.pdf',
        mimeType: 'application/pdf',
        extension: 'pdf',
        sizeBytes: 264_119,
        label: 'Lab slip from District Hospital Khordha',
        uploadedByEmail: 'nurse.lata@dh.triage',
        gapMinutes: 320,
        rawText:
          'DISTRICT HOSPITAL KHORDHA — CLINICAL LABORATORY\nPatient: (name withheld in demo data)   Age/Sex: 71 / Male\n\nHaemoglobin                11.4 g/dL      (Reference 13.0 - 17.0)   LOW\nTotal WBC count            7400 /uL       (Reference 4000 - 11000)\nPlatelet count             2.3 lakh/uL    (Reference 1.5 - 4.5 lakh/uL)\nFasting plasma glucose      98 mg/dL       (Reference 70 - 110 mg/dL)\nSerum creatinine           1.1 mg/dL      (Reference 0.7 - 1.3 mg/dL)\nTSH                        3.9 mIU/L      (Reference 0.4 - 4.0 mIU/L)\n\nRemarks: Values outside the printed reference range are flagged on the left. Report to be read alongside the clinical record.',
        verifiedSummary: {
          reportType: 'Laboratory slip',
          collectedDate: 'Today',
          facilityName: 'District Hospital Khordha',
          measurements: [
            { name: 'Haemoglobin', value: '11.4', unit: 'g/dL', referenceRange: '13.0 - 17.0', flag: 'LOW' },
            { name: 'Total WBC count', value: '7400', unit: '/uL', referenceRange: '4000 - 11000', flag: 'NORMAL' },
            { name: 'Platelet count', value: '2.3', unit: 'lakh/uL', referenceRange: '1.5 - 4.5', flag: 'NORMAL' },
            { name: 'Fasting plasma glucose', value: '98', unit: 'mg/dL', referenceRange: '70 - 110', flag: 'NORMAL' },
            { name: 'Serum creatinine', value: '1.1', unit: 'mg/dL', referenceRange: '0.7 - 1.3', flag: 'NORMAL' },
            { name: 'TSH', value: '3.9', unit: 'mIU/L', referenceRange: '0.4 - 4.0', flag: 'NORMAL' },
          ],
          observations: ['Haemoglobin is below the printed reference range.'],
          summary:
            'Laboratory slip entered into the record. One value (haemoglobin) sits below the printed reference range; the remaining values are inside their ranges.',
          uncertainFields: [],
        },
        verifiedByEmail: 'dr.iqbal@dh.triage',
      },
    ],
  },
  {
    code: 'TRI-2026-0012',
    patientCode: 'PT-2026-0008',
    facilityCode: 'CHC-BALASORE',
    status: CASE_STATUS.UNDER_DOCTOR_REVIEW,
    category: TRIAGE_CATEGORY.REFERRAL,
    state: workflowState.DOCTOR_REVIEW,
    createdVia: 'HEALTH_WORKER',
    createdByEmail: 'worker.ravi@demo.triage',
    assignedToEmail: 'dr.iqbal@dh.triage',
    assignedRole: ROLES.DOCTOR,
    daysAgo: 3.4,
    hour: 15,
    minute: 0,
    complaint: 'Severe back pain for two days, sleep disturbed',
    narrative:
      'ଗତ ଦୁଇ ଦିନ ହେବ ମୋ ପିଠିରେ ଅସହ୍ୟ ଯନ୍ତ୍ରଣା ହେଉଛି। ଶୋଇବାରେ ଅସୁବିଧା ହେଉଛି ଏବଂ ଉଠିବା ବସିବାରେ କଷ୍ଟ ହେଉଛି। ମୁଁ କ୍ୟାଣ୍ଟିନରେ କାମ କରୁଛି।',
    originalLanguage: 'or',
    translatedText:
      'For the last two days I have had unbearable pain in my back. Sleeping is difficult and getting up and sitting down is painful. I work in the canteen.',
    note: 'Canteen staff at the Balasore plant, 30. Reports severe pain in the back for two days, sleep disturbed. No workplace incident reported. Nurse recorded observations; case forwarded to the doctor, who is considering referral for imaging.',
    pipeline: true,
    summaryText:
      'A 30-year-old canteen worker at the Balasore plant reports two days of severe back pain with disturbed sleep and difficulty changing position. The safety layer matched the severe-pain rule (REVIEW); the review record notes that referral for imaging is being considered, and the case category was merged to REFERRAL. The case is with the doctor.',
    summaryStatus: 'ACCEPTED',
    summaryAcceptedByEmail: 'dr.iqbal@dh.triage',
    aiSuggestedCategory: TRIAGE_CATEGORY.REFERRAL,
    aiMergeAssessment: true,
    symptoms: [
      {
        name: 'Severe pain in the back',
        duration: '2 days',
        severity: 'SEVERE',
        source: 'AI_EXTRACTION',
        originalText: 'ପିଠିରେ ଅସହ୍ୟ ଯନ୍ତ୍ରଣା',
        confidence: 0.9,
      },
      {
        name: 'Sleep disturbed',
        duration: '2 days',
        source: 'AI_EXTRACTION',
        originalText: 'ଶୋଇବାରେ ଅସୁବିଧା ହେଉଛି',
        confidence: 0.82,
      },
      {
        name: 'Difficulty getting up and sitting down',
        source: 'NURSE',
        notes: 'Observed at the clinic; recorded for the review.',
        verifiedByEmail: 'nurse.lata@dh.triage',
      },
    ],
    timeline: [
      { eventDate: '2 days ago', label: 'Back pain started', source: 'AI_EXTRACTION', confidence: 0.8 },
      { eventDate: 'last night', label: 'Could not sleep because of the pain', source: 'PATIENT' },
      { eventDate: 'today', label: 'Came to the company clinic', source: 'PATIENT' },
    ],
    missingInfo: [
      {
        label: 'Whether the pain travels down the leg',
        detail: 'Not described at intake.',
        importance: 'IMPORTANT',
        status: 'REQUESTED',
        requestedFrom: 'PATIENT',
      },
      {
        label: 'Any heavy lifting in the last week',
        detail: 'Asked as workplace context.',
        importance: 'OPTIONAL',
        status: 'PROVIDED',
        providedValue: 'Reports lifting canteen crates during the week.',
        byEmail: 'worker.ravi@demo.triage',
      },
    ],
    questions: [
      {
        question: 'ଯନ୍ତ୍ରଣା ଗୋଡ଼ ଆଡ଼କୁ ଯାଉଛି କି?',
        rationale: 'The path of the pain is recorded for the reviewer.',
        status: 'ASKED',
        byEmail: 'worker.ravi@demo.triage',
      },
      {
        question: 'ଉଠିବା ବସିବା ଛଡ଼ା ଆଉ କେବେ ଅଧିକ କଷ୍ଟ ହେଉଛି?',
        rationale: 'Movement pattern is recorded for the reviewer.',
        status: 'PENDING',
      },
    ],
    reviews: [
      {
        byEmail: 'worker.ravi@demo.triage',
        decision: DECISIONS.ACKNOWLEDGE,
        notes: 'Screening note recorded at the company clinic.',
        findings: 'Patient moving slowly; no workplace incident reported.',
        gapMinutes: 110,
        timeSpentSeconds: 170,
      },
      {
        byEmail: 'nurse.lata@dh.triage',
        decision: DECISIONS.FORWARD,
        notes:
          'Reviewed the record and recorded observations. Pain described as severe and sleep disturbed. Forwarded to the doctor; referral for imaging being considered.',
        findings: 'Sleep disturbed; pain limits getting up and sitting down.',
        gapMinutes: 240,
        timeSpentSeconds: 280,
      },
    ],
    reports: [
      {
        kind: REPORT_KINDS.IMAGE,
        originalName: 'back_region_photo.png',
        mimeType: 'image/png',
        extension: 'png',
        sizeBytes: 731_442,
        label: 'Photograph of the back taken at the clinic',
        uploadedByEmail: 'worker.ravi@demo.triage',
        gapMinutes: 130,
        rawText:
          '[Photograph: upper back, patient standing. No visible mark or swelling in the frame. Clothing partly covers the left shoulder. No measurement scale in the frame.]\n\nImage recorded at the Company Clinic, Balasore Plant.',
        verifiedSummary: {
          reportType: 'Clinical photograph',
          collectedDate: 'Today, at the company clinic',
          facilityName: 'Company Clinic, Balasore Plant',
          measurements: [],
          observations: [
            'No visible mark or swelling in the photograph.',
            'Part of the area is covered by clothing.',
          ],
          summary:
            'Photograph does not show any visible mark. The reviewer should treat the photograph as incomplete.',
          uncertainFields: ['Part of the area is covered by clothing', 'No scale in frame'],
        },
      },
    ],
  },

  // --------------------------------------------------------- REFERRED -----
  {
    code: 'TRI-2026-0013',
    patientCode: 'PT-2026-0011',
    facilityCode: 'DH-KHORDHA',
    status: CASE_STATUS.REFERRED,
    category: TRIAGE_CATEGORY.URGENT,
    state: workflowState.FINAL_ACTION,
    createdVia: 'HEALTH_WORKER',
    createdByEmail: 'nurse.lata@dh.triage',
    assignedToEmail: 'dr.iqbal@dh.triage',
    assignedRole: ROLES.DOCTOR,
    daysAgo: 7.5,
    hour: 8,
    minute: 45,
    complaint: 'Cut on the leg with bleeding that has not stopped',
    narrative:
      'ଆଜି ସକାଳେ ଘରେ କାମ କରିବା ସମୟରେ ମୋ ଗୋଡ଼ କଟିଗଲା ଏବଂ ବହୁତ ରକ୍ତସ୍ରାବ ହେଉଛି। କପଡ଼ାରେ ବାନ୍ଧିଲେ ମଧ୍ୟ ରକ୍ତ ବନ୍ଦ ହେଉନାହିଁ। ମୁଁ ଦୁର୍ବଳ ଲାଗୁଛି ଏବଂ ଚାଲିବାରେ ଅସୁବିଧା ହେଉଛି।',
    originalLanguage: 'or',
    translatedText:
      'This morning, while working at home, my leg was cut and there is a lot of bleeding. Even after tying a cloth around it the bleeding has not stopped. I feel weak and walking is difficult.',
    note: 'Older adult, 63. Deep cut on the lower leg while working at home this morning; bleeding has not stopped with pressure. Dressing applied at the district hospital. Doctor reviewed and a referral has been prepared to the medical college.',
    pipeline: true,
    summaryText:
      'A 63-year-old man reports a deep cut on the lower leg this morning with bleeding that did not stop under pressure, and feels weak. The safety layer matched the significant-bleeding rule and classified the case as URGENT. A dressing was applied at District Hospital Khordha and a referral to MKCG Medical College & Hospital has been prepared and sent.',
    summaryStatus: 'ACCEPTED',
    summaryAcceptedByEmail: 'dr.iqbal@dh.triage',
    symptoms: [
      {
        name: 'Cut on the lower leg',
        duration: 'this morning',
        severity: 'SEVERE',
        onset: 'sudden',
        source: 'AI_EXTRACTION',
        originalText: 'ମୋ ଗୋଡ଼ କଟିଗଲା',
        confidence: 0.92,
      },
      {
        name: 'Bleeding that did not stop with pressure',
        duration: 'this morning',
        severity: 'SEVERE',
        source: 'AI_EXTRACTION',
        originalText: 'ରକ୍ତ ବନ୍ଦ ହେଉନାହିଁ',
        confidence: 0.9,
      },
      {
        name: 'Weakness',
        duration: 'this morning',
        severity: 'MODERATE',
        source: 'AI_EXTRACTION',
        originalText: 'ଦୁର୍ବଳ ଲାଗୁଛି',
        confidence: 0.8,
      },
      {
        name: 'Dressing applied at the district hospital',
        source: 'NURSE',
        notes: 'Recorded at the district hospital before onward referral.',
        verifiedByEmail: 'nurse.lata@dh.triage',
      },
    ],
    timeline: [
      { eventDate: 'this morning', label: 'Cut while working at home', source: 'PATIENT' },
      { eventDate: 'an hour later', label: 'Bleeding still not stopped', source: 'AI_EXTRACTION', confidence: 0.85 },
      { eventDate: 'today', label: 'Brought to District Hospital Khordha', source: 'HEALTH_WORKER' },
      { eventDate: 'today', label: 'Referral prepared for the medical college', source: 'DOCTOR' },
    ],
    missingInfo: [
      {
        label: 'Whether the patient can bear weight on the leg',
        detail: 'Reported as difficulty walking; weight-bearing not confirmed.',
        importance: 'IMPORTANT',
        status: 'REQUESTED',
        requestedFrom: 'PATIENT',
      },
      {
        label: 'Time of the last tetanus record, if known',
        detail: 'Asked for the record; family does not have it.',
        importance: 'IMPORTANT',
        status: 'OPEN',
      },
    ],
    questions: [
      {
        question: 'ରକ୍ତସ୍ରାବ ଆରମ୍ଭରୁ କେତେ ସମୟ ଧରି ଚାଲିଛି?',
        rationale: 'Duration is recorded for the receiving facility.',
        status: 'ANSWERED',
        answer: 'ସକାଳ ଆଠଟାରୁ ଚାଲିଛି।',
        byEmail: 'nurse.lata@dh.triage',
      },
      {
        question: 'ଘରୁ ଆସିବା ପୂର୍ବରୁ କିଛି ଔଷଧ ନେଇଛନ୍ତି କି?',
        rationale: 'Recorded for the receiving facility.',
        status: 'ANSWERED',
        answer: 'ନାହିଁ, କେବଳ କପଡ଼ାରେ ବାନ୍ଧିଥିଲି।',
        byEmail: 'nurse.lata@dh.triage',
      },
    ],
    acknowledgeFlags: [
      {
        codes: ['WARNING_SIGN_BLEEDING'],
        byEmail: 'nurse.lata@dh.triage',
        note: 'Seen and acted on — dressing applied and the doctor informed without delay.',
        gapMinutes: 70,
      },
    ],
    reviews: [
      {
        byEmail: 'nurse.lata@dh.triage',
        decision: DECISIONS.ACKNOWLEDGE,
        notes:
          'Screening recorded at the district hospital. Cut on the lower leg with bleeding that had not stopped at home. Dressing applied and the doctor informed the same hour.',
        findings: 'Patient seated; dressing in place.',
        gapMinutes: 95,
        timeSpentSeconds: 250,
      },
      {
        byEmail: 'nurse.lata@dh.triage',
        decision: DECISIONS.FORWARD,
        notes:
          'Nurse review completed. Observations recorded, dressing checked, and the case forwarded to the doctor for a decision on onward referral.',
        findings: 'Dressing in place; patient reported feeling weak.',
        gapMinutes: 180,
        timeSpentSeconds: 280,
      },
      {
        byEmail: 'dr.iqbal@dh.triage',
        decision: DECISIONS.REFER,
        notes:
          'Doctor review: the cut and the bleeding history are recorded above. Case referred to MKCG Medical College & Hospital for further review. Referral draft prepared with AI assistance and edited before approval.',
        findings: 'Referral approved and sent to the medical college. Family informed.',
        gapMinutes: 150,
        timeSpentSeconds: 420,
      },
    ],
    reports: [
      {
        kind: REPORT_KINDS.LAB_REPORT,
        originalName: 'DHK_blood_group_haemogram.pdf',
        mimeType: 'application/pdf',
        extension: 'pdf',
        sizeBytes: 198_245,
        label: 'Blood slip from District Hospital Khordha',
        uploadedByEmail: 'nurse.lata@dh.triage',
        gapMinutes: 120,
        rawText:
          'DISTRICT HOSPITAL KHORDHA — CLINICAL LABORATORY\nPatient: (name withheld in demo data)   Age/Sex: 63 / Male\n\nHaemoglobin                8.6 g/dL       (Reference 13.0 - 17.0)   LOW\nTotal WBC count            9800 /uL       (Reference 4000 - 11000)\nPlatelet count             1.6 lakh/uL    (Reference 1.5 - 4.5 lakh/uL)\nBlood group                B Positive\n\nRemarks: Haemoglobin below the printed reference range. Sample drawn on arrival. Report to be read alongside the clinical record.',
        verifiedSummary: {
          reportType: 'Haemogram and blood group',
          collectedDate: 'Today, on arrival',
          facilityName: 'District Hospital Khordha',
          measurements: [
            { name: 'Haemoglobin', value: '8.6', unit: 'g/dL', referenceRange: '13.0 - 17.0', flag: 'LOW' },
            { name: 'Total WBC count', value: '9800', unit: '/uL', referenceRange: '4000 - 11000', flag: 'NORMAL' },
            { name: 'Platelet count', value: '1.6', unit: 'lakh/uL', referenceRange: '1.5 - 4.5', flag: 'NORMAL' },
          ],
          observations: ['Haemoglobin is well below the printed reference range.', 'Blood group recorded as B Positive.'],
          summary:
            'Haemoglobin recorded below the printed reference range; other counts inside their ranges. Findings are stored verbatim for the receiving facility.',
          uncertainFields: [],
        },
        verifiedByEmail: 'dr.iqbal@dh.triage',
      },
    ],
    referral: {
      toFacilityCode: 'MKCGMCH',
      reason: 'Cut on the lower leg with bleeding that did not stop under pressure; needs review at a higher facility.',
      clinicalSummary:
        'Adult, 63, brought to District Hospital Khordha this morning with a cut on the lower leg and bleeding that had not stopped with pressure at home. A dressing was applied at this hospital. Observations recorded; haemoglobin on arrival is below the printed reference range. Weakness reported.',
      urgency: 'EMERGENCY',
      status: 'SENT',
      draftText:
        'Referral to MKCG Medical College & Hospital.\n\nReason for referral: cut on the lower leg with bleeding that did not stop with pressure. Dressing applied at District Hospital Khordha this morning.\n\nReported history: cut while working at home; bleeding continued despite pressure; weakness reported on the way to hospital.\n\nRecorded findings at this facility: dressing in place; observations recorded; haemoglobin below the printed reference range on the slip attached.\n\nUrgency: immediate review requested.\n\nInformation gaps: time of last tetanus record not available; weight-bearing on the affected leg not confirmed.\n\nNote: this draft was produced with AI assistance and edited by the reviewing doctor before sending.',
      finalText:
        'Referral to MKCG Medical College & Hospital — immediate review requested.\n\nReason for referral: cut on the lower leg with bleeding that did not stop with pressure at home. A dressing was applied at this hospital this morning.\n\nReported history: the patient was cutting wood at home when the leg was cut. Bleeding continued despite a cloth tied around the leg. The patient reports feeling weak.\n\nRecorded at this facility: dressing in place; observations and the attached laboratory slip. Haemoglobin on arrival is below the printed reference range.\n\nUrgency: immediate review requested. The family has been informed and is travelling with the patient.\n\nInformation gaps: the time of the last tetanus record is not available; whether the patient can bear weight on the leg has not been confirmed.\n\nApproved by the reviewing doctor at District Hospital Khordha.',
      createdByEmail: 'dr.iqbal@dh.triage',
      approvedByEmail: 'dr.iqbal@dh.triage',
      gapMinutes: 60,
    },
  },
  {
    code: 'TRI-2026-0014',
    patientCode: 'PT-2026-0014',
    facilityCode: 'PHC-CAMP-PURI',
    status: CASE_STATUS.REFERRED,
    category: TRIAGE_CATEGORY.REFERRAL,
    state: workflowState.FINAL_ACTION,
    createdVia: 'HEALTH_WORKER',
    createdByEmail: 'asha.patnaik@demo.triage',
    assignedToEmail: 'dr.menon@demo.triage',
    assignedRole: ROLES.DOCTOR,
    daysAgo: 9.2,
    hour: 10,
    minute: 0,
    complaint: 'Leg pain and weakness for a month in an older adult',
    narrative:
      'ମାସରୁ ମୋ ଗୋଡ଼ରେ ଯନ୍ତ୍ରଣା ଓ ଦୁର୍ବଳତା ଅଛି। ଚାଲିବାରେ ଅସୁବିଧା ହେଉଛି ଏବଂ ଘରୁ ବାହାରକୁ କମ୍ ଯାଉଛି। ଘର ପାଖରେ ଥିବା କ୍ୟାମ୍ପରେ ଦେଖାଇବାକୁ ଆସିଛି।',
    originalLanguage: 'or',
    translatedText:
      'For a month I have had pain and weakness in my legs. Walking is difficult and I go out of the house less. I have come to the camp near my home to be seen.',
    note: 'Older adult, 80, brought by family to the public health camp. Reports weakness and difficulty walking for a month. Blood pressure recorded at the camp. Doctor reviewed; referral prepared for district hospital review.',
    pipeline: true,
    summaryText:
      'An 80-year-old woman brought by her family to a public health camp reports a month of leg pain and weakness with increasing difficulty walking. The safety layer matched a long-duration signal and an older-adult signal (REVIEW), and the review record notes that referral to the district hospital is being prepared, so the case category was merged to REFERRAL. The referral is awaiting approval.',
    summaryStatus: 'ACCEPTED',
    summaryAcceptedByEmail: 'dr.menon@demo.triage',
    aiSuggestedCategory: TRIAGE_CATEGORY.REFERRAL,
    aiMergeAssessment: true,
    symptoms: [
      {
        name: 'Pain in the legs',
        duration: 'a month',
        severity: 'MODERATE',
        source: 'AI_EXTRACTION',
        originalText: 'ଗୋଡ଼ରେ ଯନ୍ତ୍ରଣା',
        confidence: 0.85,
      },
      {
        name: 'Weakness',
        duration: 'a month',
        severity: 'MODERATE',
        source: 'AI_EXTRACTION',
        originalText: 'ଦୁର୍ବଳତା ଅଛି',
        confidence: 0.84,
      },
      {
        name: 'Difficulty walking',
        duration: 'a month',
        source: 'AI_EXTRACTION',
        originalText: 'ଚାଲିବାରେ ଅସୁବିଧା ହେଉଛି',
        confidence: 0.82,
      },
      {
        name: 'Walks with family support at the camp',
        source: 'HEALTH_WORKER',
        notes: 'Observed at the camp; recorded in the screening note.',
        verifiedByEmail: 'asha.patnaik@demo.triage',
      },
    ],
    timeline: [
      { eventDate: 'a month ago', label: 'Leg pain started', source: 'AI_EXTRACTION', confidence: 0.7 },
      { eventDate: '2 weeks ago', label: 'Weakness increased', source: 'PATIENT' },
      { eventDate: 'this week', label: 'Walking became more difficult', source: 'PATIENT' },
      { eventDate: 'today', label: 'Brought to the health camp at Puri', source: 'HEALTH_WORKER' },
    ],
    missingInfo: [
      {
        label: 'Any previous records from another hospital',
        detail: 'Family has not brought any records to the camp.',
        importance: 'IMPORTANT',
        status: 'REQUESTED',
        requestedFrom: 'PATIENT',
      },
      {
        label: 'Who is available to travel with the patient',
        detail: 'Recorded for the referral arrangements.',
        importance: 'IMPORTANT',
        status: 'PROVIDED',
        providedValue: 'Son and daughter-in-law can travel with the patient.',
        byEmail: 'asha.patnaik@demo.triage',
      },
    ],
    questions: [
      {
        question: 'ଗୋଡ଼ରେ ଫୁଲା ଅଛି କି?',
        rationale: 'Swelling is recorded as an observation for the reviewer.',
        status: 'ASKED',
        byEmail: 'asha.patnaik@demo.triage',
      },
      {
        question: 'ପୂର୍ବରୁ କୌଣସି ଡାକ୍ତରଖାନାରେ ଦେଖାଇଥିଲେ କି?',
        rationale: 'Previous visits are recorded for the receiving facility.',
        status: 'PENDING',
      },
    ],
    reviews: [
      {
        byEmail: 'asha.patnaik@demo.triage',
        decision: DECISIONS.ACKNOWLEDGE,
        notes:
          'Screening recorded at the public health camp. Family describes a month of leg pain and weakness with increasing difficulty walking. Blood pressure recorded at the camp and the doctor asked to see the patient.',
        findings: 'Walks with family support. Alert and answering questions.',
        gapMinutes: 60,
        timeSpentSeconds: 230,
      },
      {
        byEmail: 'nurse.rekha@demo.triage',
        decision: DECISIONS.FORWARD,
        notes:
          'Nurse review completed at the camp. Observations recorded and the family asked about previous hospital visits. Forwarded to the doctor.',
        findings: 'No new complaint reported besides the legs.',
        gapMinutes: 90,
        timeSpentSeconds: 200,
      },
      {
        byEmail: 'dr.menon@demo.triage',
        decision: DECISIONS.REFER,
        notes:
          'Doctor review: a month of leg pain and weakness in an older adult, walking now difficult. Referral to District Hospital Khordha prepared for further review. Draft written with AI assistance, edited and submitted for approval.',
        findings: 'Referral draft prepared and pending approval before sending.',
        gapMinutes: 120,
        timeSpentSeconds: 400,
      },
    ],
    reports: [
      {
        kind: REPORT_KINDS.LAB_REPORT,
        originalName: 'camp_bp_glucose_slip.pdf',
        mimeType: 'application/pdf',
        extension: 'pdf',
        sizeBytes: 121_509,
        label: 'Slip from the public health camp',
        uploadedByEmail: 'asha.patnaik@demo.triage',
        gapMinutes: 45,
        rawText:
          'PUBLIC HEALTH CAMP, PURI — SCREENING SLIP\nPatient: (name withheld in demo data)   Age/Sex: 80 / Female\n\nBlood pressure (sitting, right arm)   158 / 92 mmHg   (Recorded range for the camp: below 140 / 90)\nPulse                                  78 /min\nRandom blood glucose                   148 mg/dL       (Reference 70 - 140 mg/dL)   HIGH\n\nHandwritten remark: single reading at the camp; repeat measurement advised on another day.',
        verifiedSummary: {
          reportType: 'Camp screening slip',
          collectedDate: 'Today, at the camp',
          facilityName: 'Public Health Camp, Puri',
          measurements: [
            { name: 'Blood pressure (sitting, right arm)', value: '158/92', unit: 'mmHg', referenceRange: 'below 140/90 (camp record)', flag: 'HIGH' },
            { name: 'Pulse', value: '78', unit: '/min', referenceRange: '60 - 100', flag: 'NORMAL' },
            { name: 'Random blood glucose', value: '148', unit: 'mg/dL', referenceRange: '70 - 140', flag: 'HIGH' },
          ],
          observations: [
            'Blood pressure recorded above the camp reference range.',
            'Random glucose above the printed reference range on a single reading.',
          ],
          summary:
            'Camp slip entered into the record. Blood pressure and a single random glucose reading are above the printed reference ranges; the slip itself notes that a repeat measurement is advised.',
          uncertainFields: ['Single readings only'],
        },
        verifiedByEmail: 'nurse.rekha@demo.triage',
      },
    ],
    referral: {
      toFacilityCode: 'DH-KHORDHA',
      reason: 'A month of leg pain and weakness in an older adult with increasing difficulty walking; review at the district hospital requested.',
      clinicalSummary:
        'Older adult, 80, seen at a public health camp in Puri. Reports a month of leg pain and weakness, now with difficulty walking. Blood pressure and a random glucose reading recorded at the camp are above the printed reference ranges. Family is available to travel with the patient.',
      urgency: 'URGENT',
      status: 'PENDING_REVIEW',
      draftText:
        'Referral to District Hospital Khordha.\n\nReason for referral: a month of pain and weakness in the legs in an older adult, with walking becoming more difficult over the last week.\n\nReported history: pain began about a month ago; weakness increased over the last two weeks; the patient now goes out of the house less.\n\nRecorded at the camp: blood pressure and a single random glucose reading above the printed reference ranges on the attached slip; the patient walks with family support.\n\nUrgency: review requested at the earliest district hospital clinic; the family can travel with the patient.\n\nInformation gaps: no previous hospital records were available at the camp.\n\nNote: this draft was produced with AI assistance and is awaiting review and approval by a professional before it is sent.',
      createdByEmail: 'dr.menon@demo.triage',
      gapMinutes: 90,
    },
  },

  // -------------------------------------------------------- FOLLOW-UP ------
  {
    code: 'TRI-2026-0015',
    patientCode: 'PT-2026-0001',
    facilityCode: 'PHC-BBSR',
    status: CASE_STATUS.FOLLOW_UP,
    category: TRIAGE_CATEGORY.ROUTINE,
    state: workflowState.FINAL_ACTION,
    createdVia: 'PATIENT_SELF',
    createdByEmail: 'asha.patnaik@demo.triage',
    assignedToEmail: 'asha.patnaik@demo.triage',
    assignedRole: ROLES.HEALTH_WORKER,
    daysAgo: 11.5,
    hour: 11,
    minute: 30,
    complaint: 'Routine blood pressure monitoring visit',
    narrative:
      'ମୋର ରକ୍ତଚାପ ନିୟମିତ ଭାବରେ ଯାଞ୍ଚ ହେଉଛି। ଗତ ସପ୍ତାହରେ ପ୍ରାଥମିକ ସ୍ୱାସ୍ଥ୍ୟ କେନ୍ଦ୍ରରେ ମାପ ନେଇଥିଲି ଏବଂ ରିପୋର୍ଟ ଆଣିଛି। କୌଣସି ନୂଆ ଅସୁବିଧା ନାହିଁ, କିନ୍ତୁ ଦିନସାରା ଅଳ୍ପ ଦୁର୍ବଳ ଲାଗୁଛି।',
    originalLanguage: 'or',
    translatedText:
      'My blood pressure is checked regularly. Last week I had a reading taken at the primary health centre and I have brought the report. There is no new complaint, but I feel a little tired during the day.',
    note: 'Follow-up visit for blood pressure monitoring. Reports no new complaints; a little tiredness during the day. Readings noted at the PHC and a follow-up review scheduled with the health worker.',
    pipeline: true,
    summaryText:
      'A 34-year-old woman attends a routine blood pressure monitoring visit with the reading taken last week. She reports no new complaints and a little tiredness during the day. The safety layer found no matches among the configured warning-sign rules and the case is in the routine queue. A follow-up review has been scheduled.',
    summaryStatus: 'ACCEPTED',
    summaryAcceptedByEmail: 'nurse.rekha@demo.triage',
    symptoms: [
      {
        name: 'Tiredness during the day',
        duration: '2 weeks',
        severity: 'MILD',
        source: 'AI_EXTRACTION',
        originalText: 'ଅଳ୍ପ ଦୁର୍ବଳ ଲାଗୁଛି',
        confidence: 0.72,
      },
      {
        name: 'Occasional mild headache',
        duration: '1 week',
        severity: 'MILD',
        source: 'AI_EXTRACTION',
        originalText: 'ମୁଣ୍ଡ ବିନ୍ଧା ହେଉଛି',
        confidence: 0.68,
      },
      {
        name: 'No new complaint reported at this visit',
        source: 'NURSE',
        notes: 'Recorded at the PHC during the visit.',
        verifiedByEmail: 'nurse.rekha@demo.triage',
      },
    ],
    timeline: [
      { eventDate: '2 weeks ago', label: 'Felt more tired than usual', source: 'PATIENT' },
      { eventDate: 'last week', label: 'Blood pressure reading taken at the PHC', source: 'PATIENT' },
      { eventDate: 'today', label: 'Review visit with the report', source: 'PATIENT' },
    ],
    missingInfo: [
      {
        label: 'Reading from the home monitor, if any',
        detail: 'Family does not keep a home monitor.',
        importance: 'OPTIONAL',
        status: 'DISMISSED',
      },
      {
        label: 'Date of the next scheduled reading',
        detail: 'Recorded by the health worker at this visit.',
        importance: 'IMPORTANT',
        status: 'PROVIDED',
        providedValue: 'Next reading recorded for the coming week at the PHC.',
        byEmail: 'asha.patnaik@demo.triage',
      },
    ],
    questions: [
      {
        question: 'ଦିନରେ କେଉଁ ସମୟରେ ଅଧିକ ଦୁର୍ବଳ ଲାଗୁଛି?',
        rationale: 'The pattern is recorded for the reviewer.',
        status: 'ANSWERED',
        answer: 'ଅପରାହ୍ନରେ ଅଧିକ ଲାଗୁଛି।',
        byEmail: 'asha.patnaik@demo.triage',
      },
      {
        question: 'ଘରେ ରକ୍ତଚାପ ମାପିବାର ଯନ୍ତ୍ର ଅଛି କି?',
        rationale: 'Recorded so the follow-up can be planned.',
        status: 'ANSWERED',
        answer: 'ନାହିଁ।',
        byEmail: 'asha.patnaik@demo.triage',
      },
    ],
    reviews: [
      {
        byEmail: 'asha.patnaik@demo.triage',
        decision: DECISIONS.ACKNOWLEDGE,
        notes: 'Screening recorded at PHC Bhubaneswar during a routine monitoring visit.',
        findings: 'No new complaint reported; reading from last week brought in.',
        gapMinutes: 60,
        timeSpentSeconds: 150,
      },
      {
        byEmail: 'nurse.rekha@demo.triage',
        decision: DECISIONS.FORWARD,
        notes:
          'Nurse review completed. Reading reviewed with the patient and observations recorded. No new complaint. Forwarded to the doctor.',
        findings: 'Reading unchanged from the earlier visit; no new complaint.',
        gapMinutes: 150,
        timeSpentSeconds: 180,
      },
      {
        byEmail: 'dr.menon@demo.triage',
        decision: DECISIONS.FOLLOW_UP,
        notes:
          'Doctor review: readings reviewed with the patient. No new complaint recorded. Case set for a follow-up visit so the trend can be watched, and the family was asked to return sooner if anything changes.',
        findings: 'Follow-up scheduled at the PHC.',
        gapMinutes: 200,
        timeSpentSeconds: 260,
      },
    ],
    followUps: [
      {
        dueInDays: -4,
        reason: 'Repeat blood pressure reading at the PHC.',
        instructions: 'Attend PHC Bhubaneswar for a reading and bring the earlier slip.',
        assignedToEmail: 'asha.patnaik@demo.triage',
        createdByEmail: 'dr.menon@demo.triage',
        status: 'DUE',
        gapMinutes: 30,
      },
    ],
  },
  {
    code: 'TRI-2026-0016',
    patientCode: 'PT-2026-0017',
    facilityCode: 'CHC-BALASORE',
    status: CASE_STATUS.FOLLOW_UP,
    category: TRIAGE_CATEGORY.REVIEW,
    state: workflowState.FINAL_ACTION,
    createdVia: 'HEALTH_WORKER',
    createdByEmail: 'worker.ravi@demo.triage',
    assignedToEmail: 'nurse.lata@dh.triage',
    assignedRole: ROLES.NURSE,
    daysAgo: 8.4,
    hour: 13,
    minute: 20,
    complaint: 'Weakness after a week of fever, review before returning to duty',
    narrative:
      'আমার সাত দিন ধরে জ্বর ছিল, এখন জ্বর কমে গেছে কিন্তু দুর্বল লাগছে। আমি প্ল্যান্টে কাজ করি এবং ডিউটিতে ফিরতে চাই। খাওয়াও কম হয়েছে।',
    originalLanguage: 'bn',
    translatedText:
      'I had fever for seven days, the fever has now come down but I feel weak. I work at the plant and want to return to duty. I have also been eating less.',
    note: 'Plant worker, 44. Reports fever for 7 days which has now settled; feels weak. Eating less than usual. Doctor advised a follow-up review before returning to full duty.',
    pipeline: true,
    summaryText:
      'A 44-year-old plant worker reports that a seven-day fever has now settled but he feels weak and is eating less. The safety layer matched the prolonged-fever rule and the case was set to REVIEW. A follow-up review before returning to full duty was advised.',
    summaryStatus: 'ACCEPTED',
    summaryAcceptedByEmail: 'nurse.lata@dh.triage',
    symptoms: [
      {
        name: 'Fever',
        duration: '7 days, now settled',
        severity: 'MODERATE',
        source: 'AI_EXTRACTION',
        originalText: 'সাত দিন ধরে জ্বর ছিল',
        confidence: 0.88,
      },
      {
        name: 'Weakness',
        duration: '2 days',
        severity: 'MODERATE',
        source: 'AI_EXTRACTION',
        originalText: 'দুর্বল লাগছে',
        confidence: 0.85,
      },
      {
        name: 'Eating less than usual',
        source: 'NURSE',
        notes: 'Reported at the review visit.',
        verifiedByEmail: 'nurse.lata@dh.triage',
      },
    ],
    timeline: [
      { eventDate: '7 days ago', label: 'Fever started', source: 'AI_EXTRACTION', confidence: 0.8 },
      { eventDate: '3 days ago', label: 'Fever settled', source: 'PATIENT' },
      { eventDate: 'today', label: 'Review visit at the company clinic', source: 'PATIENT' },
    ],
    missingInfo: [
      {
        label: 'Whether the fever has come back since it settled',
        detail: 'Reported as settled; not confirmed after the weekend.',
        importance: 'IMPORTANT',
        status: 'REQUESTED',
        requestedFrom: 'PATIENT',
      },
      {
        label: 'Shift pattern for the coming week',
        detail: 'Recorded so the review can be planned around duty hours.',
        importance: 'OPTIONAL',
        status: 'PROVIDED',
        providedValue: 'Morning shift from next week.',
        byEmail: 'worker.ravi@demo.triage',
      },
    ],
    questions: [
      {
        question: 'জ্বর আবার ফিরে এসেছে কি?',
        rationale: 'A returning fever changes the follow-up plan.',
        status: 'ASKED',
        byEmail: 'worker.ravi@demo.triage',
      },
      {
        question: 'এখন রাতে ঠিকমতো ঘুম হচ্ছে কি?',
        rationale: 'Recorded as context for the reviewer.',
        status: 'PENDING',
      },
    ],
    reviews: [
      {
        byEmail: 'worker.ravi@demo.triage',
        decision: DECISIONS.ACKNOWLEDGE,
        notes: 'Screening note recorded at the company clinic.',
        findings: 'Worker walking normally; no breathing difficulty reported.',
        gapMinutes: 70,
        timeSpentSeconds: 160,
      },
      {
        byEmail: 'nurse.lata@dh.triage',
        decision: DECISIONS.FORWARD,
        notes:
          'Reviewed the record. Fever history and reduced appetite noted, no new complaint today. Forwarded to the doctor before the worker returns to duty.',
        findings: 'No fever at the visit.',
        gapMinutes: 200,
        timeSpentSeconds: 210,
      },
      {
        byEmail: 'dr.iqbal@dh.triage',
        decision: DECISIONS.FOLLOW_UP,
        notes:
          'Doctor review: the fever history is recorded above and has settled. The worker should be reviewed again before returning to full duty; a follow-up visit has been created at the clinic.',
        findings: 'Follow-up visit created at the company clinic.',
        gapMinutes: 240,
        timeSpentSeconds: 280,
      },
    ],
    followUps: [
      {
        dueInDays: 3,
        reason: 'Review before returning to full duty.',
        instructions: 'Attend the company clinic for a review visit; report any return of fever.',
        assignedToEmail: 'nurse.lata@dh.triage',
        createdByEmail: 'dr.iqbal@dh.triage',
        status: 'SCHEDULED',
        gapMinutes: 30,
      },
    ],
  },
  {
    code: 'TRI-2026-0017',
    patientCode: 'PT-2026-0018',
    facilityCode: 'DH-KHORDHA',
    status: CASE_STATUS.FOLLOW_UP,
    category: TRIAGE_CATEGORY.ROUTINE,
    state: workflowState.FINAL_ACTION,
    createdVia: 'HEALTH_WORKER',
    createdByEmail: 'nurse.lata@dh.triage',
    assignedToEmail: 'nurse.lata@dh.triage',
    assignedRole: ROLES.NURSE,
    daysAgo: 13.2,
    hour: 12,
    minute: 10,
    complaint: 'Review visit for knee pain that comes and goes',
    narrative:
      'मेरे घुटनों में दर्द रह रह कर होता है और चलने में तकलीफ होती है। सीढ़ियों से उतरना कठिन लगता है। मैं जांच कराने आई हूँ।',
    originalLanguage: 'hi',
    translatedText:
      'The pain in my knees comes and goes and walking is difficult. Going down stairs feels hard. I have come for a check-up.',
    note: 'Follow-up review. Reports knee pain that comes and goes, worse on stairs. Blood pressure recorded at the hospital. Doctor advised a further review and a follow-up visit was created.',
    pipeline: true,
    summaryText:
      'A 55-year-old woman attends a review visit for knee pain that comes and goes and is worse on stairs. The safety layer found no matches among the configured warning-sign rules. A further review visit has been created as a follow-up.',
    summaryStatus: 'ACCEPTED',
    summaryAcceptedByEmail: 'nurse.lata@dh.triage',
    symptoms: [
      {
        name: 'Knee pain, comes and goes',
        severity: 'MODERATE',
        source: 'AI_EXTRACTION',
        originalText: 'घुटनों में दर्द रह रह कर होता है',
        confidence: 0.86,
      },
      {
        name: 'Difficulty on stairs',
        source: 'AI_EXTRACTION',
        originalText: 'सीढ़ियों से उतरना कठिन',
        confidence: 0.8,
      },
      {
        name: 'Walking slowly at the hospital',
        source: 'NURSE',
        notes: 'Observed during the visit.',
        verifiedByEmail: 'nurse.lata@dh.triage',
      },
    ],
    timeline: [
      { eventDate: 'some months ago', label: 'Knee pain first noticed', source: 'PATIENT' },
      { eventDate: 'last month', label: 'Stairs became harder', source: 'PATIENT' },
      { eventDate: 'today', label: 'Review visit at the district hospital', source: 'PATIENT' },
    ],
    missingInfo: [
      {
        label: 'Whether the pain is worse in the morning or evening',
        detail: 'Pattern not described at this visit.',
        importance: 'IMPORTANT',
        status: 'REQUESTED',
        requestedFrom: 'PATIENT',
      },
      {
        label: 'Reading from the previous visit',
        detail: 'Found in the hospital record and attached to this case.',
        importance: 'OPTIONAL',
        status: 'PROVIDED',
        providedValue: 'Earlier reading from the last visit attached to the record.',
        byEmail: 'nurse.lata@dh.triage',
      },
    ],
    questions: [
      {
        question: 'दर्द सुबह ज़्यादा होता है या शाम को?',
        rationale: 'The pattern is recorded for the follow-up review.',
        status: 'ANSWERED',
        answer: 'सुबह उठने पर ज़्यादा लगता है।',
        byEmail: 'nurse.lata@dh.triage',
      },
      {
        question: 'चलने के लिए किसी सहारे की ज़रूरत पड़ती है?',
        rationale: 'Recorded as an observation for the reviewer.',
        status: 'PENDING',
      },
    ],
    reviews: [
      {
        byEmail: 'nurse.lata@dh.triage',
        decision: DECISIONS.ACKNOWLEDGE,
        notes: 'Screening recorded at the district hospital during the review visit.',
        findings: 'Patient walking slowly; no new complaint.',
        gapMinutes: 50,
        timeSpentSeconds: 170,
      },
      {
        byEmail: 'nurse.lata@dh.triage',
        decision: DECISIONS.FORWARD,
        notes: 'Observations recorded and the case forwarded to the doctor for the review visit.',
        findings: 'Pain pattern recorded from the patient.',
        gapMinutes: 120,
        timeSpentSeconds: 190,
      },
      {
        byEmail: 'dr.iqbal@dh.triage',
        decision: DECISIONS.FOLLOW_UP,
        notes:
          'Doctor review: the pain pattern and the walking difficulty are recorded above. A further review visit has been created and the family was asked to return sooner if the pain becomes worse.',
        findings: 'Follow-up visit created at the district hospital.',
        gapMinutes: 180,
        timeSpentSeconds: 240,
      },
    ],
    reports: [
      {
        kind: REPORT_KINDS.LAB_REPORT,
        originalName: 'DHK_lipid_profile.pdf',
        mimeType: 'application/pdf',
        extension: 'pdf',
        sizeBytes: 176_330,
        label: 'Laboratory slip from the district hospital',
        uploadedByEmail: 'nurse.lata@dh.triage',
        gapMinutes: 80,
        rawText:
          'DISTRICT HOSPITAL KHORDHA — BIOCHEMISTRY\nPatient: (name withheld in demo data)   Age/Sex: 55 / Female\nSample: Serum, fasting\n\nTotal cholesterol          214 mg/dL     (Reference below 200 mg/dL)   HIGH\nTriglycerides              142 mg/dL     (Reference below 150 mg/dL)\nHDL cholesterol            46 mg/dL      (Reference above 40 mg/dL)\nLDL cholesterol            132 mg/dL     (Reference below 100 mg/dL)   HIGH\nFasting plasma glucose      104 mg/dL     (Reference 70 - 110 mg/dL)\n\nRemarks: Values outside the printed reference range are flagged. Report to be read alongside the clinical record.',
        verifiedSummary: {
          reportType: 'Lipid profile',
          collectedDate: 'This week',
          facilityName: 'District Hospital Khordha',
          measurements: [
            { name: 'Total cholesterol', value: '214', unit: 'mg/dL', referenceRange: 'below 200', flag: 'HIGH' },
            { name: 'Triglycerides', value: '142', unit: 'mg/dL', referenceRange: 'below 150', flag: 'NORMAL' },
            { name: 'HDL cholesterol', value: '46', unit: 'mg/dL', referenceRange: 'above 40', flag: 'NORMAL' },
            { name: 'LDL cholesterol', value: '132', unit: 'mg/dL', referenceRange: 'below 100', flag: 'HIGH' },
            { name: 'Fasting plasma glucose', value: '104', unit: 'mg/dL', referenceRange: '70 - 110', flag: 'NORMAL' },
          ],
          observations: ['Total cholesterol and LDL cholesterol are above the printed reference range.'],
          summary:
            'Lipid slip entered into the record. Two values are above the printed reference range and are stored verbatim for the reviewer.',
          uncertainFields: [],
        },
        verifiedByEmail: 'nurse.lata@dh.triage',
      },
    ],
    followUps: [
      {
        dueInDays: -10,
        reason: 'Earlier review visit for knee pain.',
        instructions: 'Attend the district hospital for the scheduled review.',
        assignedToEmail: 'nurse.lata@dh.triage',
        createdByEmail: 'dr.iqbal@dh.triage',
        status: 'COMPLETED',
        gapMinutes: 20,
        completedByEmail: 'nurse.lata@dh.triage',
        completionNote:
          'Patient attended the review visit. Observations recorded and the next review was scheduled.',
      },
      {
        dueInDays: 6,
        reason: 'Further review of knee pain pattern.',
        instructions: 'Attend the district hospital review clinic; bring the laboratory slip from the last visit.',
        assignedToEmail: 'nurse.lata@dh.triage',
        createdByEmail: 'dr.iqbal@dh.triage',
        status: 'SCHEDULED',
        gapMinutes: 10,
      },
    ],
  },

  // ------------------------------------------------ CONTINUE AT FACILITY --
  {
    code: 'TRI-2026-0018',
    patientCode: 'PT-2026-0021',
    facilityCode: 'DH-KHORDHA',
    status: CASE_STATUS.CONTINUE_AT_FACILITY,
    category: TRIAGE_CATEGORY.REVIEW,
    state: workflowState.FINAL_ACTION,
    createdVia: 'HEALTH_WORKER',
    createdByEmail: 'nurse.lata@dh.triage',
    assignedToEmail: 'nurse.lata@dh.triage',
    assignedRole: ROLES.NURSE,
    daysAgo: 6.5,
    hour: 9,
    minute: 50,
    complaint: 'Dizziness and unsteadiness while walking for two weeks',
    narrative:
      'ଦୁଇ ସପ୍ତାହ ଧରି ମୋ ମୁଣ୍ଡ ଘୂରୁଛି ଏବଂ ଚାଲିବା ସମୟରେ ଅସ୍ଥିରତା ଲାଗୁଛି। ଘରୁ ବାହାରକୁ ଯିବାରେ ଭୟ ଲାଗୁଛି। ମୁଁ ଡାକ୍ତରଖାନାରେ ଯାଞ୍ଚ କରାଇବାକୁ ଆସିଛି।',
    originalLanguage: 'or',
    translatedText:
      'For two weeks my head has been spinning and I feel unsteady while walking. I am afraid to go out of the house. I have come to the hospital for a check-up.',
    note: 'Older adult, 68. Reports dizziness and unsteadiness while walking for two weeks. Observations recorded at the district hospital. Doctor reviewed and decided the case continues at this facility with a review visit.',
    pipeline: true,
    summaryText:
      'A 68-year-old woman reports two weeks of dizziness and unsteadiness while walking, and says she is afraid to leave the house. The safety layer matched an older-adult signal and set the category to REVIEW. The doctor reviewed the case and decided it continues at the district hospital with a review visit.',
    summaryStatus: 'ACCEPTED',
    summaryAcceptedByEmail: 'nurse.lata@dh.triage',
    symptoms: [
      {
        name: 'Dizziness',
        duration: '2 weeks',
        severity: 'MODERATE',
        source: 'AI_EXTRACTION',
        originalText: 'ମୋ ମୁଣ୍ଡ ଘୂରୁଛି',
        confidence: 0.87,
      },
      {
        name: 'Unsteadiness while walking',
        duration: '2 weeks',
        severity: 'MODERATE',
        source: 'AI_EXTRACTION',
        originalText: 'ଚାଲିବା ସମୟରେ ଅସ୍ଥିରତା',
        confidence: 0.84,
      },
      {
        name: 'Walks slowly with a family member at the hospital',
        source: 'NURSE',
        notes: 'Observed during the visit; recorded for the review.',
        verifiedByEmail: 'nurse.lata@dh.triage',
      },
    ],
    timeline: [
      { eventDate: '2 weeks ago', label: 'Dizziness started', source: 'PATIENT' },
      { eventDate: 'last week', label: 'Unsteadiness while walking', source: 'AI_EXTRACTION', confidence: 0.78 },
      { eventDate: 'today', label: 'Visited the district hospital', source: 'PATIENT' },
    ],
    missingInfo: [
      {
        label: 'Whether the dizziness comes on standing up',
        detail: 'Not described at intake.',
        importance: 'IMPORTANT',
        status: 'REQUESTED',
        requestedFrom: 'PATIENT',
      },
      {
        label: 'Whether anyone is at home during the day',
        detail: 'Recorded for the review plan.',
        importance: 'OPTIONAL',
        status: 'PROVIDED',
        providedValue: 'Daughter is at home during the day.',
        byEmail: 'nurse.lata@dh.triage',
      },
    ],
    questions: [
      {
        question: 'ଠିଆ ହେବା ସମୟରେ ମୁଣ୍ଡ ଅଧିକ ଘୂରୁଛି କି?',
        rationale: 'The pattern is recorded for the reviewer.',
        status: 'ASKED',
        byEmail: 'nurse.lata@dh.triage',
      },
      {
        question: 'ଦିନରେ ଘରେ କେହି ସାହାଯ୍ୟ କରୁଛନ୍ତି କି?',
        rationale: 'Recorded so the review plan is realistic.',
        status: 'ANSWERED',
        answer: 'ଝିଅ ଦିନରେ ଘରେ ଥାଏ।',
        byEmail: 'nurse.lata@dh.triage',
      },
    ],
    reviews: [
      {
        byEmail: 'nurse.lata@dh.triage',
        decision: DECISIONS.ACKNOWLEDGE,
        notes: 'Screening recorded at the district hospital. Patient accompanied by her daughter.',
        findings: 'Walks slowly with support; alert and answering questions.',
        gapMinutes: 55,
        timeSpentSeconds: 200,
      },
      {
        byEmail: 'nurse.lata@dh.triage',
        decision: DECISIONS.FORWARD,
        notes: 'Observations recorded and the case forwarded to the doctor for a decision.',
        findings: 'No fall reported at home.',
        gapMinutes: 130,
        timeSpentSeconds: 210,
      },
      {
        byEmail: 'dr.iqbal@dh.triage',
        decision: DECISIONS.CLOSE,
        notes:
          'Doctor review: the history is recorded above. The case continues at this facility rather than being referred, with a review visit and a plan for the family to return sooner if the unsteadiness increases.',
        findings: 'Case continues at District Hospital Khordha.',
        gapMinutes: 190,
        timeSpentSeconds: 300,
      },
    ],
    reports: [
      {
        kind: REPORT_KINDS.LAB_REPORT,
        originalName: 'DHK_haemogram_Aug2026.pdf',
        mimeType: 'application/pdf',
        extension: 'pdf',
        sizeBytes: 189_664,
        label: 'Blood slip from the district hospital',
        uploadedByEmail: 'nurse.lata@dh.triage',
        gapMinutes: 100,
        rawText:
          'DISTRICT HOSPITAL KHORDHA — HAEMATOLOGY\nPatient: (name withheld in demo data)   Age/Sex: 68 / Female\n\nHaemoglobin                10.8 g/dL      (Reference 12.0 - 15.0)   LOW\nTotal WBC count            6900 /uL       (Reference 4000 - 11000)\nPlatelet count             2.1 lakh/uL    (Reference 1.5 - 4.5 lakh/uL)\nTSH                        5.2 mIU/L      (Reference 0.4 - 4.0 mIU/L)   HIGH\nFasting plasma glucose      92 mg/dL       (Reference 70 - 110 mg/dL)\n\nRemarks: Two values outside the printed reference range. Report to be read alongside the clinical record; a repeat TSH on another day was advised on the slip.',
        verifiedSummary: {
          reportType: 'Haemogram with TSH',
          collectedDate: 'Today',
          facilityName: 'District Hospital Khordha',
          measurements: [
            { name: 'Haemoglobin', value: '10.8', unit: 'g/dL', referenceRange: '12.0 - 15.0', flag: 'LOW' },
            { name: 'Total WBC count', value: '6900', unit: '/uL', referenceRange: '4000 - 11000', flag: 'NORMAL' },
            { name: 'Platelet count', value: '2.1', unit: 'lakh/uL', referenceRange: '1.5 - 4.5', flag: 'NORMAL' },
            { name: 'TSH', value: '5.2', unit: 'mIU/L', referenceRange: '0.4 - 4.0', flag: 'HIGH' },
            { name: 'Fasting plasma glucose', value: '92', unit: 'mg/dL', referenceRange: '70 - 110', flag: 'NORMAL' },
          ],
          observations: [
            'Haemoglobin below the printed reference range.',
            'TSH above the printed reference range; the slip advises a repeat sample on another day.',
          ],
          summary:
            'Two values sit outside their printed reference ranges and are stored verbatim. The slip itself advises a repeat TSH sample.',
          uncertainFields: [],
        },
        verifiedByEmail: 'dr.iqbal@dh.triage',
      },
    ],
    followUps: [
      {
        dueInDays: 5,
        reason: 'Review visit while the case continues at the district hospital.',
        instructions: 'Attend the review clinic with the family member; report any increase in unsteadiness.',
        assignedToEmail: 'nurse.lata@dh.triage',
        createdByEmail: 'dr.iqbal@dh.triage',
        status: 'SCHEDULED',
        gapMinutes: 15,
      },
    ],
  },

  // ---------------------------------------------------------- CLOSED ------
  {
    code: 'TRI-2026-0019',
    patientCode: 'PT-2026-0010',
    facilityCode: 'PHC-CAMP-PURI',
    status: CASE_STATUS.CLOSED,
    category: TRIAGE_CATEGORY.ROUTINE,
    state: workflowState.CLOSED,
    createdVia: 'HEALTH_WORKER',
    createdByEmail: 'asha.patnaik@demo.triage',
    assignedToEmail: 'nurse.rekha@demo.triage',
    assignedRole: ROLES.NURSE,
    daysAgo: 20.4,
    hour: 11,
    minute: 0,
    complaint: 'Final check at the camp after a cold last week',
    // English-speaking patient: no translation step is needed for this case.
    narrative:
      'Last week I had a cold and a cough. I am well now and nothing is troubling me. I have come to the camp for a final check before it closes.',
    originalLanguage: 'en',
    note: 'Camp follow-up. Reports that the cold and cough from last week have settled. No new complaints. Health worker reviewed and the case was closed at the camp with advice to return if anything changes.',
    pipeline: true,
    summaryText:
      'A 24-year-old woman attends a public health camp for a final check after a cold and cough last week, which have now settled. The safety layer found no matches among the configured warning-sign rules. The case was closed at the camp after review.',
    summaryStatus: 'ACCEPTED',
    summaryAcceptedByEmail: 'nurse.rekha@demo.triage',
    symptoms: [
      {
        name: 'Cold, now settled',
        duration: 'last week',
        severity: 'MILD',
        source: 'AI_EXTRACTION',
        originalText: 'I had a cold and a cough',
        confidence: 0.8,
      },
      {
        name: 'Cough, now settled',
        duration: 'last week',
        severity: 'MILD',
        source: 'AI_EXTRACTION',
        originalText: 'a cold and a cough',
        confidence: 0.78,
      },
    ],
    timeline: [
      { eventDate: 'last week', label: 'Cold and cough started', source: 'PATIENT' },
      { eventDate: '3 days ago', label: 'Symptoms settled', source: 'PATIENT' },
      { eventDate: 'today', label: 'Final check at the camp', source: 'PATIENT' },
    ],
    missingInfo: [
      {
        label: 'Whether anyone else at home had the same symptoms',
        detail: 'Reported as no.',
        importance: 'OPTIONAL',
        status: 'PROVIDED',
        providedValue: 'No other family member was unwell.',
        byEmail: 'asha.patnaik@demo.triage',
      },
      {
        label: 'Household contact details for follow-up, if needed',
        detail: 'Not required — the case was closed at the camp.',
        importance: 'OPTIONAL',
        status: 'DISMISSED',
      },
    ],
    questions: [
      {
        question: 'Is there any cough or cold now?',
        rationale: 'Confirmed at the final check.',
        status: 'ANSWERED',
        answer: 'No, I am well.',
        byEmail: 'asha.patnaik@demo.triage',
      },
      {
        question: 'Was anyone else at home unwell?',
        rationale: 'Household context recorded at the camp.',
        status: 'ANSWERED',
        answer: 'No.',
        byEmail: 'asha.patnaik@demo.triage',
      },
    ],
    reviews: [
      {
        byEmail: 'asha.patnaik@demo.triage',
        decision: DECISIONS.ACKNOWLEDGE,
        notes: 'Screening recorded at the camp at the final check visit.',
        findings: 'No symptoms reported at this visit.',
        gapMinutes: 40,
        timeSpentSeconds: 140,
      },
      {
        byEmail: 'nurse.rekha@demo.triage',
        decision: DECISIONS.FORWARD,
        notes: 'Nurse review completed. No complaint reported and observations recorded. Forwarded to the doctor for closure.',
        findings: 'No new complaint.',
        gapMinutes: 110,
        timeSpentSeconds: 160,
      },
      {
        byEmail: 'dr.menon@demo.triage',
        decision: DECISIONS.CLOSE,
        notes:
          'Doctor review: the earlier cold and cough have settled and nothing new was reported at the camp. Case closed at the camp; the family was asked to come back if anything changes.',
        findings: 'Case closed at the camp.',
        gapMinutes: 150,
        timeSpentSeconds: 220,
      },
    ],
  },
  {
    code: 'TRI-2026-0020',
    patientCode: 'PT-2026-0015',
    facilityCode: 'CHC-CAMPUS',
    status: CASE_STATUS.CLOSED,
    category: TRIAGE_CATEGORY.URGENT,
    state: workflowState.CLOSED,
    createdVia: 'PATIENT_KIOSK',
    createdByEmail: 'asha.patnaik@demo.triage',
    assignedToEmail: 'dr.menon@demo.triage',
    assignedRole: ROLES.DOCTOR,
    daysAgo: 17.6,
    hour: 16,
    minute: 30,
    complaint: 'Chest pain last night, now settled, came for a check-up',
    narrative:
      'कल रात मुझे सीने में दर्द हुआ था और पसीना भी आया था। अब दर्द नहीं है। मैंने आराम किया और पानी पिया। जांच कराने आया हूँ ताकि पता चले कि सब ठीक है।',
    originalLanguage: 'hi',
    translatedText:
      'Last night I had pain in my chest and I was sweating. The pain is not there now. I rested and drank water. I have come for a check-up to find out whether everything is all right.',
    note: 'Reports an episode of chest pain last night which has now settled. Reviewed by the doctor at the campus health centre; observations recorded. Case closed at this facility with advice to return immediately if the symptoms come back.',
    pipeline: true,
    summaryText:
      'A 52-year-old man reports an episode of chest pain with sweating last night which has since settled. The safety layer matched the chest pain warning-sign rule and classified the case as URGENT. The case was reviewed by the doctor, observations were recorded, and it was closed at the campus health centre with advice to return immediately if the symptoms return.',
    summaryStatus: 'ACCEPTED',
    summaryAcceptedByEmail: 'dr.menon@demo.triage',
    symptoms: [
      {
        name: 'Episode of pain in the chest',
        duration: 'last night',
        severity: 'SEVERE',
        onset: 'sudden',
        source: 'AI_EXTRACTION',
        originalText: 'सीने में दर्द हुआ था',
        confidence: 0.91,
      },
      {
        name: 'Sweating during the episode',
        duration: 'last night',
        source: 'AI_EXTRACTION',
        originalText: 'पसीना भी आया था',
        confidence: 0.86,
      },
      {
        name: 'Pain has settled at the time of the visit',
        source: 'DOCTOR',
        notes: 'Recorded by the doctor at the visit.',
        verifiedByEmail: 'dr.menon@demo.triage',
      },
    ],
    timeline: [
      { eventDate: 'last night', label: 'Episode of pain in the chest with sweating', source: 'PATIENT' },
      { eventDate: 'after resting', label: 'Pain settled', source: 'PATIENT' },
      { eventDate: 'today', label: 'Came to the campus health centre for a check-up', source: 'PATIENT' },
    ],
    missingInfo: [
      {
        label: 'How long the episode lasted',
        detail: 'Reported as a short episode; duration not known precisely.',
        importance: 'IMPORTANT',
        status: 'REQUESTED',
        requestedFrom: 'PATIENT',
      },
      {
        label: 'Whether the pain travelled anywhere',
        detail: 'Reported as staying in the chest.',
        importance: 'IMPORTANT',
        status: 'PROVIDED',
        providedValue: 'Reported as staying in the chest, not travelling.',
        byEmail: 'nurse.rekha@demo.triage',
      },
    ],
    questions: [
      {
        question: 'रात को दर्द कितनी देर रहा?',
        rationale: 'Duration is recorded for the reviewer.',
        status: 'ASKED',
        byEmail: 'nurse.rekha@demo.triage',
      },
      {
        question: 'अब सांस लेने में कोई तकलीफ है?',
        rationale: 'Recorded as an observation at the visit.',
        status: 'ANSWERED',
        answer: 'नहीं, सांस ठीक है।',
        byEmail: 'dr.menon@demo.triage',
      },
    ],
    acknowledgeFlags: [
      {
        codes: ['WARNING_SIGN_CHEST_PAIN'],
        byEmail: 'nurse.rekha@demo.triage',
        note: 'Seen and acted on — patient reviewed by the doctor at the campus health centre the same day.',
        gapMinutes: 50,
      },
    ],
    reviews: [
      {
        byEmail: 'nurse.rekha@demo.triage',
        decision: DECISIONS.ACKNOWLEDGE,
        notes:
          'Screening recorded at the campus health centre. Reports an episode of chest pain with sweating last night, now settled. Observations recorded; doctor asked to see the patient the same day.',
        findings: 'Walking and talking normally at the visit.',
        gapMinutes: 60,
        timeSpentSeconds: 230,
      },
      {
        byEmail: 'nurse.rekha@demo.triage',
        decision: DECISIONS.FORWARD,
        notes: 'Nurse review completed. Case forwarded to the doctor the same day as an urgent review.',
        findings: 'No pain at the time of the visit.',
        gapMinutes: 35,
        timeSpentSeconds: 120,
      },
      {
        byEmail: 'dr.menon@demo.triage',
        decision: DECISIONS.CLOSE,
        notes:
          'Doctor review: the episode is recorded above and the pain has settled. Observations recorded at the visit. Case closed at this facility; the patient was asked to return immediately if the pain comes back.',
        findings: 'Case closed at the campus health centre.',
        gapMinutes: 90,
        timeSpentSeconds: 320,
      },
    ],
    reports: [
      {
        kind: REPORT_KINDS.IMAGE,
        originalName: 'chest_xray.jpg',
        mimeType: 'image/jpeg',
        extension: 'jpg',
        sizeBytes: 892_117,
        label: 'Chest image taken at the centre',
        uploadedByEmail: 'nurse.rekha@demo.triage',
        gapMinutes: 70,
        rawText:
          '[Radiograph image: frontal chest view. Image recorded at the campus health centre. Exposure appears adequate. No formal radiology report is attached to this file — the image is stored for the reviewing professional.]\n\nDemo fixture: no formal interpretation is included in this record.',
        verifiedSummary: {
          reportType: 'Chest image',
          collectedDate: 'Today, at the campus health centre',
          facilityName: 'Campus Health Centre',
          measurements: [],
          observations: ['No formal radiology report attached to this file.'],
          summary:
            'Image stored for reference. No formal report is included, so the reviewer should treat it as an unread image.',
          uncertainFields: ['No formal report attached'],
        },
      },
      {
        kind: REPORT_KINDS.LAB_REPORT,
        originalName: 'troponin_ecg_slip.pdf',
        mimeType: 'application/pdf',
        extension: 'pdf',
        sizeBytes: 233_901,
        label: 'Emergency slip from the campus health centre',
        uploadedByEmail: 'nurse.rekha@demo.triage',
        gapMinutes: 85,
        rawText:
          'CAMPUS HEALTH CENTRE — ACUTE CARE SLIP\nPatient: (name withheld in demo data)   Age/Sex: 52 / Male\n\nECG (12 lead, recorded at the centre)     Rhythm: report text not attached to this demo fixture\nPoint-of-care glucose                       112 mg/dL   (Reference 70 - 140 mg/dL, random)\nHaemoglobin                                  13.1 g/dL   (Reference 13.0 - 17.0 g/dL)\n\nRemark printed on the slip: single readings on the day of the visit; a repeat sample on another day was advised. Full ECG tracing is filed in the hospital record.',
        verifiedSummary: {
          reportType: 'Acute care slip',
          collectedDate: 'Today, during the visit',
          facilityName: 'Campus Health Centre',
          measurements: [
            { name: 'Point-of-care glucose (random)', value: '112', unit: 'mg/dL', referenceRange: '70 - 140', flag: 'NORMAL' },
            { name: 'Haemoglobin', value: '13.1', unit: 'g/dL', referenceRange: '13.0 - 17.0', flag: 'NORMAL' },
          ],
          observations: [
            '12-lead ECG recorded at the centre; report text is not attached to this demo fixture.',
            'Both recorded values are inside the printed reference ranges.',
          ],
          summary:
            'Care slip entered into the record. The recorded values are inside their reference ranges; the ECG tracing text is not attached, so the reviewer should treat it as unread here.',
          uncertainFields: ['ECG report text not attached'],
        },
        verifiedByEmail: 'dr.menon@demo.triage',
      },
    ],
  },
];

// ---------------------------------------------------------------------------
// Context passed around while seeding
// ---------------------------------------------------------------------------

interface SeedContext {
  facilities: Map<string, { id: string; name: string }>;
  users: Map<string, { id: string; fullName: string; roleKey: string; facilityId: string | null }>;
  patients: Map<string, { id: string; fullName: string; age: number | null; ageUnit: string; gender: string | null; language: string }>;
  cases: Map<string, { id: string; code: string; patientName: string; facilityId: string; category: string }>;
  password: string;
  passwordGenerated: boolean;
}

interface AuditEvent {
  at: Date;
  action: string;
  summary: string;
  actorId: string | null;
  actorName: string;
  actorRole: string;
  previousValue?: string | null;
  newValue?: string | null;
  entityType?: string;
  entityId?: string | null;
  metadata?: Record<string, unknown>;
}

// ---------------------------------------------------------------------------
// Step 1-4: roles, facilities, users, settings
// ---------------------------------------------------------------------------

async function seedRoles(): Promise<number> {
  const keys = Object.keys(DEFAULT_ROLE_CAPABILITIES) as RoleKey[];
  for (const key of keys) {
    const capabilities = DEFAULT_ROLE_CAPABILITIES[key];
    const data = {
      name: ROLE_LABELS[key],
      description: ROLE_DESCRIPTIONS[key],
      permissionsJson: stringifyJson(capabilities),
      dashboardRoute: ROLE_HOME[key],
      isSystem: true,
    };
    await prisma.role.upsert({ where: { key }, update: data, create: { key, ...data } });
  }
  return keys.length;
}

async function seedFacilities(): Promise<Map<string, { id: string; name: string }>> {
  const map = new Map<string, { id: string; name: string }>();
  for (const f of FACILITIES) {
    const data = {
      name: f.name,
      type: f.type,
      level: f.level,
      district: f.district,
      state: f.state,
      address: f.address,
      contactPhone: f.contactPhone,
      contactEmail: f.contactEmail,
      isActive: true,
    };
    const row = await prisma.facility.upsert({
      where: { code: f.code },
      update: data,
      create: { code: f.code, ...data },
      select: { id: true, name: true },
    });
    map.set(f.code, row);
  }
  return map;
}

async function seedUsers(
  facilities: Map<string, { id: string; name: string }>,
  password: string,
): Promise<Map<string, { id: string; fullName: string; roleKey: string; facilityId: string | null }>> {
  const passwordHash = await bcrypt.hash(password, 12);
  const map = new Map<string, { id: string; fullName: string; roleKey: string; facilityId: string | null }>();

  for (const u of USERS) {
    const facilityId = facilities.get(u.facilityCode)?.id ?? null;
    const data = {
      passwordHash,
      fullName: u.fullName,
      roleKey: u.roleKey,
      designation: u.designation,
      preferredLanguage: u.preferredLanguage,
      registrationNo: u.registrationNo ?? null,
      phone: u.phone,
      facilityId,
      isActive: true,
      isDemoUser: u.isDemoUser,
    };
    const row = await prisma.user.upsert({
      where: { email: u.email },
      update: data,
      create: { email: u.email, ...data },
      select: { id: true, fullName: true, roleKey: true, facilityId: true },
    });
    map.set(u.email, row);
  }
  return map;
}

async function seedSettings(adminEmail: string, users: Map<string, { id: string }>): Promise<number> {
  const updatedById = users.get(adminEmail)?.id ?? null;
  for (const s of SETTINGS) {
    const data = {
      valueJson: stringifyJson(s.value),
      category: s.category,
      label: s.label,
      description: s.description,
      updatedById,
    };
    await prisma.setting.upsert({ where: { key: s.key }, update: data, create: { key: s.key, ...data } });
  }
  return SETTINGS.length;
}

// ---------------------------------------------------------------------------
// Step 5: synthetic patients
// ---------------------------------------------------------------------------

async function seedPatients(
  facilities: Map<string, { id: string; name: string }>,
  users: Map<string, { id: string }>,
): Promise<Map<string, { id: string; fullName: string; age: number | null; ageUnit: string; gender: string | null; language: string }>> {
  const map = new Map<
    string,
    { id: string; fullName: string; age: number | null; ageUnit: string; gender: string | null; language: string }
  >();
  const demoPatientUserId = users.get(DEMO_PATIENT.email)?.id ?? null;

  for (const p of PATIENTS) {
    const data = {
      fullName: p.fullName,
      age: p.age,
      ageUnit: p.ageUnit ?? 'years',
      gender: p.gender,
      phone: p.phone,
      preferredLanguage: p.preferredLanguage,
      guardianName: p.guardianName ?? null,
      relationship: p.relationship ?? null,
      addressLine: `${p.village}, ${p.district} district`,
      village: p.village,
      district: p.district,
      state: 'Odisha',
      bloodGroup: p.bloodGroup ?? null,
      isSynthetic: true,
      facilityId: facilities.get(p.facilityCode)?.id ?? null,
      // Only the demo patient account is linked to a patient profile.
      userId: p.fullName === DEMO_PATIENT.fullName ? demoPatientUserId : null,
    };
    const row = await prisma.patient.upsert({
      where: { patientCode: p.code },
      update: data,
      create: { patientCode: p.code, ...data },
      select: { id: true, fullName: true, age: true, ageUnit: true, gender: true, preferredLanguage: true },
    });
    map.set(p.code, { ...row, language: row.preferredLanguage });
  }
  return map;
}

// ---------------------------------------------------------------------------
// Step 6: cases and everything attached to them
// ---------------------------------------------------------------------------

/** Builds the `structuredCaseSchema`-shaped payload stored in AISummary.contentJson. */
function buildStructuredContent(spec: CaseSeed, matches: RuleMatch[]) {
  return {
    symptoms: spec.symptoms.map((s) => ({
      name: s.name,
      duration: s.duration ?? null,
      severity: s.severity ?? null,
      onset: s.onset ?? null,
      notes: s.notes ?? null,
      originalText: s.originalText ?? null,
      confidence: s.confidence ?? null,
    })),
    duration: Array.from(new Set(spec.symptoms.map((s) => s.duration).filter((d): d is string => Boolean(d)))),
    timeline: spec.timeline.map((t) => ({
      eventDate: t.eventDate,
      label: t.label,
      description: t.description ?? null,
      source: t.source ?? 'PATIENT',
    })),
    reportedObservations: (spec.missingInfo ?? [])
      .filter((m) => m.status === 'PROVIDED' && m.providedValue)
      .map((m) => `${m.label}: ${m.providedValue}`),
    missingInformation: (spec.missingInfo ?? []).map((m) => ({
      label: m.label,
      detail: m.detail ?? null,
      importance: m.importance ?? 'IMPORTANT',
    })),
    followUpQuestions: (spec.questions ?? []).map((q) => ({
      question: q.question,
      rationale: q.rationale ?? null,
      targetRole: 'PATIENT' as const,
    })),
    urgencySignals: matches.map((m) => ({
      label: m.label,
      detail: m.detail,
      severity: m.severity,
      matchedText: m.matchedText,
    })),
    summary: spec.summaryText ?? '',
    suggestedCategory: spec.aiSuggestedCategory ?? null,
    language: spec.originalLanguage,
  };
}

async function seedCase(spec: CaseSeed, ctx: SeedContext): Promise<void> {
  const patient = ctx.patients.get(spec.patientCode);
  const facility = ctx.facilities.get(spec.facilityCode);
  const createdBy = ctx.users.get(spec.createdByEmail);
  if (!patient || !facility || !createdBy) {
    throw new Error(`seedCase(${spec.code}): missing patient, facility or creator`);
  }

  const submittedAt = pastMoment(spec.daysAgo, spec.hour ?? 10, spec.minute ?? 0);
  const clock = new CaseClock(new Date(submittedAt.getTime() - 45 * MINUTE));
  const audit: AuditEvent[] = [];

  const actorOf = (email: string | undefined) => {
    if (!email) return { actorId: null as string | null, actorName: 'System', actorRole: 'SYSTEM' };
    const u = ctx.users.get(email);
    return u
      ? { actorId: u.id as string | null, actorName: u.fullName, actorRole: u.roleKey }
      : { actorId: null as string | null, actorName: email, actorRole: 'SYSTEM' };
  };

  const pushAudit = (e: AuditEvent) => audit.push(e);

  // ---------------------------------------------------------------- case ---
  const caseCreatedAt = clock.tick(0);
  pushAudit({
    at: caseCreatedAt,
    action: AUDIT_ACTIONS.CASE_CREATED,
    summary: `Case ${spec.code} created (${spec.createdVia.replace(/_/g, ' ').toLowerCase()}).`,
    ...actorOf(spec.createdByEmail),
    entityId: spec.code,
    metadata: { caseCode: spec.code, facilityCode: spec.facilityCode },
  });

  const submitted = clock.tick(45);
  pushAudit({
    at: submitted,
    action: AUDIT_ACTIONS.PATIENT_SUBMITTED,
    summary: `Patient submitted case — status moved to New.`,
    actorId: spec.createdVia.startsWith('PATIENT') ? null : actorOf(spec.createdByEmail).actorId,
    actorName: spec.createdVia.startsWith('PATIENT') ? patient.fullName : actorOf(spec.createdByEmail).actorName,
    actorRole: spec.createdVia.startsWith('PATIENT') ? 'PATIENT' : actorOf(spec.createdByEmail).actorRole,
    previousValue: workflowState.PATIENT_INPUT,
    newValue: CASE_STATUS.NEW,
    entityId: spec.code,
    metadata: { originalLanguage: spec.originalLanguage, createdVia: spec.createdVia },
  });

  const consentAt = clock.tick(3);
  const consentText = CONSENT_TEXT;
  const consentLanguage = spec.originalLanguage;
  const givenByName = patient.fullName.startsWith('Baby of')
    ? (PATIENTS.find((p) => p.code === spec.patientCode)?.guardianName ?? patient.fullName)
    : patient.fullName;
  const relationship = patient.fullName.startsWith('Baby of')
    ? 'GUARDIAN'
    : spec.createdVia === 'HEALTH_WORKER' && spec.createdByEmail !== DEMO_PATIENT.email
      ? 'HEALTH_WORKER_ON_BEHALF'
      : 'SELF';

  const assignedTo = spec.assignedToEmail ? ctx.users.get(spec.assignedToEmail) : undefined;

  const created = await prisma.case.create({
    data: {
      caseCode: spec.code,
      patientId: patient.id,
      facilityId: facility.id,
      createdById: createdBy.id,
      createdVia: spec.createdVia,
      workflowState: spec.state,
      resumeState: spec.resumeState ?? null,
      status: spec.status,
      triageCategory: spec.category,
      priority: CATEGORY_TO_PRIORITY[spec.category],
      priorityReason: TRIAGE_CATEGORY_META[spec.category].description,
      assignedToId: assignedTo?.id ?? null,
      assignedRole: spec.assignedRole ?? null,
      preferredLanguage: patient.language,
      chiefComplaint: spec.complaint,
      patientNarrative: spec.narrative,
      originalLanguage: spec.originalLanguage,
      translatedText: spec.translatedText ?? null,
      translationModel: spec.originalLanguage === 'en' ? null : 'seed-fixture',
      structuredNote: spec.note ?? null,
      requiresInfo: spec.status === CASE_STATUS.AWAITING_INFORMATION,
      infoRequestedAt: spec.status === CASE_STATUS.AWAITING_INFORMATION ? null : null,
      reopenedCount: 0,
      submittedAt: submitted,
      lastActivityAt: submitted,
      createdAt: caseCreatedAt,
      updatedAt: submitted,
    },
    select: { id: true },
  });
  ctx.cases.set(spec.code, {
    id: created.id,
    code: spec.code,
    patientName: patient.fullName,
    facilityId: facility.id,
    category: spec.category,
  });

  await prisma.consent.create({
    data: {
      caseId: created.id,
      given: true,
      givenByName,
      relationship,
      language: consentLanguage,
      consentText,
      version: CONSENT_VERSION,
      checksum: sha256(`${consentText}|${CONSENT_VERSION}`),
      createdAt: consentAt,
    },
  });
  pushAudit({
    at: consentAt,
    action: AUDIT_ACTIONS.CONSENT_RECORDED,
    summary: `Consent recorded (version ${CONSENT_VERSION}, ${consentLanguage}).`,
    ...actorOf(spec.createdByEmail),
    entityId: spec.code,
    metadata: { version: CONSENT_VERSION, givenByName, relationship, language: consentLanguage },
  });

  // ------------------------------------------------------------------------
  // DETERMINISTIC SAFETY LAYER.
  // This is the REAL rule engine from src/lib/triageRules.ts, run over the
  // narrative plus the structured note. Every urgency flag stored below comes
  // out of it — nothing here is invented. (Intake-only cases have not reached
  // this stage yet, so they carry no assessment and no flags.)
  // ------------------------------------------------------------------------
  const ruleResult = spec.pipeline
    ? runTriageRules({
        text: [spec.narrative, spec.note].filter(Boolean).join('\n'),
        ageYears: patient.ageUnit === 'months' ? 0 : patient.age,
        ageMonths: patient.ageUnit === 'months' ? patient.age : null,
        gender: patient.gender,
      })
    : null;
  const matches: RuleMatch[] = ruleResult?.matches ?? [];
  /** A case that has not reached the classification step keeps no assessment. */
  const persistAssessment = Boolean(ruleResult) && spec.assessed !== false;

  // ------------------------------------------------------------- pipeline --
  if (spec.pipeline) {
    const processingAt = clock.tick(2);
    pushAudit({
      at: processingAt,
      action: AUDIT_ACTIONS.AI_PROCESSING_STARTED,
      summary: 'AI processing started (OCR, translation and structure extraction).',
      ...actorOf(spec.createdByEmail),
      previousValue: CASE_STATUS.NEW,
      newValue: CASE_STATUS.PROCESSING,
      entityId: spec.code,
      metadata: { note: 'Demo data: processing steps are pre-stored fixtures; no live model call was made.' },
    });

    if (spec.originalLanguage !== 'en' && spec.translatedText) {
      const translationAt = clock.tick(2);
      pushAudit({
        at: translationAt,
        action: AUDIT_ACTIONS.TRANSLATION_COMPLETED,
        summary: `Translation completed — ${spec.originalLanguage} to English (pre-stored demo fixture).`,
        ...actorOf(spec.createdByEmail),
        entityId: spec.code,
        metadata: { from: spec.originalLanguage, to: 'en', model: 'seed-fixture (pre-generated demo data)' },
      });
    }

    // ---- reports + OCR (created before the summary so the trail reads right)
    for (const report of spec.reports ?? []) {
      const uploadedAt = clock.tick(report.gapMinutes);
      const fileName = `${randomUUID()}.${report.extension}`;
      const placeholderBody = `seeded-demo-report:${spec.code}:${report.originalName}`;
      const uploadedBy = ctx.users.get(report.uploadedByEmail) ?? createdBy;
      const row = await prisma.uploadedReport.create({
        data: {
          caseId: created.id,
          kind: report.kind,
          originalName: report.originalName,
          fileName,
          mimeType: report.mimeType,
          sizeBytes: report.sizeBytes,
          sha256: sha256(placeholderBody),
          storagePath: `uploads/${fileName}`,
          // UploadedReport.ocrStatus uses its own lifecycle values
          // (PENDING | PROCESSED | FAILED | UNAVAILABLE) — the OCRResult status
          // below uses PENDING | SUCCESS | FAILED | UNAVAILABLE.
          ocrStatus: 'PROCESSED',
          uploadedById: uploadedBy.id,
          uploadedRole: ctx.users.get(report.uploadedByEmail)?.roleKey ?? ROLES.HEALTH_WORKER,
          label: report.label,
          createdAt: uploadedAt,
        },
        select: { id: true },
      });
      pushAudit({
        at: uploadedAt,
        action: AUDIT_ACTIONS.REPORT_UPLOADED,
        summary: `Report uploaded — ${report.originalName} (${REPORT_KINDS[report.kind as keyof typeof REPORT_KINDS] ?? report.kind}).`,
        ...actorOf(report.uploadedByEmail),
        entityId: row.id,
        metadata: { originalName: report.originalName, mimeType: report.mimeType, sizeBytes: report.sizeBytes },
      });

      const ocrAt = clock.tick(1);
      const verifiedBy = report.verifiedByEmail ? ctx.users.get(report.verifiedByEmail) : undefined;
      await prisma.oCRResult.create({
        data: {
          reportId: row.id,
          engine: 'MISTRAL_OCR',
          model: 'seed-fixture (pre-generated demo data)',
          rawText: report.rawText,
          pagesJson: stringifyJson([{ index: 0, markdown: report.rawText }]),
          pageCount: report.extension === 'pdf' ? 1 : 0,
          status: OCR_STATUS.SUCCESS,
          verifiedSummaryJson: report.verifiedSummary ? stringifyJson(report.verifiedSummary) : null,
          verifiedById: report.verifiedSummary && verifiedBy ? verifiedBy.id : null,
          verifiedAt: report.verifiedSummary && verifiedBy ? clock.tick(1) : null,
          processedAt: ocrAt,
          createdAt: ocrAt,
        },
      });
      pushAudit({
        at: ocrAt,
        action: AUDIT_ACTIONS.OCR_COMPLETED,
        summary: `OCR completed for ${report.originalName} (pre-stored demo fixture).`,
        ...actorOf(report.uploadedByEmail),
        entityId: row.id,
        metadata: { engine: 'MISTRAL_OCR', model: 'seed-fixture (pre-generated demo data)', status: 'PROCESSED' },
      });
    }

    // ---- AI summary (pre-stored fixture)
    const summaryAt = clock.tick(3);
    const summaryStatus = spec.summaryStatus ?? 'GENERATED';
    const acceptedBy = spec.summaryAcceptedByEmail ? ctx.users.get(spec.summaryAcceptedByEmail) : undefined;
    const acceptedAt = summaryStatus === 'ACCEPTED' ? clock.tick(2) : null;
    await prisma.aISummary.create({
      data: {
        caseId: created.id,
        kind: 'CASE_SUMMARY',
        model: 'seed-fixture (pre-generated demo data)',
        promptVersion: 'v1',
        summaryText: spec.summaryText ?? '',
        contentJson: stringifyJson(buildStructuredContent(spec, matches)),
        status: summaryStatus,
        isCurrent: true,
        aiAssisted: true,
        humanReviewed: summaryStatus === 'ACCEPTED',
        acceptedById: acceptedAt && acceptedBy ? acceptedBy.id : null,
        acceptedAt,
        tokensUsed: null,
        latencyMs: null,
        createdAt: summaryAt,
        updatedAt: acceptedAt ?? summaryAt,
      },
    });
    pushAudit({
      at: summaryAt,
      action: AUDIT_ACTIONS.AI_SUMMARY_GENERATED,
      summary: 'Structured summary generated (pre-stored demo fixture — not a live model result).',
      actorId: null,
      actorName: 'System',
      actorRole: 'SYSTEM',
      entityId: spec.code,
      metadata: { model: 'seed-fixture (pre-generated demo data)', modelWasCalled: false },
    });
    if (acceptedAt && acceptedBy) {
      pushAudit({
        at: acceptedAt,
        action: AUDIT_ACTIONS.AI_SUMMARY_ACCEPTED,
        summary: `Structured summary accepted by ${acceptedBy.fullName}.`,
        ...actorOf(spec.summaryAcceptedByEmail),
        entityId: spec.code,
      });
    }
  }

  // ---------------------------------------------- assessments and flags -----
  let category = spec.category;
  let infoRequestedAt: Date | null = null;
  const acknowledgedCodes = new Set((spec.acknowledgeFlags ?? []).flatMap((a) => a.codes));

  if (ruleResult && persistAssessment) {
    const assessmentAt = clock.tick(1);
    await prisma.triageAssessment.create({
      data: {
        caseId: created.id,
        category: ruleResult.category,
        priority: CATEGORY_TO_PRIORITY[ruleResult.category],
        method: 'RULE_ENGINE',
        rationale: ruleResult.explanation,
        matchedRulesJson: stringifyJson(ruleResult.matches),
        previousCategory: null,
        isOverride: false,
        assessedById: null,
        isCurrent: !spec.override && !spec.aiMergeAssessment,
        createdAt: assessmentAt,
      },
    });
    pushAudit({
      at: assessmentAt,
      action: AUDIT_ACTIONS.TRIAGE_CATEGORY_CHANGED,
      summary: `Rule engine assigned triage category ${ruleResult.category} (${ruleResult.matches.length} of ${ruleResult.rulesEvaluated} configured warning-sign rules matched).`,
      actorId: null,
      actorName: 'Rule engine',
      actorRole: 'SYSTEM',
      previousValue: null,
      newValue: ruleResult.category,
      entityId: spec.code,
      metadata: {
        matchedRuleIds: ruleResult.matches.map((m) => m.ruleId),
        isEmergency: ruleResult.isEmergency,
        rulesEvaluated: ruleResult.rulesEvaluated,
      },
    });

    // ---- urgency flags: produced by the real rule engine, never invented
    const flagAt = clock.tick(0);
    for (const m of ruleResult.matches) {
      const ack = acknowledgedCodes.has(m.code)
        ? (spec.acknowledgeFlags ?? []).find((a) => a.codes.includes(m.code))
        : undefined;
      const ackBy = ack ? ctx.users.get(ack.byEmail) : undefined;
      const acknowledgedAt = ack && ackBy ? new Date(flagAt.getTime() + ack.gapMinutes * MINUTE) : null;
      await prisma.urgencyFlag.create({
        data: {
          caseId: created.id,
          code: m.code,
          label: m.label,
          detail: m.detail,
          severity: m.severity,
          source: 'RULE_ENGINE',
          matchedText: m.matchedText,
          ruleId: m.ruleId,
          requiresHumanReview: true,
          isAcknowledged: Boolean(acknowledgedAt),
          acknowledgedById: acknowledgedAt && ackBy ? ackBy.id : null,
          acknowledgedAt,
          acknowledgeNote: acknowledgedAt && ack && ackBy ? ack.note : null,
          createdAt: flagAt,
        },
      });
      pushAudit({
        at: flagAt,
        action: AUDIT_ACTIONS.AI_EXTRACTION,
        summary: `Urgency flag raised by the deterministic safety layer: ${m.label}.`,
        actorId: null,
        actorName: 'Rule engine',
        actorRole: 'SYSTEM',
        entityId: spec.code,
        metadata: { ruleId: m.ruleId, code: m.code, severity: m.severity, matchedText: m.matchedText },
      });
      if (acknowledgedAt && ackBy && ack) {
        pushAudit({
          at: acknowledgedAt,
          action: AUDIT_ACTIONS.URGENCY_FLAG_ACKNOWLEDGED,
          summary: `Urgency flag acknowledged: ${m.label}.`,
          ...actorOf(ack.byEmail),
          entityId: spec.code,
          metadata: { ruleId: m.ruleId, note: ack.note },
        });
        clock.tick(1); // keep the clock ahead of the acknowledgement
      }
    }

    if (spec.aiMergeAssessment) {
      const mergedAt = clock.tick(30);
      await prisma.triageAssessment.create({
        data: {
          caseId: created.id,
          category: spec.category,
          priority: CATEGORY_TO_PRIORITY[spec.category],
          method: 'AI_ASSISTED',
          rationale:
            'The advisory suggestion was merged with the deterministic safety-layer result. The more cautious of the two categories is kept, so a suggestion can raise a category but never lower one the safety layer raised.',
          matchedRulesJson: stringifyJson(ruleResult.matches),
          previousCategory: ruleResult.category,
          isOverride: false,
          assessedById: null,
          isCurrent: true,
          createdAt: mergedAt,
        },
      });
      category = spec.category;
      pushAudit({
        at: mergedAt,
        action: AUDIT_ACTIONS.TRIAGE_CATEGORY_CHANGED,
        summary: `Triage category merged to ${spec.category} (advisory suggestion raised, safety layer unchanged).`,
        actorId: null,
        actorName: 'Rule engine',
        actorRole: 'SYSTEM',
        previousValue: ruleResult.category,
        newValue: spec.category,
        entityId: spec.code,
      });
    }

    if (spec.override) {
      const overrideAt = clock.tick(spec.override.gapMinutes);
      await prisma.triageAssessment.create({
        data: {
          caseId: created.id,
          category: spec.category,
          priority: CATEGORY_TO_PRIORITY[spec.category],
          method: 'HUMAN_OVERRIDE',
          rationale: spec.override.note,
          matchedRulesJson: stringifyJson(ruleResult.matches),
          previousCategory: spec.override.previousCategory,
          isOverride: true,
          assessedById: ctx.users.get(spec.override.byEmail)?.id ?? null,
          isCurrent: true,
          createdAt: overrideAt,
        },
      });
      pushAudit({
        at: overrideAt,
        action: AUDIT_ACTIONS.TRIAGE_CATEGORY_CHANGED,
        summary: `Triage category changed ${spec.override.previousCategory} to ${spec.category} by a reviewer. Reason: ${spec.override.note}`,
        ...actorOf(spec.override.byEmail),
        previousValue: spec.override.previousCategory,
        newValue: spec.category,
        entityId: spec.code,
        metadata: { method: 'HUMAN_OVERRIDE', reason: spec.override.note },
      });
      category = spec.category;
    }
  }

  // ------------------------------------------------------------- symptoms --
  for (const s of spec.symptoms) {
    const verifiedBy = s.verifiedByEmail ? ctx.users.get(s.verifiedByEmail) : undefined;
    const createdAt = clock.tick(0);
    await prisma.symptom.create({
      data: {
        caseId: created.id,
        name: s.name,
        duration: s.duration ?? null,
        severity: s.severity ?? null,
        onset: s.onset ?? null,
        notes: s.notes ?? null,
        source: s.source,
        originalText: s.originalText ?? null,
        confidence: s.confidence ?? null,
        isVerified: Boolean(verifiedBy),
        verifiedById: verifiedBy?.id ?? null,
        verifiedAt: verifiedBy ? createdAt : null,
        isActive: true,
        createdAt,
      },
    });
  }

  // ------------------------------------------------------------- timeline --
  for (const [index, t] of spec.timeline.entries()) {
    await prisma.timelineEvent.create({
      data: {
        caseId: created.id,
        orderIndex: index,
        eventDate: t.eventDate,
        label: t.label,
        description: t.description ?? null,
        source: t.source ?? 'PATIENT',
        confidence: t.confidence ?? null,
        isVerified: t.isVerified ?? false,
        createdAt: clock.tick(0),
      },
    });
  }

  // --------------------------------------------------------- missing info --
  for (const m of spec.missingInfo ?? []) {
    const providedBy = m.byEmail ? ctx.users.get(m.byEmail) : undefined;
    const createdById = ctx.users.get(spec.createdByEmail)?.id ?? null;
    const createdAt = clock.tick(0);
    const status = m.status as string;
    await prisma.missingInfoItem.create({
      data: {
        caseId: created.id,
        label: m.label,
        detail: m.detail ?? null,
        importance: m.importance ?? 'IMPORTANT',
        source: 'AI_ASSISTED',
        status,
        requestedFrom: m.requestedFrom ?? null,
        requestedAt: status === 'REQUESTED' || status === 'PROVIDED' ? createdAt : null,
        providedValue: m.providedValue ?? null,
        providedById: status === 'PROVIDED' && providedBy ? providedBy.id : null,
        providedAt: status === 'PROVIDED' && providedBy ? clock.tick(120) : null,
        createdById,
        createdAt,
      },
    });
  }

  // ------------------------------------------------------------ questions --
  for (const q of spec.questions ?? []) {
    const askedBy = q.byEmail ? ctx.users.get(q.byEmail) : undefined;
    const createdAt = clock.tick(0);
    const askedAt = q.status === 'ASKED' || q.status === 'ANSWERED' ? clock.tick(20) : null;
    const answeredAt = q.status === 'ANSWERED' ? clock.tick(90) : null;
    await prisma.followUpQuestion.create({
      data: {
        caseId: created.id,
        question: q.question,
        rationale: q.rationale ?? null,
        targetRole: 'PATIENT',
        language: patient.language,
        source: 'AI_ASSISTED',
        status: q.status,
        answer: q.answer ?? null,
        askedById: askedBy?.id ?? null,
        askedAt,
        answeredAt,
        createdAt,
      },
    });
    if (askedAt && askedBy) {
      pushAudit({
        at: askedAt,
        action: AUDIT_ACTIONS.FOLLOWUP_QUESTION_ASKED,
        summary: `Follow-up question asked of the patient.`,
        ...actorOf(q.byEmail),
        entityId: spec.code,
        metadata: { question: q.question, language: patient.language },
      });
    }
    if (answeredAt) {
      pushAudit({
        at: answeredAt,
        action: AUDIT_ACTIONS.QUESTION_ANSWERED,
        summary: 'Follow-up question answered.',
        actorId: null,
        actorName: patient.fullName,
        actorRole: 'PATIENT',
        entityId: spec.code,
        metadata: { answer: q.answer ?? null },
      });
    }
  }

  // -------------------------------------------------------------- reviews --
  let firstReviewAt: Date | null = null;
  for (const r of spec.reviews ?? []) {
    const at = clock.tick(r.gapMinutes);
    if (!firstReviewAt) firstReviewAt = at;
    const reviewer = ctx.users.get(r.byEmail);
    if (!reviewer) throw new Error(`seedCase(${spec.code}): unknown reviewer ${r.byEmail}`);
    const stageByRole: Record<string, string> = {
      HEALTH_WORKER: 'HEALTH_WORKER',
      NURSE: 'NURSE',
      DOCTOR: 'DOCTOR',
      MEDICAL_OFFICER: 'MEDICAL_OFFICER',
    };
    const categoryBefore = r.categoryBefore ?? category;
    // A new category recorded on a review moves the case category with it.
    if (r.categoryAfter) category = r.categoryAfter;
    await prisma.review.create({
      data: {
        caseId: created.id,
        reviewerId: reviewer.id,
        reviewerRole: reviewer.roleKey,
        stage: stageByRole[reviewer.roleKey] ?? 'HEALTH_WORKER',
        notes: r.notes,
        findings: r.findings ?? null,
        decision: r.decision,
        decisionNote: r.decisionNote ?? null,
        triageCategoryBefore: categoryBefore,
        triageCategoryAfter: category,
        timeSpentSeconds: r.timeSpentSeconds,
        isAddendum: r.isAddendum ?? false,
        createdAt: at,
      },
    });
    const decisionLabel = r.decision.toLowerCase().replace(/_/g, ' ');
    let reviewAuditAction: string = AUDIT_ACTIONS.REVIEW_COMPLETED;
    if (r.decision === DECISIONS.REQUEST_INFO) reviewAuditAction = AUDIT_ACTIONS.MISSING_INFO_REQUESTED;
    else if (r.decision === DECISIONS.REFER) reviewAuditAction = AUDIT_ACTIONS.REFERRAL_CREATED;
    else if (r.decision === DECISIONS.FOLLOW_UP) reviewAuditAction = AUDIT_ACTIONS.FOLLOWUP_CREATED;
    else if (r.decision === DECISIONS.CLOSE && spec.status === CASE_STATUS.CLOSED) {
      reviewAuditAction = AUDIT_ACTIONS.CASE_CLOSED;
    }
    pushAudit({
      at,
      action: reviewAuditAction,
      summary: `${stageByRole[reviewer.roleKey] ?? 'Reviewer'} review recorded (decision: ${decisionLabel}).`,
      ...actorOf(r.byEmail),
      previousValue: r.categoryBefore ?? null,
      newValue: r.categoryAfter ?? null,
      entityId: spec.code,
      metadata: { decision: r.decision, timeSpentSeconds: r.timeSpentSeconds, stage: stageByRole[reviewer.roleKey] },
    });
    if (spec.status === CASE_STATUS.AWAITING_INFORMATION && r.decision === DECISIONS.REQUEST_INFO) {
      infoRequestedAt = clock.tick(1);
      pushAudit({
        at: infoRequestedAt,
        action: AUDIT_ACTIONS.STATUS_CHANGED,
        summary: `Status changed to Awaiting Information; the case will return to ${spec.resumeState ?? workflowState.HEALTH_WORKER_REVIEW}.`,
        ...actorOf(r.byEmail),
        previousValue: CASE_STATUS.UNDER_NURSE_REVIEW,
        newValue: CASE_STATUS.AWAITING_INFORMATION,
        entityId: spec.code,
      });
    }
  }

  // ------------------------------------------------------------- referral --
  if (spec.referral) {
    const toFacility = ctx.facilities.get(spec.referral.toFacilityCode);
    const createdRefAt = clock.tick(spec.referral.gapMinutes);
    const approvedAt = spec.referral.approvedByEmail ? clock.tick(45) : null;
    const sentAt = spec.referral.status === 'SENT' ? clock.tick(5) : null;
    const referralCode = `REF-2026-${spec.code.slice(-4)}`;
    const referral = await prisma.referral.create({
      data: {
        caseId: created.id,
        referralCode,
        fromFacilityId: facility.id,
        toFacilityId: toFacility?.id ?? null,
        toFacilityName: toFacility?.name ?? null,
        reason: spec.referral.reason,
        clinicalSummary: spec.referral.clinicalSummary,
        urgency: spec.referral.urgency,
        status: spec.referral.status,
        draftText: spec.referral.draftText,
        draftJson: stringifyJson({
          reasonForReferral: spec.referral.reason,
          clinicalSummary: spec.referral.clinicalSummary,
          urgencyStatement: spec.referral.urgency,
          generatedBy: 'seed-fixture (pre-generated demo data)',
        }),
        finalText: spec.referral.finalText ?? null,
        aiAssisted: true,
        humanReviewed: Boolean(spec.referral.finalText),
        createdById: ctx.users.get(spec.referral.createdByEmail)?.id ?? createdBy.id,
        approvedById: approvedAt ? (ctx.users.get(spec.referral.approvedByEmail!)?.id ?? null) : null,
        approvedAt,
        sentAt,
        createdAt: createdRefAt,
        updatedAt: sentAt ?? approvedAt ?? createdRefAt,
      },
      select: { id: true },
    });
    pushAudit({
      at: createdRefAt,
      action: AUDIT_ACTIONS.REFERRAL_DRAFT_GENERATED,
      summary: `Referral draft generated with AI assistance for ${toFacility?.name ?? spec.referral.toFacilityCode} (pre-stored demo fixture).`,
      ...actorOf(spec.referral.createdByEmail),
      entityId: referral.id,
      metadata: { referralCode, toFacilityCode: spec.referral.toFacilityCode, urgency: spec.referral.urgency },
    });
    pushAudit({
      at: clock.tick(1),
      action: AUDIT_ACTIONS.REFERRAL_CREATED,
      summary: `Referral ${referralCode} created — status moved to Referred.`,
      ...actorOf(spec.referral.createdByEmail),
      previousValue: CASE_STATUS.UNDER_DOCTOR_REVIEW,
      newValue: CASE_STATUS.REFERRED,
      entityId: referral.id,
      metadata: { referralCode, status: spec.referral.status },
    });
    if (approvedAt) {
      pushAudit({
        at: approvedAt,
        action: AUDIT_ACTIONS.REFERRAL_APPROVED,
        summary: `Referral ${referralCode} approved by the reviewing professional.`,
        ...actorOf(spec.referral.approvedByEmail),
        entityId: referral.id,
      });
    }
    if (sentAt) {
      pushAudit({
        at: sentAt,
        action: AUDIT_ACTIONS.REFERRAL_SENT,
        summary: `Referral ${referralCode} sent to ${toFacility?.name ?? spec.referral.toFacilityCode}.`,
        ...actorOf(spec.referral.approvedByEmail ?? spec.referral.createdByEmail),
        entityId: referral.id,
      });
    }
  }

  // ----------------------------------------------------------- follow-ups --
  for (const f of spec.followUps ?? []) {
    const createdAt = clock.tick(f.gapMinutes);
    const dueDate = new Date(NOW + f.dueInDays * DAY);
    const completedAt = f.status === 'COMPLETED' ? clock.tick(30) : null;
    await prisma.followUp.create({
      data: {
        caseId: created.id,
        facilityId: facility.id,
        reason: f.reason,
        instructions: f.instructions,
        dueDate,
        status: f.status,
        reminderSentAt: f.status === 'DUE' ? new Date(dueDate.getTime() - 2 * DAY) : null,
        assignedToId: ctx.users.get(f.assignedToEmail)?.id ?? null,
        completedById: completedAt ? (ctx.users.get(f.completedByEmail ?? '')?.id ?? null) : null,
        completedAt,
        completionNote: f.completionNote ?? null,
        createdById: ctx.users.get(f.createdByEmail)?.id ?? createdBy.id,
        createdAt,
        updatedAt: completedAt ?? createdAt,
      },
    });
    pushAudit({
      at: createdAt,
      action: AUDIT_ACTIONS.FOLLOWUP_CREATED,
      summary: `Follow-up created — due ${dueDate.toISOString().slice(0, 10)} (${f.reason}).`,
      ...actorOf(f.createdByEmail),
      previousValue: CASE_STATUS.UNDER_DOCTOR_REVIEW,
      newValue: CASE_STATUS.FOLLOW_UP,
      entityId: spec.code,
      metadata: { reason: f.reason, dueDate: dueDate.toISOString(), status: f.status },
    });
    if (completedAt) {
      pushAudit({
        at: completedAt,
        action: AUDIT_ACTIONS.FOLLOWUP_COMPLETED,
        summary: `Follow-up completed.`,
        ...actorOf(f.completedByEmail),
        entityId: spec.code,
        metadata: { completionNote: f.completionNote ?? null },
      });
    }
  }

  // ---------------------------------------------------------------- close --
  if (spec.status === CASE_STATUS.CLOSED) {
    const closedAt = clock.tick(150);
    pushAudit({
      at: closedAt,
      action: AUDIT_ACTIONS.CASE_CLOSED,
      summary: 'Case closed at this facility. The full history stays readable.',
      ...actorOf(spec.assignedToEmail ?? spec.createdByEmail),
      previousValue: CASE_STATUS.UNDER_DOCTOR_REVIEW,
      newValue: CASE_STATUS.CLOSED,
      entityId: spec.code,
    });
    await prisma.case.update({
      where: { id: created.id },
      data: { closedAt, lastActivityAt: closedAt, finalAction: 'CLOSE_CASE', updatedAt: closedAt },
    });
  } else if (spec.status === CASE_STATUS.FOLLOW_UP) {
    await prisma.case.update({
      where: { id: created.id },
      data: { finalAction: 'FOLLOW_UP' },
    });
  } else if (spec.status === CASE_STATUS.CONTINUE_AT_FACILITY) {
    await prisma.case.update({
      where: { id: created.id },
      data: { finalAction: 'CONTINUE_AT_FACILITY' },
    });
  } else if (spec.status === CASE_STATUS.REFERRED) {
    await prisma.case.update({
      where: { id: created.id },
      data: { finalAction: 'REFERRAL', closedAt: null },
    });
  }

  // ------------------------------------------------- case bookkeeping ------
  const lastEvent = audit.reduce((acc, e) => (e.at.getTime() > acc.getTime() ? e.at : acc), submittedAt);
  await prisma.case.update({
    where: { id: created.id },
    data: {
      triageCategory: category,
      priority: CATEGORY_TO_PRIORITY[category],
      priorityReason: TRIAGE_CATEGORY_META[category].description,
      reviewStartedAt: firstReviewAt,
      infoRequestedAt,
      lastActivityAt: lastEvent,
      updatedAt: lastEvent,
    },
  });

  // --------------------------------------------------------- audit trail ---
  // Sort by time, then force strictly increasing timestamps so the trail reads
  // as a real append-only sequence.
  audit.sort((a, b) => a.at.getTime() - b.at.getTime());
  for (let i = 1; i < audit.length; i += 1) {
    if (audit[i].at.getTime() <= audit[i - 1].at.getTime()) {
      audit[i].at = new Date(audit[i - 1].at.getTime() + 1000);
    }
  }
  if (audit.length > 0 && audit[audit.length - 1].at.getTime() > Date.now()) {
    throw new Error(`seedCase(${spec.code}): audit trail runs into the future`);
  }

  for (const e of audit) {
    await prisma.auditLog.create({
      data: {
        caseId: created.id,
        actorId: e.actorId,
        actorName: e.actorName,
        actorRole: e.actorRole,
        action: e.action,
        entityType: e.entityType ?? 'Case',
        entityId: e.entityId ?? created.id,
        summary: e.summary,
        previousValue: e.previousValue ?? null,
        newValue: e.newValue ?? null,
        metadataJson: stringifyJson(e.metadata ?? {}),
        createdAt: e.at,
      },
    });
  }

  const lastAuditAt = audit.length ? audit[audit.length - 1].at : submittedAt;
  if (lastAuditAt.getTime() > lastEvent.getTime()) {
    await prisma.case.update({
      where: { id: created.id },
      data: { lastActivityAt: lastAuditAt, updatedAt: lastAuditAt },
    });
  }
}

// ---------------------------------------------------------------------------
// Notifications
// ---------------------------------------------------------------------------

interface NotificationSeed {
  userEmail: string;
  caseCode: string;
  title: string;
  message: string;
  type: 'INFO' | 'ACTION_REQUIRED' | 'URGENT' | 'ASSIGNMENT' | 'FOLLOWUP';
  severity: 'NORMAL' | 'HIGH' | 'CRITICAL';
  isRead: boolean;
  hoursAgo: number;
}

const NOTIFICATIONS: NotificationSeed[] = [
  {
    userEmail: 'nurse.rekha@demo.triage',
    caseCode: 'TRI-2026-0009',
    title: 'Urgent: TRI-2026-0009 in your review queue',
    message: 'Baby of Kabita Sahu — two warning signs matched by the safety layer. Nurse review in progress.',
    type: 'URGENT',
    severity: 'CRITICAL',
    isRead: false,
    hoursAgo: 6,
  },
  {
    userEmail: 'dr.menon@demo.triage',
    caseCode: 'TRI-2026-0009',
    title: 'Urgent case waiting: TRI-2026-0009',
    message: 'Infant under three months with reported fever. Flagged URGENT by the safety layer.',
    type: 'URGENT',
    severity: 'CRITICAL',
    isRead: false,
    hoursAgo: 5,
  },
  {
    userEmail: 'worker.ravi@demo.triage',
    caseCode: 'TRI-2026-0006',
    title: 'Urgent case in your queue: TRI-2026-0006',
    message: 'Dipak Nayak — chest pain reported at the company clinic. Nurse informed.',
    type: 'URGENT',
    severity: 'CRITICAL',
    isRead: false,
    hoursAgo: 26,
  },
  {
    userEmail: 'asha.patnaik@demo.triage',
    caseCode: 'TRI-2026-0004',
    title: 'Information requested: TRI-2026-0004',
    message: 'Anita Pradhan — a photograph of the affected area is needed before the case is reviewed again.',
    type: 'ACTION_REQUIRED',
    severity: 'HIGH',
    isRead: false,
    hoursAgo: 30,
  },
  {
    userEmail: 'asha.patnaik@demo.triage',
    caseCode: 'TRI-2026-0015',
    title: 'Follow-up overdue: TRI-2026-0015',
    message: 'Sunita Behera — repeat blood pressure reading at the PHC is past its due date.',
    type: 'FOLLOWUP',
    severity: 'NORMAL',
    isRead: false,
    hoursAgo: 72,
  },
  {
    userEmail: 'nurse.lata@dh.triage',
    caseCode: 'TRI-2026-0017',
    title: 'Follow-up scheduled: TRI-2026-0017',
    message: 'Lakshmi Sahu — review visit for knee pain added to the follow-up list.',
    type: 'FOLLOWUP',
    severity: 'NORMAL',
    isRead: false,
    hoursAgo: 48,
  },
  {
    userEmail: 'dr.iqbal@dh.triage',
    caseCode: 'TRI-2026-0011',
    title: 'Case assigned to you: TRI-2026-0011',
    message: 'Bibhuti Mohanty — forwarded by the nurse for doctor review.',
    type: 'ASSIGNMENT',
    severity: 'HIGH',
    isRead: true,
    hoursAgo: 100,
  },
  {
    userEmail: 'nurse.lata@dh.triage',
    caseCode: 'TRI-2026-0012',
    title: 'Case assigned to you: TRI-2026-0012',
    message: 'Sasmita Rout — forwarded to the doctor; you were assigned as the clinic contact.',
    type: 'ASSIGNMENT',
    severity: 'NORMAL',
    isRead: true,
    hoursAgo: 60,
  },
  {
    userEmail: 'mo.sahu@demo.triage',
    caseCode: 'TRI-2026-0013',
    title: 'Referral sent: REF-2026-0013',
    message: 'Harijan Das — referral to MKCG Medical College & Hospital sent and waiting for acknowledgement.',
    type: 'URGENT',
    severity: 'CRITICAL',
    isRead: true,
    hoursAgo: 170,
  },
  {
    userEmail: 'dr.menon@demo.triage',
    caseCode: 'TRI-2026-0014',
    title: 'Referral awaiting approval: REF-2026-0014',
    message: 'Rukmini Palei — referral draft to District Hospital Khordha is waiting for professional approval.',
    type: 'ACTION_REQUIRED',
    severity: 'HIGH',
    isRead: false,
    hoursAgo: 200,
  },
  {
    userEmail: 'nurse.rekha@demo.triage',
    caseCode: 'TRI-2026-0008',
    title: 'Case assigned to you: TRI-2026-0008',
    message: 'Sneha Rani Swain — screening complete, handed to the nurse for review.',
    type: 'ASSIGNMENT',
    severity: 'NORMAL',
    isRead: false,
    hoursAgo: 40,
  },
  {
    userEmail: 'nurse.lata@dh.triage',
    caseCode: 'TRI-2026-0016',
    title: 'Follow-up scheduled: TRI-2026-0016',
    message: 'Sujit Mondal — review before returning to full duty at the Balasore plant.',
    type: 'FOLLOWUP',
    severity: 'NORMAL',
    isRead: true,
    hoursAgo: 120,
  },
  {
    userEmail: 'admin@demo.triage',
    caseCode: 'TRI-2026-0018',
    title: 'Case continuing at facility: TRI-2026-0018',
    message: 'Sanjukta Das — the doctor decided the case continues at District Hospital Khordha.',
    type: 'INFO',
    severity: 'NORMAL',
    isRead: true,
    hoursAgo: 130,
  },
  {
    userEmail: 'dr.menon@demo.triage',
    caseCode: 'TRI-2026-0020',
    title: 'Urgent case closed: TRI-2026-0020',
    message: 'Anil Kumar Jena — reviewed at the campus health centre and closed; the flag was acknowledged.',
    type: 'INFO',
    severity: 'NORMAL',
    isRead: true,
    hoursAgo: 400,
  },
];

async function seedNotifications(ctx: SeedContext): Promise<void> {
  for (const n of NOTIFICATIONS) {
    const user = ctx.users.get(n.userEmail);
    const c = ctx.cases.get(n.caseCode);
    if (!user || !c) continue;
    const createdAt = new Date(NOW - n.hoursAgo * HOUR);
    await prisma.notification.create({
      data: {
        userId: user.id,
        caseId: c.id,
        facilityId: c.facilityId,
        title: n.title,
        message: n.message,
        type: n.type,
        severity: n.severity,
        link: `/cases/${c.id}`,
        isRead: n.isRead,
        readAt: n.isRead ? new Date(createdAt.getTime() + 30 * MINUTE) : null,
        createdAt,
      },
    });
  }
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------

async function main(): Promise<void> {
  const envPassword = process.env.DEMO_PASSWORD?.trim();
  const passwordGenerated = !envPassword;
  const password = envPassword || randomUUID();

  console.log('Seeding synthetic demo data (no network calls, no Mistral key required)...\n');

  // 1-4: identity, facilities, users, settings (all upserted by unique key).
  const roleCount = await seedRoles();
  const facilities = await seedFacilities();
  const users = await seedUsers(facilities, password);
  const settingCount = await seedSettings('admin@demo.triage', users);

  // 5-6: synthetic case data is deleted and recreated on every run so the
  // fixtures can be edited freely. User accounts are never deleted.
  const deletedCases = await prisma.case.deleteMany({ where: { caseCode: { startsWith: 'TRI-2026-' } } });
  const deletedPatients = await prisma.patient.deleteMany({
    where: { patientCode: { startsWith: 'PT-2026-' }, isSynthetic: true },
  });
  const deletedReferrals = await prisma.referral.deleteMany({ where: { referralCode: { startsWith: 'REF-2026-' } } });

  const patients = await seedPatients(facilities, users);

  const ctx: SeedContext = {
    facilities,
    users,
    patients,
    cases: new Map(),
    password,
    passwordGenerated,
  };

  for (const c of CASES) await seedCase(c, ctx);
  await seedNotifications(ctx);

  // ------------------------------------------------------------- summary --
  const [
    roleTotal,
    facilityTotal,
    userTotal,
    patientTotal,
    caseTotal,
    consentTotal,
    symptomTotal,
    timelineTotal,
    reportTotal,
    ocrTotal,
    summaryTotal,
    assessmentTotal,
    flagTotal,
    questionTotal,
    missingTotal,
    reviewTotal,
    referralTotal,
    followUpTotal,
    auditTotal,
    notificationTotal,
    settingTotal,
  ] = await Promise.all([
    prisma.role.count(),
    prisma.facility.count(),
    prisma.user.count(),
    prisma.patient.count(),
    prisma.case.count(),
    prisma.consent.count(),
    prisma.symptom.count(),
    prisma.timelineEvent.count(),
    prisma.uploadedReport.count(),
    prisma.oCRResult.count(),
    prisma.aISummary.count(),
    prisma.triageAssessment.count(),
    prisma.urgencyFlag.count(),
    prisma.followUpQuestion.count(),
    prisma.missingInfoItem.count(),
    prisma.review.count(),
    prisma.referral.count(),
    prisma.followUp.count(),
    prisma.auditLog.count(),
    prisma.notification.count(),
    prisma.setting.count(),
  ]);

  const statuses = await prisma.case.groupBy({ by: ['status'], _count: { _all: true } });
  const categories = await prisma.case.groupBy({ by: ['triageCategory'], _count: { _all: true } });
  const flagsBySeverity = await prisma.urgencyFlag.groupBy({ by: ['severity'], _count: { _all: true } });

  const line = '-'.repeat(66);
  console.log(line);
  console.log('SEED COMPLETE — synthetic demo data');
  console.log(line);
  console.log(`  (removed ${deletedCases.count} case(s), ${deletedPatients.count} synthetic patient(s) and ${deletedReferrals.count} referral(s) before reseeding)`);
  console.log('');
  console.log('  Rows per model');
  console.log(`    Role ...................... ${roleTotal}  (seeded ${roleCount})`);
  console.log(`    Facility .................. ${facilityTotal}`);
  console.log(`    User ...................... ${userTotal}`);
  console.log(`    Setting ................... ${settingTotal}  (seeded ${settingCount})`);
  console.log(`    Patient ................... ${patientTotal}`);
  console.log(`    Case ...................... ${caseTotal}  (seeded ${CASES.length})`);
  console.log(`    Consent ................... ${consentTotal}`);
  console.log(`    Symptom ................... ${symptomTotal}`);
  console.log(`    TimelineEvent ............. ${timelineTotal}`);
  console.log(`    UploadedReport ............ ${reportTotal}`);
  console.log(`    OCRResult ................. ${ocrTotal}`);
  console.log(`    AISummary ................. ${summaryTotal}`);
  console.log(`    TriageAssessment .......... ${assessmentTotal}`);
  console.log(`    UrgencyFlag ............... ${flagTotal}`);
  console.log(`    FollowUpQuestion .......... ${questionTotal}`);
  console.log(`    MissingInfoItem ........... ${missingTotal}`);
  console.log(`    Review .................... ${reviewTotal}`);
  console.log(`    Referral .................. ${referralTotal}`);
  console.log(`    FollowUp .................. ${followUpTotal}`);
  console.log(`    AuditLog .................. ${auditTotal}`);
  console.log(`    Notification .............. ${notificationTotal}`);
  console.log('');
  console.log('  Cases by status');
  for (const s of statuses.sort((a, b) => String(a.status).localeCompare(String(b.status)))) {
    console.log(`    ${String(s.status).padEnd(24)} ${s._count._all}`);
  }
  console.log('');
  console.log('  Cases by triage category');
  for (const c of categories.sort((a, b) => CATEGORY_TO_PRIORITY[a.triageCategory as TriageCategory] - CATEGORY_TO_PRIORITY[b.triageCategory as TriageCategory])) {
    console.log(`    ${String(c.triageCategory).padEnd(24)} ${c._count._all}`);
  }
  console.log('');
  console.log('  Urgency flags by severity (produced by the real rule engine)');
  for (const f of flagsBySeverity) {
    console.log(`    ${String(f.severity).padEnd(24)} ${f._count._all}`);
  }
  console.log('');
  console.log('  Demo sign-in accounts (work only while DEMO_MODE="true")');
  for (const u of USERS.filter((x) => x.isDemoUser).map((x) => x)) {
    const id = users.get(u.email);
    console.log(`    ${u.email.padEnd(32)} ${u.roleKey.padEnd(16)} ${u.fullName}${id ? '' : ' (missing)'}`);
  }
  console.log('');
  if (passwordGenerated) {
    console.log(`  PASSWORD (randomly generated for this seeding run)  ${password}`);
    console.log('    Set DEMO_PASSWORD in .env to pin a known password for the demo run.');
  } else {
    console.log('  PASSWORD  from DEMO_PASSWORD in the environment (not printed).');
  }
  console.log('');
  console.log('  REMINDERS');
  console.log('    - AI summaries and OCR rows are PRE-STORED demo fixtures');
  console.log('      (model "seed-fixture (pre-generated demo data)"). No live model');
  console.log('      call was made and no MISTRAL_API_KEY is required to seed.');
  console.log('    - UploadedReport rows have no files on disk: the download route');
  console.log('      will 404 for them. The OCR text is what the review screens show.');
  console.log('    - DEMO_MODE must be OFF in any real deployment, and the demo');
  console.log('      users (isDemoUser = true) must be deleted.');
  console.log('    - Triage categories are workflow/priority buckets only. This');
  console.log('      prototype does not diagnose, prescribe or replace a professional.');
  console.log(line);
}

main()
  .catch((error) => {
    console.error('\nSeed failed:', error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
