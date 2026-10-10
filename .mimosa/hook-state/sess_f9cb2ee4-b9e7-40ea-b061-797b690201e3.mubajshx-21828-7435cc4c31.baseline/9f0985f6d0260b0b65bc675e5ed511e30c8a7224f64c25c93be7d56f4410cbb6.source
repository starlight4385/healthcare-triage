/**
 * Client-side API helper.
 *
 * The whole application speaks one response envelope:
 *   success → { ok: true, data }
 *   failure → { ok: false, error: { code, message, fieldErrors? } }
 *
 * Unwrapping it here means every dialog handles a failure the same way and can
 * surface the server's field-level messages (including the 409 conflict message
 * that protects the last administrator account) instead of a generic error.
 */

export type ApiResult<T> =
  | { ok: true; data: T }
  | {
      ok: false;
      code: string;
      message: string;
      status: number;
      fieldErrors?: Record<string, string[]>;
    };

export async function apiRequest<T>(url: string, init: RequestInit = {}): Promise<ApiResult<T>> {
  try {
    const response = await fetch(url, {
      ...init,
      headers: {
        'Content-Type': 'application/json',
        ...(init.headers ?? {}),
      },
    });

    let payload: unknown = null;
    try {
      payload = await response.json();
    } catch {
      payload = null;
    }

    const envelope = payload as
      | { ok: true; data: T }
      | { ok: false; error?: { code?: string; message?: string; fieldErrors?: Record<string, string[]> } }
      | null;

    if (envelope && envelope.ok === true) {
      return { ok: true, data: envelope.data };
    }

    const error = envelope && envelope.ok === false ? envelope.error : undefined;
    return {
      ok: false,
      status: response.status,
      code: error?.code ?? 'INTERNAL',
      message:
        error?.message ??
        (response.ok
          ? 'The server returned an unexpected response.'
          : 'Something went wrong. Please try again.'),
      fieldErrors: error?.fieldErrors,
    };
  } catch {
    return {
      ok: false,
      status: 0,
      code: 'NETWORK',
      message: 'Could not reach the server. Check your connection and try again.',
    };
  }
}

/** First field error for a named field, if the server reported one. */
export function fieldError(
  result: { fieldErrors?: Record<string, string[]> } | null,
  field: string,
): string | undefined {
  return result?.fieldErrors?.[field]?.[0];
}
