'use client';

import { Info } from 'lucide-react';
import { DemoLoginCard, LoginForm, type DemoAccount } from './login-form';

/**
 * Staff-only sign-in. Since the 2026-10-09 workflow change there is no
 * patient login: a health worker opens every case at intake and a nurse
 * approves it, so the only audience here is the healthcare team.
 */
export function LoginTabs({
  demoAccounts,
  demoEnabled,
}: {
  demoAccounts: DemoAccount[];
  demoEnabled: boolean;
}) {
  return (
    <div className="space-y-4">
      <LoginForm variant="staff" />

      {demoEnabled ? (
        demoAccounts.length > 0 ? (
          <DemoLoginCard accounts={demoAccounts} />
        ) : (
          <p className="flex items-start gap-2 rounded-xl border border-dashed border-border bg-card p-3.5 text-xs leading-relaxed text-muted-foreground">
            <Info className="mt-0.5 size-3.5 shrink-0" aria-hidden />
            Demo accounts have not been created yet. Run{' '}
            <code className="mx-1 font-mono">npm run db:seed</code> to load the synthetic demo
            data, then reload this page.
          </p>
        )
      ) : (
        <p className="flex items-start gap-2 rounded-xl border border-border bg-card p-3.5 text-xs leading-relaxed text-muted-foreground shadow-xs">
          <Info className="mt-0.5 size-3.5 shrink-0" aria-hidden />
          Demo mode is disabled. Sign in with the credentials issued by your facility
          administrator.
        </p>
      )}
    </div>
  );
}