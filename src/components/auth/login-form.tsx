'use client';

import * as React from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  AlertCircle,
  ChevronRight,
  HeartPulse,
  Loader2,
  LogIn,
  ShieldCheck,
  Stethoscope,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Field, Input } from '@/components/ui/input';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { useToast } from '@/components/ui/toast';
import { ROLE_ICON_KEY, navIcon } from '@/components/layout/nav-icons';
import { ROLE_LABELS, type RoleKey } from '@/lib/constants';
import { cn } from '@/lib/utils';

export interface DemoAccount {
  email: string;
  fullName: string;
  roleKey: RoleKey;
  facilityName: string | null;
}

/**
 * Sign-in card. `variant` only changes the words: patients and staff
 * authenticate through the exact same endpoint, and the server decides where
 * each role lands afterwards. The split is a clarity fix, not a security
 * boundary — the old page said "Staff sign in" while doctors, nurses AND
 * patients all used it.
 */
export function LoginForm({ variant }: { variant: 'patient' | 'staff' }) {
  const router = useRouter();
  const { toast } = useToast();

  const [email, setEmail] = React.useState('');
  const [password, setPassword] = React.useState('');
  const [error, setError] = React.useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = React.useState<Record<string, string[]>>({});
  const [loading, setLoading] = React.useState(false);

  const copy =
    variant === 'patient'
      ? {
          title: 'Patient sign in',
          icon: HeartPulse,
          description:
            'Sign in to follow your cases, see what happens next, and answer questions from your care team.',
          emailLabel: 'Email',
          emailPlaceholder: 'you@example.com',
        }
      : {
          title: 'Healthcare team sign in',
          icon: Stethoscope,
          description:
            'Use the account your facility issued. Access is limited to what your role permits.',
          emailLabel: 'Work email',
          emailPlaceholder: 'you@facility.health',
        };

  const TitleIcon = copy.icon;

  async function onSubmit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    setFieldErrors({});
    setLoading(true);
    try {
      const response = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password }),
      });
      const payload = await response.json().catch(() => null);

      if (!response.ok || !payload?.ok) {
        setError(payload?.error?.message ?? 'We could not sign you in. Please check your details.');
        if (payload?.error?.fieldErrors) setFieldErrors(payload.error.fieldErrors);
        return;
      }

      const role = payload.data?.user?.roleKey as RoleKey | undefined;
      toast({ title: `Signed in${role ? ` as ${ROLE_LABELS[role]}` : ''}`, tone: 'success' });
      router.replace(payload.data?.redirectTo ?? '/dashboard');
      router.refresh();
    } catch {
      setError('We could not reach the service. Please check the connection and try again.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <Card className="rounded-2xl shadow-md">
      <CardHeader className="gap-1.5 p-6 pb-2">
        <CardTitle className="flex items-center gap-2 text-base">
          <TitleIcon className="size-4 text-primary" aria-hidden />
          {copy.title}
        </CardTitle>
        <CardDescription>{copy.description}</CardDescription>
      </CardHeader>
      <CardContent className="p-6 pt-4">
        <form onSubmit={onSubmit} className="space-y-4" noValidate>
          {error ? (
            <div
              role="alert"
              className="flex items-start gap-2.5 rounded-xl border border-[var(--destructive)]/30 bg-[var(--destructive-subtle)] p-3.5 text-xs leading-relaxed text-[var(--destructive)]"
            >
              <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden />
              <span className="font-medium">{error}</span>
            </div>
          ) : null}

          <Field label={copy.emailLabel} htmlFor={`login-email-${variant}`} required error={fieldErrors.email?.[0]}>
            <Input
              id={`login-email-${variant}`}
              type="email"
              autoComplete="username"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder={copy.emailPlaceholder}
              aria-invalid={Boolean(fieldErrors.email)}
            />
          </Field>

          <Field label="Password" htmlFor={`login-password-${variant}`} required error={fieldErrors.password?.[0]}>
            <Input
              id={`login-password-${variant}`}
              type="password"
              autoComplete="current-password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              aria-invalid={Boolean(fieldErrors.password)}
            />
          </Field>

          <Button type="submit" size="lg" className="w-full bg-[image:var(--gradient-brand)]" loading={loading}>
            {!loading ? <LogIn aria-hidden /> : null}
            Sign in
          </Button>
        </form>

        <p className="mt-4 text-center text-xs text-muted-foreground">
          New here?{' '}
          <Link href="/signup" className="font-medium text-primary hover:underline">
            {variant === 'patient' ? 'Create a patient account' : 'Request a professional account'}
          </Link>
        </p>
      </CardContent>
    </Card>
  );
}

