import { MistralUnavailableError, isMistralConfigured, mistralInternals } from './mistralService';
import { isGroqConfigured, transcribeGroqAudio, GroqUnavailableError } from './groqService';
import { isGeminiConfigured, transcribeGeminiAudio } from './geminiService';

/**
 * SPEECH-TO-TEXT SERVICE (Gemini Multimodal / Groq Whisper / Mistral Voxtral)
 * ---------------------------------------------------------------------------
 * Voice flow from the spec:
 *   patient speaks → speech-to-text → language detection → translation if
 *   required → structuring → triage summary
 *
 * The original transcription is returned verbatim and stored alongside the
 * translation, so the transcript the patient actually spoke is never lost.
 */

export interface TranscriptionOutcome {
  status: 'SUCCESS' | 'FAILED' | 'UNAVAILABLE';
  text: string;
  detectedLanguage?: string | null;
  model?: string;
  errorCode?: string;
  errorMessage?: string;
}

export interface TranscribeOptions {
  /** ISO-639-1 hint, e.g. "hi". Improves accuracy when known. */
  language?: string;
  fileName?: string;
  signal?: AbortSignal;
}

export async function transcribeAudio(
  buffer: Buffer,
  mimeType: string,
  options: TranscribeOptions = {},
): Promise<TranscriptionOutcome> {
  // 1. Prefer Gemini Audio STT when configured
  if (isGeminiConfigured()) {
    try {
      const outcome = await transcribeGeminiAudio(buffer, mimeType, options);
      if (outcome && outcome.text.trim()) {
        return {
          status: 'SUCCESS',
          text: outcome.text.trim(),
          detectedLanguage: outcome.detectedLanguage,
          model: outcome.model,
        };
      }
    } catch (error) {
      console.warn('[speechService] Gemini audio transcription attempt failed, falling back:', error);
    }
  }

  // 2. Groq Whisper fallback when configured
  if (isGroqConfigured()) {
    try {
      const outcome = await transcribeGroqAudio(buffer, mimeType, options);
      if (!outcome.text) {
        return {
          status: 'FAILED',
          text: '',
          model: outcome.model,
          errorCode: 'EMPTY_TRANSCRIPT',
          errorMessage: 'No speech was recognised in the recording. Please try again or type the information instead.',
        };
      }
      return {
        status: 'SUCCESS',
        text: outcome.text,
        detectedLanguage: outcome.detectedLanguage,
        model: outcome.model,
      };
    } catch (error) {
      if (error instanceof GroqUnavailableError) {
        return {
          status: error.code === 'NOT_CONFIGURED' ? 'UNAVAILABLE' : 'FAILED',
          text: '',
          errorCode: error.code,
          errorMessage: error.code === 'NOT_CONFIGURED' ? error.userMessage : `Transcription failed: ${error.message}`,
        };
      }
      return {
        status: 'FAILED',
        text: '',
        errorCode: 'UNKNOWN',
        errorMessage: String(error),
      };
    }
  }

  if (!isMistralConfigured()) {
    return {
      status: 'UNAVAILABLE',
      text: '',
      errorCode: 'NOT_CONFIGURED',
      errorMessage:
        'AI processing is temporarily unavailable. Please continue with manual review.',
    };
  }

  try {
    const form = new FormData();
    const fileName = options.fileName ?? `recording.${guessExtension(mimeType)}`;
    // Buffer → Uint8Array keeps the multipart body portable across runtimes.
    form.append('file', new Blob([new Uint8Array(buffer)], { type: mimeType }), fileName);
    form.append('model', mistralInternals.CONFIG.audioModel);
    if (options.language) form.append('language', options.language);

    const response = await mistralInternals.mistralFetch('/audio/transcriptions', {
      method: 'POST',
      body: form,
      signal: options.signal,
    });

    const payload = (await response.json()) as {
      text?: string;
      language?: string | null;
      model?: string;
    };

    const text = (payload.text ?? '').trim();
    if (!text) {
      return {
        status: 'FAILED',
        text: '',
        model: payload.model,
        errorCode: 'EMPTY_TRANSCRIPT',
        errorMessage:
          'No speech was recognised in the recording. Please try again or type the information instead.',
      };
    }

    return {
      status: 'SUCCESS',
      text,
      detectedLanguage: payload.language ?? null,
      model: payload.model ?? mistralInternals.CONFIG.audioModel,
    };
  } catch (error) {
    if (error instanceof MistralUnavailableError) {
      return {
        status: error.code === 'NOT_CONFIGURED' ? 'UNAVAILABLE' : 'FAILED',
        text: '',
        errorCode: error.code,
        errorMessage:
          error.code === 'NOT_CONFIGURED'
            ? error.userMessage
            : `Transcription failed: ${error.message}`,
      };
    }
    return {
      status: 'FAILED',
      text: '',
      errorCode: 'UNKNOWN',
      errorMessage:
        'AI processing is temporarily unavailable. Please continue with manual review.',
    };
  }
}

function guessExtension(mimeType: string): string {
  const map: Record<string, string> = {
    'audio/mpeg': 'mp3',
    'audio/mp3': 'mp3',
    'audio/wav': 'wav',
    'audio/x-wav': 'wav',
    'audio/webm': 'webm',
    'video/webm': 'webm',
    'audio/ogg': 'ogg',
    'audio/mp4': 'm4a',
    'audio/m4a': 'm4a',
    'audio/x-m4a': 'm4a',
  };
  return map[mimeType] ?? 'webm';
}
