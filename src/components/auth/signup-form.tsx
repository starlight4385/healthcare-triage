'use client';

import * as React from 'react';
import Link from 'next/link';
import {
  AlertCircle,
  CheckCircle2,
  ShieldCheck,
  Stethoscope,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Field, Input, Select } from '@/components/ui/input';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { useToast } from '@/components/ui/toast';
import { LANGUAGE_CODES, LANGUAGES, TRIAGE_DISCLAIMER } from '@/lib/constants';
import { cn } from '@/lib/utils';

/**
 * Self-service registration, STAFF ONLY (since the 2026-10-09 workflow
 * change patients have no accounts). HEALTH_WORKER / NURSE / DOCTOR request
 * an account that waits, inactive, until a system administrator approves it.
 *
 * Medical Officer and System Administrator accounts are never created here —
 * the signup API refuses them, and the form says so plainly.
 */

type StaffRole = 'HEALTH_WORKER' | 'NURSE' | 'DOCTOR';

interface FacilityOption {
  id: string;
  name: string;
  type: string;
  district: string | null;
}

const STAFF_ROLE_OPTIONS: { value: StaffRole; label: string; hint: string }[] = [
  {
    value: 'HEALTH_WORKER',
    label: 'Health Worker',
    hint: 'Community health worker, ANM, camp volunteer — opens cases at intake',
  },
  {
    value: 'NURSE',
    label: 'Nurse',
    hint: 'Staff nurse, triage nurse — approves every case the health worker sends',
  },
  { value: 'DOCTOR', label: 'Doctor', hint: 'MBBS / medical officer at a facility' },
];

