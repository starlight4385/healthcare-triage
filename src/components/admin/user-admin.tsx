'use client';

import * as React from 'react';
import { useRouter } from 'next/navigation';
import { KeyRound, Pencil, ShieldAlert, ShieldOff, UserPlus } from 'lucide-react';
import {
  ConfirmDialog,
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Field, Input, Select, Switch } from '@/components/ui/input';
import { Alert } from '@/components/ui/feedback';
import { useToast } from '@/components/ui/toast';
import { LANGUAGES, ROLE_LABELS, type RoleKey } from '@/lib/constants';
import { formatDateTime, relativeTime } from '@/lib/utils';
import { apiRequest, fieldError } from '@/components/dashboard/api-client';

/**
 * USER ADMINISTRATION
 * -------------------
 * Create an account, edit one, or disable it.
 *
 * Two rules are enforced here and again on the server:
 *   1. A password is written once and never read back. No screen in this
 *      application displays or requests a password hash — the create form takes a
 *      plaintext password only to hash it, and the edit form treats a blank
 *      password field as "leave it alone".
 *   2. The last active administrator cannot be disabled or demoted. The API
 *      answers 409 and the message is shown verbatim, because locking an
 *      organisation out of its own system is worse than refusing the change.
 */

export interface AdminUserRow {
  id: string;
  fullName: string;
  email: string;
  roleKey: string;
  facilityId: string | null;
  facilityName: string | null;
  designation: string | null;
  phone: string | null;
  preferredLanguage: string;
  isActive: boolean;
  isDemoUser: boolean;
  lastLoginAt: string | null;
}

export interface RoleOption {
  key: string;
  label: string;
}

export interface FacilityOption {
  id: string;
  name: string;
  code: string;
}

interface FormState {
  fullName: string;
  email: string;
  roleKey: string;
  facilityId: string;
  designation: string;
  phone: string;
  preferredLanguage: string;
  password: string;
  isActive: boolean;
}

function emptyForm(): FormState {
  return {
    fullName: '',
    email: '',
    roleKey: 'HEALTH_WORKER',
    facilityId: '',
    designation: '',
    phone: '',
    preferredLanguage: 'en',
    password: '',
    isActive: true,
  };
}

function formFromUser(user: AdminUserRow): FormState {
  return {
    fullName: user.fullName,
    email: user.email,
    roleKey: user.roleKey,
    facilityId: user.facilityId ?? '',
    designation: user.designation ?? '',
    phone: user.phone ?? '',
    preferredLanguage: user.preferredLanguage,
    password: '',
    isActive: user.isActive,
  };
}

