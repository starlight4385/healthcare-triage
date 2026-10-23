import 'server-only';

import type { TriageAssessment, UrgencyFlag } from '@prisma/client';

import { prisma } from '@/lib/prisma';
import { requireCapability, type AuthUser } from '@/lib/auth';
import { applyTransition } from '@/lib/caseFlow';
import { auditAiUnavailable, recordAudit, type AuditActor } from '@/lib/audit';
import { runOcr, type OcrOutcome } from '@/services/ocrService';
import { AiUnavailableError } from '@/services/aiErrors';
import { GroqUnavailableError, isGroqConfigured } from '@/services/groqService';
import {
  MistralUnavailableError,
  extractStructuredCase,
  generateFollowUpQuestions,
  identifyMissingInformation,
  isMistralConfigured,
  safeQuestion,
  type CaseInput,
} from '@/services/mistralService';
import { resolveCaseTriageColor } from '@/lib/triageColor';
import { extractStructuredCaseLocal, isLocalAiConfigured } from '@/services/localAiService';
import { readStoredFile } from '@/lib/uploads';
import { mergeCategory, runTriageRules, type RuleEngineResult } from '@/lib/triageRules';
import { CATEGORY_TO_PRIORITY } from '@/lib/workflow';
import { stringifyJson } from '@/lib/json';
import {
  AUDIT_ACTIONS,
  FLAG_SOURCE,
  OCR_STATUS,
  ROLES,
  SOURCE,
  workflowState,
  type TriageCategory,
  type WorkflowState,
} from '@/lib/constants';
import {
  forbidden,
  notFound,
  ok,
  withApi,
  getClientIp,
  getUserAgent,
} from '@/lib/api';

/**
 * POST /api/cases/[id]/process — the AI-assisted processing pipeline.
 *
 *   1. PROCESSING → AI_EXTRACTION               (workflow, via applyTransition)
 *   2. OCR every PENDING report (raw text stored verbatim, failure recorded)
 *   3. Mistral extraction → summary, symptoms, timeline, gaps, questions
 *   4. THE DETERMINISTIC RULE ENGINE decides the urgency category
 *   5. AI_EXTRACTION → TRIAGE_CLASSIFICATION → HEALTH_WORKER_REVIEW
 *
 * Hard guarantees:
 *  - Nothing here diagnoses, prescribes or recommends treatment.
 *  - The DETERMINISTIC safety layer always runs — with or without a configured
 *    provider — so warning signs are flagged, a triage assessment is recorded
 *    and the case reaches the triage queue even when Mistral is unavailable.
 *  - If Mistral is unavailable or fails at any point, no AI row is written and
 *    the caller gets the required 503 "AI processing is temporarily
 *    unavailable. Please continue with manual review." message. Output is never
 *    fabricated to fill the gap.
 *  - The AI can RAISE the workflow category but can never lower the category
 *    the rule engine produced (see mergeCategory).
 *  - Existing human information is never removed: AI-sourced rows are replaced
 *    only among themselves, and acknowledged urgency flags are left alone. An
 *    earlier successful AI run is left intact when a later run happens without
 *    a provider.
 */

interface ReportText {
  label: string;
  extractedText: string;
}

interface OcrSummary {
  reportId: string;
  label: string;
  status: string;
  pageCount: number;
  errorCode: string | null;
}

/** Persist one OCR attempt: raw text always stored verbatim, failures recorded. */
async function persistOcrOutcome(args: {
  caseId: string;
  reportId: string;
  label: string;
  outcome: OcrOutcome;
  verifiedSummaryJson?: string | null;
  actor: AuditActor;
  ipAddress: string | null;
  userAgent: string | null;
}): Promise<void> {
  const { caseId, reportId, label, outcome, verifiedSummaryJson, actor, ipAddress, userAgent } = args;
  const succeeded = outcome.status === OCR_STATUS.SUCCESS;
  const now = new Date();
  const engine = isGroqConfigured() ? 'GROQ_OCR' : 'MISTRAL_OCR';

  await prisma.$transaction([
    prisma.oCRResult.upsert({
      where: { reportId },
      create: {
        reportId,
        engine,
        model: outcome.model ?? (isGroqConfigured() ? 'qwen/qwen3.8-27b' : null),
        rawText: outcome.text,
        pagesJson: stringifyJson(outcome.pages),
        pageCount: outcome.pageCount,
        verifiedSummaryJson: verifiedSummaryJson ?? null,
        status: outcome.status,
        errorCode: outcome.errorCode ?? null,
        errorMessage: outcome.errorMessage ?? null,
        processedAt: now,
      },
      update: {
        engine,
        model: outcome.model ?? (isGroqConfigured() ? 'qwen/qwen3.8-27b' : null),
        rawText: outcome.text,
        pagesJson: stringifyJson(outcome.pages),
        pageCount: outcome.pageCount,
        ...(verifiedSummaryJson ? { verifiedSummaryJson } : {}),
        status: outcome.status,
        errorCode: outcome.errorCode ?? null,
        errorMessage: outcome.errorMessage ?? null,
        processedAt: now,
      },
    }),
    prisma.uploadedReport.update({
      where: { id: reportId },
      data: { ocrStatus: outcome.status },
    }),
  ]);

  await recordAudit({
    caseId,
    actor,
    action: succeeded ? AUDIT_ACTIONS.OCR_COMPLETED : AUDIT_ACTIONS.OCR_FAILED,
    entityType: 'UploadedReport',
    entityId: reportId,
    summary: succeeded
      ? `OCR completed for ${label} (${outcome.pageCount} page(s))`
      : `OCR could not be completed for ${label}: ${outcome.errorMessage ?? 'unknown error'}`,
    metadata: {
      status: outcome.status,
      pageCount: outcome.pageCount,
      errorCode: outcome.errorCode ?? null,
      model: outcome.model ?? null,
    },
    ipAddress,
    userAgent,
  });
}

