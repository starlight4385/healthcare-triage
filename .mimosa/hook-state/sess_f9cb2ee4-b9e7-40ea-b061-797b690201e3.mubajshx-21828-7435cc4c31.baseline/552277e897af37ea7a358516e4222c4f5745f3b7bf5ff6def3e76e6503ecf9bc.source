'use client';

import * as React from 'react';
import { useRouter } from 'next/navigation';
import { AlertCircle, CheckCircle2, LogOut, Send } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Field, Textarea } from '@/components/ui/input';

/**
 * Patient portal client widgets.
 *
 * Deliberately tiny: the portal has no clinical actions, so the only two things
 * the browser has to do are sign out and answer a follow-up question.
 */

export function PortalSignOutButton() {
  const router = useRouter();
  const [signingOut, setSigningOut] = React.useState(false);

  async function signOut() {
    setSigningOut(true);
    try {
      await fetch('/api/auth/logout', { method: 'POST' });
    } catch {
      /* best effort — the cookie is cleared server-side */
    }
    router.push('/login');
    router.refresh();
  }

  return (
    <Button type="button" variant="outline" size="lg" loading={signingOut} onClick={signOut}>
      {!signingOut ? <LogOut className="size-4" aria-hidden /> : null}
      Sign out
    </Button>
  );
}

/**
 * In-page answer form for a pending follow-up question.
 *
 * Uses PATCH /api/cases/[id]/questions/[questionId] with `{ answer }` — the only
 * method the route exports. A failure (for example when the signed-in account
 * may not add information to a case) is explained in plain language rather than
 * silently discarded.
 */
export function FollowUpAnswerForm({
  caseId,
  questionId,
  disabled,
}: {
  caseId: string;
  questionId: string;
  disabled?: boolean;
}) {
  const router = useRouter();
  const [answer, setAnswer] = React.useState('');
  const [sending, setSending] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [sent, setSent] = React.useState(false);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (answer.trim().length < 1) {
      setError('Please write your answer before sending.');
      return;
    }
    setSending(true);
    setError(null);
    try {
      const response = await fetch(`/api/cases/${caseId}/questions/${questionId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ answer: answer.trim() }),
      });
      const payload = await response.json().catch(() => null);

      if (!response.ok || !payload?.ok) {
        if (response.status === 401) {
          router.push('/login');
          return;
        }
        if (response.status === 403) {
          setError(
            'Your answer could not be sent from this account. Please show this question to the health worker at your health centre.',
          );
        } else if (response.status === 409) {
          setError('This question has already been answered.');
        } else {
          setError(
            payload?.error?.message ??
              'We could not send your answer. Please try again, or tell the health worker at your centre.',
          );
        }
        return;
      }

      setSent(true);
      setAnswer('');
      router.refresh();
    } catch {
      setError('We could not reach the service. Please try again in a moment.');
    } finally {
      setSending(false);
    }
  }

  if (sent) {
    return (
      <p className="flex items-center gap-2.5 rounded-xl border border-emerald-200 bg-emerald-50 p-3.5 text-sm leading-relaxed text-emerald-900 dark:border-emerald-500/25 dark:bg-emerald-500/[0.09] dark:text-emerald-200">
        <CheckCircle2 className="size-4 shrink-0" aria-hidden />
        Thank you — your answer has been sent to the care team.
      </p>
    );
  }

  return (
    <form onSubmit={submit} className="space-y-3">
      <Field label="Your answer" htmlFor={`answer-${questionId}`}>
        <Textarea
          id={`answer-${questionId}`}
          className="min-h-28 text-base leading-relaxed"
          value={answer}
          onChange={(event) => setAnswer(event.target.value)}
          placeholder="Write your answer here…"
          disabled={disabled}
        />
      </Field>
      {error ? (
        <p
          role="alert"
          className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-xs font-medium leading-relaxed text-red-800 dark:border-red-500/25 dark:bg-red-500/[0.09] dark:text-red-200"
        >
          <AlertCircle className="mt-0.5 size-3.5 shrink-0" aria-hidden />
          {error}
        </p>
      ) : null}
      <Button type="submit" size="xl" className="w-full" loading={sending} disabled={disabled}>
        {!sending ? <Send className="size-5" aria-hidden /> : null}
        Send my answer
      </Button>
    </form>
  );
}
