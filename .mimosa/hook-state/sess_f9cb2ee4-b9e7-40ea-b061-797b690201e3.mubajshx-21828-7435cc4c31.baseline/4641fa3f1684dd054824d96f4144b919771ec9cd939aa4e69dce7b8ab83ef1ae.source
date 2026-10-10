'use client';

import * as React from 'react';
import { useRouter } from 'next/navigation';
import { ClipboardCopy, MessageCircleQuestion, Plus, Send } from 'lucide-react';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Panel } from '@/components/ui/card';
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { AiUnavailableNotice, Alert, EmptyState } from '@/components/ui/feedback';
import { Field, Textarea } from '@/components/ui/input';
import { useCaseAction, type CaseViewer } from '@/components/case/use-case-action';
import { LANGUAGE_CODES, languageLabel, type ToneKey } from '@/lib/constants';
import { formatDateTime } from '@/lib/utils';
import type { CaseDetail } from '@/server/queries';

/**
 * FOLLOW-UP QUESTIONS
 * -------------------
 * Questions the AI assistant (or a person) proposed, each labelled with where
 * it came from, who it is for and which language it is written in.
 *
 * Two things this panel deliberately does NOT do:
 *   - it does not claim a question was "sent": the platform has no messaging
 *     channel, so asking happens in person or by phone. The platform records
 *     the ANSWER, which is the part that matters for the record.
 *   - it never rewrites an answered question. `PATCH .../questions/[questionId]`
 *     refuses to overwrite an existing answer, so a follow-up correction is
 *     made by recording a new question.
 */

const STATUS_META: Record<string, { label: string; tone: ToneKey }> = {
  PENDING: { label: 'Not yet answered', tone: 'neutral' },
  ASKED: { label: 'Asked — awaiting answer', tone: 'warning' },
  ANSWERED: { label: 'Answered', tone: 'routine' },
  DISMISSED: { label: 'Dismissed', tone: 'closed' },
};

type QuestionRow = CaseDetail['questions'][number];

