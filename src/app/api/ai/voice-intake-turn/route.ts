import 'server-only';

import { ok, failure, getClientIp } from '@/lib/api';
import { checkRateLimit } from '@/lib/rateLimit';
import {
  isGeminiConfigured,
  processVoiceIntakeTurn,
  type VoiceIntakeField,
  type VoiceIntakeTurnInput,
} from '@/services/geminiService';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  const clientIp = getClientIp(request) ?? 'anonymous';
  const limit = checkRateLimit(clientIp, {
    bucketName: 'ai-voice-turn',
    windowMs: 60 * 1000,
    maxRequests: 35,
  });
  if (!limit.allowed) {
    return failure(
      429,
      'RATE_LIMITED',
      `Too many voice turns. Please wait ${limit.resetInSeconds} seconds before speaking again.`,
      { details: { resetInSeconds: limit.resetInSeconds } },
    );
  }

  if (!isGeminiConfigured()) {
    return failure(503, 'AI_UNAVAILABLE', 'Gemini AI service is not configured.');
  }

  try {
    const contentType = request.headers.get('content-type') || '';
    let turnInput: VoiceIntakeTurnInput = {};

    if (contentType.includes('multipart/form-data')) {
      const formData = await request.formData();
      const action = (formData.get('action') as string) || 'turn';
      const language = (formData.get('language') as string) || 'en';
      const patientText = (formData.get('text') as string) || undefined;
      const audioFile = formData.get('audio') as File | null;
      const collectedRaw = formData.get('collected') as string | null;
      const historyRaw = formData.get('history') as string | null;
      const extractedRaw = formData.get('extractedFromDocs') as string | null;

      let collected: Partial<Record<VoiceIntakeField, string>> = {};
      let history: Array<{ role: 'user' | 'assistant'; content: string }> = [];
      let extractedFromDocs: Record<string, string> = {};

      if (collectedRaw) {
        try {
          collected = JSON.parse(collectedRaw);
        } catch {
          // ignore parsing error
        }
      }

      if (historyRaw) {
        try {
          history = JSON.parse(historyRaw);
        } catch {
          // ignore parsing error
        }
      }

      if (extractedRaw) {
        try {
          extractedFromDocs = JSON.parse(extractedRaw);
        } catch {
          // ignore parsing error
        }
      }

      let audioBuffer: Buffer | undefined = undefined;
      let audioMimeType: string | undefined = undefined;

      if (audioFile && audioFile.size > 0) {
        const arrayBuffer = await audioFile.arrayBuffer();
        audioBuffer = Buffer.from(arrayBuffer);
        audioMimeType = audioFile.type || 'audio/webm';
      }

      turnInput = {
        action: action as 'start' | 'turn',
        audioBuffer,
        audioMimeType,
        patientText,
        language,
        collected,
        history,
        extractedFromDocs,
      };
    } else {
      const json = await request.json().catch(() => ({}));
      turnInput = {
        action: json.action || 'turn',
        patientText: json.text,
        language: json.language || 'en',
        collected: json.collected || {},
        history: json.history || [],
        extractedFromDocs: json.extractedFromDocs || {},
      };
    }

    const result = await processVoiceIntakeTurn(turnInput);
    if (!result) {
      return failure(500, 'AI_ERROR', 'Unable to process voice turn.');
    }

    return ok(result);
  } catch (err: unknown) {
    console.error('Error in voice-intake-turn route:', err);
    return failure(500, 'AI_ERROR', err instanceof Error ? err.message : 'Unknown server error');
  }
}
