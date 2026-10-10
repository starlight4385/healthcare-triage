'use client';

import * as React from 'react';
import { useRouter } from 'next/navigation';
import { Check, Info, RotateCcw, Save, ShieldAlert, ShieldCheck } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Checkbox } from '@/components/ui/input';
import { Panel } from '@/components/ui/card';
import { Alert } from '@/components/ui/feedback';
import { useToast } from '@/components/ui/toast';
import {
  CAPABILITIES,
  CAPABILITY_GROUPS,
  DEFAULT_ROLE_CAPABILITIES,
  type Capability,
} from '@/lib/permissions';
import { ROLE_LABELS, TONE_CLASSES, type RoleKey } from '@/lib/constants';
import { cn } from '@/lib/utils';
import { apiRequest } from '@/components/dashboard/api-client';

/**
 * PERMISSION EDITOR
 * -----------------
 * A role × capability matrix, editable cell by cell.
 *
 * SECURITY NOTE, stated on screen because it is easy to get wrong: these
 * checkboxes do not protect anything by themselves. Every API route and server
 * page asks `can(capabilities, '...')` and the capabilities are read from the
 * database on each request, so this screen changes what a role IS allowed to do
 * — it is not a filter over what a page happens to show. Hiding a menu item is a
 * convenience for the user, never a security boundary.
 *
 * The matrix shows every role against every capability at once, with each
 * role's current set compared against the shipped defaults so an administrator
 * can see at a glance what has been customised. Editing several roles is
 * allowed; the save bar records exactly which roles changed.
 */

export interface RoleRow {
  key: string;
  label: string;
  isSystem: boolean;
  userCount: number;
  permissions: string[];
}

type DraftMap = Record<string, string[]>;

function defaultSetFor(roleKey: string): string[] {
  return [...(DEFAULT_ROLE_CAPABILITIES[roleKey as RoleKey] ?? [])];
}

function sameSet(a: readonly string[], b: readonly string[]): boolean {
  if (a.length !== b.length) return false;
  const setB = new Set(b);
  return a.every((item) => setB.has(item));
}

/** Capabilities in a stable catalogue order, never in click order. */
function orderCapabilities(values: Iterable<string>): string[] {
  const set = new Set(values);
  return Object.keys(CAPABILITIES).filter((key) => set.has(key));
}

