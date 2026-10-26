import { z } from 'zod';
import {
  ALLOWED_UPLOAD_MIME,
  ALLOWED_AUDIO_MIME,
  CASE_STATUS,
  DECISIONS,
  FACILITY_LEVELS,
  FACILITY_TYPES,
  LANGUAGE_CODES,
  ROLES,
  TRIAGE_CATEGORY,
  URGENCY_SEVERITY,
} from './constants';

/**
 * SERVER-SIDE VALIDATION
 * ----------------------
 * Every write path validates with these schemas before touching the database.
 * They are the enforcement point for the string-backed enums in the Prisma
 * schema, so an invalid status or role cannot be persisted even by a crafted
 * API request.
 */

const trimmed = (min: number, max: number, label: string) =>
  z
    .string()
    .trim()
    .min(min, `${label} must be at least ${min} character${min === 1 ? '' : 's'}.`)
    .max(max, `${label} must be under ${max} characters.`);

export const roleKeySchema = z.enum(
  ALL_ROLES_ARRAY() as [string, ...string[]],
);

function ALL_ROLES_ARRAY(): string[] {
  return Object.values(ROLES);
}

export const languageSchema = z
  .string()
  .refine((v) => LANGUAGE_CODES.includes(v as never), {
    message: 'Unsupported language code.',
  });

// ------------------------------------------------------------------ auth --

export const loginSchema = z.object({
  email: z.string().trim().toLowerCase().email('Enter a valid email address.'),
  password: z.string().min(1, 'Enter your password.'),
});

export const registerSchema = z.object({
  email: z.string().trim().toLowerCase().email('Enter a valid email address.'),
  password: z
    .string()
    .min(10, 'Use at least 10 characters.')
    .max(200, 'Password is too long.'),
  fullName: trimmed(2, 120, 'Full name'),
  roleKey: roleKeySchema,
  facilityId: z.string().trim().min(1).nullable().optional(),
  phone: z.string().trim().max(20).nullable().optional(),
  designation: z.string().trim().max(120).nullable().optional(),
  registrationNo: z.string().trim().max(60).nullable().optional(),
  preferredLanguage: languageSchema.default('en'),
});

// ------------------------------------------------- self-service signup --

/** Roles that may be self-registered. Administrator-level roles never are. */
const SELF_SIGNUP_ROLES: string[] = [
  ROLES.HEALTH_WORKER,
  ROLES.NURSE,
  ROLES.DOCTOR,
];

/** Roles whose accounts only the system administrator creates. */
const ADMIN_CREATED_ROLES: string[] = [ROLES.SYSTEM_ADMIN, ROLES.MEDICAL_OFFICER];

const signupPassword = z
  .string()
  .min(8, 'Use at least 8 characters.')
  .max(72, 'Password must be under 72 characters.');

const signupPhone = z.string().trim().max(40, 'Phone must be under 40 characters.');

/**
 * Public self-signup. One schema, discriminated by roleKey:
 *  - PATIENT signs up with patient-profile fields and gets a session at once.
 *  - HEALTH_WORKER / NURSE / DOCTOR request a professional account that waits
 *    for administrator approval (isActive stays false, no session is issued).
 *  - SYSTEM_ADMIN / MEDICAL_OFFICER are refused with a clear message.
 */
