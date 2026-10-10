'use client';

import * as React from 'react';
import {
  BrainCircuit,
  FileScan,
  GitBranch,
  Layers,
  ListTree,
  ShieldCheck,
  Sparkles,
  UserRound,
} from 'lucide-react';

import { Badge } from '@/components/ui/badge';
import { Panel } from '@/components/ui/card';
import { AiAssistBanner, Alert } from '@/components/ui/feedback';
import { SourceBadge } from '@/components/ui/domain-badges';
import { CategoryNotDiagnosisNote } from '@/components/dashboard/shared';
import { cn } from '@/lib/utils';
import {
  AI_REVIEW_BANNER,
  ROLE_LABELS,
  SOURCE_LABELS,
  TRIAGE_CATEGORY_META,
  URGENCY_SIGNAL_STATEMENT,
  languageLabel,
  type RoleKey,
  type TriageCategory,
} from '@/lib/constants';
import { formatDateTime } from '@/lib/utils';
import type { CaseDetail } from '@/server/queries';

/**
 * "HOW THIS INFORMATION WAS ORGANISED"
 * ------------------------------------
 * The AI is never an unexplained black box: this panel shows what was stored,
 * where every item came from, and how the workflow category was decided.
 *
 * PROVENANCE IS THE POINT
 *   patient      → the original narrative and patient-reported symptoms
 *   OCR          → text read from an attached document (engine output, verbatim)
 *   AI extraction→ structured items the model proposed (never verified by itself)
 *   human        → what a reviewer recorded or verified
 *
 * This prototype makes NO separate AI "explanation" call here. The stored
 * extraction output and the rule-engine assessment are presented as they are —
 * nothing is generated on the fly, and nothing is invented to fill a gap.
 */

export interface AssessmentView {
  id: string;
  category: string;
  priority: number;
  method: string;
  rationale: string | null;
  previousCategory: string | null;
  isOverride: boolean;
  isCurrent: boolean;
  createdAt: Date;
  assessedBy: { fullName: string; roleKey: string } | null;
  /** Parsed from `matchedRulesJson` on the server. */
  matchedRules: {
    ruleId?: string;
    code?: string;
    label?: string;
    detail?: string;
    severity?: string;
    matchedText?: string;
    rationale?: string;
  }[];
}

export interface ExplanationSummary {
  model: string | null;
  promptVersion: string;
  status: string;
  createdAt: Date;
  content: Record<string, unknown>;
}

function contentList(content: Record<string, unknown> | null, key: string): unknown[] {
  const value = content?.[key];
  return Array.isArray(value) ? value : [];
}

function readString(value: unknown, key: string): string | null {
  if (!value || typeof value !== 'object') return null;
  const entry = (value as Record<string, unknown>)[key];
  return typeof entry === 'string' && entry.trim().length > 0 ? entry : null;
}

function ProvenanceKey() {
  const entries: { source: string; what: string }[] = [
    { source: 'PATIENT', what: 'given by the patient' },
    { source: 'AI_EXTRACTION', what: 'proposed by AI extraction — needs verification' },
    { source: 'HEALTH_WORKER', what: 'recorded by a health worker' },
    { source: 'NURSE', what: 'recorded by a nurse' },
    { source: 'DOCTOR', what: 'recorded by a doctor' },
    { source: 'MEDICAL_OFFICER', what: 'recorded by the medical officer' },
  ];
  return (
    <ul className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
      {entries.map((entry) => (
        <li key={entry.source} className="flex items-center gap-1.5">
          <SourceBadge source={entry.source} />
          <span className="text-[11px] text-muted-foreground">{entry.what}</span>
        </li>
      ))}
    </ul>
  );
}

function Section({
  title,
  icon,
  count,
  tone = 'default',
  children,
}: {
  title: string;
  icon: React.ReactNode;
  count?: number;
  /** `ai` marks a section that holds model output rather than a human record. */
  tone?: 'default' | 'ai';
  children: React.ReactNode;
}) {
  const isAi = tone === 'ai';
  return (
    <section
      className={cn(
        'overflow-hidden rounded-xl border shadow-xs',
        isAi
          ? 'border-violet-200/80 bg-gradient-to-b from-violet-50/70 to-card dark:border-violet-500/25 dark:from-violet-500/[0.09]'
          : 'border-card-border bg-card',
      )}
    >
      <div
        className={cn(
          'flex items-center gap-2 border-b px-3.5 py-2.5',
          isAi ? 'border-violet-200/60 dark:border-violet-500/20' : 'border-card-border',
        )}
      >
        <span
          className={cn(
            '[&_svg]:size-3.5',
            isAi ? 'text-violet-500 dark:text-violet-300' : 'text-muted-foreground',
          )}
        >
          {icon}
        </span>
        <h3
          className={cn(
            'text-[11px] font-semibold uppercase tracking-wide',
            isAi ? 'text-violet-800 dark:text-violet-200' : 'text-muted-foreground',
          )}
        >
          {title}
        </h3>
        {count !== undefined ? <Badge tone="neutral">{count}</Badge> : null}
      </div>
      <div className="space-y-2.5 p-3.5">{children}</div>
    </section>
  );
}

