import 'server-only';

import { prisma } from '@/lib/prisma';
import { canAccessCase, requireUser, type AuthUser } from '@/lib/auth';
import { forbidden, notFound, ok, withApi } from '@/lib/api';
import {
  suggestTriageColor,
  isGeminiConfigured,
  TRIAGE_COLOR_META,
  type GeminiTriageColorResult,
  type TriageColorCode,
} from '@/services/geminiService';
import type { CaseInput } from '@/services/mistralService';

/**
 * GET & POST /api/cases/[id]/triage-color
 *
 * Provides the Google Gemini-suggested Triage Color Code (🔴 RED, 🟠 ORANGE, 🟡 YELLOW, 🟢 GREEN, 🔵 BLUE)
 * and clinical rationale for a patient case.
 */

async function loadCaseData(user: AuthUser, caseId: string) {
  const caseRecord = await prisma.case.findUnique({
    where: { id: caseId },
    include: {
      patient: true,
      symptoms: { where: { isActive: true }, orderBy: { createdAt: 'asc' } },
      reports: { include: { ocrResult: true } },
      urgencyFlags: true,
      reviews: true,
      summaries: {
        where: { kind: 'TRIAGE_COLOR', isCurrent: true },
        orderBy: { createdAt: 'desc' },
        take: 1,
      },
    },
  });

  if (!caseRecord) throw notFound('Case not found');

  if (
    !canAccessCase(user, {
      facilityId: caseRecord.facilityId,
      patientUserId: caseRecord.patient.userId,
    })
  ) {
    throw forbidden('Not allowed to access this case');
  }

  return caseRecord;
}

function buildCaseInput(caseRecord: Awaited<ReturnType<typeof loadCaseData>>): CaseInput {
  const rawAge = caseRecord.patient.age;
  const monthsBased = caseRecord.patient.ageUnit === 'months';

  return {
    caseCode: caseRecord.caseCode,
    narrative: caseRecord.patientNarrative,
    structuredNote: caseRecord.structuredNote,
    ageYears: rawAge === null ? null : monthsBased ? Math.floor(rawAge / 12) : rawAge,
    ageMonths: rawAge === null ? null : monthsBased ? rawAge : rawAge * 12,
    gender: caseRecord.patient.gender,
    preferredLanguage: caseRecord.preferredLanguage,
    chiefComplaint: caseRecord.chiefComplaint,
    symptoms: caseRecord.symptoms.map((s) => ({
      name: s.name,
      duration: s.duration,
      severity: s.severity,
    })),
    reports: caseRecord.reports
      .filter((r) => r.ocrResult?.status === 'SUCCESS' && r.ocrResult.rawText.trim().length > 0)
      .map((r) => ({
        label: r.label ?? r.originalName,
        extractedText: r.ocrResult?.rawText ?? '',
      })),
    urgencySignals: caseRecord.urgencyFlags.map((f) => ({
      label: f.label,
      detail: f.detail,
      severity: f.severity,
    })),
  };
}

/** Fallback heuristic color mapping based on rule engine category when Gemini key is not configured */
function fallbackRuleColor(category: string, priority: number): GeminiTriageColorResult {
  let color: TriageColorCode = 'YELLOW';
  if (category === 'URGENT' || priority === 1) color = 'RED';
  else if (category === 'REVIEW' && priority <= 2) color = 'ORANGE';
  else if (category === 'REVIEW') color = 'YELLOW';
  else if (category === 'ROUTINE') color = 'GREEN';
  else if (category === 'REFERRAL') color = 'BLUE';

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
    rationale: `Color mapped according to active workflow category (${category}).`,
    recommendedResponseTime: meta.defaultResponseTime,
    generatedAt: new Date().toISOString(),
    model: 'rule-engine-fallback',
  };
}

export const GET = withApi(
  async (request: Request, { params }: { params: Promise<{ id: string }> }) => {
    const { id } = await params;
    const user = await requireUser();
    const caseRecord = await loadCaseData(user, id);

    // If an existing current TRIAGE_COLOR summary exists, parse and return it
    const existing = caseRecord.summaries[0];
    if (existing) {
      try {
        const parsed = JSON.parse(existing.contentJson) as GeminiTriageColorResult;
        return ok(parsed);
      } catch {
        // regenerate if malformed
      }
    }

    // If Gemini is configured, generate and save it
    if (isGeminiConfigured()) {
      const input = buildCaseInput(caseRecord);
      const result = await suggestTriageColor(input);
      if (result) {
        await prisma.aISummary.create({
          data: {
            caseId: id,
            kind: 'TRIAGE_COLOR',
            model: result.model,
            summaryText: result.rationale,
            contentJson: JSON.stringify(result),
            status: 'GENERATED',
            isCurrent: true,
            aiAssisted: true,
          },
        });
        return ok(result);
      }
    }

    // Otherwise return fallback mapped color
    return ok(fallbackRuleColor(caseRecord.triageCategory, caseRecord.priority));
  },
);

export const POST = withApi(
  async (request: Request, { params }: { params: Promise<{ id: string }> }) => {
    const { id } = await params;
    const user = await requireUser();
    const caseRecord = await loadCaseData(user, id);

    if (!isGeminiConfigured()) {
      return ok(fallbackRuleColor(caseRecord.triageCategory, caseRecord.priority));
    }

    const input = buildCaseInput(caseRecord);
    const result = await suggestTriageColor(input);

    if (!result) {
      return ok(fallbackRuleColor(caseRecord.triageCategory, caseRecord.priority));
    }

    // Supersede previous color summaries
    await prisma.$transaction([
      prisma.aISummary.updateMany({
        where: { caseId: id, kind: 'TRIAGE_COLOR', isCurrent: true },
        data: { isCurrent: false },
      }),
      prisma.aISummary.create({
        data: {
          caseId: id,
          kind: 'TRIAGE_COLOR',
          model: result.model,
          summaryText: result.rationale,
          contentJson: JSON.stringify(result),
          status: 'GENERATED',
          isCurrent: true,
          aiAssisted: true,
        },
      }),
    ]);

    return ok(result);
  },
);