export function SignupForm() {
  const { toast } = useToast();

  const [form, setForm] = React.useState({
    fullName: '',
    email: '',
    password: '',
    confirm: '',
    preferredLanguage: 'en',
    phone: '',
    roleKey: 'HEALTH_WORKER' as StaffRole,
    facilityId: '',
    designation: '',
    registrationNo: '',
  });
  const [facilities, setFacilities] = React.useState<FacilityOption[] | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = React.useState<Record<string, string[]>>({});
  const [loading, setLoading] = React.useState(false);
  const [approvedPending, setApprovedPending] = React.useState<{
    facilityName: string | null;
  } | null>(null);

  function set<K extends keyof typeof form>(key: K, value: (typeof form)[K]) {
    setForm((prev) => ({ ...prev, [key]: value }));
  }

  // The facility list powers the professional form; it is public by design.
  React.useEffect(() => {
    if (facilities !== null) return;
    let cancelled = false;
    fetch('/api/public/facilities')
      .then((response) => response.json())
      .then((payload) => {
        if (!cancelled && payload?.ok) setFacilities(payload.data.facilities);
      })
      .catch(() => {
        /* the select shows its own empty message */
      });
    return () => {
      cancelled = true;
    };
  }, [facilities]);

  async function onSubmit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    setFieldErrors({});

    if (form.password !== form.confirm) {
      setFieldErrors({ confirm: ['The passwords do not match.'] });
      return;
    }

    setLoading(true);
    try {
      const response = await fetch('/api/auth/signup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          roleKey: form.roleKey,
          email: form.email,
          password: form.password,
          fullName: form.fullName,
          preferredLanguage: form.preferredLanguage,
          phone: form.phone || null,
          facilityId: form.facilityId || null,
          designation: form.designation || null,
          registrationNo: form.registrationNo || null,
        }),
      });
      const body = await response.json().catch(() => null);

      if (!response.ok || !body?.ok) {
        setError(body?.error?.message ?? 'We could not create the account. Please try again.');
        if (body?.error?.fieldErrors) setFieldErrors(body.error.fieldErrors);
        return;
      }

      if (body.data?.pendingApproval) {
        setApprovedPending({ facilityName: body.data.facilityName ?? null });
        return;
      }

      toast({ title: `Welcome, ${form.fullName}`, tone: 'success' });
    } catch {
      setError('We could not reach the service. Please check the connection and try again.');
    } finally {
      setLoading(false);
    }
  }

  if (approvedPending) {
    return (
      <Card className="rounded-2xl shadow-md">
        <CardHeader className="gap-1.5 p-6 pb-2">
          <CardTitle className="flex items-center gap-2 text-base">
            <CheckCircle2 className="size-4 text-[var(--success)]" aria-hidden />
            Request received
          </CardTitle>
          <CardDescription>
            Your professional account is waiting for approval.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3 p-6 pt-4 text-sm leading-relaxed text-muted-foreground">
          <p>
            A system administrator
            {approvedPending.facilityName ? ` at ${approvedPending.facilityName}` : ''} will
            review the request and activate the account. You will be able to sign in once it is
            approved.
          </p>
          <p className="text-xs">
            Every signup request is recorded in the audit log. Medical Officer and System
            Administrator accounts are created only by the administration team. Patients do not
            have accounts — a health worker opens a case on their behalf.
          </p>
          <Button asChild variant="outline" className="mt-2 w-full">
            <Link href="/login">Back to sign in</Link>
          </Button>
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="space-y-4">
      <Card className="rounded-2xl shadow-md">
        <CardHeader className="gap-1.5 p-6 pb-2">
          <CardTitle className="flex items-center gap-2 text-base">
            <Stethoscope className="size-4 text-primary" aria-hidden />
            Request a professional account
          </CardTitle>
          <CardDescription>
            The account is activated after approval by your facility administrator. Patients do
            not sign up — a health worker opens a case on their behalf at the facility.
          </CardDescription>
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

            <fieldset className="space-y-2">
              <legend className="mb-1.5 text-xs font-medium">Your role</legend>
              {STAFF_ROLE_OPTIONS.map((option) => {
                const active = form.roleKey === option.value;
                return (
                  <button
                    key={option.value}
                    type="button"
                    onClick={() => set('roleKey', option.value)}
                    aria-pressed={active}
                    className={cn(
                      'flex w-full items-center justify-between gap-2 rounded-xl border px-3.5 py-2.5 text-left transition-colors',
                      active
                        ? 'border-[var(--ring)]/50 bg-primary-subtle'
                        : 'border-card-border bg-card hover:bg-secondary/60',
                    )}
                  >
                    <span>
                      <span className="block text-sm font-medium">{option.label}</span>
                      <span className="block text-xs text-muted-foreground">{option.hint}</span>
                    </span>
                    {active ? (
                      <CheckCircle2 className="size-4 shrink-0 text-primary" aria-hidden />
                    ) : null}
                  </button>
                );
              })}
              <p className="text-[11px] leading-relaxed text-muted-foreground">
                Medical Officer and System Administrator accounts are created by the
                administration team — they cannot be requested here.
              </p>
            </fieldset>

            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Full name" htmlFor="signup-name" required error={fieldErrors.fullName?.[0]}>
                <Input
                  id="signup-name"
                  value={form.fullName}
                  onChange={(e) => set('fullName', e.target.value)}
                  autoComplete="name"
                  required
                />
              </Field>
              <Field label="Mobile number" htmlFor="signup-phone" error={fieldErrors.phone?.[0]}>
                <Input
                  id="signup-phone"
                  value={form.phone}
                  onChange={(e) => set('phone', e.target.value)}
                  autoComplete="tel"
                  placeholder="+91 …"
                />
              </Field>
            </div>

            <Field label="Email" htmlFor="signup-email" required error={fieldErrors.email?.[0]}>
              <Input
                id="signup-email"
                type="email"
                value={form.email}
                onChange={(e) => set('email', e.target.value)}
                autoComplete="email"
                required
              />
            </Field>

            <div className="grid gap-4 sm:grid-cols-2">
              <Field
                label="Password"
                htmlFor="signup-password"
                required
                hint="At least 8 characters."
                error={fieldErrors.password?.[0]}
              >
                <Input
                  id="signup-password"
                  type="password"
                  value={form.password}
                  onChange={(e) => set('password', e.target.value)}
                  autoComplete="new-password"
                  required
                />
              </Field>
              <Field label="Confirm password" htmlFor="signup-confirm" required error={fieldErrors.confirm?.[0]}>
                <Input
                  id="signup-confirm"
                  type="password"
                  value={form.confirm}
                  onChange={(e) => set('confirm', e.target.value)}
                  autoComplete="new-password"
                  required
                />
              </Field>
            </div>

            <Field label="Preferred language" htmlFor="signup-language">
              <Select
                id="signup-language"
                value={form.preferredLanguage}
                onChange={(e) => set('preferredLanguage', e.target.value)}
              >
                {LANGUAGE_CODES.map((code) => (
                  <option key={code} value={code}>
                    {LANGUAGES[code].label} ({LANGUAGES[code].native})
                  </option>
                ))}
              </Select>
            </Field>

            <Field
              label="Facility"
              htmlFor="signup-facility"
              required
              error={fieldErrors.facilityId?.[0]}
              hint="Where you work. The administrator of this facility approves your account."
            >
              <Select
                id="signup-facility"
                value={form.facilityId}
                onChange={(e) => set('facilityId', e.target.value)}
                required
              >
                <option value="">
                  {facilities === null ? 'Loading facilities…' : 'Select your facility'}
                </option>
                {(facilities ?? []).map((facility) => (
                  <option key={facility.id} value={facility.id}>
                    {facility.name}
                    {facility.district ? ` — ${facility.district}` : ''}
                  </option>
                ))}
              </Select>
            </Field>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Designation" htmlFor="signup-designation" error={fieldErrors.designation?.[0]}>
                <Input
                  id="signup-designation"
                  value={form.designation}
                  onChange={(e) => set('designation', e.target.value)}
                  placeholder="e.g. Staff Nurse, Community Health Worker"
                />
              </Field>
              <Field
                label="Registration number"
                htmlFor="signup-registration"
                error={fieldErrors.registrationNo?.[0]}
                hint="Professional council registration, if any."
              >
                <Input
                  id="signup-registration"
                  value={form.registrationNo}
                  onChange={(e) => set('registrationNo', e.target.value)}
                />
              </Field>
            </div>

            <Button
              type="submit"
              size="lg"
              className="w-full bg-[image:var(--gradient-brand)]"
              loading={loading}
            >
              Request account
            </Button>

            <p className="text-center text-xs text-muted-foreground">
              Already have an account?{' '}
              <Link href="/login" className="font-medium text-primary hover:underline">
                Sign in
              </Link>
            </p>
          </form>
        </CardContent>
      </Card>

      <p className="flex items-start gap-2 px-1 text-[11px] leading-relaxed text-muted-foreground">
        <ShieldCheck className="mt-0.5 size-3.5 shrink-0 text-[var(--success)]" aria-hidden />
        <span>{TRIAGE_DISCLAIMER}</span>
      </p>
    </div>
  );
}