export const signupSchema = z
  .object({
    roleKey: z.string().trim().superRefine((value, ctx) => {
      if (ADMIN_CREATED_ROLES.includes(value)) {
        ctx.addIssue({
          code: 'custom',
          message:
            'Professional accounts for this role are created by the system administrator.',
        });
        return;
      }
      if (!SELF_SIGNUP_ROLES.includes(value)) {
        ctx.addIssue({ code: 'custom', message: 'Select a valid role.' });
      }
    }),
    email: z.string().trim().toLowerCase().email('Enter a valid email address.'),
    password: signupPassword,
    fullName: trimmed(2, 80, 'Full name'),
    preferredLanguage: languageSchema.default('en'),
    // Professional-account fields.
    facilityId: z.string().trim().max(120).nullable().optional(),
    designation: z.string().trim().max(80, 'Designation must be under 80 characters.').nullable().optional(),
    registrationNo: z.string().trim().max(40, 'Registration number must be under 40 characters.').nullable().optional(),
    phone: signupPhone.nullable().optional(),
    // Patient-profile fields (PATIENT signup only).
    age: z.coerce
      .number()
      .int('Age must be a whole number.')
      .min(0, 'Age cannot be negative.')
      .max(120, 'Please check the age entered.')
      .nullable()
      .optional(),
    ageUnit: z.enum(['years', 'months']).nullable().optional(),
    gender: z.enum(['FEMALE', 'MALE', 'OTHER', 'UNDISCLOSED']).nullable().optional(),
    village: z.string().trim().max(80).nullable().optional(),
    district: z.string().trim().max(80).nullable().optional(),
    state: z.string().trim().max(80).nullable().optional(),
  })
  .superRefine((value, ctx) => {
    if (value.roleKey !== ROLES.PATIENT && !value.facilityId) {
      ctx.addIssue({
        code: 'custom',
        path: ['facilityId'],
        message: 'Select your facility.',
      });
    }
  });

/**
 * A user editing their OWN profile. Email and role are deliberately absent —
 * those only change through administration. Patient-only fields are rejected
 * for staff (and vice versa) by the route, not silently dropped.
 */
export const updateOwnProfileSchema = z.object({
  fullName: trimmed(2, 80, 'Full name').optional(),
  phone: signupPhone.nullable().optional(),
  preferredLanguage: languageSchema.optional(),
  designation: z.string().trim().max(80).nullable().optional(),
  registrationNo: z.string().trim().max(40).nullable().optional(),
  // Patient-only block.
  age: z.coerce
    .number()
    .int('Age must be a whole number.')
    .min(0)
    .max(120)
    .nullable()
    .optional(),
  ageUnit: z.enum(['years', 'months']).nullable().optional(),
  gender: z.enum(['FEMALE', 'MALE', 'OTHER', 'UNDISCLOSED']).nullable().optional(),
  village: z.string().trim().max(80).nullable().optional(),
  district: z.string().trim().max(80).nullable().optional(),
  state: z.string().trim().max(80).nullable().optional(),
});

export const changePasswordSchema = z
  .object({
    currentPassword: z.string().min(1, 'Enter your current password.'),
    newPassword: signupPassword,
    confirm: z.string().min(1, 'Confirm your new password.'),
  })
  .refine((value) => value.confirm === value.newPassword, {
    message: 'The new passwords do not match.',
    path: ['confirm'],
  });

// ------------------------------------------------------------- patients --

export const patientSchema = z.object({
  fullName: trimmed(2, 120, 'Patient name'),
  age: z.coerce
    .number()
    .int('Age must be a whole number.')
    .min(0, 'Age cannot be negative.')
    .max(130, 'Please check the age entered.')
    .nullable()
    .optional(),
  ageUnit: z.enum(['years', 'months']).default('years'),
  gender: z.enum(['FEMALE', 'MALE', 'OTHER', 'UNDISCLOSED']).nullable().optional(),
  phone: z.string().trim().min(5, 'Phone number is required.').max(20, 'Phone number must be under 20 characters.'),
  guardianName: z.string().trim().max(120).nullable().optional(),
  relationship: z.string().trim().max(60).nullable().optional(),
  addressLine: z.string().trim().max(240).nullable().optional(),
  village: z.string().trim().max(120).nullable().optional(),
  district: z.string().trim().max(120).nullable().optional(),
  state: z.string().trim().max(120).nullable().optional(),
});

// ---------------------------------------------------------------- cases --

export const consentSchema = z.object({
  given: z.literal(true, { message: 'Consent is required before a case can be submitted.' }),
  givenByName: trimmed(2, 120, 'Name'),
  relationship: z.enum(['SELF', 'GUARDIAN', 'HEALTH_WORKER_ON_BEHALF']).default('SELF'),
  language: languageSchema.default('en'),
  consentText: z.string().min(20, 'Consent text is required.'),
});

