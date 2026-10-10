'use client';

import * as React from 'react';
import { LANGUAGES } from '@/lib/constants';

/**
 * use-question-speech — the assistant's VOICE for asking follow-up questions.
 *
 * WHY THE BROWSER AND NOT MISTRAL: Mistral has no text-to-speech endpoint
 * (Voxtral is speech-to-text only), so asking aloud uses the built-in
 * `speechSynthesis` engine. It is free, works offline, and ships with Hindi,
 * Bengali, Tamil… voices on Windows and Android Chrome. Odia is often missing —
 * which is why every failure mode here is graceful: when the engine or a
 * matching voice is absent, `speak()` resolves immediately, `hasVoiceFor()`
 * returns false, and the UI keeps showing the question as text.
 *
 * REACT RULES THIS FILE ENCODES (both are lint ERRORS in this repo):
 *  - The voice list is an EXTERNAL STORE, read through
 *    `useSyncExternalStore` (same pattern as `theme-toggle.tsx`). Voices load
 *    asynchronously and `voiceschanged` announces them — there is no
 *    setState-inside-an-effect anywhere.
 *  - `speaking` / `speakingId` are written ONLY inside utterance event
 *    callbacks (`onstart` / `onend` / `onerror`) or from real user-event
 *    paths — never synchronously during render or inside an effect body.
 */

/** Stable empty array so the server snapshot never changes identity. */
const EMPTY_VOICES: SpeechSynthesisVoice[] = [];

// Module-level cache: `getVoices()` returns a fresh array on every call, and
// `useSyncExternalStore` requires a snapshot that is referentially stable
// between changes, so the array is cached and only replaced when the contents
// actually differ.
let cachedVoices: SpeechSynthesisVoice[] = EMPTY_VOICES;
let cacheInitialised = false;

function refreshVoiceCache(): void {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
  try {
    const list = window.speechSynthesis.getVoices();
    const changed =
      list.length !== cachedVoices.length ||
      list.some((voice, index) => voice !== cachedVoices[index]);
    if (changed) cachedVoices = list.slice();
  } catch {
    /* keep whatever cache we had */
  }
}

function getVoiceSnapshot(): SpeechSynthesisVoice[] {
  if (!cacheInitialised) {
    cacheInitialised = true;
    refreshVoiceCache();
  }
  return cachedVoices;
}

function getServerVoiceSnapshot(): SpeechSynthesisVoice[] {
  return EMPTY_VOICES;
}

function subscribeToVoices(onChange: () => void): () => void {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
    return () => {};
  }
  const synth = window.speechSynthesis;
  const handler = () => {
    refreshVoiceCache();
    onChange();
  };
  synth.addEventListener('voiceschanged', handler);
  // Voices are sometimes already present by subscribe time without a further
  // `voiceschanged` — re-check once so the first committed render is correct.
  refreshVoiceCache();
  return () => synth.removeEventListener('voiceschanged', handler);
}

function subscribeToNothing(): () => void {
  return () => {};
}

function isSpeechSupported(): boolean {
  return typeof window !== 'undefined' && 'speechSynthesis' in window;
}

function getServerUnsupported(): boolean {
  return false;
}

/**
 * Quality heuristic — deliberately light. "Natural"/"Neural"/"Google" voices
 * are the modern, higher-quality engines on Windows and Android; `localService`
 * voices are preferred LAST because the good ones are usually streamed or at
 * least newer than the old SAPI-style local voices.
 */
function voiceScore(voice: SpeechSynthesisVoice): number {
  const name = voice.name.toLowerCase();
  let score = 0;
  if (name.includes('natural')) score += 30;
  else if (name.includes('neural')) score += 22;
  if (name.includes('google')) score += 15;
  if (name.includes('premium') || name.includes('enhanced')) score += 10;
  if (!voice.localService) score += 2;
  return score;
}

function normaliseLangTag(tag: string): string {
  return tag.toLowerCase().replace(/_/g, '-');
}

/**
 * Resolve the best installed voice for a wizard language code (`'hi'` →
 * `'hi-IN'`): exact BCP-47 match first, then language-prefix match
 * (`'hi-IN'` matches `'hi'`), otherwise null.
 */
export function pickVoice(langCode: string): SpeechSynthesisVoice | null {
  if (!isSpeechSupported()) return null;
  const locale =
    (LANGUAGES as Record<string, { locale?: string } | undefined>)[langCode]?.locale ?? langCode;
  const target = normaliseLangTag(locale);
  const base = target.split('-')[0];
  if (!base) return null;

  const voices = getVoiceSnapshot();
  if (voices.length === 0) return null;

  const exact = voices.filter((voice) => normaliseLangTag(voice.lang) === target);
  const prefix = voices.filter((voice) => normaliseLangTag(voice.lang).split('-')[0] === base);
  const pool = exact.length > 0 ? exact : prefix;
  if (pool.length === 0) return null;

  let best = pool[0];
  for (const voice of pool) {
    if (voiceScore(voice) > voiceScore(best)) best = voice;
  }
  return best;
}

/** True when the device can actually speak this language out loud. */
export function hasVoiceFor(langCode: string): boolean {
  return pickVoice(langCode) !== null;
}

/**
 * Cross-instance coordination: several components can own a hook instance
 * (each question card does). `speechSynthesis.cancel()` — which every new
 * utterance starts with — stops the audio everywhere but does NOT reliably
 * fire `onend` on the cancelled utterance in every engine, so the previous
 * speaker would stay stuck on "Speaking…". Every instance therefore announces
 * itself and resets the others.
 */