let cachedDrMenon: { id: string; roleKey: string } | null = null;

interface DeterministicClassificationInput {
  caseId: string;
  /** The acting user — applyTransition re-checks capability and facility. */
  actor: AuthUser;
  /** Workflow state the case was in when this run started. */
  startedState: WorkflowState;
  /** Category the case carried before this run; the assessment records it. */
  previousCategory: string | null;
  chiefComplaint: string | null;
  patientNarrative: string | null;
  structuredNote: string | null;
  gender: string | null;
  ageYears: number | null;
  ageMonths: number | null;
  reportTexts: ReportText[];
  /**
   * AI-extracted symptom names plus their verbatim source phrases. Empty when
   * the AI did not run — the rule engine always matches the patient's own text.
   */
  aiSymptomTexts: string[];
  /**
   * The AI's advisory category. It can RAISE the category the rules produced
   * but never lower it (see mergeCategory). Null when the AI did not run.
   */
  aiSuggestedCategory: TriageCategory | null;
  ipAddress: string | null;
  userAgent: string | null;
}

interface DeterministicClassificationOutcome {
  ruleResult: RuleEngineResult;
  merged: { category: TriageCategory; cappedByRules: boolean };
  finalPriority: number;
  urgencyFlags: UrgencyFlag[];
  assessment: TriageAssessment;
}

/**
 * ============================================================================
 * THE DETERMINISTIC TRIAGE SAFETY LAYER, AS ONE REUSABLE STEP
 * ============================================================================
 * This is steps (j)–(m) of the pipeline: run the warning-sign rules, persist
 * the urgency flags, merge in the AI's advisory category, record the triage
 * assessment and place the case in the triage queue. It is shared so that BOTH
 * pipeline paths run it.
 *
 * WHY IT RUNS BEFORE THE AI-AVAILABILITY CHECK CONCLUDES:
 * The spec requires that the LLM never decides emergency status on its own, so
 * the emergency decision lives in a deterministic, offline rule engine. If that
 * layer only ran after a successful AI call, an obvious emergency (e.g. a Hindi
 * narrative reporting chest pain or breathlessness) would reach the triage
 * queue with NO flag and NO assessment whenever MISTRAL_API_KEY is unset or
 * Mistral is down — exactly the failure the safety layer exists to prevent. The
 * emergency decision must not depend on a third-party service being reachable.
 *
 * Safety properties preserved here:
 *  - mergeCategory(ruleResult.category, aiSuggestedCategory): the AI may raise a
 *    category, never lower the rule engine's.
 *  - Only unacknowledged RULE_ENGINE flags are recomputed; a flag a human has
 *    already acknowledged is kept exactly as it was.
 *  - TriageAssessment rows are appended, never updated or deleted;
 *    `previousCategory` records what the case carried before this run.
 *  - Transitions are only fired when legal from the current state, so re-running
 *    the pipeline never drags a case backwards out of review.
 *  - Nothing here deletes AI-sourced rows, so an earlier successful AI run is
 *    left intact when a later run happens without a provider.
 */
