import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import {
  ArrowLeft,
  CalendarClock,
  FileText,
  Hospital,
  Info,
  MessageCircleQuestion,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';

import { canAccessCase, getCurrentUser } from '@/lib/auth';
import { getCaseDetail } from '@/server/queries';
import {
  LANGUAGES,
  ROLE_HOME,
  ROLES,
  TRIAGE_DISCLAIMER,
  languageLabel,
  type LanguageCode,
  type RoleKey,
} from '@/lib/constants';
import { formatDate, formatDateTime } from '@/lib/utils';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { AiGeneratedChip } from '@/components/ui/domain-badges';
import { FollowUpAnswerForm } from '@/components/portal/portal-client';
import { patientStatus, patientTimeline } from '@/components/portal/patient-status';

/**
 * PATIENT CASE VIEW — read-only, patient-appropriate content only.
 *
 * HARD RULE: this page must never render a triage category, an urgency flag, an
 * AI summary, the missing-information list, reviewer notes, symptoms, or any
 * other clinical material. `getCaseDetail` returns the full clinical workspace,
 * so this file deliberately reads only the handful of fields a patient may see:
 * their own words, the translation, the plain-language status, patient-visible
 * audit milestones, a follow-up date and a referral destination.
 *
 * Access is re-checked here with `canAccessCase`; a case that is not the
 * signed-in patient's own is answered with a 404, never a 403, so the page
 * cannot be used to discover whether another person's case exists.
 */
export const metadata = { title: 'Case details' };

export default async function PortalCaseDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;

  const user = await getCurrentUser();
  if (!user) redirect('/login');
  if (user.roleKey !== ROLES.PATIENT) {
    redirect(ROLE_HOME[user.roleKey as RoleKey] ?? '/dashboard');
  }

  const record = await getCaseDetail(id);
  if (!record) notFound();

  const mayView = canAccessCase(user, {
    facilityId: record.facilityId,
    patientUserId: record.patient.userId,
  });
  if (!mayView) notFound();

  const status = patientStatus(record.status);
  const timeline = patientTimeline(record.auditLogs);
  const originalLanguageName = LANGUAGES[record.originalLanguage as LanguageCode]
    ? `${languageLabel(record.originalLanguage, true)} · ${languageLabel(record.originalLanguage)}`
    : record.originalLanguage.toUpperCase();

  const upcomingFollowUps = record.followUps.filter(
    (item) => item.status === 'SCHEDULED' || item.status === 'DUE',
  );
  const pastFollowUps = record.followUps.filter((item) => item.status === 'COMPLETED');

  const activeReferral =
    record.referrals.find((item) => item.status !== 'CANCELLED' && item.status !== 'DRAFT') ?? null;

  const pendingQuestions = record.questions.filter(
    (question) => question.status === 'PENDING' && question.targetRole === 'PATIENT',
  );

  const facilityPhone = record.facility.contactPhone;

  return (
    <div className="space-y-5">
      <Button asChild variant="ghost" size="lg" className="-ml-2">
        <Link href="/portal">
          <ArrowLeft className="size-4" aria-hidden />
          All my cases
        </Link>
      </Button>

      {/* ------------------------------------------------------------ header */}
      <Card className="ring-gradient overflow-hidden rounded-2xl bg-[image:var(--gradient-surface)] shadow-md">
        <CardContent className="space-y-4 p-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">
                Your reference number
              </p>
              <h1 className="mt-1 break-all font-mono text-3xl font-bold tracking-wider text-primary">
                {record.caseCode}
              </h1>
              <p className="mt-1.5 text-xs text-muted-foreground">
                Sent on {formatDate(record.submittedAt ?? record.createdAt)}
              </p>
            </div>
            <Badge tone={status.tone} dot className="px-3 py-1.5 text-xs">
              {status.label}
            </Badge>
          </div>
          <p className="text-sm leading-relaxed text-muted-foreground">{status.detail}</p>
        </CardContent>
      </Card>

      {/* ------------------------------------------------------- your words */}
      <Card className="rounded-2xl shadow-sm">
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <MessageCircleQuestion className="size-4 text-muted-foreground" aria-hidden />
            What you told us
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="rounded-xl border border-card-border bg-muted/40 p-4">
            <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">
              Your own words — kept exactly as you gave them ({originalLanguageName})
            </p>
            <p
              className="mt-2.5 whitespace-pre-wrap text-base leading-relaxed"
              lang={record.originalLanguage}
            >
              {record.patientNarrative ?? '—'}
            </p>
          </div>

          {record.translatedText ? (
            <div className="rounded-xl border border-violet-200/80 bg-violet-50/50 p-4 dark:border-violet-500/25 dark:bg-violet-500/[0.08]">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-violet-800 dark:text-violet-200">
                  English translation
                </p>
                <AiGeneratedChip label="AI-assisted — unverified" />
              </div>
              <p className="mt-2.5 whitespace-pre-wrap text-sm leading-relaxed">
                {record.translatedText}
              </p>
              <p className="mt-2.5 text-[11px] leading-relaxed text-violet-900/80 dark:text-violet-200/80">
                This translation was produced with AI assistance and has not been verified by a
                person. Your original words above are the record that is used.
              </p>
            </div>
          ) : null}
        </CardContent>
      </Card>

      {/* --------------------------------------------------------- timeline */}
      <Card className="rounded-2xl shadow-sm">
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <FileText className="size-4 text-muted-foreground" aria-hidden />
            What has happened so far
          </CardTitle>
        </CardHeader>
        <CardContent>
          {timeline.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              Your case is with the care team. Nothing has been recorded here yet.
            </p>
          ) : (
            <ol className="space-y-0">
              {timeline.map((entry, index) => (
                <li key={entry.key} className="flex gap-3.5">
                  <div className="flex flex-col items-center">
                    <span
                      className="mt-1.5 size-2.5 shrink-0 rounded-full bg-[image:var(--gradient-brand)]"
                      aria-hidden
                    />
                    {index < timeline.length - 1 ? <span className="w-px flex-1 bg-border" /> : null}
                  </div>
                  <div className="pb-5">
                    <p className="text-sm font-medium leading-snug">{entry.label}</p>
                    <p className="mt-0.5 text-xs text-muted-foreground tabular-nums">
                      {formatDateTime(entry.at)}
                    </p>
                    <p className="mt-1 text-xs leading-relaxed text-muted-foreground">{entry.detail}</p>
                  </div>
                </li>
              ))}
            </ol>
          )}
        </CardContent>
      </Card>

      {/* -------------------------------------------------------- follow up */}
      {upcomingFollowUps.length > 0 || pastFollowUps.length > 0 ? (
        <Card className="rounded-2xl shadow-sm">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <CalendarClock className="size-4 text-muted-foreground" aria-hidden />
              Follow-up
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            {upcomingFollowUps.map((item) => (
              <div
                key={item.id}
                className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900 dark:border-amber-500/25 dark:bg-amber-500/[0.09] dark:text-amber-200"
              >
                <p className="font-semibold tabular-nums">
                  Please come to {record.facility.name} on {formatDate(item.dueDate)}.
                </p>
                <p className="mt-1.5 text-xs leading-relaxed">
                  Bring this reference number with you. If you cannot come on that day, contact your
                  health centre.
                </p>
              </div>
            ))}
            {pastFollowUps.map((item) => (
              <p key={item.id} className="text-xs text-muted-foreground">
                A follow-up visit was completed on {formatDate(item.completedAt ?? item.dueDate)}.
              </p>
            ))}
          </CardContent>
        </Card>
      ) : null}

      {/* ---------------------------------------------------------- referral */}
      {activeReferral ? (
        <Card className="rounded-2xl shadow-sm">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Hospital className="size-4 text-muted-foreground" aria-hidden />
              Referral
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-2.5">
            <p className="text-sm leading-relaxed">
              Your case has been sent to{' '}
              <span className="font-medium">
                {activeReferral.toFacility?.name ??
                  activeReferral.toFacilityName ??
                  'another health facility'}
                {activeReferral.toFacility?.district
                  ? `, ${activeReferral.toFacility.district}`
                  : ''}
              </span>
              .
            </p>
            <p className="text-xs text-muted-foreground">
              {activeReferral.sentAt
                ? `Sent on ${formatDate(activeReferral.sentAt)}`
                : `Prepared on ${formatDate(activeReferral.createdAt)}`}
            </p>
            <p className="text-xs leading-relaxed text-muted-foreground">
              Please go to that facility and show them this reference number.
            </p>
          </CardContent>
        </Card>
      ) : null}

      {/* --------------------------------------------------------- questions */}
      {pendingQuestions.length > 0 ? (
        <Card className="rounded-2xl shadow-sm">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <MessageCircleQuestion className="size-4 text-muted-foreground" aria-hidden />
              The care team would like to know
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-5">
            {pendingQuestions.map((question) => (
              <div key={question.id} className="space-y-3 rounded-xl border border-card-border p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-base font-medium leading-snug">{question.question}</p>
                  {question.source === 'AI_ASSISTED' ? (
                    <AiGeneratedChip label="AI-assisted — unverified" />
                  ) : null}
                </div>
                {question.source === 'AI_ASSISTED' ? (
                  <p className="text-[11px] leading-relaxed text-muted-foreground">
                    This question was prepared with AI assistance and has not been checked by a
                    person.
                  </p>
                ) : null}
                <FollowUpAnswerForm caseId={record.id} questionId={question.id} />
              </div>
            ))}
          </CardContent>
        </Card>
      ) : null}

      {/* ------------------------------------------------------------- help */}
      <Card className="rounded-2xl shadow-sm">
        <CardContent className="space-y-3.5 p-5">
          <p className="flex items-start gap-2.5 text-sm leading-relaxed">
            <Info className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden />
            <span>
              <span className="font-medium">Questions? Contact your health centre.</span>{' '}
              {record.facility.name}
              {facilityPhone ? ` · ${facilityPhone}` : ''}
            </span>
          </p>
          <p className="flex items-start gap-2 text-xs leading-relaxed text-muted-foreground">
            <Sparkles className="mt-0.5 size-3.5 shrink-0" aria-hidden />
            Anything shown with an &ldquo;AI-assisted&rdquo; label was produced with AI and has not been
            verified by a person. Your own words are always kept exactly as you gave them.
          </p>
          <p className="flex items-start gap-2 text-xs leading-relaxed text-muted-foreground">
            <ShieldCheck className="mt-0.5 size-3.5 shrink-0 text-[var(--success)]" aria-hidden />
            This page shows only what is meant for you: your own words, where your case has reached,
            and any follow-up or referral. Clinical working notes stay with the care team.
          </p>
          <p className="rounded-xl border border-amber-200/70 bg-amber-50/80 p-3.5 text-[11px] leading-relaxed text-amber-900 dark:border-amber-500/25 dark:bg-amber-500/[0.09] dark:text-amber-200">
            {TRIAGE_DISCLAIMER}
          </p>
        </CardContent>
      </Card>
    </div>
  );
}
