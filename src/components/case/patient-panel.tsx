'use client';

import * as React from 'react';
import { useRouter } from 'next/navigation';
import {
  Building2,
  Languages,
  Lock,
  Quote,
  ShieldCheck,
  Sparkles,
  UserRound,
} from 'lucide-react';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Panel } from '@/components/ui/card';
import { AiAssistBanner, AiUnavailableNotice, Alert } from '@/components/ui/feedback';
import { Field, Select } from '@/components/ui/input';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useCaseAction, type CaseViewer } from '@/components/case/use-case-action';
import {
  AI_REVIEW_BANNER,
  LANGUAGE_CODES,
  ROLE_LABELS,
  languageLabel,
  type RoleKey,
} from '@/lib/constants';
import { formatDateTime } from '@/lib/utils';
import type { CaseDetail } from '@/server/queries';

/**
 * THE PATIENT'S OWN WORDS — and everything derived from them, kept separate.
 *
 * Layout rule enforced here: the ORIGINAL narrative is displayed in a quoted
 * block, labelled with the language it was given in, and is never rendered as
 * anything other than the original. Translations and AI summaries live in their
 * own panes, each labelled with its provenance, so a reviewer can always tell
 * what the patient actually said from what a machine produced.
 *
 * That separation is a safety property, not a layout preference: a reviewer who
 * cannot tell the original from a translation cannot check either.
 */

