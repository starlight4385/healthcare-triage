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
  return typeof window !== 'undefined' && (typeof Audio !== 'undefined' || 'speechSynthesis' in window);
}

function getServerUnsupported(): boolean {
  return true;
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

/** True when the application can speak this language out loud via Gemini AI Voice or browser synthesis. */
export function hasVoiceFor(langCode: string): boolean {
  void langCode;
  return true;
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
  const activeAudioRef = React.useRef<HTMLAudioElement | null>(null);

  const clearWatchDog = React.useCallback(() => {
    if (watchDogRef.current !== null) {
      window.clearTimeout(watchDogRef.current);
      watchDogRef.current = null;
    }
  }, []);

  // Cross-instance reset: when another instance starts speaking, this one goes quiet.
  const handleOtherSpeaker = React.useCallback<SpeakerListener>(
    (speaker) => {
      if (speaker === instanceId) return;
      if (activeAudioRef.current) {
        try {
          activeAudioRef.current.pause();
          activeAudioRef.current.currentTime = 0;
        } catch {
          /* paused */
        }
        activeAudioRef.current = null;
      }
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

  // Clean up audio and engine on unmount
  React.useEffect(() => {
    return () => {
      if (watchDogRef.current !== null) window.clearTimeout(watchDogRef.current);
      if (activeAudioRef.current) {
        try {
          activeAudioRef.current.pause();
          activeAudioRef.current.currentTime = 0;
        } catch {
          /* paused */
        }
        activeAudioRef.current = null;
      }
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        try {
          window.speechSynthesis.cancel();
        } catch {
          /* cancelled */
        }
      }
    };
  }, []);

  const stop = React.useCallback(() => {
    if (activeAudioRef.current) {
      try {
        activeAudioRef.current.pause();
        activeAudioRef.current.currentTime = 0;
      } catch {
        /* paused */
      }
      activeAudioRef.current = null;
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        /* nothing was speaking */
      }
    }
    clearWatchDog();
    announceSpeaker(instanceId);
    queueMicrotask(() => {
      setSpeaking(false);
      setSpeakingId(null);
    });
  }, [instanceId, clearWatchDog]);

  const speak = React.useCallback(
    async (text: string, langCode: string, onDone?: () => void): Promise<void> => {
      const trimmed = text.trim();
      if (!trimmed) {
        onDone?.();
        return;
      }

      stop();
      announceSpeaker(instanceId);

      const utteranceId = `speech-${(utteranceSeq += 1)}`;
      setSpeaking(true);
      setSpeakingId(utteranceId);

      let settled = false;
      const settle = () => {
        if (settled) return;
        settled = true;
        clearWatchDog();
        if (activeAudioRef.current) {
          activeAudioRef.current = null;
        }
        setSpeaking(false);
        setSpeakingId(null);
        onDone?.();
      };

      // 1. Try Gemini AI Voice (natural human clinical assistant audio)
      try {
        const audioUrl = `/api/ai/speech?text=${encodeURIComponent(trimmed)}&language=${encodeURIComponent(langCode)}`;
        const audio = new Audio(audioUrl);
        activeAudioRef.current = audio;

        await new Promise<void>((resolve, reject) => {
          audio.onended = () => resolve();
          audio.onerror = (e) => reject(e);

          const maxWait = Math.max(10_000, trimmed.length * 120);
          watchDogRef.current = window.setTimeout(() => {
            resolve();
          }, maxWait);

          audio.play().catch(reject);
        });

        settle();
        return;
      } catch (err) {
        console.warn('[useQuestionSpeech] Gemini AI Voice stream unavailable, trying browser speech fallback:', err);
      }

      // 2. Browser SpeechSynthesis Fallback
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        const voice = pickVoice(langCode);
        const synth = window.speechSynthesis;
        const utterance = new SpeechSynthesisUtterance(trimmed);
        const locale =
          (LANGUAGES as Record<string, { locale?: string } | undefined>)[langCode]?.locale ??
          voice?.lang ??
          'en-US';

        utterance.lang = locale;
        if (voice) utterance.voice = voice;
        utterance.rate = 0.95;
        utterance.pitch = 1;

        utterance.onend = settle;
        utterance.onerror = settle;

        const budget = Math.max(10_000, trimmed.length * 120);
        watchDogRef.current = window.setTimeout(settle, budget);

        synth.speak(utterance);
      } else {
        settle();
      }
    },
    [instanceId, clearWatchDog, stop],
  );

  return React.useMemo<QuestionSpeech>(
    () => ({ voices, supported, speaking, speakingId, speak, stop }),
    [voices, supported, speaking, speakingId, speak, stop],
  );
}