export const createCaseSchema = z.object({
  patient: patientSchema,
  patientId: z.string().trim().optional(),
  preferredLanguage: languageSchema.default('en'),
  chiefComplaint: z.string().trim().max(300).nullable().optional(),
  /**
   * Verbatim patient input. The intake wizard creates the case BEFORE the
   * narrative step (so reports can be attached and voice transcribed against
   * it), which means the narrative may still be empty at creation. The wizard
   * completes it with PATCH before AI processing runs; the PATCH route refuses
   * to change it once human review has begun.
   */
  patientNarrative: z.string().trim().max(8000, 'Description is too long.').default(''),
  createdVia: z
    .enum(['PATIENT_SELF', 'PATIENT_KIOSK', 'HEALTH_WORKER', 'HEALTH_WORKER_VOICE'])
    .default('PATIENT_SELF'),
  facilityId: z.string().trim().min(1).optional(),
  consent: consentSchema,
  /** Optional idempotency guard for flaky networks during the demo. */
  clientRequestId: z.string().trim().max(80).optional(),
});

export const updateCaseSchema = z.object({
  chiefComplaint: z.string().trim().max(300).nullable().optional(),
  /**
   * The patient's own words. The route only accepts this while the case is
   * still being prepared (before any human review), and every change is
   * audited with the previous value so the original statement is never lost.
   */
  patientNarrative: z.string().trim().max(8000).optional(),
  structuredNote: z.string().trim().max(8000).nullable().optional(),
  assignedToId: z.string().trim().nullable().optional(),
  /** Triage category changes require a justification (recorded in audit). */
  triageCategory: z.enum(Object.values(TRIAGE_CATEGORY) as [string, ...string[]]).optional(),
  categoryReason: z.string().trim().max(500).optional(),
  priority: z.coerce.number().int().min(1).max(4).optional(),
  priorityReason: z.string().trim().max(500).optional(),
});

export const addInformationSchema = z.object({
  /** Added to the case as new, attributed information — never overwrites. */
  information: trimmed(2, 4000, 'Information'),
  source: z
    .enum(['HEALTH_WORKER', 'NURSE', 'DOCTOR', 'MEDICAL_OFFICER'])
    .default('HEALTH_WORKER'),
  category: z.enum(['NOTE', 'SYMPTOM', 'OBSERVATION', 'REPORT_NOTE']).default('NOTE'),
});

export const correctSymptomSchema = z.object({
  symptomId: z.string().trim().min(1),
  name: z.string().trim().max(160).optional(),
  duration: z.string().trim().max(80).nullable().optional(),
  severity: z.enum(['MILD', 'MODERATE', 'SEVERE', 'UNKNOWN']).nullable().optional(),
  notes: z.string().trim().max(500).nullable().optional(),
  reason: trimmed(3, 300, 'Reason for the correction'),
});

export const reviewSchema = z.object({
  stage: z.enum(['HEALTH_WORKER', 'NURSE', 'DOCTOR', 'MEDICAL_OFFICER']),
  notes: z.string().trim().max(8000).optional(),
  findings: z.string().trim().max(4000).optional(),
  decision: z.enum(Object.values(DECISIONS) as [string, ...string[]]),
  decisionNote: z.string().trim().max(1000).optional(),
  timeSpentSeconds: z.coerce.number().int().min(0).max(86_400).optional(),
});

export const transitionSchema = z.object({
  transitionId: z.string().trim().min(1, 'A transition is required.'),
  reason: z.string().trim().max(1000).optional(),
  notes: z.string().trim().max(8000).optional(),
  findings: z.string().trim().max(4000).optional(),
  decisionNote: z.string().trim().max(1000).optional(),
  timeSpentSeconds: z.coerce.number().int().min(0).max(86_400).optional(),
  /** Optional follow-up payload when the transition creates one. */
  followUp: z
    .object({
      dueDate: z.string().trim().min(4, 'Select a follow-up date.'),
      reason: trimmed(3, 300, 'Follow-up reason'),
      // Nullable as well as optional: form state often sends an explicit null
      // for an untouched field, and rejecting that produces a confusing 422.
      instructions: z.string().trim().max(1000).nullable().optional(),
      assignedToId: z.string().trim().nullable().optional(),
    })
    .optional(),
});

// ------------------------------------------------------ follow-up / refs --