type SpeakerListener = (speakerId: string) => void;
const speakerListeners = new Set<SpeakerListener>();

function announceSpeaker(speakerId: string): void {
  for (const listener of speakerListeners) listener(speakerId);
}

export interface QuestionSpeech {
  /** Installed voices (empty on the server and until the engine loads them). */
  voices: SpeechSynthesisVoice[];
  /** Whether this browser exposes `speechSynthesis` at all. */
  supported: boolean;
  /** True from utterance `onstart` until `onend`/`onerror`. */
  speaking: boolean;
  /** Identifier of the utterance currently being spoken, if any. */
  speakingId: string | null;
  /** Speak `text` in the given wizard language. Resolves when done — or
   *  immediately when speech is unavailable, the text is empty, or no voice
   *  matches the language (the UI then keeps the question as text). */
  speak: (text: string, langCode: string, onDone?: () => void) => Promise<void>;
  /** Cancel the current utterance and clear speaking state. */
  stop: () => void;
}

let utteranceSeq = 0;

export function useQuestionSpeech(): QuestionSpeech {
  const instanceId = React.useId();

  const voices = React.useSyncExternalStore(
    subscribeToVoices,
    getVoiceSnapshot,
    getServerVoiceSnapshot,
  );
  const supported = React.useSyncExternalStore(
    subscribeToNothing,
    isSpeechSupported,
    getServerUnsupported,
  );

  const [speaking, setSpeaking] = React.useState(false);
  const [speakingId, setSpeakingId] = React.useState<string | null>(null);

  const watchDogRef = React.useRef<number | null>(null);

  const clearWatchDog = React.useCallback(() => {
    if (watchDogRef.current !== null) {
      window.clearTimeout(watchDogRef.current);
      watchDogRef.current = null;
    }
  }, []);

  // Cross-instance reset: when another instance starts speaking, this one goes
  // quiet. The reset itself runs from another speak() call (a click handler or
  // an autoplay utterance) — never synchronously inside an effect body here.
  const handleOtherSpeaker = React.useCallback<SpeakerListener>(
    (speaker) => {
      if (speaker === instanceId) return;
      clearWatchDog();
      setSpeaking(false);
      setSpeakingId(null);
    },
    [instanceId, clearWatchDog],
  );

  React.useEffect(() => {
    speakerListeners.add(handleOtherSpeaker);
    return () => {
      speakerListeners.delete(handleOtherSpeaker);
    };
  }, [handleOtherSpeaker]);

  // Never leave the engine talking after the component goes away. No state
  // writes here — the component's state is dying with it.
  React.useEffect(() => {
    return () => {
      if (watchDogRef.current !== null) window.clearTimeout(watchDogRef.current);
      if (isSpeechSupported()) {
        try {
          window.speechSynthesis.cancel();
        } catch {
          /* engine already gone */
        }
      }
    };
  }, []);

  const stop = React.useCallback(() => {
    if (isSpeechSupported()) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        /* nothing was speaking */
      }
    }
    clearWatchDog();
    // The channel went quiet: every OTHER hook instance must also drop its
    // "Speaking…" state (cancel() does not reliably fire onend on engines).
    announceSpeaker(instanceId);
    // Deferred by a microtask: some engines fire `onend`/`onerror`
    // synchronously inside cancel(), and state resets must never run during
    // render or effect cleanup.
    queueMicrotask(() => {
      setSpeaking(false);
      setSpeakingId(null);
    });
  }, [instanceId, clearWatchDog]);

  const speak = React.useCallback(
    (text: string, langCode: string, onDone?: () => void): Promise<void> => {
      const trimmed = text.trim();
      const voice = trimmed ? pickVoice(langCode) : null;
      if (!trimmed || !voice) {
        // Graceful degradation: nothing was spoken — the question remains as
        // text and the caller's flow simply continues.
        onDone?.();
        return Promise.resolve();
      }

      const utteranceId = `speech-${(utteranceSeq += 1)}`;
      const locale =
        (LANGUAGES as Record<string, { locale?: string } | undefined>)[langCode]?.locale ??
        voice.lang;

      return new Promise<void>((resolve) => {
        const synth = window.speechSynthesis;
        synth.cancel(); // one voice at a time — also silences other cards

        const utterance = new SpeechSynthesisUtterance(trimmed);
        utterance.lang = locale;
        utterance.voice = voice;
        // Slightly slow: comprehension beats speed on a health questionnaire.
        utterance.rate = 0.95;
        utterance.pitch = 1;

        let settled = false;
        const settle = () => {
          if (settled) return;
          settled = true;
          clearWatchDog();
          setSpeaking(false);
          setSpeakingId(null);
          onDone?.();
          resolve();
        };

        utterance.onstart = () => {
          setSpeaking(true);
          setSpeakingId(utteranceId);
        };
        utterance.onend = settle;
        utterance.onerror = settle;

        // Some engines never fire `onend` (a long-standing Chromium bug when a
        // voice fails silently). A generous watchdog keeps the UI honest: it
        // assumes ~8 characters per second, far slower than real speech.
        const budget = Math.max(10_000, trimmed.length * 120);
        watchDogRef.current = window.setTimeout(settle, budget);

        announceSpeaker(instanceId); // reset every OTHER hook instance
        synth.speak(utterance);
      });
    },
    [instanceId, clearWatchDog],
  );

  return React.useMemo<QuestionSpeech>(
    () => ({ voices, supported, speaking, speakingId, speak, stop }),
    [voices, supported, speaking, speakingId, speak, stop],
  );
}
