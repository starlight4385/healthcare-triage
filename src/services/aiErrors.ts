/**
 * Shared AI Error definitions
 *
 * Ensures errors from any AI provider (Mistral, Groq, local, etc.)
 * are uniformly recognized across the API and degrade to HTTP 503
 * without leaking 500 unhandled errors.
 */

export type AiErrorCode =
  | 'NOT_CONFIGURED'
  | 'AUTH_FAILED'
  | 'RATE_LIMITED'
  | 'TIMEOUT'
  | 'NETWORK'
  | 'UPSTREAM_ERROR'
  | 'INVALID_RESPONSE'
  | 'SAFETY_BLOCKED';

export class AiUnavailableError extends Error {
  readonly code: string;
  readonly status?: number;

  constructor(code: string, message: string, status?: number) {
    super(message);
    this.name = 'AiUnavailableError';
    this.code = code;
    this.status = status;
  }

  get userMessage(): string {
    return 'AI processing is temporarily unavailable. Please continue with manual review.';
  }
}