/**
 * One-click demo accounts. Rendered once per page (outside the patient/staff
 * tabs) because the demo spans every role. No password exists anywhere in
 * client code — the server verifies demo mode and issues the session.
 */
export function DemoLoginCard({ accounts }: { accounts: DemoAccount[] }) {
  const router = useRouter();
  const { toast } = useToast();
  const [error, setError] = React.useState<string | null>(null);
  const [pendingEmail, setPendingEmail] = React.useState<string | null>(null);

  async function demoSignIn(account: DemoAccount) {
    setError(null);
    setPendingEmail(account.email);
    try {
      const response = await fetch('/api/auth/demo-login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ role: account.roleKey, email: account.email }),
      });
      const payload = await response.json().catch(() => null);
      if (!response.ok || !payload?.ok) {
        throw new Error(payload?.error?.message ?? 'Demo sign-in is unavailable.');
      }
      toast({ title: `Signed in as ${ROLE_LABELS[account.roleKey]} (demo)`, tone: 'success' });
      router.replace(payload.data?.redirectTo ?? '/dashboard');
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Demo sign-in failed.');
      setPendingEmail(null);
    }
  }

  return (
    <Card className="rounded-2xl shadow-md">
      <CardHeader className="gap-1.5 p-6 pb-2">
        <CardTitle className="text-base">Demo login</CardTitle>
        <CardDescription>
          Synthetic accounts for exploring each role — patients and staff. Demo mode must be
          disabled in any real deployment.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-2 p-6 pt-4">
        {error ? (
          <p role="alert" className="text-xs font-medium text-[var(--destructive)]">
            {error}
          </p>
        ) : null}
        {accounts.map((account) => {
          const RoleIcon = navIcon(ROLE_ICON_KEY[account.roleKey]);
          const pending = pendingEmail === account.email;

          return (
            <button
              key={account.email}
              type="button"
              disabled={pendingEmail !== null}
              onClick={() => demoSignIn(account)}
              className="group flex w-full items-center gap-3 rounded-xl border border-card-border bg-card px-3.5 py-3 text-left shadow-xs transition-all duration-200 hover:-translate-y-px hover:border-[var(--ring)]/40 hover:bg-secondary/50 hover:shadow-md disabled:pointer-events-none disabled:opacity-60"
            >
              <span
                className={cn(
                  'flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary-subtle text-primary ring-1 ring-inset ring-[var(--ring)]/15 [&_svg]:size-4',
                  pending && 'animate-pulse',
                )}
              >
                <RoleIcon aria-hidden />
              </span>

              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-medium">
                  {ROLE_LABELS[account.roleKey]}
                </span>
                <span className="mt-0.5 block truncate text-xs text-muted-foreground">
                  {account.fullName}
                  {account.facilityName ? ` · ${account.facilityName}` : ''}
                </span>
              </span>

              {pending ? (
                <span className="flex shrink-0 items-center gap-1.5 text-xs font-medium text-primary">
                  <Loader2 className="size-3.5 animate-spin" aria-hidden />
                  Signing in…
                </span>
              ) : (
                <ChevronRight
                  className="size-4 shrink-0 text-muted-foreground transition-transform duration-200 group-hover:translate-x-0.5 group-hover:text-primary"
                  aria-hidden
                />
              )}
            </button>
          );
        })}

        <p className="flex items-start gap-2 pt-1 text-[11px] leading-relaxed text-muted-foreground">
          <ShieldCheck className="mt-0.5 size-3.5 shrink-0 text-[var(--success)]" aria-hidden />
          Selecting a role signs you in on the server. No password is sent from this page, and
          every demo sign-in is recorded in the audit log.
        </p>
      </CardContent>
    </Card>
  );
}
