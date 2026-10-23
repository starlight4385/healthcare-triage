/**
 * SHARED TRIAGE COLOR DEFINITIONS & HELPERS
 * Client-safe, zero server-only dependencies.
 */

export type TriageColorCode = 'RED' | 'ORANGE' | 'YELLOW' | 'GREEN' | 'BLUE';

export interface TriageColorInfo {
  color: TriageColorCode;
  colorLabel: string;
  urgencyLevel: number;
  colorHex: string;
  badgeClass: string;
  dotClass: string;
  borderClass: string;
  defaultResponseTime: string;
  targetUnit?: string;
  assignedDoctor?: string;
  isEmergency?: boolean;
  routingTrack?: 'EMERGENCY_DEPARTMENT' | 'OPD_QUEUE_TRIAGE';
  rationale?: string;
  model?: string;
}

export const TRIAGE_COLOR_META: Record<
  TriageColorCode,
  {
    label: string;
    level: number;
    hex: string;
    badgeClass: string;
    dotClass: string;
    borderClass: string;
    defaultResponseTime: string;
    targetUnit: string;
    assignedDoctor: string;
    isEmergency: boolean;
    routingTrack: 'EMERGENCY_DEPARTMENT' | 'OPD_QUEUE_TRIAGE';
  }
> = {
  RED: {
    label: 'Immediate (Red)',
    level: 1,
    hex: '#ef4444',
    badgeClass:
      'bg-red-50 text-red-700 ring-red-600/25 dark:bg-red-950/40 dark:text-red-300 dark:ring-red-400/30',
    dotClass: 'bg-red-500 animate-pulse',
    borderClass: 'border-red-500/40 shadow-red-500/10',
    defaultResponseTime: '< 5 min',
    targetUnit: 'Emergency Department',
    assignedDoctor: 'Emergency Medical Team',
    isEmergency: true,
    routingTrack: 'EMERGENCY_DEPARTMENT',
  },
  ORANGE: {
    label: 'Very Urgent (Orange)',
    level: 2,
    hex: '#f97316',
    badgeClass:
      'bg-orange-50 text-orange-800 ring-orange-600/25 dark:bg-orange-950/40 dark:text-orange-300 dark:ring-orange-400/30',
    dotClass: 'bg-orange-500',
    borderClass: 'border-orange-500/40 shadow-orange-500/10',
    defaultResponseTime: '< 15 min',
    targetUnit: 'Emergency Department',
    assignedDoctor: 'Emergency Medical Team',
    isEmergency: true,
    routingTrack: 'EMERGENCY_DEPARTMENT',
  },
  YELLOW: {
    label: 'Urgent Review (Yellow)',
    level: 3,
    hex: '#eab308',
    badgeClass:
      'bg-amber-50 text-amber-800 ring-amber-600/25 dark:bg-amber-950/40 dark:text-amber-300 dark:ring-amber-400/30',
    dotClass: 'bg-amber-500',
    borderClass: 'border-amber-500/40 shadow-amber-500/10',
    defaultResponseTime: '30–60 min',
    targetUnit: 'OPD Queue Triage (Priority)',
    assignedDoctor: 'Dr. Anjali Menon (OPD Clinician)',
    isEmergency: false,
    routingTrack: 'OPD_QUEUE_TRIAGE',
  },
  GREEN: {
    label: 'Routine (Green)',
    level: 4,
    hex: '#10b981',
    badgeClass:
      'bg-emerald-50 text-emerald-800 ring-emerald-600/25 dark:bg-emerald-950/40 dark:text-emerald-300 dark:ring-emerald-400/30',
    dotClass: 'bg-emerald-500',
    borderClass: 'border-emerald-500/40 shadow-emerald-500/10',
    defaultResponseTime: 'Within 4 hrs',
    targetUnit: 'OPD Queue Triage (Standard)',
    assignedDoctor: 'Dr. Anjali Menon (OPD Clinician)',
    isEmergency: false,
    routingTrack: 'OPD_QUEUE_TRIAGE',
  },
  BLUE: {
    label: 'Referral (Blue)',
    level: 5,
    hex: '#3b82f6',
    badgeClass:
      'bg-blue-50 text-blue-800 ring-blue-600/25 dark:bg-blue-950/40 dark:text-blue-300 dark:ring-blue-400/30',
    dotClass: 'bg-blue-500',
    borderClass: 'border-blue-500/40 shadow-blue-500/10',
    defaultResponseTime: 'Elective',
    targetUnit: 'OPD Queue Triage (Elective / Fast-track)',
    assignedDoctor: 'Dr. Anjali Menon (OPD Clinician)',
    isEmergency: false,
    routingTrack: 'OPD_QUEUE_TRIAGE',
  },
};

/** Client-safe helper to resolve current color from case summaries or fallback */
export function resolveCaseTriageColor(caseRecord: {
  triageCategory: string;
  priority: number;
  summaries?: { kind: string; contentJson: string }[];
}): TriageColorInfo {
  const summary = caseRecord.summaries?.find((s) => s.kind === 'TRIAGE_COLOR');
  if (summary) {
    try {
      const parsed = JSON.parse(summary.contentJson) as Partial<TriageColorInfo>;
      const code = (parsed.color?.toUpperCase() as TriageColorCode) ?? 'YELLOW';
      if (TRIAGE_COLOR_META[code]) {
        const meta = TRIAGE_COLOR_META[code];
        return {
          color: code,
          colorLabel: parsed.colorLabel || meta.label,
          urgencyLevel: parsed.urgencyLevel || meta.level,
          colorHex: meta.hex,
          badgeClass: meta.badgeClass,
          dotClass: meta.dotClass,
          borderClass: meta.borderClass,
          defaultResponseTime: meta.defaultResponseTime,
          targetUnit: parsed.targetUnit || meta.targetUnit,
          assignedDoctor: parsed.assignedDoctor || meta.assignedDoctor,
          isEmergency: parsed.isEmergency ?? meta.isEmergency,
          rationale: parsed.rationale,
          model: parsed.model || 'gemini-3.8-flash',
        };
      }
    } catch {
      // fallback
    }
  }

  // Fallback heuristic based on workflow triageCategory and priority
  let color: TriageColorCode = 'YELLOW';
  if (caseRecord.triageCategory === 'URGENT' || caseRecord.priority === 1) color = 'RED';
  else if (caseRecord.triageCategory === 'ORANGE' || caseRecord.priority === 2) color = 'ORANGE';
  else if (caseRecord.triageCategory === 'REVIEW' || caseRecord.priority === 3) color = 'YELLOW';
  else if (caseRecord.triageCategory === 'ROUTINE' || caseRecord.priority === 4) color = 'GREEN';
  else if (caseRecord.triageCategory === 'REFERRAL' || caseRecord.priority >= 5) color = 'BLUE';

  const meta = TRIAGE_COLOR_META[color];
  return {
    color,
    colorLabel: meta.label,
    urgencyLevel: meta.level,
    colorHex: meta.hex,
    badgeClass: meta.badgeClass,
    dotClass: meta.dotClass,
    borderClass: meta.borderClass,
    defaultResponseTime: meta.defaultResponseTime,
    targetUnit: meta.targetUnit,
    assignedDoctor: meta.assignedDoctor,
    isEmergency: meta.isEmergency,
    rationale: `Acuity color assigned based on clinical category: ${caseRecord.triageCategory}.`,
  };
}
