'use client';

import * as React from 'react';
import { useRouter } from 'next/navigation';
import { Building2, Pencil, ShieldAlert } from 'lucide-react';
import {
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
import { FACILITY_LEVELS, FACILITY_TYPES, FACILITY_TYPE_LABELS, type FacilityType } from '@/lib/constants';
import { apiRequest, fieldError } from '@/components/dashboard/api-client';

/**
 * FACILITY ADMINISTRATION
 * -----------------------
 * Register a facility or edit one. The facility code is the stable identifier
 * used in referral routing and audit metadata, so it is validated against the
 * uppercase pattern `^[A-Z0-9-]+$` in the form and again on the server.
 */

export interface AdminFacilityRow {
  id: string;
  code: string;
  name: string;
  type: string;
  level: string;
  district: string | null;
  state: string | null;
  address: string | null;
  contactPhone: string | null;
  contactEmail: string | null;
  isActive: boolean;
}

interface FormState {
  name: string;
  code: string;
  type: string;
  level: string;
  district: string;
  state: string;
  address: string;
  contactPhone: string;
  contactEmail: string;
  isActive: boolean;
}

const CODE_PATTERN = /^[A-Z0-9-]+$/;

function emptyForm(): FormState {
  return {
    name: '',
    code: '',
    type: FACILITY_TYPES.PHC,
    level: FACILITY_LEVELS.PRIMARY,
    district: '',
    state: '',
    address: '',
    contactPhone: '',
    contactEmail: '',
    isActive: true,
  };
}

function formFromFacility(facility: AdminFacilityRow): FormState {
  return {
    name: facility.name,
    code: facility.code,
    type: facility.type,
    level: facility.level,
    district: facility.district ?? '',
    state: facility.state ?? '',
    address: facility.address ?? '',
    contactPhone: facility.contactPhone ?? '',
    contactEmail: facility.contactEmail ?? '',
    isActive: facility.isActive,
  };
}

function FacilityFormDialog({
  mode,
  facility,
  open,
  onOpenChange,
}: {
  mode: 'create' | 'edit';
  facility?: AdminFacilityRow;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const router = useRouter();
  const { success, error } = useToast();
  // The callers mount this dialog only while it is open, so the form state
  // below is created fresh from `facility` every time it is opened — no effect
  // is needed to reset it.
  const [form, setForm] = React.useState<FormState>(facility ? formFromFacility(facility) : emptyForm());
  const [pending, setPending] = React.useState(false);
  const [formError, setFormError] = React.useState<string | null>(null);
  const [conflict, setConflict] = React.useState<string | null>(null);
  const [errors, setErrors] = React.useState<Record<string, string[]> | undefined>(undefined);

  const set = <K extends keyof FormState>(key: K, value: FormState[K]) =>
    setForm((previous) => ({ ...previous, [key]: value }));

  const codeInvalid = form.code.length > 0 && !CODE_PATTERN.test(form.code);

  async function submit() {
    setPending(true);
    setFormError(null);
    setConflict(null);
    setErrors(undefined);

    const payload = {
      name: form.name.trim(),
      code: form.code.trim().toUpperCase(),
      type: form.type,
      level: form.level,
      district: form.district.trim() || null,
      state: form.state.trim() || null,
      address: form.address.trim() || null,
      contactPhone: form.contactPhone.trim() || null,
      contactEmail: form.contactEmail.trim() || null,
      isActive: form.isActive,
    };

    const result = await apiRequest<{ facility: { id: string } }>(
      mode === 'create' ? '/api/facilities' : `/api/facilities/${facility?.id}`,
      { method: mode === 'create' ? 'POST' : 'PATCH', body: JSON.stringify(payload) },
    );
    setPending(false);

    if (!result.ok) {
      setErrors(result.fieldErrors);
      if (result.status === 409) {
        // A duplicate code is a conflict, not a validation slip: show it where
        // the change was attempted as well as in the toast.
        setConflict(result.message);
        error('That code is already in use', result.message);
      } else {
        setFormError(result.message);
        error('Could not save the facility', result.message);
      }
      return;
    }

    success(
      mode === 'create' ? 'Facility created' : 'Facility updated',
      `${payload.name} (${payload.code}) — the change is recorded in the audit log.`,
    );
    onOpenChange(false);
    router.refresh();
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="lg">
        <DialogHeader>
          <DialogTitle>{mode === 'create' ? 'Add a facility' : `Edit ${facility?.name}`}</DialogTitle>
          <DialogDescription>
            Facilities route every case, referral and follow-up. The code is the stable identifier used in
            routing and in the audit log.
          </DialogDescription>
        </DialogHeader>

        <DialogBody className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Facility name" htmlFor="facility-name" required error={fieldError({ fieldErrors: errors }, 'name')}>
              <Input
                id="facility-name"
                value={form.name}
                onChange={(event) => set('name', event.target.value)}
                placeholder="Primary Health Centre, Bhubaneswar"
                required
              />
            </Field>

            <Field
              label="Facility code"
              htmlFor="facility-code"
              required
              hint="Uppercase letters, digits and hyphens only — for example PHC-BBSR."
              error={
                fieldError({ fieldErrors: errors }, 'code') ??
                (codeInvalid ? 'Use uppercase letters, digits and hyphens only.' : undefined)
              }
            >
              <Input
                id="facility-code"
                value={form.code}
                onChange={(event) => set('code', event.target.value.toUpperCase())}
                pattern="[A-Z0-9-]+"
                placeholder="PHC-BBSR"
                className="font-mono uppercase"
                aria-invalid={codeInvalid}
                required
              />
            </Field>

            <Field label="Facility type" htmlFor="facility-type" required>
              <Select id="facility-type" value={form.type} onChange={(event) => set('type', event.target.value)}>
                {(Object.keys(FACILITY_TYPE_LABELS) as FacilityType[]).map((type) => (
                  <option key={type} value={type}>
                    {FACILITY_TYPE_LABELS[type]}
                  </option>
                ))}
              </Select>
            </Field>

            <Field label="Level" htmlFor="facility-level" hint="Where this facility sits in the referral pathway.">
              <Select id="facility-level" value={form.level} onChange={(event) => set('level', event.target.value)}>
                {Object.values(FACILITY_LEVELS).map((level) => (
                  <option key={level} value={level}>
                    {level.charAt(0) + level.slice(1).toLowerCase()}
                  </option>
                ))}
              </Select>
            </Field>

            <Field label="District" htmlFor="facility-district">
              <Input
                id="facility-district"
                value={form.district}
                onChange={(event) => set('district', event.target.value)}
                placeholder="Khordha"
              />
            </Field>

            <Field label="State" htmlFor="facility-state">
              <Input
                id="facility-state"
                value={form.state}
                onChange={(event) => set('state', event.target.value)}
                placeholder="Odisha"
              />
            </Field>

            <Field label="Contact phone" htmlFor="facility-phone">
              <Input
                id="facility-phone"
                value={form.contactPhone}
                onChange={(event) => set('contactPhone', event.target.value)}
                placeholder="+91 67400 00000"
              />
            </Field>

            <Field label="Contact email" htmlFor="facility-email">
              <Input
                id="facility-email"
                type="email"
                value={form.contactEmail}
                onChange={(event) => set('contactEmail', event.target.value)}
                placeholder="phc.bbsr@health.example"
              />
            </Field>
          </div>

          <Field label="Address" htmlFor="facility-address">
            <Input
              id="facility-address"
              value={form.address}
              onChange={(event) => set('address', event.target.value)}
              placeholder="Street, locality"
            />
          </Field>

          <div className="flex items-start justify-between gap-4 rounded-lg border border-card-border bg-muted/40 p-3.5">
            <div className="min-w-0">
              <p className="text-[0.8125rem] font-medium">Facility is active</p>
              <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                An inactive facility keeps its history but is not offered for new cases or as a referral
                destination.
              </p>
            </div>
            <Switch
              checked={form.isActive}
              onChange={(event) => set('isActive', event.target.checked)}
              aria-label="Facility is active"
            />
          </div>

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
            <Alert tone="danger" title="The facility was not saved">
              {formError}
            </Alert>
          ) : null}
        </DialogBody>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={pending}>
            Cancel
          </Button>
          <Button onClick={submit} loading={pending} disabled={!form.name.trim() || !form.code.trim() || codeInvalid}>
            {mode === 'create' ? 'Create facility' : 'Save changes'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function CreateFacilityDialog() {
  const [open, setOpen] = React.useState(false);
  return (
    <>
      <Button size="sm" onClick={() => setOpen(true)}>
        <Building2 className="size-4" />
        Add facility
      </Button>
      {open ? <FacilityFormDialog mode="create" open onOpenChange={setOpen} /> : null}
    </>
  );
}

export function FacilityRowActions({ facility }: { facility: AdminFacilityRow }) {
  const [open, setOpen] = React.useState(false);
  return (
    <>
      <Button variant="ghost" size="sm" onClick={() => setOpen(true)}>
        <Pencil className="size-3.5" />
        Edit
      </Button>
      {open ? <FacilityFormDialog mode="edit" facility={facility} open onOpenChange={setOpen} /> : null}
    </>
  );
}
