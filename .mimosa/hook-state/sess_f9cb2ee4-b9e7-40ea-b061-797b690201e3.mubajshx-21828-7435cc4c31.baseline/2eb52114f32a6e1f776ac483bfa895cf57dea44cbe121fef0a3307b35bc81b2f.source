'use client';

import * as React from 'react';
import { useToast } from '@/components/ui/toast';
import { AI_UNAVAILABLE_MESSAGE } from '@/lib/constants';
import type { Capability } from '@/lib/permissions';

/**
 * ONE CLIENT-SIDE CALL PATH FOR EVERY CASE ACTION
 * -----------------------------------------------
 * Every mutation in the case workspace goes through `useCaseAction().run()`:
 *
 *  - it understands the API envelope (`{ok:true,data}` / `{ok:false,error}`),
 *  - it surfaces `error.message` and the field-level errors through the toast
 *    system, so a reviewer always sees WHY something was refused,
 *  - it shows the exact required copy when AI processing is unavailable
 *    (HTTP 503): "AI processing is temporarily unavailable. Please continue
 *    with manual review." — and never invents output to fill the gap,
 *  - it returns the typed `data` on success and `null` on failure, so callers
 *    only ever `router.refresh()` after a change actually happened.
 *
 * Dependency-free and typed: no data-fetching library, no stores.
 */

export interface CaseViewer {
  id: string;
  fullName: string;
  roleKey: string;
  capabilities: Capability[];
  facilityId: string | null;
  facilityName: string | null;
}

/** A facility staff member a case or follow-up can be assigned to. */
export interface StaffOption {
  id: string;
  fullName: string;
  roleKey: string;
  designation: string | null;
}

/** A facility that a referral can be addressed to. */
export interface FacilityOption {
  id: string;
  name: string;
  type: string;
  district?: string | null;
}

export interface ApiErrorInfo {
  status: number;
  code: string;
  message: string;
  fieldErrors?: Record<string, string[]>;
}

export interface RunOptions<T> {
  /** Identifies the in-flight action so buttons can show their own spinner. */
  key: string;
  url: string;
  method?: 'POST' | 'PATCH' | 'PUT' | 'DELETE';
  /** JSON body. Ignored when `formData` is supplied. */
  body?: unknown;
  formData?: FormData;
  /** Toast shown on success. Omit for a silent success. */
  successMessage?: string;
  successDescription?: string;
  onSuccess?: (data: T) => void;
  onError?: (error: ApiErrorInfo) => void;
}

export interface CaseActionHandle {
  run: <T>(options: RunOptions<T>) => Promise<T | null>;
  /** The key of the action currently in flight, if any. */
  pendingKey: string | null;
  isPending: (key: string) => boolean;
}

export function useCaseAction(): CaseActionHandle {
  const { toast } = useToast();
  const [pendingKey, setPendingKey] = React.useState<string | null>(null);

  const run = React.useCallback(
    async <T,>(options: RunOptions<T>): Promise<T | null> => {
      setPendingKey(options.key);
      try {
        const init: RequestInit = {
          method: options.method ?? 'POST',
          headers: { Accept: 'application/json' },
        };

        if (options.formData) {
          // Never set Content-Type for FormData — the browser adds the boundary.
          init.body = options.formData;
        } else if (options.body !== undefined) {
          (init.headers as Record<string, string>)['Content-Type'] = 'application/json';
          init.body = JSON.stringify(options.body);
        }

        const response = await fetch(options.url, init);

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

        if (!response.ok || !envelope || envelope.ok !== true) {
          const error = envelope && envelope.ok === false ? envelope.error : undefined;
          // 503 always carries the required copy, whatever the server sent.
          const message =
            response.status === 503
              ? AI_UNAVAILABLE_MESSAGE
              : (error?.message ??
                'Something went wrong on our side. Please try again or continue with manual review.');

          const fieldErrors = error?.fieldErrors;
          const fieldSummary = fieldErrors
            ? Object.entries(fieldErrors)
                .map(([field, messages]) => `${field.replace(/\./g, ' › ')}: ${messages.join(' ')}`)
                .join('  ')
            : undefined;

          toast({
            title: message,
            description: fieldSummary,
            tone: response.status === 503 ? 'warning' : 'error',
            duration: response.status === 503 ? 10000 : 9000,
          });

          options.onError?.({
            status: response.status,
            code: error?.code ?? `HTTP_${response.status}`,
            message,
            fieldErrors,
          });
          return null;
        }

        if (options.successMessage) {
          toast({
            title: options.successMessage,
            description: options.successDescription,
            tone: 'success',
          });
        }
        options.onSuccess?.(envelope.data);
        return envelope.data;
      } catch {
        toast({
          title: 'Could not reach the server',
          description:
            'Check the network connection. Nothing was changed — you can retry, or continue with manual review.',
          tone: 'error',
          duration: 9000,
        });
        options.onError?.({
          status: 0,
          code: 'NETWORK',
          message: 'Could not reach the server.',
        });
        return null;
      } finally {
        setPendingKey(null);
      }
    },
    [toast],
  );

  const isPending = React.useCallback((key: string) => pendingKey === key, [pendingKey]);

  return { run, pendingKey, isPending };
}

/** Flatten an API field-error map into one readable line. */
export function fieldErrorLine(fieldErrors?: Record<string, string[]>): string | undefined {
  if (!fieldErrors) return undefined;
  const line = Object.values(fieldErrors).flat().join(' ');
  return line.length > 0 ? line : undefined;
}
