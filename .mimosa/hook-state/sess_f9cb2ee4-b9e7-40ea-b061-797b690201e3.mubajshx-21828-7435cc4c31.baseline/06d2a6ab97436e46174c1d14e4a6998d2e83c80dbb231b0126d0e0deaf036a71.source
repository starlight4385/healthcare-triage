import type { ToneKey } from '@/lib/constants';

/**
 * PATIENT-FACING WORDING
 * ----------------------
 * Hard product rule: a patient must never see a clinical status enum, a triage
 * category or an urgency flag. Everything the portal shows is translated into
 * plain language here, in one place, so no page can accidentally render a raw
 * status by passing it straight through to a badge.
 */

export interface PatientStatusView {
  /** Plain-language status. This exact wording is the product requirement. */
  label: string;
  /** One reassuring sentence of context. Never clinical, never a category. */
  detail: string;
  tone: ToneKey;
}

export const PATIENT_STATUS: Record<string, PatientStatusView> = {
  NEW: {
    label: 'Received — being prepared for review',
    detail: 'Your information has reached the health centre and is being prepared for the care team.',
    tone: 'new',
  },
  PROCESSING: {
    label: 'Received — being prepared for review',
    detail: 'The care team is organising the information you sent so it can be reviewed quickly.',
    tone: 'processing',
  },
  READY_FOR_REVIEW: {
    label: 'Waiting for review by a health professional',
    detail: 'A health professional will look at your case. No decision has been made yet.',
    tone: 'review',
  },
  UNDER_NURSE_REVIEW: {
    label: 'Waiting for review by a health professional',
    detail: 'A nurse is looking at your case. No decision has been made yet.',
    tone: 'indigo',
  },
  UNDER_DOCTOR_REVIEW: {
    label: 'Waiting for review by a health professional',
    detail: 'A doctor is looking at your case. No decision has been made yet.',
    tone: 'indigo',
  },
  AWAITING_INFORMATION: {
    label: 'More information needed — someone will contact you',
    detail: 'The care team needs a little more detail. Someone will contact you on the number you gave.',
    tone: 'warning',
  },
  REFERRED: {
    label: 'Referred to another facility',
    detail: 'Your case has been sent to another health facility for the care you need.',
    tone: 'referral',
  },
  FOLLOW_UP: {
    label: 'Follow-up scheduled',
    detail: 'A follow-up visit has been planned for you. The date is shown below.',
    tone: 'followup',
  },
  CONTINUE_AT_FACILITY: {
    label: 'Continue care at your health centre',
    detail: 'Please continue your care at your health centre as advised by the care team.',
    tone: 'routine',
  },
  CLOSED: {
    label: 'This case is closed',
    detail: 'This case has been completed. If the problem returns, you can start a new case.',
    tone: 'closed',
  },
};

export function patientStatus(status: string): PatientStatusView {
  return (
    PATIENT_STATUS[status] ?? {
      label: 'In progress',
      detail: 'Your case is with the care team. You can check again later.',
      tone: 'neutral',
    }
  );
}

export interface PatientMilestone {
  label: string;
  detail: string;
}

/**
 * Audit actions that are safe and useful for a patient to see. Anything not in
 * this map is deliberately hidden: reviewer notes, AI extraction details,
 * triage category changes, priority changes and urgency flag acknowledgements
 * are clinical material a patient must not be shown.
 */
export const PATIENT_MILESTONES: Record<string, PatientMilestone> = {
  CASE_CREATED: {
    label: 'Your case was opened',
    detail: 'The health centre created a record for the problem you described.',
  },
  PATIENT_SUBMITTED: {
    label: 'Your information was sent',
    detail: 'The information you gave was submitted to the health centre.',
  },
  CONSENT_RECORDED: {
    label: 'Your permission was recorded',
    detail: 'You gave permission for your information to be saved and shared with the care team.',
  },
  REPORT_UPLOADED: {
    label: 'A document was added to your case',
    detail: 'A report or photo was added so the care team can look at it.',
  },
  OCR_COMPLETED: {
    label: 'A document was read',
    detail: 'A document you shared was read by the system so the care team can review it.',
  },
  INFORMATION_ADDED: {
    label: 'New information was added',
    detail: 'More information was added to your case by the care team.',
  },
  MISSING_INFO_REQUESTED: {
    label: 'More information was requested',
    detail: 'The care team asked for a little more detail. Someone may contact you.',
  },
  REVIEW_COMPLETED: {
    label: 'A health professional reviewed your case',
    detail: 'A qualified professional has looked at your case and recorded their review.',
  },
  REFERRAL_CREATED: {
    label: 'A referral was prepared',
    detail: 'The care team prepared a referral for you to another health facility.',
  },
  REFERRAL_APPROVED: {
    label: 'Your referral was approved',
    detail: 'A health professional approved sending your referral.',
  },
  REFERRAL_SENT: {
    label: 'You were referred to another facility',
    detail: 'Your case was sent to another health facility for the care you need.',
  },
  REFERRAL_ACKNOWLEDGED: {
    label: 'The other facility received your referral',
    detail: 'The facility your case was sent to has confirmed receiving it.',
  },
  FOLLOWUP_CREATED: {
    label: 'A follow-up visit was planned',
    detail: 'A follow-up visit has been scheduled for you.',
  },
  FOLLOWUP_COMPLETED: {
    label: 'A follow-up visit was completed',
    detail: 'Your follow-up visit has been recorded as completed.',
  },
  CASE_CLOSED: {
    label: 'Your case was closed',
    detail: 'This case is complete. You can open a new case at any time if you need to.',
  },
};

/** Timeline entry ready to render, oldest first. */
export interface PatientTimelineEntry extends PatientMilestone {
  at: Date;
  key: string;
}

/**
 * Filter an audit trail down to patient-visible milestones.
 * Anything without an explicit patient-facing label is dropped, so this
 * function can never leak reviewer notes, categories or urgency detail.
 */
export function patientTimeline(
  logs: { id: string; action: string; createdAt: Date }[],
): PatientTimelineEntry[] {
  return logs
    .filter((log) => Boolean(PATIENT_MILESTONES[log.action]))
    .map((log) => ({
      key: log.id,
      at: log.createdAt,
      ...PATIENT_MILESTONES[log.action],
    }))
    .sort((a, b) => a.at.getTime() - b.at.getTime());
}
