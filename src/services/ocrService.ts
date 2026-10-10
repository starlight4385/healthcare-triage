import { MistralUnavailableError, isMistralConfigured, mistralInternals } from './mistralService';
import { isGroqConfigured, runGroqVisionOcr, GroqUnavailableError } from './groqService';
import { isGeminiConfigured, runGeminiDocumentOcr } from './geminiService';

/**
 * OCR SERVICE (Groq Qwen3.8-27B Vision / Mistral document understanding)
 * -----------------------------------------------------------------------
 * Pipeline stage: upload → validate → OCR → extract text → AI structures
 * it → display → human verification.
 *
 * Invariants enforced here:
 *  - The ORIGINAL document is never modified. OCR output is stored beside it.
 *  - Failure is reported, never papered over: a failed OCR yields an explicit
 *    status, and the UI shows "AI processing is temporarily unavailable.
 *    Please continue with manual review." The reviewer can still read the
 *    original file.
 */

export interface OcrPage {
  index: number;
  markdown: string;
  dimensions?: { dpi: number; height: number; width: number };
}

export interface OcrOutcome {
  status: 'SUCCESS' | 'FAILED' | 'UNAVAILABLE';
  model?: string;
  pages: OcrPage[];
  text: string;
  pageCount: number;
  errorCode?: string;
  errorMessage?: string;
  pagesProcessed?: number;
}

function buildDataUri(buffer: Buffer, mimeType: string): string {
  return `data:${mimeType};base64,${buffer.toString('base64')}`;
}

/**
 * Run OCR over a stored report file using Groq Qwen3.8-27b Vision (or Mistral fallback).
 */
export async function runOcr(
  buffer: Buffer,
  mimeType: string,
  options: { signal?: AbortSignal } = {},
): Promise<OcrOutcome> {
  // 1. For PDF documents, extract text directly using high-performance pdf-parse
  if (mimeType === 'application/pdf') {
    try {
      const { PDFParse } = await import('pdf-parse');
      const parser: any = new PDFParse(new Uint8Array(buffer));
      await parser.load();
      const extracted = await parser.getText();
      await parser.destroy();

      const text = extracted.text?.trim() ?? '';
      if (text.length > 0) {
        const pages = (extracted.pages ?? []).map((p: { text?: string }, idx: number) => ({
          index: idx,
          markdown: p.text || '',
        }));

        return {
          status: 'SUCCESS',
          model: 'pdf-parser',
          pages: pages.length > 0 ? pages : [{ index: 0, markdown: text }],
          text,
          pageCount: extracted.total ?? 1,
          pagesProcessed: extracted.total ?? 1,
        };
      }
    } catch (pdfErr) {
      console.warn('[ocrService] Local PDF extraction failed or empty, trying fallback:', pdfErr);
    }
  }

  // 2. Multimodal Document OCR using Google Gemini (supports both PDFs and images)
  if (isGeminiConfigured()) {
    try {
      const geminiOutcome = await runGeminiDocumentOcr(buffer, mimeType, options);
      if (geminiOutcome && geminiOutcome.text.trim().length > 0) {
        return {
          status: 'SUCCESS',
          model: geminiOutcome.model,
          pages: [{ index: 0, markdown: geminiOutcome.text }],
          text: geminiOutcome.text,
          pageCount: 1,
          pagesProcessed: 1,
        };
      }
    } catch (geminiErr) {
      console.warn('[ocrService] Gemini document OCR failed, trying fallback:', geminiErr);
    }
  }

  // 3. For image documents (JPEG, PNG, WebP), run Groq Qwen3.8-27b Vision OCR
  if (isGroqConfigured() && mimeType.startsWith('image/')) {
    try {
      const outcome = await runGroqVisionOcr(buffer, mimeType, options);
      if (!outcome.text.trim()) {
        return {
          status: 'FAILED',
          model: outcome.model,
          pages: [],
          text: '',
          pageCount: 0,
          errorCode: 'EMPTY_RESULT',
          errorMessage: 'OCR completed but no readable text was detected.',
        };
      }
      return {
        status: 'SUCCESS',
        model: outcome.model,
        pages: [{ index: 0, markdown: outcome.text }],
        text: outcome.text,
        pageCount: outcome.pageCount,
        pagesProcessed: outcome.pageCount,
      };
    } catch (error) {
      if (error instanceof GroqUnavailableError) {
        return {
          status: error.code === 'NOT_CONFIGURED' ? 'UNAVAILABLE' : 'FAILED',
          pages: [],
          text: '',
          pageCount: 0,
          errorCode: error.code,
          errorMessage: error.userMessage,
        };
      }
      return {
        status: 'FAILED',
        pages: [],
        text: '',
        pageCount: 0,
        errorCode: 'VISION_OCR_FAILED',
        errorMessage: String(error),
      };
    }
  }

  if (!isMistralConfigured()) {
    return {
      status: 'UNAVAILABLE',
      pages: [],
      text: '',
      pageCount: 0,
      errorCode: 'NOT_CONFIGURED',
      errorMessage:
        'AI processing is temporarily unavailable. Please continue with manual review.',
    };
  }

  const isPdf = mimeType === 'application/pdf';
  const document = isPdf
    ? { type: 'document_url' as const, document_url: buildDataUri(buffer, mimeType) }
    : { type: 'image_url' as const, image_url: buildDataUri(buffer, mimeType) };

  try {
    const response = await mistralInternals.mistralFetch('/ocr', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: mistralInternals.CONFIG.ocrModel,
        document,
        // Keep the response lean: we want text, not embedded page images.
        include_image_base64: false,
        extract_header: false,
        extract_footer: false,
      }),
      signal: options.signal,
    });

    const payload = (await response.json()) as {
      model?: string;
      pages?: OcrPage[];
      usage_info?: { pages_processed?: number };
    };

    const pages = (payload.pages ?? []).map((p) => ({
      index: p.index,
      markdown: p.markdown ?? '',
      dimensions: p.dimensions,
    }));

    const text = pages
      .sort((a, b) => a.index - b.index)
      .map((p) => p.markdown)
      .join('\n\n---\n\n')
      .trim();

    if (!text) {
      return {
        status: 'FAILED',
        model: payload.model,
        pages,
        text: '',
        pageCount: 0,
        errorCode: 'EMPTY_RESULT',
        errorMessage:
          'OCR completed but no readable text was found. The document may be a scan of poor quality or may contain no text.',
      };
    }

    return {
      status: 'SUCCESS',
      model: payload.model ?? mistralInternals.CONFIG.ocrModel,
      pages,
      text,
      pageCount: pages.length,
      pagesProcessed: payload.usage_info?.pages_processed,
    };
  } catch (error) {
    if (error instanceof MistralUnavailableError) {
      return {
        status: error.code === 'NOT_CONFIGURED' ? 'UNAVAILABLE' : 'FAILED',
        pages: [],
        text: '',
        pageCount: 0,
        errorCode: error.code,
        errorMessage: error.userMessage,
      };
    }
    return {
      status: 'FAILED',
      pages: [],
      text: '',
      pageCount: 0,
      errorCode: 'UNKNOWN',
      errorMessage:
        'AI processing is temporarily unavailable. Please continue with manual review.',
    };
  }
}