export function QuestionsPanel({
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

  const [asking, setAsking] = React.useState<QuestionRow | null>(null);
  const [answer, setAnswer] = React.useState('');
  const [error, setError] = React.useState<string | null>(null);
  const [copied, setCopied] = React.useState(false);
  const [aiDown, setAiDown] = React.useState(!aiAvailable);

  const mayAnswer = viewer.capabilities.includes('case:add-information');
  const mayGenerate = viewer.capabilities.includes('ai:process');
  const questions = caseRecord.questions;
  const openCount = questions.filter((question) => question.status === 'PENDING').length;

  async function generateMore() {
    const body = LANGUAGE_CODES.includes(caseRecord.preferredLanguage as never)
      ? { language: caseRecord.preferredLanguage }
      : {};
    const result = await run({
      key: 'generate-questions',
      url: `/api/cases/${caseRecord.id}/follow-up-questions`,
      body,
      successMessage: 'AI-assisted questions generated',
      successDescription:
        'Only genuinely new questions were added. Questions already on the case were left untouched.',
      onError: (apiError) => {
        if (apiError.status === 503) setAiDown(true);
      },
    });
    if (result) router.refresh();
  }

  async function copyQuestion(question: string) {
    try {
      await navigator.clipboard.writeText(question);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  }

  async function saveAnswer() {
    if (!asking) return;
    setError(null);
    if (answer.trim().length === 0) {
      setError('Write the answer exactly as it was given.');
      return;
    }
    const result = await run({
      key: `answer-${asking.id}`,
      url: `/api/cases/${caseRecord.id}/questions/${asking.id}`,
      method: 'PATCH',
      body: { answer: answer.trim() },
      successMessage: 'Answer recorded',
      successDescription:
        'The question and answer were appended to the case note. The question itself is unchanged.',
      onError: (apiError) => setError(apiError.message),
    });
    if (result) {
      setAsking(null);
      setAnswer('');
      router.refresh();
    }
  }

  return (
    <Panel
      title="Follow-up questions"
      icon={<MessageCircleQuestion aria-hidden />}
      hint="Questions to put to the patient or a health worker, and the answers that came back."
      action={
        mayGenerate ? (
          <Button
            size="sm"
            variant="outline"
            className="no-print"
            disabled={aiDown}
            title={aiDown ? 'AI processing is currently unavailable' : 'Generate more questions'}
            onClick={generateMore}
            loading={isPending('generate-questions')}
          >
            <Plus aria-hidden />
            Generate more questions
          </Button>
        ) : null
      }
    >
      {aiDown && mayGenerate ? (
        <div className="mb-3">
          <AiUnavailableNotice detail="Question generation is unavailable right now. Questions already on the case remain available and can be asked and answered manually." />
        </div>
      ) : null}

      {questions.length === 0 ? (
        <EmptyState
          icon={<MessageCircleQuestion aria-hidden />}
          title="No follow-up questions yet"
          description={
            mayGenerate
              ? '“Generate more questions” asks the AI assistant to propose questions about the gaps in the case; each one is labelled AI-assisted and can be asked by a person.'
              : 'Nothing has been recorded here yet.'
          }
          className="border-0 bg-transparent px-0 py-4"
        />
      ) : (
        <ul className="space-y-2.5">
          {questions.map((question) => {
            const meta = STATUS_META[question.status] ?? {
              label: question.status,
              tone: 'neutral' as ToneKey,
            };
            const isOpen = question.status === 'PENDING' || question.status === 'ASKED';
            return (
              <li
                key={question.id}
                className="rounded-xl border border-card-border bg-card p-3.5 shadow-xs"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-semibold leading-snug">{question.question}</span>
                  <Badge tone={meta.tone}>{meta.label}</Badge>
                  {question.source === 'AI_ASSISTED' ? (
                    <Badge tone="referral" title="Proposed by AI-assisted processing — review it before use">
                      AI-assisted — verify
                    </Badge>
                  ) : (
                    <Badge tone="neutral">Recorded by a person</Badge>
                  )}
                </div>

                <p className="mt-1 text-[11px] text-muted-foreground">
                  For{' '}
                  {question.targetRole === 'HEALTH_WORKER'
                    ? 'a health worker at the facility'
                    : 'the patient'}{' '}
                  · asked in {languageLabel(question.language)} (
                  {languageLabel(question.language, true)}) · created{' '}
                  {formatDateTime(question.createdAt)}
                  {question.askedAt ? ` · first asked ${formatDateTime(question.askedAt)}` : ''}
                </p>

                {question.rationale ? (
                  <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                    <span className="font-medium text-foreground">Why it is asked:</span>{' '}
                    {question.rationale}
                  </p>
                ) : null}

                {question.answer ? (
                  <p className="mt-2 rounded-xl border border-[var(--success)]/30 bg-[var(--success-subtle)] p-2.5 text-xs leading-relaxed">
                    <span className="font-semibold">Answer:</span> {question.answer}
                    {question.answeredAt ? (
                      <span className="mt-0.5 block text-[10px] text-muted-foreground">
                        recorded {formatDateTime(question.answeredAt)}
                      </span>
                    ) : null}
                  </p>
                ) : null}

                {isOpen && mayAnswer ? (
                  <div className="no-print mt-2.5 flex flex-wrap items-center gap-1.5">
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        setAsking(question);
                        setAnswer('');
                        setError(null);
                        setCopied(false);
                      }}
                    >
                      <MessageCircleQuestion aria-hidden />
                      {question.status === 'ASKED' ? 'Record the answer' : 'Ask patient'}
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => copyQuestion(question.question)}
                    >
                      <ClipboardCopy aria-hidden />
                      {copied ? 'Copied' : 'Copy question'}
                    </Button>
                  </div>
                ) : null}

                {isOpen && !mayAnswer ? (
                  <p className="mt-2 text-[11px] leading-relaxed text-muted-foreground">
                    Your role does not record answers. A colleague who can add information will record
                    what the patient said.
                  </p>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}

      <p className="mt-3 text-[11px] leading-relaxed text-muted-foreground">
        {openCount > 0
          ? `${openCount} question${openCount === 1 ? '' : 's'} still open. `
          : ''}
        Answers are recorded once: an answered question cannot be overwritten, and questions are never
        deleted. If an answer needs correcting, record a new question.
      </p>
      {/* ------------------------------------------------------- ask/answer -- */}
      <Dialog open={asking !== null} onOpenChange={(open) => (open ? null : setAsking(null))}>
        <DialogContent size="lg">
          <DialogHeader>
            <DialogTitle>
              {asking?.status === 'ASKED' ? 'Record the answer' : 'Ask this question'}
            </DialogTitle>
            <DialogDescription>
              Put this question to{' '}
              {asking?.targetRole === 'HEALTH_WORKER'
                ? 'a health worker at the facility'
                : 'the patient'}
              {asking ? ` in ${languageLabel(asking.language)} (${languageLabel(asking.language, true)})` : ''}
              , then record exactly what they say. Asking happens in person or by phone — this
              platform records the answer, it does not send messages.
            </DialogDescription>
          </DialogHeader>
          <DialogBody className="space-y-3">
            {error ? <Alert tone="danger" title={error} /> : null}

            {asking ? (
              <div className="rounded-xl border border-border bg-muted/30 p-3.5">
                <p className="text-base font-medium leading-snug">{asking.question}</p>
                {asking.rationale ? (
                  <p className="mt-1 text-xs text-muted-foreground">{asking.rationale}</p>
                ) : null}
                <div className="mt-2">
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => copyQuestion(asking.question)}
                  >
                    <ClipboardCopy aria-hidden />
                    {copied ? 'Copied to clipboard' : 'Copy question'}
                  </Button>
                </div>
              </div>
            ) : null}

            {asking?.source === 'AI_ASSISTED' ? (
              <Alert tone="ai" title="This question was proposed by AI-assisted processing">
                Check that it is appropriate and clearly worded before you ask it. It is a question,
                not a finding.
              </Alert>
            ) : null}

            <Field
              label="Answer given"
              htmlFor="question-answer"
              required
              hint="Recorded verbatim and appended to the case note with your name, role and the time."
            >
              <Textarea
                id="question-answer"
                value={answer}
                onChange={(event) => setAnswer(event.target.value)}
                rows={4}
                maxLength={2000}
              />
            </Field>
          </DialogBody>
          <DialogFooter>
            <Button variant="outline" onClick={() => setAsking(null)}>
              Cancel
            </Button>
            <Button
              onClick={saveAnswer}
              loading={isPending(`answer-${asking?.id ?? ''}`)}
              disabled={answer.trim().length === 0}
            >
              <Send aria-hidden />
              Save answer
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Panel>
  );
}
