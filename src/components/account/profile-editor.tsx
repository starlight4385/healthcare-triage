'use client';

import * as React from 'react';
import { useRouter } from 'next/navigation';
import { AlertCircle, BadgeCheck, CheckCircle2, KeyRound, Save } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Field, Input, Select } from '@/components/ui/input';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { useToast } from '@/components/ui/toast';
import { LANGUAGE_CODES, LANGUAGES, ROLE_LABELS, type RoleKey } from '@/lib/constants';

/**
 * Shared profile editor. Fetches the signed-in user from /api/auth/me, lets
 * them edit the fields their role owns, and (optionally) change their
 * password. Patient-only fields and staff-only fields are each rendered only
 * for the matching role; the server enforces the same split.
 */
export interface ProfileUser {
  id: string;
  email: string;
  fullName: string;
  roleKey: RoleKey;
  facilityId: string | null;
  facilityName: string | null;
  designation: string | null;
  preferredLanguage: string;
  isDemoUser: boolean;
}

export interface ProfilePatient {
  id: string;
  patientCode: string;
  fullName: string;
  age: number | null;
  ageUnit: string;
  gender: string | null;
  phone: string | null;
  village: string | null;
  district: string | null;
  state: string | null;
  preferredLanguage: string;
}

export function ProfileEditor() {
  const router = useRouter();
  const { toast } = useToast();

  const [loading, setLoading] = React.useState(true);
  const [user, setUser] = React.useState<ProfileUser | null>(null);
  const [patient, setPatient] = React.useState<ProfilePatient | null>(null);
  const [form, setForm] = React.useState({
    fullName: '',
    phone: '',
    preferredLanguage: 'en',
    designation: '',
    age: '',
    ageUnit: 'years',
    gender: '',
    village: '',
    district: '',
    state: '',
  });
  const [saving, setSaving] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = React.useState<Record<string, string[]>>({});

  const [passwordForm, setPasswordForm] = React.useState({
    currentPassword: '',
    newPassword: '',
    confirm: '',
  });
  const [passwordSaving, setPasswordSaving] = React.useState(false);
  const [passwordError, setPasswordError] = React.useState<string | null>(null);

  function set<K extends keyof typeof form>(key: K, value: (typeof form)[K]) {
    setForm((prev) => ({ ...prev, [key]: value }));
  }

  React.useEffect(() => {
    let cancelled = false;
    fetch('/api/auth/me')
      .then((response) => response.json())
      .then((payload) => {
        if (cancelled || !payload?.ok) return;
        const u = payload.data.user as ProfileUser;
        const p = (payload.data.patientProfile ?? null) as ProfilePatient | null;
        setUser(u);
        setPatient(p);
        setForm({
          fullName: u.fullName,
          phone: p?.phone ?? '',
          preferredLanguage: u.preferredLanguage ?? 'en',
          designation: u.designation ?? '',
          age: p?.age == null ? '' : String(p.age),
          ageUnit: p?.ageUnit ?? 'years',
          gender: p?.gender ?? '',
          village: p?.village ?? '',
          district: p?.district ?? '',
          state: p?.state ?? '',
        });
        setLoading(false);
      })
      .catch(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
  }, []);

  const isPatient = user?.roleKey === 'PATIENT';

  async function saveProfile(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    setFieldErrors({});
    setSaving(true);
    try {
      const payload = isPatient
        ? {
            fullName: form.fullName,
            phone: form.phone || null,
            preferredLanguage: form.preferredLanguage,
            age: form.age === '' ? null : Number(form.age),
            ageUnit: form.ageUnit,
            gender: form.gender || null,
            village: form.village || null,
            district: form.district || null,
            state: form.state || null,
          }
        : {
            fullName: form.fullName,
            phone: form.phone || null,
            preferredLanguage: form.preferredLanguage,
            designation: form.designation || null,
          };

      const response = await fetch('/api/auth/me', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const body = await response.json().catch(() => null);
      if (!response.ok || !body?.ok) {
        setError(body?.error?.message ?? 'We could not save your profile.');
        if (body?.error?.fieldErrors) setFieldErrors(body.error.fieldErrors);
        return;
      }
      toast({ title: 'Profile saved', tone: 'success' });
      router.refresh();
    } catch {
      setError('We could not reach the service. Please try again.');
    } finally {
      setSaving(false);
    }
  }

  async function changePassword(event: React.FormEvent) {
    event.preventDefault();
    setPasswordError(null);
    if (passwordForm.newPassword !== passwordForm.confirm) {
      setPasswordError('The new passwords do not match.');
      return;
    }
    setPasswordSaving(true);
    try {
      const response = await fetch('/api/auth/me/password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(passwordForm),
      });
      const body = await response.json().catch(() => null);
      if (!response.ok || !body?.ok) {
        setPasswordError(body?.error?.message ?? 'We could not change the password.');
        return;
      }
      toast({ title: 'Password changed', tone: 'success' });
      setPasswordForm({ currentPassword: '', newPassword: '', confirm: '' });
    } catch {
      setPasswordError('We could not reach the service. Please try again.');
    } finally {
      setPasswordSaving(false);
    }
  }

  if (loading) {
    return (
      <div className="space-y-3">
        <div className="h-40 animate-pulse rounded-xl bg-muted" />
        <div className="h-64 animate-pulse rounded-xl bg-muted" />
      </div>
    );
  }

  if (!user) {
    return (
      <p role="alert" className="text-sm text-destructive">
        We could not load your profile. Please reload the page.
      </p>
    );
  }

  return (
    <div className="space-y-5">
      {/* Identity card: who this account is, at a glance. */}
      <Card className="rounded-2xl shadow-md">
        <CardContent className="flex flex-wrap items-center gap-4 p-6">
          <span className="flex size-14 shrink-0 items-center justify-center rounded-2xl bg-[image:var(--gradient-brand)] text-lg font-semibold text-primary-foreground shadow-sm">
            {user.fullName
              .split(' ')
              .map((part) => part[0])
              .slice(0, 2)
              .join('')
              .toUpperCase()}
          </span>
          <div className="min-w-0 flex-1">
            <p className="truncate text-base font-semibold">{user.fullName}</p>
            <p className="truncate text-sm text-muted-foreground">{user.email}</p>
            <p className="mt-1 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
              <span className="inline-flex items-center gap-1 rounded-full bg-primary-subtle px-2 py-0.5 font-medium text-primary">
                <BadgeCheck className="size-3" aria-hidden />
                {ROLE_LABELS[user.roleKey]}
              </span>
              {user.facilityName ? <span>{user.facilityName}</span> : null}
              {patient ? <span className="font-mono">{patient.patientCode}</span> : null}
            </p>
          </div>
        </CardContent>
      </Card>

      <Card className="rounded-2xl shadow-md">
        <CardHeader className="gap-1.5 p-6 pb-2">
          <CardTitle className="text-base">Your details</CardTitle>
          <CardDescription>
            {isPatient
              ? 'These details prefill your intake automatically, so you never retype them.'
              : 'Contact and role details shown to your facility team.'}
          </CardDescription>
        </CardHeader>
        <CardContent className="p-6 pt-4">
          <form onSubmit={saveProfile} className="space-y-4" noValidate>
            {error ? (
              <div
                role="alert"
                className="flex items-start gap-2.5 rounded-xl border border-[var(--destructive)]/30 bg-[var(--destructive-subtle)] p-3.5 text-xs leading-relaxed text-[var(--destructive)]"
              >
                <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden />
                <span className="font-medium">{error}</span>
              </div>
            ) : null}

            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Full name" htmlFor="profile-name" required error={fieldErrors.fullName?.[0]}>
                <Input
                  id="profile-name"
                  value={form.fullName}
                  onChange={(e) => set('fullName', e.target.value)}
                  required
                />
              </Field>
              <Field label="Mobile number" htmlFor="profile-phone" error={fieldErrors.phone?.[0]}>
                <Input
                  id="profile-phone"
                  value={form.phone}
                  onChange={(e) => set('phone', e.target.value)}
                  autoComplete="tel"
                />
              </Field>
            </div>

            <Field label="Preferred language" htmlFor="profile-language">
              <Select
                id="profile-language"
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

            {isPatient ? (
              <>
                <div className="grid gap-4 sm:grid-cols-3">
                  <Field label="Age" htmlFor="profile-age" error={fieldErrors.age?.[0]}>
                    <Input
                      id="profile-age"
                      inputMode="numeric"
                      value={form.age}
                      onChange={(e) => set('age', e.target.value)}
                    />
                  </Field>
                  <Field label="Age unit" htmlFor="profile-age-unit">
                    <Select
                      id="profile-age-unit"
                      value={form.ageUnit}
                      onChange={(e) => set('ageUnit', e.target.value)}
                    >
                      <option value="years">Years</option>
                      <option value="months">Months</option>
                    </Select>
                  </Field>
                  <Field label="Gender" htmlFor="profile-gender">
                    <Select
                      id="profile-gender"
                      value={form.gender}
                      onChange={(e) => set('gender', e.target.value)}
                    >
                      <option value="">Prefer not to say</option>
                      <option value="FEMALE">Female</option>
                      <option value="MALE">Male</option>
                      <option value="OTHER">Other</option>
                    </Select>
                  </Field>
                </div>
                <div className="grid gap-4 sm:grid-cols-3">
                  <Field label="Village / locality" htmlFor="profile-village">
                    <Input id="profile-village" value={form.village} onChange={(e) => set('village', e.target.value)} />
                  </Field>
                  <Field label="District" htmlFor="profile-district">
                    <Input id="profile-district" value={form.district} onChange={(e) => set('district', e.target.value)} />
                  </Field>
                  <Field label="State" htmlFor="profile-state">
                    <Input id="profile-state" value={form.state} onChange={(e) => set('state', e.target.value)} />
                  </Field>
                </div>
              </>
            ) : (
              <>
                <Field label="Designation" htmlFor="profile-designation" error={fieldErrors.designation?.[0]}>
                  <Input
                    id="profile-designation"
                    value={form.designation}
                    onChange={(e) => set('designation', e.target.value)}
                    placeholder="e.g. Staff Nurse, Community Health Worker"
                  />
                </Field>
                <p className="text-[11px] leading-relaxed text-muted-foreground">
                  Your role, facility and email are managed by the facility administrator and
                  cannot be changed here.
                </p>
              </>
            )}

            <Button
              type="submit"
              size="lg"
              className="w-full bg-[image:var(--gradient-brand)] sm:w-auto"
              loading={saving}
            >
              {!saving ? <Save aria-hidden /> : null}
              Save profile
            </Button>
          </form>
        </CardContent>
      </Card>

      <Card className="rounded-2xl shadow-md">
        <CardHeader className="gap-1.5 p-6 pb-2">
          <CardTitle className="flex items-center gap-2 text-base">
            <KeyRound className="size-4 text-primary" aria-hidden />
            Change password
          </CardTitle>
          <CardDescription>
            Use at least 8 characters. You will keep this session after the change.
          </CardDescription>
        </CardHeader>
        <CardContent className="p-6 pt-4">
          <form onSubmit={changePassword} className="space-y-4" noValidate>
            {passwordError ? (
              <div
                role="alert"
                className="flex items-start gap-2.5 rounded-xl border border-[var(--destructive)]/30 bg-[var(--destructive-subtle)] p-3.5 text-xs leading-relaxed text-[var(--destructive)]"
              >
                <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden />
                <span className="font-medium">{passwordError}</span>
              </div>
            ) : null}

            <Field label="Current password" htmlFor="pw-current" required>
              <Input
                id="pw-current"
                type="password"
                autoComplete="current-password"
                value={passwordForm.currentPassword}
                onChange={(e) => setPasswordForm((prev) => ({ ...prev, currentPassword: e.target.value }))}
                required
              />
            </Field>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="New password" htmlFor="pw-new" required hint="At least 8 characters.">
                <Input
                  id="pw-new"
                  type="password"
                  autoComplete="new-password"
                  value={passwordForm.newPassword}
                  onChange={(e) => setPasswordForm((prev) => ({ ...prev, newPassword: e.target.value }))}
                  required
                />
              </Field>
              <Field label="Confirm new password" htmlFor="pw-confirm" required>
                <Input
                  id="pw-confirm"
                  type="password"
                  autoComplete="new-password"
                  value={passwordForm.confirm}
                  onChange={(e) => setPasswordForm((prev) => ({ ...prev, confirm: e.target.value }))}
                  required
                />
              </Field>
            </div>

            <Button type="submit" variant="outline" size="lg" loading={passwordSaving} className="sm:w-auto">
              {!passwordSaving ? <CheckCircle2 aria-hidden /> : null}
              Change password
            </Button>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
