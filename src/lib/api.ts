import 'server-only';
import { NextResponse } from 'next/server';
import { ZodError, type ZodType } from 'zod';
import { AuthenticationError, AuthorizationError } from './auth';
import { AiUnavailableError } from '@/services/aiErrors';
import { MistralUnavailableError } from '@/services/mistralService';
import { GroqUnavailableError } from '@/services/groqService';

/**
 * API RESPONSE AND ERROR HANDLING
 * -------------------------------
 * One consistent JSON envelope so the frontend has a single code path:
 *
 *   success → { ok: true, data: ... }
 *   failure → { ok: false, error: { code, message, details? } }
 *
 * `withApi()` converts thrown errors into correct status codes. The spec
 * requires the UI to say "AI processing is temporarily unavailable. Please
 * continue with manual review." when Mistral is down — that message travels
 * through `MistralUnavailableError.userMessage` and never gets replaced by an
 * invented result.
 */

export type ApiSuccess<T> = { ok: true; data: T };
export type ApiFailure = {
  ok: false;
  error: { code: string; message: string; details?: unknown; fieldErrors?: Record<string, string[]> };
};
export type ApiResponse<T> = ApiSuccess<T> | ApiFailure;

export const ERROR_CODES = {
  BAD_REQUEST: 'BAD_REQUEST',
  VALIDATION_FAILED: 'VALIDATION_FAILED',
  UNAUTHORIZED: 'UNAUTHORIZED',
  FORBIDDEN: 'FORBIDDEN',
  NOT_FOUND: 'NOT_FOUND',
  CONFLICT: 'CONFLICT',
  PAYLOAD_TOO_LARGE: 'PAYLOAD_TOO_LARGE',
  UNSUPPORTED_MEDIA_TYPE: 'UNSUPPORTED_MEDIA_TYPE',
  INVALID_TRANSITION: 'INVALID_TRANSITION',
  AI_UNAVAILABLE: 'AI_UNAVAILABLE',
  RATE_LIMITED: 'RATE_LIMITED',
  INTERNAL: 'INTERNAL',
} as const;

export type ErrorCode = (typeof ERROR_CODES)[keyof typeof ERROR_CODES];

export class ApiError extends Error {
  readonly status: number;
  readonly code: ErrorCode;
  readonly details?: unknown;
  readonly fieldErrors?: Record<string, string[]>;

  constructor(
    status: number,
    code: ErrorCode,
    message: string,
    options: { details?: unknown; fieldErrors?: Record<string, string[]> } = {},
  ) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = options.details;
    this.fieldErrors = options.fieldErrors;
  }
}

export const badRequest = (message: string, details?: unknown) =>
  new ApiError(400, ERROR_CODES.BAD_REQUEST, message, { details });

export const notFound = (message = 'The requested record was not found.') =>
  new ApiError(404, ERROR_CODES.NOT_FOUND, message);

export const conflict = (message: string) => new ApiError(409, ERROR_CODES.CONFLICT, message);

export const forbidden = (message = 'Your role does not permit this action.') =>
  new ApiError(403, ERROR_CODES.FORBIDDEN, message);

export const invalidTransition = (message: string) =>
  new ApiError(409, ERROR_CODES.INVALID_TRANSITION, message);

export function ok<T>(data: T, init?: ResponseInit): NextResponse<ApiSuccess<T>> {
  return NextResponse.json({ ok: true as const, data }, init);
}

export function created<T>(data: T): NextResponse<ApiSuccess<T>> {
  return NextResponse.json({ ok: true as const, data }, { status: 201 });
}

export function failure(
  status: number,
  code: ErrorCode | string,
  message: string,
  extra: { details?: unknown; fieldErrors?: Record<string, string[]> } = {},
): NextResponse<ApiFailure> {
  return NextResponse.json(
    {
      ok: false as const,
      error: { code, message, ...extra },
    },
    { status },
  );
}

function zodToResponse(error: ZodError): NextResponse<ApiFailure> {
  const fieldErrors: Record<string, string[]> = {};
  for (const issue of error.issues) {
    const key = issue.path.join('.') || '_root';
    fieldErrors[key] = [...(fieldErrors[key] ?? []), issue.message];
  }
  return failure(422, ERROR_CODES.VALIDATION_FAILED, 'Please correct the highlighted fields.', {
    fieldErrors,
  });
}

/**
 * Wrap a route handler so it always returns the standard envelope and never
 * leaks a stack trace to the client.
 */
export function withApi<Args extends unknown[]>(
  handler: (...args: Args) => Promise<NextResponse>,
): (...args: Args) => Promise<NextResponse> {
  return async (...args: Args) => {
    try {
      return await handler(...args);
    } catch (error) {
      if (error instanceof ZodError) return zodToResponse(error);

      if (
        error instanceof AiUnavailableError ||
        error instanceof MistralUnavailableError ||
        error instanceof GroqUnavailableError ||
        (error as any)?.name === 'GroqUnavailableError' ||
        (error as any)?.name === 'MistralUnavailableError' ||
        (error as any)?.name === 'AiUnavailableError'
      ) {
        // 503 tells the client "try manual review", which is exactly the
        // required behaviour — no fabricated output.
        const userMsg =
          (error as any)?.userMessage ??
          'AI processing is temporarily unavailable. Please continue with manual review.';
        const code = (error as any)?.code ?? 'AI_UNAVAILABLE';
        return failure(503, ERROR_CODES.AI_UNAVAILABLE, userMsg, {
          details: { providerCode: code },
        });
      }

      if (error instanceof AuthenticationError) {
        return failure(401, ERROR_CODES.UNAUTHORIZED, error.message);
      }

      if (error instanceof AuthorizationError) {
        return failure(403, ERROR_CODES.FORBIDDEN, error.message, {
          details: { capability: error.capability },
        });
      }

      if (error instanceof ApiError) {
        return failure(error.status, error.code, error.message, {
          details: error.details,
          fieldErrors: error.fieldErrors,
        });
      }

      console.error('[api] unhandled error', error);
      return failure(
        500,
        ERROR_CODES.INTERNAL,
        'Something went wrong on our side. Please try again or continue with manual review.',
      );
    }
  };
}

/** Parse and validate a JSON body, raising a 422 with field-level errors. */
export async function parseBody<T>(request: Request, schema: ZodType<T>): Promise<T> {
  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    throw badRequest('Request body must be valid JSON.');
  }
  return schema.parse(raw);
}

/** Validate query-string parameters. */
export function parseQuery<T>(request: Request, schema: ZodType<T>): T {
  const url = new URL(request.url);
  const entries: Record<string, string | string[]> = {};
  for (const [key, value] of url.searchParams.entries()) {
    const existing = entries[key];
    if (existing === undefined) entries[key] = value;
    else if (Array.isArray(existing)) existing.push(value);
    else entries[key] = [existing, value];
  }
  return schema.parse(entries);
}

export function getClientIp(request: Request): string | null {
  const forwarded = request.headers.get('x-forwarded-for');
  if (forwarded) return forwarded.split(',')[0]?.trim() ?? null;
  return request.headers.get('x-real-ip');
}

export function getUserAgent(request: Request): string | null {
  return request.headers.get('user-agent');
}