function UserFormDialog({
  mode,
  user,
  roles,
  facilities,
  open,
  onOpenChange,
}: {
  mode: 'create' | 'edit';
  user?: AdminUserRow;
  roles: RoleOption[];
  facilities: FacilityOption[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const router = useRouter();
  const { success, error } = useToast();
  // The callers mount this dialog only while it is open, so the form state
  // below is created fresh from `user` every time it is opened — no effect is
  // needed to reset it.
  const [form, setForm] = React.useState<FormState>(user ? formFromUser(user) : emptyForm());
  const [pending, setPending] = React.useState(false);
  const [formError, setFormError] = React.useState<string | null>(null);
  const [conflict, setConflict] = React.useState<string | null>(null);
  const [errors, setErrors] = React.useState<Record<string, string[]> | undefined>(undefined);

  const set = <K extends keyof FormState>(key: K, value: FormState[K]) =>
    setForm((previous) => ({ ...previous, [key]: value }));

  async function submit() {
    setPending(true);
    setFormError(null);
    setConflict(null);
    setErrors(undefined);

    const payload: Record<string, unknown> = {
      fullName: form.fullName.trim(),
      roleKey: form.roleKey,
      facilityId: form.facilityId || null,
      designation: form.designation.trim() || null,
      phone: form.phone.trim() || null,
      preferredLanguage: form.preferredLanguage,
    };

    if (mode === 'create') {
      payload.email = form.email.trim().toLowerCase();
      payload.password = form.password;
    } else {
      if (form.password.trim()) payload.password = form.password;
      payload.isActive = form.isActive;
    }

    const result = await apiRequest<{ user: { id: string } }>(
      mode === 'create' ? '/api/users' : `/api/users/${user?.id}`,
      {
        method: mode === 'create' ? 'POST' : 'PATCH',
        body: JSON.stringify(payload),
      },
    );
    setPending(false);

    if (!result.ok) {
      setErrors(result.fieldErrors);
      if (result.status === 409) {
        // The last active administrator is protected by the server. Show the
        // refusal where the change was made, not only in a transient toast.
        setConflict(result.message);
        error('Change refused', result.message);
      } else {
        setFormError(result.message);
        error(
          mode === 'create' ? 'Could not create the account' : 'Could not save the account',
          result.message,
        );
      }
      return;
    }

    success(
      mode === 'create' ? 'Account created' : 'Account updated',
      mode === 'create'
        ? `${form.fullName} can now sign in with the password you set.`
        : 'The change is recorded in the audit log.',
    );
    onOpenChange(false);
    router.refresh();
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="lg">
        <DialogHeader>
          <DialogTitle>{mode === 'create' ? 'Create a user account' : `Edit ${user?.fullName}`}</DialogTitle>
          <DialogDescription>
            {mode === 'create'
              ? 'The account is active immediately. Passwords are hashed before storage and never shown again.'
              : 'Leave the password field blank to keep the current password.'}
          </DialogDescription>
        </DialogHeader>

        <DialogBody className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Full name" htmlFor="user-fullName" required error={fieldError({ fieldErrors: errors }, 'fullName')}>
              <Input
                id="user-fullName"
                value={form.fullName}
                onChange={(event) => set('fullName', event.target.value)}
                autoComplete="off"
                required
              />
            </Field>

            <Field
              label="Role"
              htmlFor="user-role"
              required
              hint={mode === 'edit' ? 'Changing the role changes what this person can do on their next request.' : undefined}
              error={fieldError({ fieldErrors: errors }, 'roleKey')}
            >
              <Select id="user-role" value={form.roleKey} onChange={(event) => set('roleKey', event.target.value)}>
                {roles.map((role) => (
                  <option key={role.key} value={role.key}>
                    {ROLE_LABELS[role.key as RoleKey] ?? role.label}
                  </option>
                ))}
              </Select>
            </Field>

            {mode === 'create' ? (
              <Field
                label="Email address"
                htmlFor="user-email"
                required
                hint="Used as the sign-in identifier."
                error={fieldError({ fieldErrors: errors }, 'email')}
              >
                <Input
                  id="user-email"
                  type="email"
                  value={form.email}
                  onChange={(event) => set('email', event.target.value)}
                  autoComplete="off"
                  required
                />
              </Field>
            ) : (
              <Field label="Email address" htmlFor="user-email-readonly" hint="The sign-in identifier cannot be changed.">
                <Input id="user-email-readonly" value={form.email} readOnly disabled />
              </Field>
            )}

            <Field
              label="Facility"
              htmlFor="user-facility"
              hint="Facility-scoped roles only see work at their own facility."
              error={fieldError({ fieldErrors: errors }, 'facilityId')}
            >
              <Select
                id="user-facility"
                value={form.facilityId}
                onChange={(event) => set('facilityId', event.target.value)}
              >
                <option value="">No facility (network-wide)</option>
                {facilities.map((facility) => (
                  <option key={facility.id} value={facility.id}>
                    {facility.name} ({facility.code})
                  </option>
                ))}
              </Select>
            </Field>

            <Field label="Designation" htmlFor="user-designation" hint="Shown beside the name in the topbar.">
              <Input
                id="user-designation"
                value={form.designation}
                onChange={(event) => set('designation', event.target.value)}
                placeholder="Staff Nurse, Triage"
              />
            </Field>

            <Field label="Phone" htmlFor="user-phone">
              <Input
                id="user-phone"
                value={form.phone}
                onChange={(event) => set('phone', event.target.value)}
                placeholder="+91 90000 00000"
              />
            </Field>

            <Field label="Preferred language" htmlFor="user-language">
              <Select
                id="user-language"
                value={form.preferredLanguage}
                onChange={(event) => set('preferredLanguage', event.target.value)}
              >
                {Object.entries(LANGUAGES).map(([code, language]) => (
                  <option key={code} value={code}>
                    {language.label} — {language.native}
                  </option>
                ))}
              </Select>
            </Field>

            <Field
              label={mode === 'create' ? 'Password' : 'Reset password'}
              htmlFor="user-password"
              required={mode === 'create'}
              hint={
                mode === 'create'
                  ? 'At least 10 characters. Stored only as a bcrypt hash.'
                  : 'Leave blank to keep the current password.'
              }
              error={fieldError({ fieldErrors: errors }, 'password')}
            >
              <Input
                id="user-password"
                type="password"
                value={form.password}
                onChange={(event) => set('password', event.target.value)}
                autoComplete="new-password"
                placeholder={mode === 'create' ? 'Minimum 10 characters' : 'Unchanged'}
              />
            </Field>
          </div>

          {mode === 'edit' ? (
            <div className="flex items-start justify-between gap-4 rounded-lg border border-card-border bg-muted/40 p-3.5">
              <div className="min-w-0">
                <p className="text-[0.8125rem] font-medium">Account is active</p>
                <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                  Turning this off disables sign-in immediately and closes every session on the next
                  request. The last active administrator cannot be disabled.
                </p>
              </div>
              <Switch
                checked={form.isActive}
                onChange={(event) => set('isActive', event.target.checked)}
                aria-label="Account is active"
              />
            </div>
          ) : null}

          {conflict ? (
            <Alert
              tone="danger"
              title="The server refused this change"
              icon={<ShieldAlert className="size-4 text-red-600 dark:text-red-400" aria-hidden />}
            >
              {conflict}
            </Alert>
          ) : null}

          {formError ? (
            <Alert tone="danger" title="The change was not saved">
              {formError}
            </Alert>
          ) : null}

          <p className="flex items-start gap-2 rounded-lg border border-border bg-muted/40 p-3 text-[11px] leading-relaxed text-muted-foreground">
            <KeyRound className="mt-0.5 size-3.5 shrink-0" aria-hidden />
            <span>
              No password hash is ever sent to the browser. The API selects an explicit allow-list of
              fields, so a new sensitive column cannot leak through this screen by default.
            </span>
          </p>
        </DialogBody>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={pending}>
            Cancel
          </Button>
          <Button onClick={submit} loading={pending} disabled={!form.fullName.trim()}>
            {mode === 'create' ? 'Create account' : 'Save changes'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function CreateUserDialog({
  roles,
  facilities,
}: {
  roles: RoleOption[];
  facilities: FacilityOption[];
}) {
  const [open, setOpen] = React.useState(false);
  return (
    <>
      <Button size="sm" onClick={() => setOpen(true)}>
        <UserPlus className="size-4" />
        Create user
      </Button>
      {open ? (
        <UserFormDialog mode="create" roles={roles} facilities={facilities} open onOpenChange={setOpen} />
      ) : null}
    </>
  );
}

export function UserRowActions({
  user,
  roles,
  facilities,
  isSelf,
  isLastActiveAdmin,
}: {
  user: AdminUserRow;
  roles: RoleOption[];
  facilities: FacilityOption[];
  isSelf: boolean;
  isLastActiveAdmin: boolean;
}) {
  const router = useRouter();
  const { success, error } = useToast();
  const [editOpen, setEditOpen] = React.useState(false);
  const [disableOpen, setDisableOpen] = React.useState(false);
  const [pending, setPending] = React.useState(false);

  async function disable() {
    setPending(true);
    const result = await apiRequest(`/api/users/${user.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ isActive: false }),
    });
    setPending(false);
    setDisableOpen(false);

    if (!result.ok) {
      error(
        result.status === 409 ? 'This change was refused' : 'Could not disable the account',
        result.message,
      );
      return;
    }
    success(
      'Account disabled',
      `${user.fullName} can no longer sign in. Any open session ends on the next request.`,
    );
    router.refresh();
  }

  return (
    <div className="flex flex-wrap items-center justify-end gap-1.5">
      <Button variant="ghost" size="sm" onClick={() => setEditOpen(true)}>
        <Pencil className="size-3.5" />
        Edit
      </Button>
      {user.isActive ? (
        <Button
          variant="ghost"
          size="sm"
          className="text-destructive"
          onClick={() => setDisableOpen(true)}
          title={isLastActiveAdmin ? 'The last active administrator cannot be disabled.' : undefined}
        >
          <ShieldOff className="size-3.5" />
          Disable
        </Button>
      ) : null}

      {editOpen ? (
        <UserFormDialog
          mode="edit"
          user={user}
          roles={roles}
          facilities={facilities}
          open
          onOpenChange={setEditOpen}
        />
      ) : null}

      <ConfirmDialog
        open={disableOpen}
        onOpenChange={setDisableOpen}
        title={`Disable ${user.fullName}?`}
        description="Access is revoked immediately."
        confirmLabel="Disable account"
        destructive
        loading={pending}
        onConfirm={disable}
      >
        <div className="space-y-3 text-xs leading-relaxed">
          <p className="rounded-lg border border-[var(--destructive)]/30 bg-destructive-subtle p-3 text-[var(--destructive)] dark:text-red-200">
            <strong className="font-semibold">Access is revoked immediately.</strong> Permissions are
            read from the database on every request, so this account cannot open a case, a dashboard or
            an administration screen from the moment this is saved — nothing waits for a session to
            expire.
          </p>
          <p>
            The account is kept, not deleted, so the audit history of what this person did remains
            attributable. It can be reactivated from the same dialog at any time.
          </p>
          {isSelf ? (
            <p className="flex items-start gap-2 font-medium text-orange-700 dark:text-orange-300">
              <ShieldAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden />
              This is your own account. An active administrator must always remain, so this will be
              refused if you are the last one.
            </p>
          ) : null}
          {isLastActiveAdmin ? (
            <p className="flex items-start gap-2 font-medium text-orange-700 dark:text-orange-300">
              <ShieldAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden />
              This looks like the last active administrator. The server refuses this change — appoint
              another administrator first.
            </p>
          ) : null}
          {user.isDemoUser ? (
            <p>
              This is a demo account. It is an ordinary account with the permissions of its role and no
              elevated powers.
            </p>
          ) : null}
        </div>
      </ConfirmDialog>
    </div>
  );
}

/** Small helper so a table cell can show when an account last signed in. */
export function LastLoginCell({ value }: { value: string | null }) {
  if (!value) {
    return <span className="text-xs text-muted-foreground">Never</span>;
  }
  return (
    <span className="text-xs text-muted-foreground" title={formatDateTime(value)}>
      {relativeTime(value)}
    </span>
  );
}