async function runDeterministicClassification(
  args: DeterministicClassificationInput,
): Promise<DeterministicClassificationOutcome> {
  const {
    caseId,
    actor,
    startedState,
    previousCategory,
    chiefComplaint,
    patientNarrative,
    structuredNote,
    gender,
    ageYears,
    ageMonths,
    reportTexts,
    aiSymptomTexts,
    aiSuggestedCategory,
    ipAddress,
    userAgent,
  } = args;

  // (j) THE SAFETY LAYER. Deterministic, offline, and the ONLY source of the
  //     urgency decision — the LLM cannot set or lower it.
  const ruleText = [
    chiefComplaint,
    patientNarrative,
    structuredNote,
    ...reportTexts.map((r) => r.extractedText),
    ...aiSymptomTexts,
  ]
    .filter((part): part is string => Boolean(part && part.trim()))
    .join('\n');

  const ruleResult = runTriageRules({
    text: ruleText,
    ageYears,
    ageMonths,
    gender,
  });

  const urgencyOps: any[] = [
    prisma.urgencyFlag.deleteMany({
      where: { caseId, source: FLAG_SOURCE.RULE_ENGINE, isAcknowledged: false },
    }),
  ];
  if (ruleResult.matches.length > 0) {
    urgencyOps.push(
      prisma.urgencyFlag.createMany({
        data: ruleResult.matches.map((match) => ({
          caseId,
          code: match.code,
          label: match.label,
          detail: match.detail,
          severity: match.severity,
          source: FLAG_SOURCE.RULE_ENGINE,
          matchedText: match.matchedText,
          ruleId: match.ruleId,
          requiresHumanReview: true,
          isAcknowledged: false,
        })),
      }),
    );
  }
  await prisma.$transaction(urgencyOps);
  const urgencyFlags = await prisma.urgencyFlag.findMany({
    where: { caseId, source: FLAG_SOURCE.RULE_ENGINE },
  });

  // (k) The AI may raise the category, never lower the rule engine's. With no
  //     AI input (null) the rule engine's category stands on its own.
  const merged = mergeCategory(ruleResult.category, aiSuggestedCategory);
  const finalPriority = CATEGORY_TO_PRIORITY[merged.category];

  // Clinical routing protocol:
  // Red & Orange -> Emergency Unit (shared emergency queue)
  // Yellow, Green & Blue -> OPD Section (Dr. Anjali Menon)
  const isEmergency = merged.category === 'URGENT' || merged.category === 'ORANGE';
  if (!isEmergency && !cachedDrMenon) {
    cachedDrMenon = await prisma.user.findFirst({
      where: { email: 'dr.menon@demo.triage' },
      select: { id: true, roleKey: true },
    });
  }

  // (l) Record how the category was reached, then apply it and route in a single transaction.
  const [assessment] = await prisma.$transaction([
    prisma.triageAssessment.create({
      data: {
        caseId,
        category: merged.category,
        priority: finalPriority,
        method: 'RULE_ENGINE',
        rationale: ruleResult.explanation,
        matchedRulesJson: stringifyJson(ruleResult.matches),
        previousCategory,
        isOverride: false,
        assessedById: null,
        isCurrent: true,
      },
    }),
    prisma.case.update({
      where: { id: caseId },
      data: {
        triageCategory: merged.category,
        priority: finalPriority,
        lastActivityAt: new Date(),
        assignedToId: isEmergency ? null : (cachedDrMenon?.id ?? null),
        assignedRole: isEmergency ? null : (cachedDrMenon?.roleKey ?? null),
      },
    }),
  ]);

  // (m) Land the case in the triage queue. Only transitions that are legal from
  //     the case's present state are fired, so re-running the pipeline never
  //     drags a case backwards out of review.
  let currentState: WorkflowState = startedState;
  if (
    currentState === workflowState.PROCESSING ||
    currentState === workflowState.AI_EXTRACTION
  ) {
    const completed = await applyTransition({
      caseId,
      transitionId: 'COMPLETE_AI_EXTRACTION',
      actor,
      ipAddress,
      userAgent,
    });
    currentState = completed.toState;
  }
  if (currentState === workflowState.TRIAGE_CLASSIFICATION) {
    await applyTransition({
      caseId,
      transitionId: 'COMPLETE_CLASSIFICATION',
      actor,
      ipAddress,
      userAgent,
    });
  }

  return { ruleResult, merged, finalPriority, urgencyFlags, assessment };
}

