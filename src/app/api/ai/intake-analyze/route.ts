import 'server-only';

import { randomUUID } from 'node:crypto';

import { requireCapability } from '@/lib/auth';
import { forbidden, ok, withApi } from '@/lib/api';
import { ROLES } from '@/lib/constants';
import { intakeAnalyzeSchema } from '@/lib/validation';
import { validateUpload } from '@/lib/uploads';
import { runOcr } from '@/services/ocrService';
import {
  MistralUnavailableError,
  extractStructuredCase,
  generateFollowUpQuestions,
  identifyMissingInformation,
  isMistralConfigured,
  safeQuestion,
  type CaseInput,
} from '@/services/mistralService';
import { extractStructuredCaseLocal, isLocalAiConfigured } from '@/services/localAiService';

/** The wizard never stages more than this many documents for one case. */
const MAX_PREVIEW_FILES = 6;

interface PreviewReportText {
  label: string;
  extractedText: string;
}

/**
 * POST /api/ai/intake-analyze — STATELESS intake preview.
 *
 * The intake wizard no longer creates the case (ticket) until its final step,
 * but step 5 still needs the AI's follow-up questions while no case exists.
 * This endpoint runs the SAME extraction pipeline as the processing route
 * against caller-supplied text and — as multipart form data — the STAGED
 * DOCUMENTS, which are OCR'd in memory and then DISCARDED: nothing is written
 * to the database, no case, no AI rows, no stored files, no audit rows. The
 * authoritative, persisted run (with the stored documents) happens later via
 * POST /api/cases/[id]/process once the case exists; its question dedupe
 * keeps the answers the patient gave here attached to the record.
 *
 * A file that fails validation or OCR is skipped for the ANALYSIS but its
 * label still produces one "what did the doctor say?" question — the report
 * exists even when a machine cannot read it. Output is never fabricated from
 * an unreadable document.
 *
 * The response is deliberately a PATIENT-SAFE projection only: symptoms,
 * timeline, missing-information labels and follow-up questions. The triage
 * category, urgency signals and the AI case summary never leave the server —
 * the patient portal and intake step must not show them.
 */
