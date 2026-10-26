import Link from 'next/link';
import { redirect } from 'next/navigation';
import { ArrowRight, ClipboardList, MessageCircleQuestion, Plus } from 'lucide-react';

import { getCurrentUser } from '@/lib/auth';
import { listCases } from '@/server/queries';
import { ROLE_HOME, ROLES, type RoleKey } from '@/lib/constants';
import { formatDate, relativeTime } from '@/lib/utils';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/feedback';
import { patientStatus } from '@/components/portal/patient-status';

/**
 * Portal home — the patient's own cases, in plain language.
 *
 * Deliberately shows only: the reference number, the date, and a patient-facing
 * status sentence. Never the clinical status enum, never a triage category,
 * never an urgency flag.
 */
export const metadata = { title: 'My cases' };

export default async function PortalHomePage() {
  const user = await getCurrentUser();
  if (!user) redirect('/login');
  if (user.roleKey !== ROLES.PATIENT) {
    redirect(ROLE_HOME[user.roleKey as RoleKey] ?? '/dashboard');
  }

  // The shared query layer decides scope; 'patient' means "only the cases whose
  // patient record belongs to this signed-in account".
  // `sort: 'oldest'` is used on purpose: the default ordering ranks cases by
  // urgency, and the ORDER of a patient's cards must not hint at a category.
  const { cases } = await listCases({ scope: 'patient', userId: user.id, take: 50, sort: 'oldest' });
  const mine = [...cases].reverse();

  return (
    <div className="space-y-6">
      <div className="space-y-2">
        <h1 className="hero-greeting text-balance">Hello, {user.fullName.split(' ')[0]}</h1>
        <p className="text-[0.9375rem] leading-relaxed text-muted-foreground">
          This page shows the cases you have sent to your health centre, and what is happening with
          each one.
        </p>
      </div>

      <Button asChild variant="darkPill" size="xl" className="w-full rounded-full font-semibold shadow-md">
        <Link href="/intake">
          <Plus className="size-6" aria-hidden />
          Start a new case
        </Link>
      </Button>

      {mine.length === 0 ? (
        <EmptyState
          icon={<ClipboardList aria-hidden />}
          title="You have not sent anything yet"
          description="When you tell us about a health problem, it will appear here so you can follow what is happening."
          action={
            <Button asChild size="lg">
              <Link href="/intake">Tell us your problem</Link>
            </Button>
          }
        />
      ) : (
        <ul className="space-y-3">
          {mine.map((item) => {
            const status = patientStatus(item.status);
            return (
              <li key={item.id}>
                <Card className="rounded-2xl shadow-sm transition-all duration-200 hover:-translate-y-0.5 hover:shadow-lg">
                  <CardContent className="space-y-4 p-5">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">
                          Reference number
                        </p>
                        <p className="mt-0.5 font-mono text-lg font-bold tracking-wider text-primary">
                          {item.caseCode}
                        </p>
                        <p className="mt-1 text-xs text-muted-foreground">
                          Sent on {formatDate(item.createdAt)}
                        </p>
                      </div>
                      <Badge tone={status.tone} dot className="px-3 py-1.5 text-xs">
                        {status.label}
                      </Badge>
                    </div>

                    <p className="text-sm leading-relaxed text-muted-foreground">{status.detail}</p>

                    {item.requiresInfo ? (
                      <p className="flex items-start gap-2.5 rounded-xl border border-orange-200 bg-orange-50 p-3 text-xs leading-relaxed text-orange-900 dark:border-orange-500/25 dark:bg-orange-500/[0.09] dark:text-orange-200">
                        <MessageCircleQuestion className="mt-0.5 size-4 shrink-0" aria-hidden />
                        The care team needs a little more information — someone will contact you.
                      </p>
                    ) : null}

                    <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border/70 pt-3">
                      <span className="text-[11px] text-muted-foreground">
                        Last update {relativeTime(item.lastActivityAt ?? item.createdAt)}
                      </span>
                      <Button asChild variant="outline" size="lg">
                        <Link href={`/portal/cases/${item.id}`}>
                          See details
                          <ArrowRight className="size-4" aria-hidden />
                        </Link>
                      </Button>
                    </div>
                  </CardContent>
                </Card>
              </li>
            );
          })}
        </ul>
      )}

      <p className="rounded-2xl border border-card-border bg-card p-4 text-center text-xs leading-relaxed text-muted-foreground shadow-xs">
        If you feel much worse, do not wait for this page — go to the nearest health centre or ask
        the health worker.
      </p>
    </div>
  );
}