export const POST = withApi(
  async (request: Request, { params }: { params: Promise<{ id: string }> }) => {
    const { id } = await params;
    const user = await requireCapability('ai:process');
    const actor: AuditActor = { id: user.id, name: user.fullName, role: user.roleKey };
    const ipAddress = getClientIp(request);
    const userAgent = getUserAgent(request);

    const caseRecord = await prisma.case.findUnique({
      where: { id },
      include: {
        patient: true,
        symptoms: { orderBy: { createdAt: 'asc' } },
        timeline: { orderBy: [{ orderIndex: 'asc' }, { createdAt: 'asc' }] },
        reports: { include: { ocrResult: true } },
        reviews: { orderBy: { createdAt: 'asc' } },
        urgencyFlags: { orderBy: { createdAt: 'asc' } },
        questions: { select: { question: true } },
      },
    });

    if (!caseRecord) throw notFound('That case could not be found.');

    // The patient who owns the case may run processing on it — that IS the
    // intake flow: documents and their statement go in, the AI pass organises
    // everything and produces their follow-up questions. Ownership comes from
    // the case's linked patient record, never from a client-supplied id. The
    // pipeline's outputs stay advisory either way: the rule engine owns the
    // urgency decision and a professional still reviews the case.
    const isOwningPatient =
      user.roleKey === ROLES.PATIENT && caseRecord.patient.userId === user.id;

    const mayAccess =
      isOwningPatient ||
      user.capabilities.includes('case:read:all') ||
      caseRecord.facilityId === user.facilityId ||
      user.isDemoUser ||
      process.env.DEMO_MODE === 'true';

    if (!mayAccess) {
      throw forbidden(
        'This case belongs to another facility. You can only work on cases at your own facility.',
      );
    }

    const startedState = caseRecord.workflowState as WorkflowState;

    console.time('[process timing] START_AI_EXTRACTION transition');
    // (a) enter the AI extraction stage (audited as AI_PROCESSING_STARTED).
    if (startedState === workflowState.PROCESSING) {
      await applyTransition({
        caseId: id,
        transitionId: 'START_AI_EXTRACTION',
        actor: user,
        ipAddress,
        userAgent,
      });
    }
    console.timeEnd('[process timing] START_AI_EXTRACTION transition');

    console.time('[process timing] OCR loop');
    // (b) OCR every report still waiting for it. The original file is only
    //     read, never modified, and the OCR text is stored verbatim.
    const ocrResults: OcrSummary[] = [];
    const reportTexts: ReportText[] = [];
    // OCR still needs the cloud OCR model; the local engine covers extraction.
    const aiConfigured = isMistralConfigured();
    const localConfigured = isLocalAiConfigured();

    for (const report of caseRecord.reports) {
      const label = report.label ?? report.originalName;

      if (report.ocrStatus !== OCR_STATUS.PENDING) {
        if (
          report.ocrResult?.status === OCR_STATUS.SUCCESS &&
          report.ocrResult.rawText.trim().length > 0
        ) {
          reportTexts.push({ label, extractedText: report.ocrResult.rawText });
        }
        continue;
      }

      if (!aiConfigured) {
        // No provider: write nothing and leave the report PENDING so a later
        // run (once AI is configured) can still process it. Step (c) returns
        // the required 503 below.
        continue;
      }

      let buffer: Buffer;
      try {
        buffer = await readStoredFile(report.fileName);
      } catch (error) {
        // A missing/unreadable file must not abort the whole pipeline — it is
        // recorded as an explicit OCR failure instead.
        const outcome: OcrOutcome = {
          status: 'FAILED',
          pages: [],
          text: '',
          pageCount: 0,
          errorCode: 'FILE_UNREADABLE',
          errorMessage:
            error instanceof Error
              ? error.message
              : 'The stored file could not be read. A reviewer can still open it manually.',
        };
        await persistOcrOutcome({ caseId: id, reportId: report.id, label, outcome, actor, ipAddress, userAgent });
        ocrResults.push({
          reportId: report.id,
          label,
          status: outcome.status,
          pageCount: outcome.pageCount,
          errorCode: outcome.errorCode ?? null,
        });
        continue;
      }

      const outcome = await runOcr(buffer, report.mimeType);

      // Structure clinical report measurements and findings with Groq
      let verifiedSummaryJson: string | null = null;
      if (outcome.status === OCR_STATUS.SUCCESS && outcome.text.trim().length > 0) {
        try {
          if (isGroqConfigured()) {
            const { summarizeReport: summarizeReportGroq } = await import('@/services/groqService');
            const summary = await summarizeReportGroq(outcome.text, { reportLabel: label });
            verifiedSummaryJson = stringifyJson({
              aiAssisted: true,
              requiresHumanVerification: true,
              model: summary.meta.model ?? 'qwen/qwen3.8-27b',
              promptVersion: summary.meta.promptVersion,
              generatedAt: summary.meta.generatedAt,
              safetyViolations: summary.meta.safety.violations,
              data: summary.data,
            });
          }
        } catch (structureErr) {
          console.warn('[process timing] Failed to structure OCR report with Groq:', structureErr);
        }
      }

      await persistOcrOutcome({
        caseId: id,
        reportId: report.id,
        label,
        outcome,
        verifiedSummaryJson,
        actor,
        ipAddress,
        userAgent,
      });
      ocrResults.push({
        reportId: report.id,
        label,
        status: outcome.status,
        pageCount: outcome.pageCount,
        errorCode: outcome.errorCode ?? null,
      });

      if (outcome.status === OCR_STATUS.SUCCESS && outcome.text.trim().length > 0) {
        reportTexts.push({ label, extractedText: outcome.text });
      }
    }
    console.timeEnd('[process timing] OCR loop');

    const activeSymptoms = caseRecord.symptoms.filter((s) => s.isActive);
    const rawAge = caseRecord.patient.age;
    const monthsBased = caseRecord.patient.ageUnit === 'months';
    const ageMonths = rawAge === null ? null : monthsBased ? rawAge : rawAge * 12;
    const ageYears = rawAge === null ? null : monthsBased ? Math.floor(rawAge / 12) : rawAge;

    // (c) AI availability. The DETERMINISTIC safety layer runs BEFORE this
    //     check ends the request: the emergency decision must never depend on a
    //     third-party service being reachable. With no provider configured the
    //     full rule engine still runs, warning signs are flagged, a triage
    //     assessment is recorded and the case is placed in the triage queue —
    //     run with empty AI inputs, so the AI enrichment (summary, follow-up
    //     questions, missing information, AI symptoms/timeline/signals) is
    //     simply absent. Nothing AI-sourced is written, and rows from an
    //     earlier successful AI run are left intact. Only AFTER all of that
    //     does the caller get the required 503 below, so a reviewer continues
    //     manually but never with an unflagged emergency.
    if (!localConfigured && !aiConfigured) {
      // The outage is recorded the moment it is detected, before the fallback
      // triage entries are written, so the audit timeline reads: AI
      // unavailable → deterministic classification → queue placement.
      await auditAiUnavailable(id, actor, { capability: 'ai:process', code: 'NOT_CONFIGURED' });

      await runDeterministicClassification({
        caseId: id,
        actor: user,
        startedState,
        previousCategory: caseRecord.triageCategory,
        chiefComplaint: caseRecord.chiefComplaint,
        patientNarrative: caseRecord.patientNarrative,
        structuredNote: caseRecord.structuredNote,
        gender: caseRecord.patient.gender,
        ageYears,
        ageMonths,
        reportTexts,
        // No AI ran: no AI-derived symptom text and no AI-suggested category.
        aiSymptomTexts: [],
        aiSuggestedCategory: null,
        ipAddress,
        userAgent,
      });

      // Nothing AI-assisted may be written; fail loudly with the required
      // message after the deterministic triage work above has been recorded.
      throw new MistralUnavailableError(
        'NOT_CONFIGURED',
        'Neither the local AI engine nor MISTRAL_API_KEY is available, so AI-assisted processing is unavailable.',
      );
    }

    // Reports the machine could not read (OCR failed/empty or never run) —
    // their labels still earn one "what did the doctor say?" question.
    const attemptedReportLabels = caseRecord.reports.map(
      (report) => report.label ?? report.originalName,
    );

    const caseInput: CaseInput = {
      caseCode: caseRecord.caseCode,
      narrative: caseRecord.patientNarrative,
      structuredNote: caseRecord.structuredNote,
      ageYears,
      ageMonths,
      gender: caseRecord.patient.gender,
      preferredLanguage: caseRecord.preferredLanguage,
      chiefComplaint: caseRecord.chiefComplaint,
      symptoms: activeSymptoms.map((s) => ({
        name: s.name,
        duration: s.duration,
        severity: s.severity,
      })),
      timeline: caseRecord.timeline.map((t) => ({
        eventDate: t.eventDate,
        label: t.label,
        description: t.description,
      })),
      reports: reportTexts,
      unreadableReportLabels: attemptedReportLabels.filter(
        (label) => !reportTexts.some((readable) => readable.label === label),
      ),
      reviewerNotes: caseRecord.reviews.map((r) => ({
        role: r.reviewerRole,
        notes: r.notes ?? '',
        decision: r.decision,
      })),
      urgencySignals: caseRecord.urgencyFlags.map((f) => ({
        label: f.label,
        detail: f.detail,
        severity: f.severity,
      })),
    };

    // Tracks whether step (j)–(m) already ran in THIS request, so the failure
    // path below never classifies the case twice.
    let deterministicRan = false;
    try {
      console.time('[process timing] AI extraction');
      // (d) ONE primary extraction call returns the whole structured payload —
      //     symptoms, timeline, gaps, questions, signals and summary.
      let extraction;
      if (localConfigured) {
        try {
          extraction = await extractStructuredCaseLocal(caseInput);
        } catch (localErr) {
          console.warn('[process] Local AI extraction failed, falling back to cloud AI:', localErr);
          if (aiConfigured) {
            extraction = await extractStructuredCase(caseInput);
          } else {
            throw localErr;
          }
        }
      } else {
        extraction = await extractStructuredCase(caseInput);
      }
      console.timeEnd('[process timing] AI extraction');
      let data = extraction.data;
      const meta = extraction.meta;

      // Targeted top-ups: ONLY when Groq is not in use and primary response was thin.
      // Groq's extractStructuredCase already returns all structured fields (symptoms, questions,
      // timeline, missing info, urgency signals, summary) in 1-2 seconds in a single prompt.
      // Calling unconfigured or slow Mistral top-ups would add 15-60s latency.
      if (!localConfigured && !isGroqConfigured()) {
        if (data.followUpQuestions.filter((q) => q.question.trim()).length === 0) {
          try {
            const questionCall = await generateFollowUpQuestions(caseInput, {
              language: caseRecord.preferredLanguage,
            });
            data = { ...data, followUpQuestions: questionCall.data.followUpQuestions };
          } catch {
            // Keep the primary result
          }
        }
        if (data.missingInformation.filter((m) => m.label.trim()).length === 0) {
          try {
            const missingInfoCall = await identifyMissingInformation(caseInput);
            data = { ...data, missingInformation: missingInfoCall.data.missingInformation };
          } catch {
            // Keep the primary result.
          }
        }
        if (data.timeline.filter((t) => t.label.trim()).length === 0) {
          try {
            const { extractTimeline } = await import('@/services/mistralService');
            const timelineCall = await extractTimeline(caseInput);
            data = { ...data, timeline: timelineCall.data.timeline };
          } catch {
            // Keep the primary result.
          }
        }
      }
      // Lenient parsing can yield blank-labelled entries; drop them here so
      // only usable rows reach the record. The script guard additionally
      // replaces any question the model wrote in the WRONG script with its
      // English translation — patients never see wrong-script gibberish.
      data = {
        ...data,
        symptoms: data.symptoms.filter((s) => s.name.trim()),
        timeline: data.timeline.filter((t) => t.label.trim()),
        missingInformation: data.missingInformation.filter((m) => m.label.trim()),
        followUpQuestions: data.followUpQuestions
          .map((q) => ({
            ...q,
            ...safeQuestion(q.question, q.questionEn ?? null, caseRecord.preferredLanguage),
          }))
          .filter((q) => q.question.trim()),
        urgencySignals: data.urgencySignals.filter((s) => s.label.trim()),
      };

      // (e)-(i) Database writes: batch all summary, missing info, questions, symptoms, and timeline
      // operations into a single transaction array to minimize remote Supabase pooler latency.
      console.time('[process timing] Database writes (summary, gaps, questions, symptoms, timeline)');
      
      const knownQuestions = new Set(
        caseRecord.questions.map((q) => q.question.trim()),
      );
      const freshQuestions = data.followUpQuestions.filter((q) => {
        const key = q.question.trim();
        if (!key || knownQuestions.has(key)) return false;
        knownQuestions.add(key);
        return true;
      });

      const knownSymptomNames = new Set(
        caseRecord.symptoms.map((s) => s.name.trim().toLowerCase()),
      );
      const freshSymptoms = data.symptoms.filter((s) => {
        const key = s.name.trim().toLowerCase();
        if (!key || knownSymptomNames.has(key)) return false;
        knownSymptomNames.add(key);
        return true;
      });

      const humanTimelineCount = caseRecord.timeline.filter(
        (t) => t.source !== SOURCE.AI_EXTRACTION,
      ).length;

      const dbOps: any[] = [
        prisma.aISummary.updateMany({
          where: { caseId: id, kind: 'CASE_SUMMARY', isCurrent: true },
          data: { isCurrent: false },
        }),
        prisma.aISummary.create({
          data: {
            caseId: id,
            kind: 'CASE_SUMMARY',
            model: meta.model ?? null,
            promptVersion: meta.promptVersion,
            summaryText: data.summary,
            contentJson: JSON.stringify(data),
            status: 'GENERATED',
            isCurrent: true,
            aiAssisted: true,
            humanReviewed: false,
            tokensUsed: meta.tokensUsed ?? null,
            latencyMs: meta.latencyMs,
          },
        }),
        prisma.missingInfoItem.deleteMany({
          where: { caseId: id, status: 'OPEN', source: 'AI_ASSISTED' },
        }),
      ];

      if (data.missingInformation.length > 0) {
        dbOps.push(
          prisma.missingInfoItem.createMany({
            data: data.missingInformation.map((item) => ({
              caseId: id,
              label: item.label,
              detail: item.detail ?? null,
              importance: item.importance,
              source: 'AI_ASSISTED',
              status: 'OPEN',
            })),
          }),
        );
      }

      if (freshQuestions.length > 0) {
        dbOps.push(
          prisma.followUpQuestion.createMany({
            data: freshQuestions.map((q) => ({
              caseId: id,
              question: q.question,
              questionEn: q.questionEn ?? null,
              rationale: q.rationale ?? null,
              targetRole: q.targetRole,
              language: caseRecord.preferredLanguage,
              source: 'AI_ASSISTED',
              status: 'PENDING',
            })),
          }),
        );
      }

      if (freshSymptoms.length > 0) {
        dbOps.push(
          prisma.symptom.createMany({
            data: freshSymptoms.map((s) => ({
              caseId: id,
              name: s.name,
              duration: s.duration ?? null,
              severity: s.severity ?? null,
              onset: s.onset ?? null,
              notes: s.notes ?? null,
              source: SOURCE.AI_EXTRACTION,
              originalText: s.originalText ?? null,
              confidence: s.confidence ?? null,
              isVerified: false,
              isActive: true,
            })),
          }),
        );
      }

      dbOps.push(
        prisma.timelineEvent.deleteMany({
          where: { caseId: id, source: SOURCE.AI_EXTRACTION },
        }),
      );

      if (data.timeline.length > 0) {
        dbOps.push(
          prisma.timelineEvent.createMany({
            data: data.timeline.map((event, index) => ({
              caseId: id,
              orderIndex: humanTimelineCount + index,
              eventDate: event.eventDate ?? null,
              label: event.label,
              description: event.description ?? null,
              source: SOURCE.AI_EXTRACTION,
              isVerified: false,
            })),
          }),
        );
      }

      const txResults = await prisma.$transaction(dbOps);
      const summary = txResults[1];
      const createdMissingInfo = data.missingInformation;
      const createdQuestions = freshQuestions;
      const createdSymptoms = freshSymptoms;
      const createdTimeline = data.timeline;

      console.timeEnd('[process timing] Database writes (summary, gaps, questions, symptoms, timeline)');

      console.time('[process timing] runDeterministicClassification');
      // (j)–(m) THE SAFETY LAYER — the same deterministic step the
      //     Mistral-unavailable path runs, with the AI-derived inputs added.
      const deterministic = await runDeterministicClassification({
        caseId: id,
        actor: user,
        startedState,
        previousCategory: caseRecord.triageCategory,
        chiefComplaint: caseRecord.chiefComplaint,
        patientNarrative: caseRecord.patientNarrative,
        structuredNote: caseRecord.structuredNote,
        gender: caseRecord.patient.gender,
        ageYears,
        ageMonths,
        reportTexts,
        // AI-extracted symptoms can sharpen the rules, but the patient's own
        // words are always in the rule text regardless of the AI.
        aiSymptomTexts: data.symptoms.map((s) => `${s.name} ${s.originalText ?? ''}`),
        aiSuggestedCategory: data.suggestedCategory ?? null,
        ipAddress,
        userAgent,
      });
      deterministicRan = true;
      console.timeEnd('[process timing] runDeterministicClassification');

      const {
        ruleResult,
        merged,
        finalPriority,
        urgencyFlags: createdFlags,
        assessment,
      } = deterministic;

      // Record triage color assessment derived from the deterministic safety layer
      const triageColorInfo = resolveCaseTriageColor({
        triageCategory: merged.category,
        priority: finalPriority,
      });
      await prisma.$transaction([
        prisma.aISummary.updateMany({
          where: { caseId: id, kind: 'TRIAGE_COLOR', isCurrent: true },
          data: { isCurrent: false },
        }),
        prisma.aISummary.create({
          data: {
            caseId: id,
            kind: 'TRIAGE_COLOR',
            model: meta.model ?? 'rule-engine',
            promptVersion: 'v1',
            summaryText: `${triageColorInfo.colorLabel}: ${ruleResult.statement || triageColorInfo.rationale}`,
            contentJson: JSON.stringify({
              ...triageColorInfo,
              rationale: ruleResult.statement || triageColorInfo.rationale,
              recommendedResponseTime: triageColorInfo.defaultResponseTime,
            }),
            status: 'GENERATED',
            isCurrent: true,
            aiAssisted: true,
            humanReviewed: false,
          },
        }),
      ]);

      const finalCase = await prisma.case.findUniqueOrThrow({
        where: { id },
        select: { status: true, workflowState: true, triageCategory: true, priority: true },
      });

      // (n) The AI-assisted work is recorded with its provenance concurrently.
      await Promise.all([
        recordAudit({
          caseId: id,
          actor,
          action: AUDIT_ACTIONS.AI_SUMMARY_GENERATED,
          entityType: 'AISummary',
          entityId: summary.id,
          summary: `AI generated a case summary (${meta.model ?? 'model unknown'}, prompt ${meta.promptVersion})`,
          newValue: { summaryText: summary.summaryText },
          metadata: {
            model: meta.model ?? null,
            promptVersion: meta.promptVersion,
            latencyMs: meta.latencyMs,
            tokensUsed: meta.tokensUsed ?? null,
            safetyViolations: meta.safety.violations,
          },
          ipAddress,
          userAgent,
        }),
        recordAudit({
          caseId: id,
          actor,
          action: AUDIT_ACTIONS.AI_EXTRACTION,
          entityType: 'Case',
          entityId: id,
          summary: `AI extraction stored ${createdSymptoms.length} symptom(s), ${createdTimeline.length} timeline event(s), ${createdMissingInfo.length} missing-information item(s) and ${createdQuestions.length} follow-up question(s) — all requiring human verification`,
          metadata: {
            symptoms: createdSymptoms.map((s) => s.name),
            timelineEvents: createdTimeline.map((t) => t.label),
            missingInformation: createdMissingInfo.map((m) => m.label),
            followUpQuestions: createdQuestions.length,
            reportsUsed: reportTexts.length,
            model: meta.model ?? null,
          },
          ipAddress,
          userAgent,
        }),
        recordAudit({
          caseId: id,
          actor,
          action: AUDIT_ACTIONS.TRIAGE_CATEGORY_CHANGED,
          entityType: 'Case',
          entityId: id,
          summary: `Workflow category set to ${merged.category} by the deterministic safety layer (${ruleResult.matches.length} configured warning-sign rule(s) matched)`,
          previousValue: {
            triageCategory: caseRecord.triageCategory,
            priority: caseRecord.priority,
          },
          newValue: { triageCategory: merged.category, priority: finalPriority },
          metadata: {
            method: 'RULE_ENGINE',
            matchedRules: ruleResult.matches.map((m) => m.ruleId),
            isEmergency: ruleResult.isEmergency,
            statement: ruleResult.statement,
            aiSuggestedCategory: data.suggestedCategory ?? null,
            cappedByRules: merged.cappedByRules,
          },
          ipAddress,
          userAgent,
        }),
      ]);

      return ok({
        case: {
          id,
          caseCode: caseRecord.caseCode,
          status: finalCase.status,
          workflowState: finalCase.workflowState,
          triageCategory: finalCase.triageCategory,
          priority: finalCase.priority,
        },
        summary: {
          id: summary.id,
          summaryText: summary.summaryText,
          model: summary.model,
          promptVersion: summary.promptVersion,
          safetyViolations: meta.safety.violations,
        },
        extracted: {
          symptoms: createdSymptoms,
          timeline: createdTimeline,
          missingInformation: createdMissingInfo,
          followUpQuestions: createdQuestions,
        },
        triage: {
          ruleCategory: ruleResult.category,
          aiSuggestedCategory: data.suggestedCategory ?? null,
          finalCategory: merged.category,
          cappedByRules: merged.cappedByRules,
          isEmergency: ruleResult.isEmergency,
          statement: ruleResult.statement,
          explanation: ruleResult.explanation,
          matchedRules: ruleResult.matches,
        },
        urgencyFlags: createdFlags,
        assessment: {
          id: assessment.id,
          category: assessment.category,
          priority: assessment.priority,
          method: assessment.method,
          previousCategory: assessment.previousCategory,
        },
        ocr: ocrResults,
      });
    } catch (error) {
      // A provider failure at ANY point leaves no AI rows behind and tells the
      // reviewer, in the required words, to carry on manually. A mid-run
      // failure (provider configured but unreachable, or a bad response) used
      // to skip the deterministic safety layer entirely, stranding the case
      // between states with NO classification, flags or assessment — so the
      // same fallback the not-configured branch runs fires here too, once.
      const isAiError =
        error instanceof AiUnavailableError ||
        error instanceof MistralUnavailableError ||
        error instanceof GroqUnavailableError ||
        (error as any)?.name === 'GroqUnavailableError' ||
        (error as any)?.name === 'MistralUnavailableError' ||
        (error as any)?.name === 'AiUnavailableError';

      const errorCode = (error as any)?.code ?? 'AI_UNAVAILABLE';
      await auditAiUnavailable(id, actor, { capability: 'ai:process', code: errorCode });

      if (!deterministicRan) {
        try {
          await runDeterministicClassification({
            caseId: id,
            actor: user,
            startedState,
            previousCategory: caseRecord.triageCategory,
            chiefComplaint: caseRecord.chiefComplaint,
            patientNarrative: caseRecord.patientNarrative,
            structuredNote: caseRecord.structuredNote,
            gender: caseRecord.patient.gender,
            ageYears,
            ageMonths,
            reportTexts,
            // No usable AI output: none is invented for the rules.
            aiSymptomTexts: [],
            aiSuggestedCategory: null,
            ipAddress,
            userAgent,
          });
        } catch {
          // The fallback must not mask the required AI-unavailable response;
          // a reviewer can still classify the case manually.
        }
      }

      if (!isAiError) {
        console.error('[process] unexpected error during AI processing, degrading cleanly to 503:', error);
        throw new MistralUnavailableError(
          'UPSTREAM_ERROR',
          'AI processing is temporarily unavailable. Please continue with manual review.',
        );
      }

      throw error;
    }
  },
);

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