export const createFollowUpSchema = z.object({
  caseId: z.string().trim().min(1),
  dueDate: z.string().trim().min(4, 'Select a date.'),
  reason: trimmed(3, 300, 'Reason'),
  instructions: z.string().trim().max(1000).optional(),
  assignedToId: z.string().trim().optional(),
});

export const completeFollowUpSchema = z.object({
  completionNote: z.string().trim().max(1000).optional(),
  status: z.enum(['COMPLETED', 'MISSED', 'CANCELLED']).default('COMPLETED'),
});

export const createReferralSchema = z.object({
  caseId: z.string().trim().min(1),
  toFacilityId: z.string().trim().optional(),
  toFacilityName: z.string().trim().max(200).optional(),
  reason: trimmed(5, 600, 'Reason for referral'),
  urgency: z.enum(['ROUTINE', 'URGENT', 'EMERGENCY']).default('ROUTINE'),
  /** Generate an AI-assisted draft alongside creating the referral. */
  generateDraft: z.boolean().default(true),
});

export const updateReferralSchema = z.object({
  finalText: z.string().trim().max(20000).optional(),
  reason: z.string().trim().max(600).optional(),
  urgency: z.enum(['ROUTINE', 'URGENT', 'EMERGENCY']).optional(),
  status: z
    .enum(['DRAFT', 'AI_DRAFTED', 'PENDING_REVIEW', 'APPROVED', 'SENT', 'ACKNOWLEDGED', 'CANCELLED'])
    .optional(),
});

// ---------------------------------------------------------- AI endpoints --

export const aiActionSchema = z.object({
  /** Optional regeneration with reviewer guidance. */
  guidance: z.string().trim().max(600).optional(),
  language: languageSchema.optional(),
});

export const acceptSummarySchema = z.object({
  editedText: z.string().trim().max(20000).optional(),
  editReason: z.string().trim().max(400).optional(),
});

export const answerQuestionSchema = z.object({
  answer: trimmed(1, 2000, 'Answer'),
});

/**
 * Stateless intake preview (POST /api/ai/intake-analyze). Runs the AI
 * extraction on text the patient has typed while NO case exists yet — the
 * wizard builds the ticket only at the final step. The response is a
 * patient-safe projection only; triage category, urgency signals and the AI
 * summary never leave the server.
 */
export const intakeAnalyzeSchema = z.object({
  narrative: trimmed(3, 8000, 'Description'),
  preferredLanguage: languageSchema.default('en'),
  chiefComplaint: z.string().trim().max(300).optional(),
  ageYears: z.number().int().min(0).max(130).optional(),
  gender: z.enum(['FEMALE', 'MALE', 'OTHER', 'UNDISCLOSED']).optional(),
});

/**
 * Answers the patient gave to the AI's follow-up questions during intake.
 * Applied to a freshly created case BEFORE the processing pipeline runs, so
 * the pipeline's question dedupe keeps the answered rows intact.
 */
export const intakeAnswersSchema = z.object({
  answers: z
    .array(
      z.object({
        question: trimmed(2, 500, 'Question'),
        /** English translation carried from the AI preview, if any. */
        questionEn: z.string().trim().max(500).nullable().optional(),
        answer: trimmed(1, 2000, 'Answer'),
        targetRole: z.enum(['PATIENT', 'HEALTH_WORKER']).default('PATIENT'),
        language: languageSchema.optional(),
      }),
    )
    .min(1, 'No answers were provided.')
    .max(20, 'Too many answers in one request.'),
});

export const requestInfoSchema = z.object({
  items: z
    .array(
      z.object({
        label: trimmed(3, 200, 'Item'),
        detail: z.string().trim().max(500).optional(),
        importance: z.enum(['CRITICAL', 'IMPORTANT', 'OPTIONAL']).default('IMPORTANT'),
        id: z.string().trim().optional(),
      }),
    )
    .min(1, 'Select at least one item to request.'),
  targetRole: z.enum(['PATIENT', 'HEALTH_WORKER']).default('PATIENT'),
  note: z.string().trim().max(600).optional(),
});