export const POST = withApi(async (request: Request) => {
  const user = await requireCapability('case:create');
  // The intake preview is part of assisted intake: health workers only.
  if (user.roleKey === ROLES.PATIENT) {
    throw forbidden('Intake is run by a health worker on behalf of the patient.');
  }
  const contentType = request.headers.get('content-type') ?? '';

  let fields: Record<string, string> = {};
  const stagedFiles: { file: File; label: string }[] = [];

  if (contentType.includes('multipart/form-data')) {
    const form = await request.formData();
    for (const key of ['narrative', 'preferredLanguage', 'chiefComplaint', 'ageYears', 'gender']) {
      const value = form.get(key);
      if (typeof value === 'string' && value.trim() !== '') fields[key] = value;
    }
    const entries = form.getAll('file');
    const labels = form.getAll('label');
    for (let index = 0; index < entries.length && index < MAX_PREVIEW_FILES; index += 1) {
      const file = entries[index];
      if (!(file instanceof File)) continue;
      const label = labels[index];
      stagedFiles.push({
        file,
        label: (typeof label === 'string' && label.trim() ? label : file.name).trim().slice(0, 160),
      });
    }
  } else {
    fields = (await request.json().catch(() => ({}))) as Record<string, string>;
  }

  const body = intakeAnalyzeSchema.parse({
    narrative: fields.narrative ?? '',
    preferredLanguage: fields.preferredLanguage ?? 'en',
    ...(fields.chiefComplaint !== undefined ? { chiefComplaint: fields.chiefComplaint } : {}),
    ...(fields.ageYears !== undefined ? { ageYears: Number(fields.ageYears) } : {}),
    ...(fields.gender !== undefined ? { gender: fields.gender } : {}),
  });

  // Stateless OCR of the staged documents: validated in memory, read, and
  // never stored. A per-file failure is recorded as "skipped", never as text.
  const reportTexts: PreviewReportText[] = [];
  const reportLabels: string[] = [];
  let reportsRead = 0;
  for (const staged of stagedFiles) {
    reportLabels.push(staged.label);
    try {
      const buffer = await validateUpload(staged.file);
      const outcome = await runOcr(buffer, staged.file.type || 'application/octet-stream');
      if (outcome.status === 'SUCCESS' && outcome.text.trim().length > 0) {
        reportTexts.push({ label: staged.label, extractedText: outcome.text });
        reportsRead += 1;
      }
    } catch {
      // An unreadable file must not abort the preview — its label still asks
      // the patient what the doctor said (see the report questions below).
    }
  }

  const caseInput: CaseInput = {
    // Placeholder code — nothing is persisted, so no real ticket is minted.
    caseCode: 'INTAKE-PREVIEW',
    narrative: body.narrative,
    structuredNote: null,
    ageYears: body.ageYears ?? null,
    ageMonths: null,
    gender: body.gender ?? null,
    preferredLanguage: body.preferredLanguage,
    chiefComplaint: body.chiefComplaint ?? null,
    symptoms: [],
    timeline: [],
    reports: reportTexts,
    // Staged documents whose OCR produced nothing still earn a
    // "what did the doctor say?" question — see the service.
    unreadableReportLabels: reportLabels.filter(
      (label) => !reportTexts.some((readable) => readable.label === label),
    ),
    reviewerNotes: [],
    urgencySignals: [],
  };

  const localConfigured = isLocalAiConfigured();
  const aiConfigured = isMistralConfigured();
  if (!localConfigured && !aiConfigured) {
    // Same contract as the processing route: never fabricate output. The
    // wizard shows the exact required message and the patient continues;
    // the deterministic rule engine still classifies the case at submit.
    throw new MistralUnavailableError(
      'NOT_CONFIGURED',
      'Neither the local AI engine nor MISTRAL_API_KEY is available, so AI-assisted processing is unavailable.',
    );
  }

  let extraction;
  if (localConfigured) {
    try {
      extraction = await extractStructuredCaseLocal(caseInput);
    } catch (localErr) {
      console.warn('[intake-analyze] Local AI extraction failed, falling back to cloud AI:', localErr);
      if (aiConfigured) {
        extraction = await extractStructuredCase(caseInput);
      } else {
        throw localErr;
      }
    }
  } else {
    extraction = await extractStructuredCase(caseInput);
  }
  let data = extraction.data;
  // Cloud-only top-ups, identical to the processing route: when the primary
  // response is thin on one view, one targeted retry fills it. A failed
  // top-up degrades gracefully — the primary payload is already usable.
  if (!localConfigured && data.followUpQuestions.filter((q) => q.question.trim()).length === 0) {
    try {
      const questionCall = await generateFollowUpQuestions(caseInput, {
        language: body.preferredLanguage,
      });
      data = { ...data, followUpQuestions: questionCall.data.followUpQuestions };
    } catch {
      // Keep the primary result.
    }
  }
  if (!localConfigured && data.missingInformation.filter((m) => m.label.trim()).length === 0) {
    try {
      const missingInfoCall = await identifyMissingInformation(caseInput);
      data = { ...data, missingInformation: missingInfoCall.data.missingInformation };
    } catch {
      // Keep the primary result.
    }
  }

  // Script guard: a small model sometimes answers a language request in the
  // wrong script entirely (e.g. a Gujarati request returning Ethiopic glyphs).
  // Those questions fall back to their English translation; empties drop out.
  const guardedQuestions = data.followUpQuestions.map((q) =>
    safeQuestion(q.question, q.questionEn ?? null, body.preferredLanguage),
  );

  return ok({
    reportsRead,
    symptoms: data.symptoms
      .filter((s) => s.name.trim())
      .map((s) => ({ id: randomUUID(), name: s.name, duration: s.duration ?? null })),
    timeline: data.timeline
      .filter((t) => t.label.trim())
      .map((t) => ({ id: randomUUID(), label: t.label, eventDate: t.eventDate ?? null })),
    missingInfo: data.missingInformation
      .filter((m) => m.label.trim())
      .map((m) => ({ id: randomUUID(), label: m.label, detail: m.detail ?? null, status: 'OPEN' })),
    questions: guardedQuestions
      .filter((q) => q.question.trim())
      .slice(0, 3)
      .map((q) => ({
        id: randomUUID(),
        question: q.question,
        questionEn: q.questionEn,
        language: body.preferredLanguage,
        targetRole: 'PATIENT',
        status: 'PENDING',
        answer: null,
      })),
  });
});

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
