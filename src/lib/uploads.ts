import 'server-only';
import { createHash, randomUUID } from 'node:crypto';
import { mkdir, writeFile, readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import {
  ALLOWED_AUDIO_MIME,
  ALLOWED_UPLOAD_MIME,
  MAX_AUDIO_BYTES,
  MAX_UPLOAD_BYTES,
} from './constants';
import { ApiError, ERROR_CODES } from './api';

/**
 * FILE UPLOAD HANDLING
 * --------------------
 * Uploads are the most exposed part of the app, so validation happens in four
 * independent steps and nothing is written to disk until all of them pass:
 *
 *   1. size limit        — rejects oversized bodies before reading them
 *   2. MIME allow-list   — PDF / JPEG / PNG / WebP only
 *   3. magic-byte sniff  — the declared MIME must match the real file signature
 *   4. generated filename — the client's filename is never used as a path, which
 *      removes path-traversal and extension-confusion risk entirely
 *
 * Files are stored outside the public directory and served only through an
 * authenticated route (`/api/reports/[id]/file`), so a report can never be
 * fetched by guessing a URL.
 *
 * PATH SAFETY
 * The server always names stored files itself, as `<uuid>.<ext>`. Filenames are
 * never taken from user input. `safeStoredPath()` is the single gateway to the
 * filesystem: it allow-lists the name against a strict pattern, reduces it to a
 * basename, and then verifies the resolved absolute path is genuinely inside
 * the upload root before returning it. Anything else throws.
 */

export function getUploadDir(): string {
  if (process.env.VERCEL) {
    return '/tmp/uploads';
  }
  const configured = process.env.UPLOAD_DIR?.trim() || './uploads';
  return path.isAbsolute(configured) ? configured : path.join(process.cwd(), configured);
}

export function getMaxUploadBytes(): number {
  const mb = Number(process.env.MAX_UPLOAD_MB ?? '15');
  return Number.isFinite(mb) && mb > 0 ? Math.min(mb, 50) * 1024 * 1024 : MAX_UPLOAD_BYTES;
}

/**
 * The only filenames that may ever be read or written: a server-generated UUID
 * plus a known extension. Anything else is rejected outright rather than
 * sanitised, so no caller-controlled string reaches the filesystem.
 */
const SAFE_FILENAME =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(pdf|jpeg|jpg|png|webp|webm|mp3|wav|m4a|ogg)$/i;

/**
 * Resolve a stored filename to an absolute path inside the upload directory.
 * Throws unless the name is allow-listed and the result is contained.
 */
export function safeStoredPath(fileName: string): string {
  // 1. Allow-list first: reject separators, "..", drive letters, symlink names.
  if (typeof fileName !== 'string' || !SAFE_FILENAME.test(fileName)) {
    throw new ApiError(400, ERROR_CODES.BAD_REQUEST, 'Invalid file reference.');
  }

  const uploadRoot = path.resolve(getUploadDir());
  const base = path.basename(fileName);
  const target = path.resolve(uploadRoot, base);

  // 2. Containment: the resolved path must sit directly inside the upload root.
  if (!target.startsWith(uploadRoot + path.sep) || path.dirname(target) !== uploadRoot) {
    throw new ApiError(403, ERROR_CODES.FORBIDDEN, 'That file is not accessible.');
  }

  return target;
}

/** Magic-byte signatures for the formats we accept. */
const SIGNATURES: { mime: string; test: (b: Buffer) => boolean }[] = [
  { mime: 'application/pdf', test: (b) => b.subarray(0, 5).toString('latin1') === '%PDF-' },
  { mime: 'image/jpeg', test: (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  {
    mime: 'image/png',
    test: (b) =>
      b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47 && b[4] === 0x0d && b[5] === 0x0a,
  },
  {
    mime: 'image/webp',
    test: (b) =>
      b.subarray(0, 4).toString('latin1') === 'RIFF' &&
      b.subarray(8, 12).toString('latin1') === 'WEBP',
  },
];

function sniffMime(buffer: Buffer): string | null {
  for (const sig of SIGNATURES) {
    if (sig.test(buffer)) return sig.mime;
  }
  return null;
}

export interface StoredFile {
  /** Server-generated basename — the only value ever used to reopen the file. */
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  sha256: string;
  base64Data?: string;
}

/**
 * Validate an upload and return its bytes WITHOUT persisting anything — the
 * checks of `storeUpload` (size, MIME allow-list, magic-byte sniff) minus the
 * disk write. Used by stateless endpoints, such as the intake preview, that
 * read a file in memory and never keep it.
 */
export async function validateUpload(file: File): Promise<Buffer> {
  const limit = getMaxUploadBytes();

  if (file.size === 0) {
    throw new ApiError(400, ERROR_CODES.BAD_REQUEST, 'The uploaded file is empty.');
  }
  if (file.size > limit) {
    throw new ApiError(
      413,
      ERROR_CODES.PAYLOAD_TOO_LARGE,
      `That file is ${(file.size / 1024 / 1024).toFixed(1)} MB. The limit is ${(
        limit /
        1024 /
        1024
      ).toFixed(0)} MB — please upload a smaller file or a photo of the report.`,
    );
  }

  const declared = file.type || 'application/octet-stream';
  if (!ALLOWED_UPLOAD_MIME.includes(declared)) {
    throw new ApiError(
      415,
      ERROR_CODES.UNSUPPORTED_MEDIA_TYPE,
      'Only PDF, JPG, PNG and WebP files can be uploaded. Please convert the document or take a clear photo of it.',
    );
  }

  const buffer = Buffer.from(await file.arrayBuffer());

  const sniffed = sniffMime(buffer);
  if (!sniffed) {
    throw new ApiError(
      415,
      ERROR_CODES.UNSUPPORTED_MEDIA_TYPE,
      'This file does not appear to be a valid PDF or image. It may be corrupted or renamed.',
    );
  }
  if (sniffed !== declared) {
    throw new ApiError(
      415,
      ERROR_CODES.UNSUPPORTED_MEDIA_TYPE,
      'The file contents do not match its type. Please upload the original document.',
    );
  }

  return buffer;
}

/**
 * Validate and persist an uploaded report.
 * Throws a typed ApiError (415 / 413 / 400) so the route returns a clear,
 * actionable message instead of a generic failure.
 */
export async function storeUpload(file: File): Promise<StoredFile> {
  const buffer = await validateUpload(file);
  const sniffed = sniffMime(buffer);

  if (!sniffed) {
    throw new ApiError(
      415,
      ERROR_CODES.UNSUPPORTED_MEDIA_TYPE,
      'This file does not appear to be a valid PDF or image. It may be corrupted or renamed.',
    );
  }

  const extension = sniffed === 'application/pdf' ? 'pdf' : sniffed.slice('image/'.length);
  const fileName = `${randomUUID()}.${extension}`;

  await mkdir(getUploadDir(), { recursive: true });
  await writeFile(safeStoredPath(fileName), buffer);

  const base64Data = `data:${sniffed};base64,${buffer.toString('base64')}`;

  return {
    fileName,
    mimeType: sniffed,
    sizeBytes: buffer.length,
    sha256: createHash('sha256').update(buffer).digest('hex'),
    base64Data,
  };
}

/** Read a stored report back for OCR or for an authenticated download. */
export async function readStoredFile(fileName: string): Promise<Buffer> {
  const resolved = safeStoredPath(fileName);
  try {
    const info = await stat(resolved);
    if (info.isFile()) {
      return await readFile(resolved);
    }
  } catch {
    // If not present on local disk (e.g. serverless cold start on Vercel),
    // fallback to restoring from the database storagePath
  }

  try {
    const { prisma } = await import('./prisma');
    const report = await prisma.uploadedReport.findUnique({
      where: { fileName },
      select: { storagePath: true },
    });

    if (report?.storagePath && report.storagePath.startsWith('data:')) {
      const commaIndex = report.storagePath.indexOf(',');
      const base64 = report.storagePath.slice(commaIndex + 1);
      const buffer = Buffer.from(base64, 'base64');

      // Best effort cache write to disk
      try {
        await mkdir(path.dirname(resolved), { recursive: true });
        await writeFile(resolved, buffer);
      } catch {
        // Disk write cache is non-blocking
      }
      return buffer;
    }
  } catch (dbErr) {
    console.warn('[readStoredFile] Database fallback failed:', dbErr);
  }

  throw new ApiError(
    404,
    ERROR_CODES.NOT_FOUND,
    'The stored file could not be found. It may have been removed by the retention policy.',
  );
}

export interface AudioValidation {
  buffer: Buffer;
  mimeType: string;
}

export async function validateAudio(file: File): Promise<AudioValidation> {
  if (file.size === 0) {
    throw new ApiError(400, ERROR_CODES.BAD_REQUEST, 'No audio was recorded. Please try again.');
  }
  if (file.size > MAX_AUDIO_BYTES) {
    throw new ApiError(
      413,
      ERROR_CODES.PAYLOAD_TOO_LARGE,
      `The recording is ${(file.size / 1024 / 1024).toFixed(1)} MB. Please keep recordings under ${
        MAX_AUDIO_BYTES / 1024 / 1024
      } MB.`,
    );
  }

  const declared = file.type || 'audio/webm';
  // Browsers are inconsistent about audio MIME types; accept the audio family
  // (MediaRecorder reports webm as video/*), never documents or executables.
  const looksLikeAudio =
    ALLOWED_AUDIO_MIME.includes(declared) ||
    declared.startsWith('audio/') ||
    declared.startsWith('video/webm');

  if (!looksLikeAudio) {
    throw new ApiError(
      415,
      ERROR_CODES.UNSUPPORTED_MEDIA_TYPE,
      'That file is not a supported audio recording.',
    );
  }

  return { buffer: Buffer.from(await file.arrayBuffer()), mimeType: declared };
}

/** Content-Disposition that is safe for a user-supplied display name. */
export function contentDisposition(originalName: string, inline: boolean): string {
  const fallback = originalName.replace(/[^\w.\- ]+/g, '_').slice(0, 120) || 'report';
  return `${inline ? 'inline' : 'attachment'}; filename="${fallback}"; filename*=UTF-8''${encodeURIComponent(
    originalName,
  )}`;
}