export const triageOverrideSchema = z.object({
  category: z.enum(Object.values(TRIAGE_CATEGORY) as [string, ...string[]]),
  reason: trimmed(10, 600, 'Justification'),
  acknowledgedFlagIds: z.array(z.string().trim()).optional(),
});

// ----------------------------------------------------------------- admin --

export const createUserSchema = registerSchema;

export const updateUserSchema = z.object({
  fullName: z.string().trim().min(2).max(120).optional(),
  roleKey: roleKeySchema.optional(),
  facilityId: z.string().trim().nullable().optional(),
  phone: z.string().trim().max(20).nullable().optional(),
  designation: z.string().trim().max(120).nullable().optional(),
  isActive: z.boolean().optional(),
  preferredLanguage: languageSchema.optional(),
  password: z.string().min(10).max(200).optional(),
});

export const facilitySchema = z.object({
  name: trimmed(3, 160, 'Facility name'),
  code: trimmed(2, 40, 'Facility code').regex(
    /^[A-Z0-9-]+$/,
    'Use uppercase letters, digits and hyphens only.',
  ),
  type: z.enum(Object.values(FACILITY_TYPES) as [string, ...string[]]),
  level: z.enum(Object.values(FACILITY_LEVELS) as [string, ...string[]]).default('PRIMARY'),
  district: z.string().trim().max(120).nullable().optional(),
  state: z.string().trim().max(120).nullable().optional(),
  address: z.string().trim().max(240).nullable().optional(),
  contactPhone: z.string().trim().max(20).nullable().optional(),
  contactEmail: z.string().trim().max(160).nullable().optional(),
  isActive: z.boolean().optional(),
});

export const settingsSchema = z.object({
  settings: z
    .array(
      z.object({
        key: z.string().trim().min(1).max(80),
        value: z.unknown(),
        label: z.string().trim().max(160).optional(),
        description: z.string().trim().max(400).optional(),
        category: z
          .enum(['GENERAL', 'AI', 'SECURITY', 'LANGUAGE', 'RETENTION', 'TRIAGE'])
          .default('GENERAL'),
      }),
    )
    .min(1, 'No settings were provided.'),
});

export const rolePermissionsSchema = z.object({
  roleKey: roleKeySchema,
  permissions: z.array(z.string().trim().min(1)).max(200),
});

// ---------------------------------------------------------------- uploads --

export const uploadMetaSchema = z.object({
  caseId: z.string().trim().min(1, 'A case is required.'),
  kind: z.enum(['LAB_REPORT', 'IMAGE', 'PRESCRIPTION', 'DISCHARGE_SUMMARY', 'OTHER']).default('LAB_REPORT'),
  label: z.string().trim().max(160).optional(),
});

export const listCasesQuerySchema = z.object({
  status: z.string().trim().optional(),
  category: z.string().trim().optional(),
  assignedToId: z.string().trim().optional(),
  search: z.string().trim().max(120).optional(),
  mine: z.enum(['true', 'false']).optional(),
  urgentOnly: z.enum(['true', 'false']).optional(),
  opdOnly: z.enum(['true', 'false']).optional(),
  excludeEmergency: z.enum(['true', 'false']).optional(),
  facilityId: z.string().trim().optional(),
  take: z.coerce.number().int().min(1).max(200).optional(),
  skip: z.coerce.number().int().min(0).optional(),
  sort: z.enum(['recent', 'priority', 'oldest']).optional(),
});

export const auditQuerySchema = z.object({
  caseId: z.string().trim().optional(),
  actorId: z.string().trim().optional(),
  action: z.string().trim().optional(),
  take: z.coerce.number().int().min(1).max(500).optional(),
});

// -------------------------------------------------------------- audio/OCR --

export const transcribeSchema = z.object({
  caseId: z.string().trim().min(1),
  language: languageSchema.optional(),
});

export const MIME_WHITELIST = ALLOWED_UPLOAD_MIME;
export const AUDIO_MIME_WHITELIST = ALLOWED_AUDIO_MIME;
export const SEVERITY_VALUES = Object.values(URGENCY_SEVERITY);
export const STATUS_VALUES = Object.values(CASE_STATUS);
export type StatusValue = (typeof STATUS_VALUES)[number];
