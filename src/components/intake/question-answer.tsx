'use client';

import * as React from 'react';
import { Check, Keyboard, Mic, Square, Volume2 } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/input';
import { Alert } from '@/components/ui/feedback';
import { AiGeneratedChip } from '@/components/ui/domain-badges';
import { useToast } from '@/components/ui/toast';
import { cn } from '@/lib/utils';
import { AI_UNAVAILABLE_MESSAGE } from '@/lib/constants';
import { hasVoiceFor, useQuestionSpeech } from './use-question-speech';

/**
 * QuestionAnswer — ONE follow-up question, asked ALOUD.
 *
 * The assistant speaks the question in the patient's chosen language (browser
 * `speechSynthesis` via `useQuestionSpeech`), and the patient answers by
 * TYPING or by SPEAKING — a per-question choice, not a device-wide one. The
 * question text stays visible in every case: audio supplements, never
 * replaces.
 *
 * Graceful degradation is a hard requirement:
 *  - no `speechSynthesis`  → the Listen button is not rendered;
 *  - no voice for the language → `speak()` resolves immediately, the text
 *    remains (the parent explains the situation once, above the list);
 *  - no microphone / permission denied → plain explanation, typing offered;
 *  - transcription 503 → the exact required AI-unavailable sentence and the
 *    card falls back to the typing controls.
 */

type AnswerMode = 'type' | 'speak';

interface TranscribeNotice {
  kind: 'ai-unavailable' | 'empty' | 'generic';
  detail?: string;
}

/** Minimal shape of a follow-up question row the card needs. */
export interface QuestionAnswerQuestion {
  id: string;
  question: string;
  /** English translation shown in brackets beside a non-English question. */
  questionEn?: string | null;
  language?: string | null;
  targetRole?: string | null;
  status: string;
  answer: string | null;
}

export interface QuestionAnswerProps {
  index: number;
  total: number;
  question: QuestionAnswerQuestion;
  /** Absent during the intake preview (step 5, before the case exists): the
   *  answer is then kept on the device and attached to the case by the
   *  wizard's final Send instead of being PATCHed here. */
  caseId?: string;
  /** The language the patient chose in step 1 — the source of truth for both
   *  the asking voice and the transcription request. */
  patientLanguage: string;
  /** It is this question's turn (drives autoplay and the highlight ring). */
  active: boolean;
  /** Master switch from the parent ("Read questions aloud"). */
  autoSpeak: boolean;
  /** Called after the answer is saved, so the parent can advance to the next
   *  pending question. */
  onAnswered: (questionId: string, answer: string) => void;
  /** Optional: the parent may react when this question starts being spoken
   *  (e.g. scroll it into view). Called from real speak paths only. */
  onSpeakingNext?: () => void;
}

// ------------------------------------------------- minimal recorder helpers --
// Duplicated on purpose: the wizard's step-4 recorder stays untouched, and this
// card owns a small, self-contained capture path of its own.

function pickAudioMimeType(): string {
  if (typeof window === 'undefined' || typeof window.MediaRecorder === 'undefined') return '';
  const candidates = [
    'audio/webm;codecs=opus',
    'audio/webm',
    'audio/ogg;codecs=opus',
    'audio/mp4',
  ];
  for (const type of candidates) {
    if (MediaRecorder.isTypeSupported(type)) return type;
  }
  return '';
}

function audioFileNameFor(mimeType: string): string {
  const base = mimeType || 'audio/webm';
  if (base.includes('ogg')) return 'answer.ogg';
  if (base.includes('mp4') || base.includes('m4a')) return 'answer.m4a';
  if (base.includes('mpeg') || base.includes('mp3')) return 'answer.mp3';
  if (base.includes('wav')) return 'answer.wav';
  return 'answer.webm';
}

/**
 * Browser capability probe for `MediaRecorder`, read through
 * `useSyncExternalStore` (server snapshot `null` = still checking) so there is
 * no hydration mismatch and no setState inside an effect.
 */
function subscribeToCapabilities(): () => void {
  return () => {};
}

function canRecordAudio(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.MediaRecorder !== 'undefined' &&
    typeof navigator !== 'undefined' &&
    Boolean(navigator.mediaDevices?.getUserMedia)
  );
}

function serverCapabilitySnapshot(): null {
  return null;
}

// ==================================================================== card ==