/** Provenance metadata (model, prompt, latency) as a quiet chip. */
function MetaChip({ label, value }: { label: string; value: string }) {
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-muted/50 px-2 py-0.5">
      <span className="text-[10px] uppercase tracking-wide text-muted-foreground">{label}</span>
      <span className="font-mono text-[10px] font-medium text-foreground">{value}</span>
    </span>
  );
}

export function AiExplanationPanel({
  caseRecord,
  summary,
  assessments,
}: {
  caseRecord: CaseDetail;
  summary: ExplanationSummary | null;
  assessments: AssessmentView[];
}) {
  const ruleEngine = assessments.filter((entry) => entry.method === 'RULE_ENGINE');
  const overrides = assessments.filter((entry) => entry.isOverride || entry.method === 'HUMAN_OVERRIDE');
  const aiContent = summary?.content ?? null;

  const aiSymptoms = contentList(aiContent, 'symptoms');
  const aiTimeline = contentList(aiContent, 'timeline');
  const aiMissing = contentList(aiContent, 'missingInformation');
  const aiQuestions = contentList(aiContent, 'followUpQuestions');
  const aiSignals = contentList(aiContent, 'urgencySignals');

  return (
    <Panel
      title="How this information was organised"
      icon={<ListTree aria-hidden />}
      hint="What is stored on this case, where each item came from, and how the workflow category was decided."
    >
      <div className="space-y-3">
        <div className="rounded-xl border border-border bg-muted/30 p-3.5">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
            Provenance key
          </p>
          <div className="mt-2.5">
            <ProvenanceKey />
          </div>
          <p className="mt-2.5 text-[11px] leading-relaxed text-muted-foreground">
            {SOURCE_LABELS.PATIENT} means the person said it themselves. {SOURCE_LABELS.AI_EXTRACTION}{' '}
            means a model produced it and a human still has to check it. Anything recorded by a person
            is attributed to their role.
          </p>
        </div>

        {/* ------------------------------------------------ patient's words -- */}
        <Section title="The patient's own words" icon={<UserRound aria-hidden />}>
          {caseRecord.chiefComplaint ? (
            <p className="text-sm">
              <span className="text-muted-foreground">Chief complaint:</span>{' '}
              <span className="font-medium">{caseRecord.chiefComplaint}</span>
            </p>
          ) : null}
          <blockquote className="whitespace-pre-wrap rounded-xl border border-sky-200/80 bg-gradient-to-b from-sky-50/80 to-card p-3 text-sm leading-relaxed dark:border-sky-500/25 dark:from-sky-500/[0.09]">
            {caseRecord.patientNarrative ?? 'No narrative was recorded for this case.'}
          </blockquote>
          <p className="flex flex-wrap items-center gap-1.5 text-[11px] text-muted-foreground">
            <SourceBadge source="PATIENT" /> Recorded in{' '}
            {languageLabel(caseRecord.originalLanguage || caseRecord.preferredLanguage)} — stored
            verbatim and never modified by the system.
            {caseRecord.translatedText
              ? ' An AI-assisted translation is stored separately beside it.'
              : ''}
          </p>
        </Section>

        {/* -------------------------------------------------------- symptoms -- */}
        <Section
          title="Structured symptoms"
          icon={<Layers aria-hidden />}
          count={caseRecord.symptoms.length}
        >
          {caseRecord.symptoms.length === 0 ? (
            <p className="text-xs text-muted-foreground">No structured symptoms are recorded.</p>
          ) : (
            <ul className="space-y-1.5">
              {caseRecord.symptoms.map((symptom) => (
                <li key={symptom.id} className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-medium">{symptom.name}</span>
                  {symptom.duration ? (
                    <span className="text-xs text-muted-foreground">{symptom.duration}</span>
                  ) : null}
                  <SourceBadge source={symptom.source} />
                  {symptom.isVerified ? (
                    <Badge tone="routine">
                      <ShieldCheck className="size-3" aria-hidden />
                      verified by {symptom.verifiedBy?.fullName ?? 'a reviewer'}
                    </Badge>
                  ) : (
                    <Badge tone="warning">not yet verified by a person</Badge>
                  )}
                  {symptom.originalText ? (
                    <span className="w-full text-[11px] italic text-muted-foreground sm:w-auto">
                      from “{symptom.originalText}”
                    </span>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
        </Section>

        {/* -------------------------------------------------------- timeline -- */}
        <Section
          title="Timeline"
          icon={<GitBranch aria-hidden />}
          count={caseRecord.timeline.length}
        >
          {caseRecord.timeline.length === 0 ? (
            <p className="text-xs text-muted-foreground">No timeline events are recorded.</p>
          ) : (
            <ol className="space-y-1.5">
              {caseRecord.timeline.map((event) => (
                <li key={event.id} className="flex flex-wrap items-center gap-2">
                  <span className="font-mono text-[11px] text-muted-foreground">
                    {event.eventDate ?? 'date not recorded'}
                  </span>
                  <span className="text-sm">{event.label}</span>
                  <SourceBadge source={event.source} />
                  {!event.isVerified && event.source === 'AI_EXTRACTION' ? (
                    <Badge tone="warning">needs verification</Badge>
                  ) : null}
                </li>
              ))}
            </ol>
          )}
        </Section>

        {/* -------------------------------------------- missing information -- */}
        <Section
          title="Missing information"
          icon={<FileScan aria-hidden />}
          count={caseRecord.missingInfo.length}
        >
          {caseRecord.missingInfo.length === 0 ? (
            <p className="text-xs text-muted-foreground">
              No missing-information items have been identified.
            </p>
          ) : (
            <ul className="space-y-1.5">
              {caseRecord.missingInfo.map((item) => (
                <li key={item.id} className="flex flex-wrap items-center gap-2">
                  <span className="text-sm">{item.label}</span>
                  <Badge tone="neutral">{item.importance.toLowerCase()}</Badge>
                  <Badge tone="neutral">{item.status.toLowerCase()}</Badge>
                  <SourceBadge source={item.source === 'HUMAN' ? 'HEALTH_WORKER' : 'AI_EXTRACTION'} />
                </li>
              ))}
            </ul>
          )}
        </Section>

        {/* --------------------------------------------- follow-up questions -- */}
        <Section
          title="Follow-up questions"
          icon={<ListTree aria-hidden />}
          count={caseRecord.questions.length}
        >
          {caseRecord.questions.length === 0 ? (
            <p className="text-xs text-muted-foreground">
              No follow-up questions have been recorded.
            </p>
          ) : (
            <ul className="space-y-1.5">
              {caseRecord.questions.map((question) => (
                <li key={question.id} className="flex flex-wrap items-center gap-2">
                  <span className="text-sm">{question.question}</span>
                  <SourceBadge
                    source={question.source === 'AI_ASSISTED' ? 'AI_EXTRACTION' : 'HEALTH_WORKER'}
                  />
                  <Badge tone="neutral">{question.status.toLowerCase()}</Badge>
                </li>
              ))}
            </ul>
          )}
        </Section>

        {/* ------------------------------------------------- urgency signals -- */}
        <Section
          title={URGENCY_SIGNAL_STATEMENT}
          icon={<ShieldCheck aria-hidden />}
          count={caseRecord.urgencyFlags.length}
        >
          {caseRecord.urgencyFlags.length === 0 ? (
            <p className="text-xs text-muted-foreground">
              No configured warning signs matched the recorded information. This is not an all-clear —
              a qualified professional still reviews the case.
            </p>
          ) : (
            <ul className="space-y-2">
              {caseRecord.urgencyFlags.map((flag) => (
                <li
                  key={flag.id}
                  className="rounded-xl border border-[var(--destructive)]/35 bg-[var(--destructive-subtle)]/70 p-3"
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-semibold">{flag.label}</span>
                    <Badge tone={flag.source === 'RULE_ENGINE' ? 'routine' : 'referral'}>
                      {flag.source === 'RULE_ENGINE'
                        ? 'Matched by the rule engine'
                        : 'AI-assisted — advisory only'}
                    </Badge>
                    <Badge tone="neutral">{flag.severity.toLowerCase()}</Badge>
                  </div>
                  {flag.matchedText ? (
                    <blockquote className="mt-1.5 border-l-2 border-[var(--destructive)]/50 bg-card px-2.5 py-1.5 text-xs italic text-foreground">
                      “{flag.matchedText}”
                    </blockquote>
                  ) : null}
                  <p className="mt-1 font-mono text-[10px] text-muted-foreground">
                    {flag.code}
                    {flag.ruleId ? ` · rule ${flag.ruleId}` : ''}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </Section>

        {/* ------------------------------------------------- reports and OCR -- */}
        <Section
          title="Documents and text read from them"
          icon={<FileScan aria-hidden />}
          count={caseRecord.reports.length}
        >
          {caseRecord.reports.length === 0 ? (
            <p className="text-xs text-muted-foreground">No documents are attached to this case.</p>
          ) : (
            <ul className="space-y-1.5">
              {caseRecord.reports.map((report) => (
                <li key={report.id} className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-medium">
                    {report.label ?? report.originalName}
                  </span>
                  <Badge tone="neutral">original file — never modified</Badge>
                  <Badge tone={report.ocrStatus === 'SUCCESS' ? 'routine' : 'neutral'}>
                    OCR {report.ocrStatus.toLowerCase()}
                  </Badge>
                  {report.ocrResult?.model ? (
                    <span className="text-[11px] text-muted-foreground">{report.ocrResult.model}</span>
                  ) : null}
                  {report.ocrResult?.verifiedBy ? (
                    <Badge tone="routine">
                      reading verified by {report.ocrResult.verifiedBy.fullName}
                    </Badge>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
          <p className="text-[11px] text-muted-foreground">
            Text read from a document is engine output stored verbatim; a human’s reading of it is
            stored separately. Neither ever replaces the original file.
          </p>
        </Section>

        {/* ------------------------------------------------ AI extraction ---- */}
        <Section title="AI extraction output" icon={<Sparkles aria-hidden />} tone="ai">
          {!summary ? (
            <p className="text-xs text-muted-foreground">
              No AI extraction output is stored on this case. Nothing is generated for this panel —
              what you see elsewhere on the case comes from what people recorded.
            </p>
          ) : (
            <div className="space-y-2.5">
              <AiAssistBanner label={AI_REVIEW_BANNER} />
              <div className="flex flex-wrap items-center gap-1.5">
                <MetaChip label="Model" value={summary.model ?? 'not reported'} />
                <MetaChip label="Prompt" value={summary.promptVersion} />
                <MetaChip label="Generated" value={formatDateTime(summary.createdAt)} />
                <MetaChip label="Status" value={summary.status.toLowerCase()} />
              </div>
              <div className="grid gap-2 sm:grid-cols-2">
                <div>
                  <p className="text-[11px] font-semibold text-foreground">
                    Items the model proposed ({aiSymptoms.length + aiTimeline.length})
                  </p>
                  <ul className="mt-1 list-disc space-y-0.5 pl-4 text-[11px] text-muted-foreground">
                    {aiSymptoms.slice(0, 8).map((item, index) => (
                      <li key={`symptom-${index}`}>{readString(item, 'name') ?? 'unnamed symptom'}</li>
                    ))}
                    {aiTimeline.slice(0, 8).map((item, index) => (
                      <li key={`timeline-${index}`}>{readString(item, 'label') ?? 'timeline event'}</li>
                    ))}
                  </ul>
                </div>
                <div>
                  <p className="text-[11px] font-semibold text-foreground">
                    Gaps and questions the model proposed (
                    {aiMissing.length + aiQuestions.length})
                  </p>
                  <ul className="mt-1 list-disc space-y-0.5 pl-4 text-[11px] text-muted-foreground">
                    {aiMissing.slice(0, 6).map((item, index) => (
                      <li key={`missing-${index}`}>{readString(item, 'label') ?? 'missing item'}</li>
                    ))}
                    {aiQuestions.slice(0, 6).map((item, index) => (
                      <li key={`question-${index}`}>
                        {readString(item, 'question') ?? 'follow-up question'}
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
              {aiSignals.length > 0 ? (
                <p className="rounded-lg border border-violet-300/70 bg-violet-100/70 p-2.5 text-[11px] text-violet-900 dark:border-violet-500/30 dark:bg-violet-500/15 dark:text-violet-100">
                  The model also reported {aiSignals.length} advisory signal
                  {aiSignals.length === 1 ? '' : 's'}. Advisory signals never set the workflow
                  category — the deterministic rule engine does (see below).
                </p>
              ) : null}
              <p className="text-[11px] leading-relaxed text-muted-foreground">
                AI output is only ever written into rows labelled AI-extracted. It never replaces the
                patient’s narrative, a reviewer’s note or a document.
              </p>
            </div>
          )}
        </Section>

        {/* --------------------------------------------------- rule engine ---- */}
        <Section title="Workflow category — decided by the rule engine" icon={<BrainCircuit aria-hidden />}>
          {ruleEngine.length === 0 ? (
            <p className="text-xs text-muted-foreground">
              No rule-engine assessment is stored on this case yet. The assessment is recorded when
              AI-assisted processing runs; until then the category shown is the one on the case.
            </p>
          ) : (
            <ul className="space-y-3">
              {ruleEngine.map((assessment) => (
                <li key={assessment.id} className="rounded-xl border border-border bg-muted/20 p-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge
                      tone={TRIAGE_CATEGORY_META[assessment.category as TriageCategory]?.tone ?? 'neutral'}
                    >
                      {TRIAGE_CATEGORY_META[assessment.category as TriageCategory]?.label ??
                        assessment.category}
                    </Badge>
                    <span className="text-[11px] text-muted-foreground">
                      priority <span className="tabular-nums">{assessment.priority}</span> ·{' '}
                      {assessment.isCurrent ? 'current' : 'superseded'} ·{' '}
                      {formatDateTime(assessment.createdAt)}
                    </span>
                    {assessment.previousCategory ? (
                      <span className="text-[11px] text-muted-foreground">
                        (was {assessment.previousCategory})
                      </span>
                    ) : null}
                  </div>
                  {assessment.rationale ? (
                    <p className="mt-1.5 text-xs leading-relaxed">{assessment.rationale}</p>
                  ) : null}
                  {assessment.matchedRules.length > 0 ? (
                    <ul className="mt-1.5 space-y-1">
                      {assessment.matchedRules.map((rule, index) => (
                        <li key={`${rule.ruleId ?? 'rule'}-${index}`} className="text-[11px]">
                          <span className="font-medium">{rule.label ?? rule.code ?? 'rule match'}</span>
                          {rule.severity ? ` · ${rule.severity.toLowerCase()}` : ''}
                          {rule.matchedText ? (
                            <span className="text-muted-foreground"> — “{rule.matchedText}”</span>
                          ) : null}
                          {rule.detail ? (
                            <span className="block text-muted-foreground">{rule.detail}</span>
                          ) : null}
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="mt-1 text-[11px] text-muted-foreground">
                      No configured warning-sign rule matched; the category reflects the normal queue
                      order.
                    </p>
                  )}
                  <CategoryNotDiagnosisNote className="mt-2" />
                </li>
              ))}
            </ul>
          )}
        </Section>

        {/* ------------------------------------------------- human overrides -- */}
        <Section title="Human overrides" icon={<ShieldCheck aria-hidden />} count={overrides.length}>
          {overrides.length === 0 ? (
            <p className="text-xs text-muted-foreground">
              No reviewer has overridden the workflow category on this case.
            </p>
          ) : (
            <ul className="space-y-2">
              {overrides.map((assessment) => (
                <li
                  key={assessment.id}
                  className="rounded-xl border border-[var(--warning)]/35 bg-[var(--warning-subtle)]/70 p-3"
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge tone="warning">Human override</Badge>
                    <span className="text-xs">
                      {assessment.previousCategory ?? '—'} →{' '}
                      <strong className="font-semibold">{assessment.category}</strong>
                    </span>
                    <span className="text-[11px] text-muted-foreground">
                      {assessment.assessedBy
                        ? `${assessment.assessedBy.fullName} (${
                            ROLE_LABELS[assessment.assessedBy.roleKey as RoleKey] ??
                            assessment.assessedBy.roleKey
                          })`
                        : 'recorded without an attributed assessor'}
                      {' · '}
                      {formatDateTime(assessment.createdAt)}
                    </span>
                  </div>
                  {assessment.rationale ? (
                    <p className="mt-1 text-xs leading-relaxed">{assessment.rationale}</p>
                  ) : null}
                  <p className="mt-1 text-[11px] text-muted-foreground">
                    The rule-engine assessment and the urgency signals from that time are retained
                    unchanged — an override adds a new record, it does not delete the old one.
                  </p>
                </li>
              ))}
            </ul>
          )}
        </Section>

        <Alert tone="info" title="Nothing on this panel is generated on demand">
          This view explains the information that is already stored — it does not ask the AI for a new
          opinion, and it never replaces a stored value with a freshly generated one.
        </Alert>
      </div>
    </Panel>
  );
}
