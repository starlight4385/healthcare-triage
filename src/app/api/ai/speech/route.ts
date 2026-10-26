import 'server-only';
import { NextRequest, NextResponse } from 'next/server';
import { generateGeminiSpeech, isGeminiConfigured } from '@/services/geminiService';
import { getClientIp } from '@/lib/api';
import { checkRateLimit } from '@/lib/rateLimit';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * GET /api/ai/speech?text=...&language=...&voice=...
 *
 * Stream Gemini AI Voice audio directly as audio/wav.
 * Suitable for instant browser playback via `new Audio('/api/ai/speech?text=...')`.
 */
export async function GET(request: NextRequest) {
  const clientIp = getClientIp(request) ?? 'anonymous';
  const limit = checkRateLimit(clientIp, {
    bucketName: 'ai-speech',
    windowMs: 60 * 1000,
    maxRequests: 40,
  });
  if (!limit.allowed) {
    return NextResponse.json(
      { ok: false, error: 'Too many speech requests. Please wait a moment.' },
      { status: 429 },
    );
  }

  if (!isGeminiConfigured()) {
    return NextResponse.json(
      { ok: false, error: 'Gemini AI Voice is not configured.' },
      { status: 503 },
    );
  }

  const { searchParams } = new URL(request.url);
  const text = (searchParams.get('text') ?? '').trim();
  const language = (searchParams.get('language') ?? 'en').trim();
  const voice = (searchParams.get('voice') ?? 'Aoede').trim();

  if (!text) {
    return NextResponse.json(
      { ok: false, error: 'Text query parameter is required.' },
      { status: 400 },
    );
  }

  // Cap length to prevent unbounded generation
  const trimmedText = text.slice(0, 800);

  try {
    const result = await generateGeminiSpeech(trimmedText, {
      language,
      voiceName: voice,
    });

    if (!result || !result.audioBase64) {
      return NextResponse.json(
        { ok: false, error: 'Could not generate speech audio with Gemini.' },
        { status: 502 },
      );
    }

    const audioBuffer = Buffer.from(result.audioBase64, 'base64');

    return new NextResponse(audioBuffer, {
      status: 200,
      headers: {
        'Content-Type': result.mimeType || 'audio/wav',
        'Content-Length': audioBuffer.length.toString(),
        'Cache-Control': 'public, max-age=86400, stale-while-revalidate=43200',
      },
    });
  } catch (error) {
    console.error('[api/ai/speech] GET error:', error);
    return NextResponse.json(
      { ok: false, error: 'Failed to synthesize speech audio.' },
      { status: 500 },
    );
  }
}

/**
 * POST /api/ai/speech
 *
 * Body: { text: string, language?: string, voiceName?: string }
 * Returns JSON with audioBase64 and mimeType.
 */
export async function POST(request: NextRequest) {
  if (!isGeminiConfigured()) {
    return NextResponse.json(
      { ok: false, error: 'Gemini AI Voice is not configured.' },
      { status: 503 },
    );
  }

  try {
    const body = (await request.json().catch(() => ({}))) as {
      text?: string;
      language?: string;
      voiceName?: string;
    };

    const text = (body.text ?? '').trim();
    if (!text) {
      return NextResponse.json(
        { ok: false, error: 'Text parameter is required.' },
        { status: 400 },
      );
    }

    const result = await generateGeminiSpeech(text.slice(0, 800), {
      language: body.language,
      voiceName: body.voiceName,
    });

    if (!result) {
      return NextResponse.json(
        { ok: false, error: 'Speech generation failed.' },
        { status: 502 },
      );
    }

    return NextResponse.json({
      ok: true,
      audioBase64: result.audioBase64,
      mimeType: result.mimeType,
      model: result.model,
    });
  } catch (error) {
    console.error('[api/ai/speech] POST error:', error);
    return NextResponse.json(
      { ok: false, error: 'Failed to synthesize speech audio.' },
      { status: 500 },
    );
  }
}