export function QuestionAnswer({
  index,
  total,
  question,
  caseId,
  patientLanguage,
  active,
  autoSpeak,
  onAnswered,
  onSpeakingNext,
}: QuestionAnswerProps) {
  const { toast } = useToast();
  const speech = useQuestionSpeech();

  const [mode, setMode] = React.useState<AnswerMode>('type');
  const [draft, setDraft] = React.useState('');
  const [savedAnswer, setSavedAnswer] = React.useState<string | null>(
    question.status === 'ANSWERED' ? (question.answer ?? '') : null,
  );
  const [saving, setSaving] = React.useState(false);
  const [saveError, setSaveError] = React.useState<string | null>(null);

  // --- speak mode -----------------------------------------------------------
  const recorderAvailable = React.useSyncExternalStore<boolean | null>(
    subscribeToCapabilities,
    canRecordAudio,
    serverCapabilitySnapshot,
  );
  const [recording, setRecording] = React.useState(false);
  const [elapsedSeconds, setElapsedSeconds] = React.useState(0);
  const [transcribing, setTranscribing] = React.useState(false);
  const [micNotice, setMicNotice] = React.useState<string | null>(null);
  const [transcribeNotice, setTranscribeNotice] = React.useState<TranscribeNotice | null>(null);
  const [heardTranscript, setHeardTranscript] = React.useState(false);

  const recorderRef = React.useRef<MediaRecorder | null>(null);
  const chunksRef = React.useRef<Blob[]>([]);
  const streamRef = React.useRef<MediaStream | null>(null);
  const timerRef = React.useRef<number | null>(null);

  // Never leave the microphone hot on navigation. No state writes here — the
  // component's state dies with it.
  React.useEffect(() => {
    return () => {
      if (timerRef.current !== null) window.clearInterval(timerRef.current);
      const recorder = recorderRef.current;
      if (recorder) {
        // Detach first: leaving the page must not fire a transcription request.
        recorder.onstop = null;
        recorder.ondataavailable = null;
        try {
          recorder.stop();
        } catch {
          /* already stopped */
        }
      }
      streamRef.current?.getTracks().forEach((track) => track.stop());
    };
  }, []);

  // --- autoplay: the assistant asks the question aloud once per activation --
  const spokenOnceRef = React.useRef<string | null>(null);
  const canSpeakThisLanguage = hasVoiceFor(patientLanguage);

  React.useEffect(() => {
    if (!active || !autoSpeak || !speech.supported) {
      spokenOnceRef.current = null; // re-arm for the next activation
      return;
    }
    if (spokenOnceRef.current === question.id) return; // a single time per activation
    // No matching voice yet (or ever): stay silent, keep the text. The guard is
    // NOT burned so a late-loading voice list can still ask the question.
    if (!canSpeakThisLanguage) return;
    spokenOnceRef.current = question.id;
    onSpeakingNext?.();
    void speech.speak(question.question, patientLanguage);
  }, [
    active,
    autoSpeak,
    speech,
    speech.supported,
    canSpeakThisLanguage,
    question.id,
    question.question,
    patientLanguage,
    onSpeakingNext,
  ]);

  function handleListenTap() {
    if (speech.speaking) {
      speech.stop();
      return;
    }
    onSpeakingNext?.();
    void speech.speak(question.question, patientLanguage);
  }

  // ----------------------------------------------------------------- record --

  function releaseCapture() {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
  }

  async function beginRecording() {
    setMicNotice(null);
    setTranscribeNotice(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;

      const mimeType = pickAudioMimeType();
      const recorder = mimeType
        ? new MediaRecorder(stream, { mimeType })
        : new MediaRecorder(stream);
      recorderRef.current = recorder;
      chunksRef.current = [];

      recorder.ondataavailable = (event: BlobEvent) => {
        if (event.data && event.data.size > 0) chunksRef.current.push(event.data);
      };
      recorder.onerror = () => {
        releaseCapture();
        try {
          recorder.stop();
        } catch {
          /* already stopped */
        }
        setRecording(false);
        setMicNotice('The recording stopped unexpectedly. Please try again, or type your answer.');
      };
      recorder.onstop = () => {
        const chunks = chunksRef.current;
        chunksRef.current = [];
        releaseCapture();
        setRecording(false);

        const type = recorder.mimeType || mimeType || 'audio/webm';
        const blob = new Blob(chunks, { type });
        if (blob.size === 0) {
          setMicNotice('Nothing was recorded. Please try again, or type your answer.');
          return;
        }
        void transcribe(blob);
      };

      setElapsedSeconds(0);
      recorder.start(1000);
      setRecording(true);
      // A recording indicator only needs to tick.
      timerRef.current = window.setInterval(() => {
        setElapsedSeconds((prev) => prev + 1);
      }, 1000);
    } catch (error) {
      releaseCapture();
      const name = error instanceof DOMException ? error.name : '';
      if (name === 'NotAllowedError' || name === 'SecurityError') {
        setMicNotice(
          'The microphone is blocked on this device. Allow the microphone in your browser settings and try again — or type your answer below. Typing works just as well.',
        );
      } else if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
        setMicNotice('No microphone was found on this device. Please type your answer instead — it works just as well.');
      } else {
        setMicNotice('We could not start the microphone. Please type your answer instead.');
      }
      setMode('type');
    }
  }

  function handleStopTap() {
    try {
      recorderRef.current?.stop();
    } catch {
      /* already stopped */
    }
  }

  async function transcribe(blob: Blob) {
    setTranscribing(true);
    setTranscribeNotice(null);
    try {
      const form = new FormData();
      form.append('audio', blob, audioFileNameFor(blob.type));
      // During the intake preview no case exists — the route then transcribes
      // statelessly and nothing is persisted server-side.
      if (caseId) form.append('caseId', caseId);
      form.append('language', patientLanguage);

      const response = await fetch('/api/ai/transcribe', { method: 'POST', body: form });
      const payload = await response.json().catch(() => null);

      if (!response.ok || !payload?.ok) {
        const code = payload?.error?.code as string | undefined;
        if (response.status === 503 || code === 'AI_UNAVAILABLE') {
          // Exactly the required wording — never an invented transcript.
          setTranscribeNotice({ kind: 'ai-unavailable' });
          setMode('type');
        } else {
          setTranscribeNotice({
            kind: 'generic',
            detail:
              payload?.error?.message ??
              'We could not turn the recording into text. You can type your answer instead.',
          });
        }
        return;
      }

      const text = String(payload.data?.text ?? '').trim();
      if (!text) {
        setTranscribeNotice({ kind: 'empty' });
        return;
      }

      // The transcript is a DRAFT: editable before it is saved.
      setDraft(text);
      setHeardTranscript(true);
      setSaveError(null);
    } catch {
      setTranscribeNotice({
        kind: 'generic',
        detail: 'We could not send the recording. You can type your answer instead.',
      });
    } finally {
      setTranscribing(false);
    }
  }

  // ------------------------------------------------------------------- save --

  async function saveAnswer() {
    const answer = draft.trim();
    if (!answer) {
      setSaveError('Please say or write your answer first — even a few words help.');
      return;
    }
    // Intake preview mode: no case exists yet, so the answer stays on the
    // device and is attached to the case by the wizard's final Send.
    if (!caseId) {
      setSavedAnswer(answer);
      setDraft('');
      setHeardTranscript(false);
      toast({ title: 'Answer noted — it will be sent when you finish', tone: 'success' });
      onAnswered(question.id, answer);
      return;
    }
    setSaving(true);
    setSaveError(null);
    try {
      const response = await fetch(`/api/cases/${caseId}/questions/${question.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ answer }),
      });
      const payload = await response.json().catch(() => null);
      if (!response.ok || !payload?.ok) {
        const fieldErrors = payload?.error?.fieldErrors as Record<string, string[]> | undefined;
        const fieldText = fieldErrors
          ? Object.values(fieldErrors)
              .flat()
              .filter(Boolean)
              .join(' ')
          : '';
        const message = payload?.error?.message ?? 'We could not save your answer. Please try again.';
        toast({
          title: message,
          description: fieldText || undefined,
          tone: 'error',
        });
        setSaveError(fieldText || message);
        return;
      }
      setSavedAnswer(answer);
      setDraft('');
      setHeardTranscript(false);
      toast({ title: 'Your answer was saved', tone: 'success' });
      onAnswered(question.id, answer);
    } catch {
      toast({
        title: 'We could not reach the service. Please try again.',
        tone: 'error',
      });
      setSaveError('We could not reach the service. Please try again.');
    } finally {
      setSaving(false);
    }
  }

  // ================================================================= render ==

  const speakOptionReady = recorderAvailable !== false;

  return (
    <li
      data-question-id={question.id}
      className={cn(
        'rounded-2xl border bg-card p-4 shadow-xs sm:p-5',
        savedAnswer
          ? 'border-emerald-200 dark:border-emerald-500/25'
          : active
            ? 'border-[var(--ring)]/60 ring-2 ring-[var(--ring)]/25'
            : 'border-card-border',
      )}
    >
      {/* ------------------------------------------------------- header row */}
      <div className="flex items-start justify-between gap-3">
        <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">
          Question {index} of {total}
        </p>
        {speech.supported ? (
          <Button
            type="button"
            size="sm"
            variant={speech.speaking ? 'default' : 'outline'}
            onClick={handleListenTap}
            disabled={!canSpeakThisLanguage}
            title={
              speech.speaking
                ? 'Stop audio playback'
                : 'Listen to this question spoken with Gemini AI Voice'
            }
            className="gap-1.5"
          >
            {speech.speaking ? (
              <>
                <Volume2 className="animate-pulse text-primary" aria-hidden />
                <Square className="size-3" aria-hidden />
                Stop
              </>
            ) : (
              <>
                <Volume2 className="text-primary" aria-hidden />
                Gemini Voice
              </>
            )}
          </Button>
        ) : null}
      </div>

      {/* The question is ALWAYS readable — audio supplements, never replaces.
          A non-English question carries its English translation in brackets,
          so a bilingual health worker can follow along; the translation is
          shown only, never spoken aloud. */}
      <p className="mt-2 text-lg font-medium leading-relaxed">{question.question}</p>

      {question.questionEn && question.questionEn !== question.question ? (
        <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">
          <span className="font-medium">(English:</span> {question.questionEn}
          <span className="font-medium">)</span>
        </p>
      ) : null}

      {speech.speaking ? (
        <p
          role="status"
          aria-live="polite"
          className="mt-2 flex items-center gap-2 text-xs font-medium text-primary"
        >
          <span className="size-1.5 animate-pulse rounded-full bg-primary" aria-hidden />
          Speaking…
        </p>
      ) : null}

      {/* ---------------------------------------------------------- notices */}
      {transcribeNotice?.kind === 'ai-unavailable' ? (
        <div className="mt-3 space-y-2">
          <Alert tone="warning" title={AI_UNAVAILABLE_MESSAGE}>
            This is usually brief — please wait a few seconds and try again, or type your answer
            instead. Nothing you said is lost.
          </Alert>
        </div>
      ) : transcribeNotice?.kind === 'empty' ? (
        <Alert tone="warning" title="We could not hear anything in that recording." className="mt-3">
          Please try speaking again, or type your answer instead.
        </Alert>
      ) : transcribeNotice?.kind === 'generic' ? (
        <Alert tone="warning" title={transcribeNotice.detail} className="mt-3" />
      ) : null}
      {micNotice ? (
        <Alert tone="warning" title="Microphone" className="mt-3">
          {micNotice}
        </Alert>
      ) : null}

      {/* ------------------------------------------------------ saved state */}
      {savedAnswer !== null ? (
        <div className="mt-3.5 flex items-start gap-2.5 rounded-xl border border-emerald-200 bg-emerald-50/70 p-3.5 dark:border-emerald-500/25 dark:bg-emerald-500/[0.08]">
          <span
            aria-hidden
            className="mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full bg-emerald-100 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300"
          >
            <Check className="size-3.5" />
          </span>
          <div className="min-w-0">
            <p className="text-[11px] font-semibold uppercase tracking-[0.06em] text-emerald-800 dark:text-emerald-200">
              Your answer was saved
            </p>
            <p className="mt-0.5 text-sm leading-relaxed">{savedAnswer}</p>
          </div>
        </div>
      ) : (
        <div className="mt-3.5 space-y-3">
          {/* ------------------------------------------- mode segmented control */}
          <div
            role="radiogroup"
            aria-label="How would you like to answer?"
            className="inline-flex items-center gap-0.5 rounded-lg border border-border bg-muted/40 p-0.5"
          >
            <button
              type="button"
              role="radio"
              aria-checked={mode === 'type'}
              onClick={() => setMode('type')}
              className={cn(
                'inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]',
                mode === 'type'
                  ? 'bg-card text-foreground shadow-xs'
                  : 'text-muted-foreground hover:text-foreground',
              )}
            >
              <Keyboard className="size-4" aria-hidden />
              Type
            </button>
            <button
              type="button"
              role="radio"
              aria-checked={mode === 'speak'}
              onClick={() => setMode('speak')}
              disabled={!speakOptionReady}
              title={speakOptionReady ? undefined : 'Recording is not available on this device.'}
              className={cn(
                'inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)] disabled:pointer-events-none disabled:opacity-50',
                mode === 'speak'
                  ? 'bg-card text-foreground shadow-xs'
                  : 'text-muted-foreground hover:text-foreground',
              )}
            >
              <Mic className="size-4" aria-hidden />
              Speak
            </button>
          </div>

          {/* ------------------------------------------------------- type mode */}
          {mode === 'type' ? (
            <div className="space-y-2">
              <Textarea
                aria-label={`Your answer to: ${question.question}`}
                className="min-h-20 text-base leading-relaxed"
                value={draft}
                maxLength={2000}
                onChange={(event) => {
                  setDraft(event.target.value);
                  setSaveError(null);
                }}
                placeholder="Write your answer…"
              />
              {saveError ? (
                <p role="alert" className="text-xs font-semibold text-red-700 dark:text-red-300">
                  {saveError}
                </p>
              ) : null}
              <Button
                type="button"
                size="lg"
                disabled={!draft.trim()}
                loading={saving}
                onClick={() => void saveAnswer()}
              >
                Save my answer
              </Button>
            </div>
          ) : (
            /* ------------------------------------------------------ speak mode */
            <div className="space-y-3">
              {recording ? (
                <div className="space-y-3 rounded-xl border border-red-200 bg-red-50/60 p-4 dark:border-red-500/25 dark:bg-red-500/[0.08]">
                  <div className="flex items-center gap-2 text-sm font-semibold text-red-700 dark:text-red-300">
                    <span className="size-2.5 animate-pulse rounded-full bg-red-600 dark:bg-red-400" aria-hidden />
                    Recording… {elapsedSeconds}s
                  </div>
                  <Button type="button" size="xl" variant="destructive" className="w-full" onClick={handleStopTap}>
                    <Square className="size-5" aria-hidden />
                    Stop and turn into text
                  </Button>
                </div>
              ) : transcribing ? (
                <div className="flex flex-col items-center gap-2 rounded-xl border border-card-border bg-muted/40 p-5">
                  <Button type="button" size="xl" loading>
                    Turning your words into text…
                  </Button>
                </div>
              ) : heardTranscript ? null : (
                <div className="flex flex-col items-center gap-2 py-1">
                  <button
                    type="button"
                    onClick={() => void beginRecording()}
                    aria-label="Press to speak your answer"
                    className="flex size-20 items-center justify-center rounded-full bg-[image:var(--gradient-brand)] text-primary-foreground shadow-md transition-all hover:brightness-[1.06] hover:shadow-lg active:translate-y-px focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--background)]"
                  >
                    <Mic className="size-8" aria-hidden />
                  </button>
                  <p className="text-xs text-muted-foreground">Press and speak your answer</p>
                </div>
              )}

              {heardTranscript && !recording && !transcribing ? (
                <div className="space-y-2 rounded-xl border border-violet-200/80 bg-violet-50/50 p-3.5 dark:border-violet-500/25 dark:bg-violet-500/[0.08]">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <AiGeneratedChip label="Heard by our assistant — you can correct it before saving" />
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      onClick={() => {
                        setHeardTranscript(false);
                        setMicNotice(null);
                        setTranscribeNotice(null);
                      }}
                    >
                      <Mic className="size-3.5" aria-hidden />
                      Record again
                    </Button>
                  </div>
                  <Textarea
                    aria-label="Your spoken answer, written out — please check and correct it"
                    className="min-h-20 text-base leading-relaxed"
                    value={draft}
                    maxLength={2000}
                    onChange={(event) => {
                      setDraft(event.target.value);
                      setSaveError(null);
                    }}
                    placeholder="What we heard appears here — you can correct it."
                  />
                  {saveError ? (
                    <p role="alert" className="text-xs font-semibold text-red-700 dark:text-red-300">
                      {saveError}
                    </p>
                  ) : null}
                  <Button
                    type="button"
                    size="lg"
                    disabled={!draft.trim()}
                    loading={saving}
                    onClick={() => void saveAnswer()}
                  >
                    Save my answer
                  </Button>
                </div>
              ) : null}

              {!recording && !transcribing ? (
                <p className="text-xs leading-relaxed text-muted-foreground">
                  You can also{' '}
                  <button
                    type="button"
                    onClick={() => setMode('type')}
                    className="font-semibold text-foreground underline underline-offset-2 hover:text-primary"
                  >
                    type your answer
                  </button>{' '}
                  — both work just as well.
                </p>
              ) : null}
            </div>
          )}
        </div>
      )}
    </li>
  );
}