export function PermissionsEditor({ roles }: { roles: RoleRow[] }) {
  const router = useRouter();
  const { success, error, warning } = useToast();
  const [draft, setDraft] = React.useState<DraftMap>(() =>
    Object.fromEntries(roles.map((role) => [role.key, [...role.permissions]])),
  );
  const [saving, setSaving] = React.useState(false);
  const [conflict, setConflict] = React.useState<string | null>(null);
  const [formError, setFormError] = React.useState<string | null>(null);

  const dirtyRoles = roles.filter((role) => !sameSet(draft[role.key] ?? [], role.permissions));
  const totalAssignments = roles.reduce((sum, role) => sum + (draft[role.key]?.length ?? 0), 0);
  const customisedRoles = roles.filter(
    (role) => !sameSet(draft[role.key] ?? [], defaultSetFor(role.key)),
  );

  function toggle(roleKey: string, capability: Capability, checked: boolean) {
    setConflict(null);
    setFormError(null);
    setDraft((previous) => {
      const set = new Set(previous[roleKey] ?? []);
      if (checked) set.add(capability);
      else set.delete(capability);
      return { ...previous, [roleKey]: orderCapabilities(set) };
    });
  }

  function resetRole(roleKey: string) {
    setConflict(null);
    setFormError(null);
    setDraft((previous) => ({ ...previous, [roleKey]: defaultSetFor(roleKey) }));
  }

  function discard() {
    setConflict(null);
    setFormError(null);
    setDraft(Object.fromEntries(roles.map((role) => [role.key, [...role.permissions]])));
  }

  async function save() {
    setSaving(true);
    setConflict(null);
    setFormError(null);

    const failures: string[] = [];
    let saved = 0;

    // One request per role: the API replaces a role's whole capability set.
    for (const role of dirtyRoles) {
      const result = await apiRequest<{ role: { permissions: string[] } }>('/api/roles', {
        method: 'PATCH',
        body: JSON.stringify({ roleKey: role.key, permissions: draft[role.key] ?? [] }),
      });
      if (!result.ok) {
        if (result.status === 409) {
          setConflict(`${role.label}: ${result.message}`);
          warning(`Change refused for ${role.label}`, result.message);
        } else {
          setFormError(`${role.label}: ${result.message}`);
          error(`Could not save ${role.label}`, result.message);
        }
        failures.push(role.label);
        continue;
      }
      saved += 1;
    }

    setSaving(false);

    if (failures.length === 0) {
      success(
        saved === 1 ? 'Permissions updated' : `${saved} roles updated`,
        'The audit log records exactly which capabilities were added and removed for each role.',
      );
    }
    router.refresh();
  }

  if (roles.length === 0) {
    return (
      <Alert tone="warning" title="No roles found">
        Run the database seed to load the system roles before editing permissions.
      </Alert>
    );
  }

  return (
    <div className="space-y-5">
      <Alert tone="warning" title="Hiding a menu item is not a security boundary">
        Permissions are enforced server-side on every request: each API route and each server page asks
        whether the signed-in role holds the capability it needs, reading the role&apos;s set from the
        database. Changing a checkbox here changes what a role is genuinely allowed to do — it is not a
        filter over what a page happens to display.
      </Alert>

      <Panel
        title="Role × capability matrix"
        hint="Tick a capability against a role to grant it. Every cell is editable; save records the change."
        icon={<ShieldCheck />}
        action={
          <div className="flex flex-wrap items-center justify-end gap-1.5">
            <Badge tone={customisedRoles.length > 0 ? 'warning' : 'routine'} dot>
              {customisedRoles.length > 0
                ? `${customisedRoles.length} customised`
                : 'All at shipped defaults'}
            </Badge>
            <Badge tone="neutral" className="tabular-nums">
              {totalAssignments} assignments
            </Badge>
          </div>
        }
        bodyClassName="p-0"
      >
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 border-b border-card-border bg-muted/40 px-4 py-2.5 text-[11px] text-muted-foreground">
          <span className="inline-flex items-center gap-1.5">
            <Info className="size-3.5 shrink-0" aria-hidden />
            A dotted marker under a role name means that role no longer matches the shipped defaults.
          </span>
        </div>

        <div className="overflow-x-auto scroll-slim">
          <table className="w-full min-w-[46rem] border-collapse text-xs">
            <caption className="sr-only">
              Which capabilities each role currently holds. Every cell is a checkbox controlling whether
              that role holds that capability.
            </caption>
            <thead className="bg-muted/60">
              <tr>
                <th
                  scope="col"
                  className="sticky left-0 z-20 h-12 min-w-56 border-r border-border bg-muted/60 px-3 text-left align-bottom font-semibold uppercase tracking-[0.06em] text-muted-foreground"
                >
                  Capability
                </th>
                {roles.map((entry) => {
                  const entryDraft = draft[entry.key] ?? [];
                  const customised = !sameSet(entryDraft, defaultSetFor(entry.key));
                  const entryDirty = !sameSet(entryDraft, entry.permissions);
                  return (
                    <th
                      key={entry.key}
                      scope="col"
                      className="h-12 whitespace-nowrap px-2 text-center align-bottom font-semibold text-muted-foreground"
                    >
                      <span className="block text-[11px] font-semibold text-foreground">
                        {ROLE_LABELS[entry.key as RoleKey] ?? entry.label}
                      </span>
                      <span className="mt-0.5 block text-[10px] font-normal tabular-nums">
                        {entry.userCount} user{entry.userCount === 1 ? '' : 's'}
                      </span>
                      {customised ? (
                        <span
                          className="mx-auto mt-1 block size-1.5 rounded-full bg-amber-500 dark:bg-amber-400"
                          title="This role differs from the shipped defaults"
                          aria-label="Customised from the shipped defaults"
                        />
                      ) : null}
                      {entryDirty ? (
                        <span
                          className="mx-auto mt-1 block size-1.5 rounded-full bg-indigo-500 dark:bg-indigo-400"
                          title="Unsaved changes"
                          aria-label="Unsaved changes"
                        />
                      ) : null}
                    </th>
                  );
                })}
              </tr>
            </thead>

            <tbody>
              {CAPABILITY_GROUPS.map((group) => (
                <React.Fragment key={group.group}>
                  <tr>
                    <th
                      scope="colgroup"
                      colSpan={roles.length + 1}
                      className="border-y border-border bg-secondary/70 px-3 py-1.5 text-left text-[10px] font-semibold uppercase tracking-[0.08em] text-muted-foreground"
                    >
                      {group.group}
                    </th>
                  </tr>
                  {group.items.map((capability) => (
                    <tr key={capability} className="border-b border-border/70 last:border-0">
                      <th
                        scope="row"
                        className="sticky left-0 z-10 border-r border-border bg-card px-3 py-2 text-left font-normal"
                      >
                        <span className="block text-[0.8125rem] font-medium text-foreground">
                          {CAPABILITIES[capability]}
                        </span>
                        <span className="mt-0.5 block font-mono text-[10px] text-muted-foreground">
                          {capability}
                        </span>
                      </th>
                      {roles.map((entry) => {
                        const granted = (draft[entry.key] ?? []).includes(capability);
                        const isDefault = defaultSetFor(entry.key).includes(capability);
                        const beyondDefault = granted && !isDefault;
                        return (
                          <td
                            key={entry.key}
                            className={cn(
                              'px-2 py-2 text-center align-middle transition-colors',
                              granted ? 'bg-primary-subtle/40' : undefined,
                            )}
                          >
                            <label
                              className="inline-flex cursor-pointer items-center justify-center rounded-md p-1"
                              title={
                                beyondDefault
                                  ? `${CAPABILITIES[capability]} — not in the shipped default set for ${ROLE_LABELS[entry.key as RoleKey] ?? entry.label}`
                                  : undefined
                              }
                            >
                              <span className="sr-only">
                                {`${CAPABILITIES[capability]} for ${ROLE_LABELS[entry.key as RoleKey] ?? entry.label}`}
                              </span>
                              <Checkbox
                                checked={granted}
                                onChange={(event) =>
                                  toggle(entry.key, capability, event.target.checked)
                                }
                              />
                              {beyondDefault ? (
                                <span
                                  aria-hidden
                                  className="ml-1 size-1.5 rounded-full bg-amber-500 dark:bg-amber-400"
                                />
                              ) : null}
                            </label>
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </React.Fragment>
              ))}
            </tbody>

            <tfoot>
              <tr className="border-t border-border bg-muted/50">
                <th
                  scope="row"
                  className="sticky left-0 z-10 border-r border-border bg-muted/50 px-3 py-2 text-left text-[10px] font-semibold uppercase tracking-[0.08em] text-muted-foreground"
                >
                  Reset to shipped defaults
                </th>
                {roles.map((entry) => {
                  const differsFromDefaults = !sameSet(draft[entry.key] ?? [], defaultSetFor(entry.key));
                  return (
                    <td key={entry.key} className="px-2 py-2 text-center">
                      <button
                        type="button"
                        onClick={() => resetRole(entry.key)}
                        disabled={!differsFromDefaults}
                        aria-label={`Reset ${ROLE_LABELS[entry.key as RoleKey] ?? entry.label} to the shipped defaults`}
                        className="inline-flex items-center gap-1 rounded-md border border-border bg-card px-2 py-1 text-[10px] font-medium shadow-xs transition-colors hover:bg-secondary disabled:cursor-not-allowed disabled:opacity-40"
                      >
                        <RotateCcw className="size-3" aria-hidden />
                        Reset
                      </button>
                    </td>
                  );
                })}
              </tr>
            </tfoot>
          </table>
        </div>
      </Panel>

      <Panel title="What cannot be changed here" tone="muted" icon={<ShieldAlert />}>
        <ul className="space-y-2 text-xs leading-relaxed text-muted-foreground">
          <li className="flex items-start gap-2">
            <span className={cn('mt-1.5 size-1.5 shrink-0 rounded-full', TONE_CLASSES.warning.dot)} aria-hidden />
            <span>
              The administrator role must keep the <span className="font-medium text-foreground">manage
              role permissions</span> capability (<code className="font-mono">role:manage</code>).
              Removing it would leave nobody able to open this screen again, so the server refuses that
              change with a conflict message shown above.
            </span>
          </li>
          <li className="flex items-start gap-2">
            <Check className="mt-0.5 size-3.5 shrink-0 text-[var(--success)]" aria-hidden />
            <span>
              Unknown capability keys are rejected rather than stored, so a typo can never be persisted
              as if it meant something.
            </span>
          </li>
          <li className="flex items-start gap-2">
            <Check className="mt-0.5 size-3.5 shrink-0 text-[var(--success)]" aria-hidden />
            <span>
              Every change is written to the audit log with the full previous and new permission list,
              and with the specific capabilities added and removed.
            </span>
          </li>
        </ul>
      </Panel>

      <div className="glass sticky bottom-0 z-30 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-card-border p-3 shadow-md">
        <p className="text-xs text-muted-foreground" role="status">
          {dirtyRoles.length === 0
            ? 'No unsaved changes.'
            : `${dirtyRoles.length} role${dirtyRoles.length === 1 ? '' : 's'} with unsaved changes: ${dirtyRoles
                .map((role) => ROLE_LABELS[role.key as RoleKey] ?? role.label)
                .join(', ')}.`}
        </p>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={discard} disabled={dirtyRoles.length === 0}>
            Discard
          </Button>
          <Button size="sm" onClick={save} loading={saving} disabled={dirtyRoles.length === 0}>
            <Save className="size-3.5" />
            Save permissions
          </Button>
        </div>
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
        <Alert tone="danger" title="Could not save the permissions">
          {formError}
        </Alert>
      ) : null}
    </div>
  );
}