export function PatientPanel({
  caseRecord,
  viewer,
  aiAvailable,
}: {
  caseRecord: CaseDetail;
  viewer: CaseViewer;
  aiAvailable: boolean;
}) {
  const router = useRouter();
  const { run, isPending } = useCaseAction();
  const [targetLanguage, setTargetLanguage] = React.useState('en');
  const [translatedText, setTranslatedText] = React.useState(caseRecord.translatedText);
  const [translationModel, setTranslationModel] = React.useState(caseRecord.translationModel);

  React.useEffect(() => {
    setTranslatedText(caseRecord.translatedText);
    setTranslationModel(caseRecord.translationModel);
  }, [caseRecord.translatedText, caseRecord.translationModel]);

  const mayTranslate = viewer.capabilities.includes('ai:process');
  const currentSummary = caseRecord.summaries.find((summary) => summary.kind === 'CASE_SUMMARY');
  const consent = caseRecord.consent;
  const originalLanguage = caseRecord.originalLanguage || caseRecord.preferredLanguage;

  async function translate() {
    const result = await run<{ translatedText?: string; model?: string }>({
      key: 'translate',
      url: `/api/cases/${caseRecord.id}/translate`,
      body: { targetLanguage },
      successMessage: 'Translation stored',
      successDescription:
        'It is stored beside the original narrative. The original text is unchanged.',
    });
    if (result) {
      if (result.translatedText) {
        setTranslatedText(result.translatedText);
      }
      if (result.model) {
        setTranslationModel(result.model);
      }
      React.startTransition(() => {
        router.refresh();
      });
    }
  }

  return (
    <Panel
      title="Patient & consent"
      icon={<ShieldCheck aria-hidden />}
      hint="Who this case is about, and the consent on record."
    >
      <div className="space-y-4">
        <dl className="grid gap-x-4 gap-y-2 text-sm sm:grid-cols-2">
          <div>
            <dt className="text-xs text-muted-foreground">Patient</dt>
            <dd className="font-medium">
              {caseRecord.patient.fullName}{' '}
              <span className="font-mono text-[11px] text-muted-foreground">
                {caseRecord.patient.patientCode}
              </span>
            </dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">Age / gender</dt>
            <dd>
              {caseRecord.patient.age === null
                ? 'Age not recorded'
                : `${caseRecord.patient.age} ${
                    caseRecord.patient.ageUnit === 'months' ? 'months' : 'years'
                  }`}
              {caseRecord.patient.gender ? ` · ${caseRecord.patient.gender.toLowerCase()}` : ''}
            </dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">Phone</dt>
            <dd>{caseRecord.patient.phone ?? 'Not recorded'}</dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">Village / district</dt>
            <dd>
              {[caseRecord.patient.village, caseRecord.patient.district]
                .filter(Boolean)
                .join(', ') || 'Not recorded'}
            </dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">Language</dt>
            <dd>
              {languageLabel(caseRecord.preferredLanguage)} (
              {languageLabel(caseRecord.preferredLanguage, true)})
            </dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">Facility</dt>
            <dd className="inline-flex items-center gap-1.5">
              <Building2 className="size-3.5 text-muted-foreground" aria-hidden />
              {caseRecord.facility.name}
            </dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">Registered by</dt>
            <dd>
              {caseRecord.createdBy.fullName}{' '}
              <span className="text-xs text-muted-foreground">
                ({ROLE_LABELS[caseRecord.createdBy.roleKey as RoleKey] ?? caseRecord.createdBy.roleKey}
                {caseRecord.createdVia === 'HEALTH_WORKER' ||
                caseRecord.createdVia === 'HEALTH_WORKER_VOICE'
                  ? ', on the patient’s behalf'
                  : ''}
                )
              </span>
            </dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">Submitted</dt>
            <dd>{formatDateTime(caseRecord.submittedAt ?? caseRecord.createdAt)}</dd>
          </div>
        </dl>

        {/* ----------------------------------------------------------- consent -- */}
        <div className="rounded-xl border border-border bg-muted/30 p-4">
          <div className="flex flex-wrap items-center gap-2">
            <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              Consent
            </p>
            {consent?.given ? (
              <Badge tone="routine">Recorded</Badge>
            ) : (
              <Badge tone="warning">Not recorded</Badge>
            )}
            {consent?.withdrawnAt ? <Badge tone="urgent">Withdrawn</Badge> : null}
          </div>
          {consent ? (
            <>
              <p className="mt-1.5 text-sm">
                Given by <span className="font-medium">{consent.givenByName}</span> (
                {consent.relationship.replace(/_/g, ' ').toLowerCase()}) in{' '}
                {languageLabel(consent.language)} on {formatDateTime(consent.createdAt)}.
              </p>
              <details className="mt-2">
                <summary className="cursor-pointer text-xs font-medium text-primary">
                  View the exact consent text stored with this case
                </summary>
                <p className="mt-1.5 rounded-lg border border-border bg-card p-2.5 text-xs leading-relaxed text-muted-foreground">
                  {consent.consentText}
                </p>
                <p className="mt-1 font-mono text-[10px] text-muted-foreground">
                  version {consent.version}
                  {consent.checksum ? ` · checksum ${consent.checksum.slice(0, 16)}…` : ''}
                </p>
              </details>
            </>
          ) : (
            <p className="mt-1.5 text-sm text-muted-foreground">
              No consent row is attached to this case.
            </p>
          )}
        </div>

        {/* --------------------------------------------------- original words -- */}
        <div>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              <UserRound className="size-3.5" aria-hidden />
              What the patient reported
            </p>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-muted/60 px-2 py-0.5 text-[11px] font-medium text-muted-foreground">
              <Lock className="size-3" aria-hidden />
              Original — never modified
            </span>
          </div>

          {caseRecord.chiefComplaint ? (
            <p className="mt-1.5 text-sm">
              <span className="text-muted-foreground">Chief complaint:</span>{' '}
              <span className="font-medium">{caseRecord.chiefComplaint}</span>
            </p>
          ) : null}

          <figure className="relative mt-2 overflow-hidden rounded-xl border border-sky-200/80 bg-gradient-to-b from-sky-50/80 to-card p-4 pl-5 dark:border-sky-500/25 dark:from-sky-500/[0.09]">
            <span
              aria-hidden
              className="absolute inset-y-0 left-0 w-1 bg-gradient-to-b from-sky-400 to-sky-600 dark:from-sky-500 dark:to-sky-400"
            />
            <Quote className="mb-1.5 size-4 text-sky-500 dark:text-sky-400" aria-hidden />
            <blockquote className="whitespace-pre-wrap text-[0.9375rem] leading-relaxed text-foreground">
              {caseRecord.patientNarrative ?? 'No narrative was recorded for this case.'}
            </blockquote>
            <figcaption className="mt-3 flex flex-wrap items-center gap-2 border-t border-sky-200/70 pt-2.5 dark:border-sky-500/20">
              <Badge tone="review">
                {languageLabel(originalLanguage)} ({languageLabel(originalLanguage, true)})
              </Badge>
              <span className="text-[11px] text-muted-foreground">
                Recorded in the patient’s own language — stored exactly as given.
              </span>
            </figcaption>
          </figure>
        </div>

        {/* ------------------------------------------------ derived renderings -- */}
        <Tabs defaultValue="translation">
          <TabsList>
            <TabsTrigger value="translation">
              <Languages className="size-3.5" aria-hidden />
              Translation
            </TabsTrigger>
            <TabsTrigger value="summary">
              <Sparkles className="size-3.5" aria-hidden />
              Structured summary
            </TabsTrigger>
          </TabsList>

          <TabsContent value="translation" className="space-y-3">
            {translatedText ? (
              <div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-xs font-medium text-muted-foreground">
                    English rendering, stored beside the original
                    {translationModel ? ` · ${translationModel}` : ''}
                  </p>
                  <Badge tone="review">AI-assisted translation</Badge>
                </div>
                <p className="mt-1.5 whitespace-pre-wrap rounded-xl border border-border bg-muted/30 p-3.5 text-sm leading-relaxed">
                  {translatedText}
                </p>
                <p className="mt-1.5 text-[11px] leading-relaxed text-muted-foreground">
                  The original {languageLabel(originalLanguage)} text above is unchanged and remains
                  the authoritative record.
                </p>
              </div>
            ) : (
              <p className="rounded-xl border border-dashed border-border p-3.5 text-xs text-muted-foreground">
                No translation has been stored for this case.
              </p>
            )}

            {mayTranslate ? (
              aiAvailable ? (
                <div className="flex flex-wrap items-end gap-2 border-t border-border pt-3">
                  <Field label="Translate the narrative into" htmlFor="translate-language">
                    <Select
                      id="translate-language"
                      value={targetLanguage}
                      onChange={(event) => setTargetLanguage(event.target.value)}
                      className="w-52"
                    >
                      {LANGUAGE_CODES.map((code) => (
                        <option key={code} value={code}>
                          {languageLabel(code)}
                        </option>
                      ))}
                    </Select>
                  </Field>
                  <Button
                    variant="outline"
                    size="sm"
                    className="mb-0.5"
                    onClick={translate}
                    loading={isPending('translate')}
                  >
                    <Languages aria-hidden />
                    Translate (AI-assisted)
                  </Button>
                </div>
              ) : (
                <AiUnavailableNotice detail="Translation is unavailable right now. The original narrative is unaffected and remains fully readable." />
              )
            ) : null}
          </TabsContent>

          <TabsContent value="summary" className="space-y-2">
            {currentSummary ? (
              <>
                <AiAssistBanner label={AI_REVIEW_BANNER} />
                <p className="whitespace-pre-wrap rounded-xl border border-violet-200/80 bg-gradient-to-b from-violet-50/70 to-card p-3.5 text-sm leading-relaxed dark:border-violet-500/25 dark:from-violet-500/[0.09]">
                  {currentSummary.summaryText}
                </p>
                <p className="text-[11px] leading-relaxed text-muted-foreground">
                  Generated by {currentSummary.model ?? 'an AI model'}{' '}
                  {currentSummary.promptVersion ? `(prompt ${currentSummary.promptVersion})` : ''} from
                  the patient’s information, translations and report OCR text. It is an organisational
                  summary only — it is not a diagnosis and must be checked against the record.
                </p>
              </>
            ) : (
              <p className="rounded-xl border border-dashed border-border p-3.5 text-xs text-muted-foreground">
                No AI-generated summary exists for this case yet.
              </p>
            )}
          </TabsContent>
        </Tabs>

        <Alert tone="info" title="Nothing here replaces the original">
          The patient’s original words, the translation and the AI-generated summary are three
          separate, separately labelled records. Editing or regenerating one never changes another.
        </Alert>
      </div>
    </Panel>
  );
}
