'use client';

import * as React from 'react';
import { useRouter } from 'next/navigation';
import { UserPlus } from 'lucide-react';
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
import { Field, Select } from '@/components/ui/input';
import { Alert } from '@/components/ui/feedback';
import { useToast } from '@/components/ui/toast';
import { ROLE_LABELS, type RoleKey } from '@/lib/constants';
import { apiRequest } from './api-client';

/**
 * ASSIGN / REASSIGN A CASE
 * ------------------------
 * Assignment decides whose queue a case lands in. It is a distinct capability
 * (`case:assign`) enforced by the API — this control only exists for people who
 * hold it, and the server refuses the change for anyone who does not.
 *
 * Only the assignee's name and role travel to the browser: the case itself is
 * identified by its code, never by patient details.
 */

export interface StaffOption {
  id: string;
  fullName: string;
  roleKey: string;
  facilityName: string | null;
}

export function AssignCaseDialog({
  caseId,
  caseCode,
  currentAssigneeId,
  staff,
  triggerLabel = 'Assign',
}: {
  caseId: string;
  caseCode: string;
  currentAssigneeId: string | null;
  staff: StaffOption[];
  triggerLabel?: string;
}) {
  const router = useRouter();
  const { success, error } = useToast();
  const [open, setOpen] = React.useState(false);
  const [pending, setPending] = React.useState(false);
  const [selected, setSelected] = React.useState(currentAssigneeId ?? '');
  const [formError, setFormError] = React.useState<string | null>(null);

  async function submit() {
    setPending(true);
    setFormError(null);
    const result = await apiRequest<{ case: { id: string; assignedToId: string | null } }>(
      `/api/cases/${caseId}`,
      {
        method: 'PATCH',
        // An empty selection returns the case to the shared queue.
        body: JSON.stringify({ assignedToId: selected || null }),
      },
    );
    setPending(false);
    if (!result.ok) {
      setFormError(result.message);
      error('Could not change the assignment', result.message);
      return;
    }
    const assignee = staff.find((member) => member.id === selected);
    success(
      'Assignment updated',
      assignee
        ? `${caseCode} is now assigned to ${assignee.fullName}.`
        : `${caseCode} has been returned to the shared queue.`,
    );
    setOpen(false);
    router.refresh();
  }

  return (
    <>
      <Button variant="outline" size="sm" onClick={() => setOpen(true)}>
        <UserPlus className="size-3.5" />
        {triggerLabel}
      </Button>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Assign {caseCode}</DialogTitle>
            <DialogDescription>
              The case moves to the chosen person&apos;s queue. The previous and new owner are both
              recorded in the case history.
            </DialogDescription>
          </DialogHeader>

          <DialogBody className="space-y-4">
            <Field
              label="Assign to"
              htmlFor="assignee"
              hint="Only active staff you are allowed to see are listed."
            >
              <Select id="assignee" value={selected} onChange={(event) => setSelected(event.target.value)}>
                <option value="">Return to the shared queue (unassigned)</option>
                {staff.map((member) => (
                  <option key={member.id} value={member.id}>
                    {member.fullName} — {ROLE_LABELS[member.roleKey as RoleKey] ?? member.roleKey}
                    {member.facilityName ? ` (${member.facilityName})` : ''}
                  </option>
                ))}
              </Select>
            </Field>

            {staff.length === 0 ? (
              <p className="text-xs text-muted-foreground">
                No assignable staff are visible in your scope. Ask an administrator to confirm the
                facility&apos;s users and roles.
              </p>
            ) : null}

            {formError ? (
              <Alert tone="danger" title="The assignment was not changed">
                {formError}
              </Alert>
            ) : null}
          </DialogBody>

          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)} disabled={pending}>
              Cancel
            </Button>
            <Button onClick={submit} loading={pending}>
              Save assignment
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
