import Link from 'next/link';
import type { LucideIcon } from 'lucide-react';
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  Bell,
  BriefcaseMedical,
  Building2,
  ChevronRight,
  CircleUser,
  ClipboardList,
  Cross,
  Factory,
  FileText,
  HeartPulse,
  Hospital,
  Languages,
  LayoutDashboard,
  ListChecks,
  Lock,
  Mic,
  ScanText,
  School,
  Search,
  Settings,
  ShieldAlert,
  ShieldCheck,
  Stethoscope,
  Tent,
  UserRound,
  Users,
  XCircle,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, Panel } from '@/components/ui/card';
import { CategoryBadge, StatusBadge } from '@/components/ui/domain-badges';
import { ThemeToggle } from '@/components/ui/theme-toggle';
import {
  ALL_ROLES,
  FACILITY_TYPE_LABELS,
  LANGUAGE_CODES,
  ROLE_LABELS,
  TRIAGE_DISCLAIMER,
  URGENCY_SIGNAL_STATEMENT,
  type RoleKey,
} from '@/lib/constants';
import { TRIAGE_RULES } from '@/lib/triageRules';
import { cn } from '@/lib/utils';

/**
 * Public landing page.
 *
 * Its job on demo day is to state the product's purpose, its audience, and —
 * prominently — what it explicitly does NOT do. Everything on this page is
 * rendered from the same tokens, badge components and constants the clinical
 * dashboard uses, so the marketing surface cannot drift away from the product.
 */

// ------------------------------------------------------------------ content --

const WORKFLOW = [
  'Patient provides information',
  'Consent',
  'AI organises the information',
  'Rule engine checks warning signs',
  'Health worker screening',
  'Nurse review',
  'Doctor review',
  'Medical officer oversight',
  'Referral / follow-up / closure',
];

const CAPABILITIES: { icon: LucideIcon; title: string; body: string }[] = [
  {
    icon: Mic,
    title: 'Voice, text and documents',
    body: 'Patients describe the problem by speaking or typing in their own language, and can photograph a lab report or prescription.',
  },
  {
    icon: ScanText,
    title: 'Reports read, not replaced',
    body: 'Uploaded documents are read with OCR, then structured for a human to verify. The original file is always kept alongside the extracted text.',
  },
  {
    icon: Languages,
    title: 'English, Hindi and regional languages',
    body: 'The original wording is preserved permanently, with a translated version and an English structured summary kept beside it.',
  },
  {
    icon: ShieldCheck,
    title: 'Deterministic safety layer',
    body: 'A transparent, configurable rule engine — not the language model — decides when a case carries an urgency signal.',
  },
  {
    icon: ClipboardList,
    title: 'No case lost in a queue',
    body: 'Every case has a state, an owner and a complete audit history. Requests for more information return the case to the reviewer who asked.',
  },
  {
    icon: LayoutDashboard,
    title: 'Dashboards per role',
    body: 'Health workers, nurses, doctors, medical officers and administrators each see only what their role requires.',
  },
];

/** Deliberately phrased as capabilities the system refuses to have. */
const LIMITS = [
  'It does not diagnose disease.',
  'It does not prescribe or recommend medicines.',
  'It does not recommend treatment or investigations.',
  'It does not replace doctors, nurses or medical officers.',
  'It does not let the language model decide an emergency.',
  'It does not modify or delete what a patient originally said.',
];

const AUDIENCES: { icon: LucideIcon; label: string }[] = [
  { icon: Hospital, label: FACILITY_TYPE_LABELS.GOVERNMENT_HOSPITAL },
  { icon: Cross, label: FACILITY_TYPE_LABELS.PHC },
  { icon: School, label: FACILITY_TYPE_LABELS.CAMPUS_CLINIC },
  { icon: BriefcaseMedical, label: FACILITY_TYPE_LABELS.COMPANY_CLINIC },
  { icon: Factory, label: FACILITY_TYPE_LABELS.INDUSTRIAL_HEALTH_UNIT },
  { icon: Tent, label: FACILITY_TYPE_LABELS.PUBLIC_HEALTH_CAMP },
];

const ROLE_DESCRIPTIONS: Record<RoleKey, { icon: LucideIcon; body: string }> = {
  PATIENT: {
    icon: Users,
    body: 'No account needed — a health worker opens the case at intake, and a nurse approves it before it moves on.',
  },
  HEALTH_WORKER: {
    icon: Stethoscope,
    body: 'Create cases, capture information, review the AI-assisted summary, correct it, and screen for the next reviewer.',
  },
  NURSE: {
    icon: Activity,
    body: 'Approves every case the health worker sends: structured triage note, missing information, urgency flags, and forwarding with justification.',
  },
  DOCTOR: {
    icon: Stethoscope,
    body: 'The full reviewer workspace: symptoms, timeline, reports, OCR, AI explanation, notes, referral and follow-up actions.',
  },
  MEDICAL_OFFICER: {
    icon: Building2,
    body: 'Facility-level oversight: workload, referral trends, urgency flags, assignment, and aggregated analytics without patient identifiers.',
  },
  SYSTEM_ADMIN: {
    icon: ShieldCheck,
    body: 'Users, facilities, role permissions, AI and language settings, retention policy, and the full audit trail.',
  },
};

/** Every figure here is read from the code — nothing is invented. */
const STATS: { icon: LucideIcon; value: string; label: string; hint: string }[] = [
  {
    icon: LayoutDashboard,
    value: String(ALL_ROLES.length),
    label: 'Role-specific dashboards',
    hint: 'Patient, health worker, nurse, doctor, medical officer, administrator',
  },
  {
    icon: Languages,
    value: String(LANGUAGE_CODES.length),
    label: 'Indian languages, voice and text',
    hint: 'Original wording kept beside every translation',
  },
  {
    icon: ListChecks,
    value: String(TRIAGE_RULES.length),
    label: 'Configured warning signs',
    hint: 'Deterministic, readable, and switchable by an administrator',
  },
  {
    icon: UserRound,
    value: '100%',
    label: 'Human-reviewed decisions',
    hint: 'Every case carries a reviewer, a reason and an audit entry',
  },
];

const FOOTER_LINKS: { title: string; links: { label: string; href: string }[] }[] = [
  {
    title: 'Product',
    links: [
      { label: 'Patient intake', href: '/intake' },
      { label: 'Sign in', href: '/login' },
      { label: 'Request an account', href: '/signup' },
      { label: 'Case lifecycle', href: '/#how-it-works' },
    ],
  },
  {
    title: 'Safeguards',
    links: [
      { label: 'Does not diagnose disease', href: '/#safeguards' },
      { label: 'Does not prescribe medicines', href: '/#safeguards' },
      { label: 'Does not recommend investigations', href: '/#safeguards' },
      { label: 'Does not replace clinicians', href: '/#safeguards' },
    ],
  },
  {
    title: 'Roles',
    links: ALL_ROLES.map((role) => ({ label: ROLE_LABELS[role], href: '/login' })),
  },
];

/**
 * Illustrative queue rows for the hero mockup. The people are the synthetic
 * demo patients created by `prisma/seed.ts`; the categories and statuses are
 * the real workflow values the product uses.
 */
const MOCK_QUEUE: {
  initials: string;
  name: string;
  age: string;
  complaint: string;
  channel: string;
  category: string;
  status: string;
  wait: string;
  urgent: boolean;
}[] = [
  {
    initials: 'RS',
    name: 'Ramesh Sahoo',
    age: '58y',
    complaint: 'Chest tightness during shift',
    channel: 'Text · Hindi',
    category: 'URGENT',
    status: 'UNDER_NURSE_REVIEW',
    wait: '2m',
    urgent: true,
  },
  {
    initials: 'BS',
    name: 'Baby of Kabita Sahu',
    age: '2 mo',
    complaint: 'Not feeding since last night',
    channel: 'Health worker · Odia',
    category: 'URGENT',
    status: 'NEW',
    wait: '6m',
    urgent: true,
  },
  {
    initials: 'SB',
    name: 'Sunita Behera',
    age: '34y',
    complaint: 'Fever for three days, with cough',
    channel: 'Voice note · Odia',
    category: 'REFERRAL',
    status: 'READY_FOR_REVIEW',
    wait: '24m',
    urgent: false,
  },
  {
    initials: 'BM',
    name: 'Bibhuti Mohanty',
    age: '71y',
    complaint: 'Dizziness on standing up',
    channel: 'Text · Odia',
    category: 'REVIEW',
    status: 'AWAITING_INFORMATION',
    wait: '1h 10m',
    urgent: false,
  },
  {
    initials: 'AP',
    name: 'Anita Pradhan',
    age: '27y',
    complaint: 'Dressing review after the camp',
    channel: 'Health worker · Odia',
    category: 'ROUTINE',
    status: 'FOLLOW_UP',
    wait: '2h 40m',
    urgent: false,
  },
];

const RAIL_ITEMS: { icon: LucideIcon; label: string; badge?: string; active?: boolean }[] = [
  { icon: LayoutDashboard, label: 'Dashboard' },
  { icon: ClipboardList, label: 'Triage queue', active: true },
  { icon: AlertTriangle, label: 'Urgent cases', badge: '3' },
  { icon: Users, label: 'Patients' },
  { icon: FileText, label: 'Reports' },
  { icon: Settings, label: 'Settings' },
];

// -------------------------------------------------------------- local pieces --

/** The brand gradient as a real `background-image` (a bare `bg-[var(--x)]`
 *  arbitrary value compiles to `background-color`, which a gradient is not). */
const GRADIENT = 'bg-[image:var(--gradient-brand)]';

function Wordmark({ className }: { className?: string }) {
  return (
    <span className={cn('flex size-9 shrink-0 items-center justify-center rounded-xl text-primary-foreground shadow-sm', GRADIENT, className)}>
      <HeartPulse className="size-4.5" aria-hidden />
    </span>
  );
}

/**
 * Product mockup: a browser-chrome frame around a miniature of the triage
 * queue. It is decorative — assistive technology gets one description of the
 * illustration instead of a second, fake queue.
 */
function ProductMockup() {
  return (
    <div className="relative">
      <span
        aria-hidden
        className={cn('absolute -inset-6 rounded-[2rem] opacity-[0.09] blur-3xl', GRADIENT)}
      />

      <div
        role="img"
        aria-label="Illustration of the triage queue: five synthetic cases with their workflow category, status and waiting time, the top row carrying an urgency flag."
        className="relative overflow-hidden rounded-2xl border border-card-border bg-card shadow-lg"
      >
        <div aria-hidden className="select-none">
          {/* ------------------------------------------------- browser chrome -- */}
          <div className="flex items-center gap-2 border-b border-card-border bg-muted/60 px-3.5 py-2.5">
            <span className="flex shrink-0 items-center gap-1.5">
              <span className="size-2.5 rounded-full bg-red-400/80 dark:bg-red-400/60" />
              <span className="size-2.5 rounded-full bg-amber-400/80 dark:bg-amber-400/60" />
              <span className="size-2.5 rounded-full bg-emerald-400/80 dark:bg-emerald-400/60" />
            </span>
            <span className="ml-1 flex min-w-0 flex-1 items-center gap-1.5 rounded-md border border-card-border bg-background/80 px-2 py-1">
              <Lock className="size-2.5 shrink-0 text-muted-foreground" aria-hidden />
              <span className="truncate font-mono text-[10px] text-muted-foreground">
                triage-support.app/dashboard/queue
              </span>
            </span>
            <span className="hidden shrink-0 items-center gap-1.5 rounded-full border border-card-border bg-card px-2 py-0.5 text-[10px] font-medium text-muted-foreground sm:inline-flex">
              <CircleUser className="size-2.5" aria-hidden />
              Dr. A. Menon
            </span>
          </div>

          <div className="flex">
            {/* ------------------------------------------------- sidebar rail -- */}
            <div className="relative hidden w-[8.5rem] shrink-0 flex-col gap-0.5 overflow-hidden bg-sidebar px-2.5 py-3 text-sidebar-foreground sm:flex">
              <span className="pointer-events-none absolute -left-10 -top-6 size-24 rounded-full bg-[var(--sidebar-glow)] blur-2xl" />
              <div className="relative mb-2 flex items-center gap-1.5 px-1">
                <span className={cn('flex size-5 items-center justify-center rounded-md text-primary-foreground', GRADIENT)}>
                  <HeartPulse className="size-3" aria-hidden />
                </span>
                <span className="truncate text-[10px] font-semibold tracking-[-0.01em]">Triage Support</span>
              </div>
              {RAIL_ITEMS.map((item) => (
                <div
                  key={item.label}
                  className={cn(
                    'relative flex items-center gap-1.5 rounded-md px-1.5 py-1.5 text-[10px]',
                    item.active ? 'bg-sidebar-accent font-medium' : 'text-sidebar-muted',
                  )}
                >
                  <item.icon className="size-3 shrink-0" aria-hidden />
                  <span className="truncate">{item.label}</span>
                  {item.badge ? (
                    <span className="ml-auto inline-flex size-3.5 shrink-0 items-center justify-center rounded-full bg-[var(--destructive)] text-[8px] font-semibold text-[var(--destructive-foreground)] tabular-nums">
                      {item.badge}
                    </span>
                  ) : null}
                </div>
              ))}
              <div className="relative mt-auto flex items-center gap-1.5 rounded-md border border-sidebar-border px-1.5 py-1.5 text-[10px] text-sidebar-muted">
                <Bell className="size-3 shrink-0" aria-hidden />
                <span className="truncate">Notifications</span>
              </div>
            </div>

            {/* --------------------------------------------------------- main -- */}
            <div className="min-w-0 flex-1 p-3.5">
              <div className="flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="display-3 truncate text-[0.9375rem]">Triage queue</p>
                  <p className="mt-0.5 text-[10px] text-muted-foreground">
                    12 open cases · 3 urgency signals
                  </p>
                </div>
                <span className="hidden shrink-0 items-center gap-1.5 rounded-lg border border-card-border bg-background px-2 py-1.5 text-[10px] text-muted-foreground sm:flex">
                  <Search className="size-3" aria-hidden />
                  Search cases
                </span>
              </div>

              {/* filter chips */}
              <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                <span className="inline-flex items-center gap-1 rounded-md border border-card-border bg-secondary px-1.5 py-0.5 text-[9.5px] font-medium">
                  <ListChecks className="size-2.5" aria-hidden />
                  Open
                </span>
                <span className="inline-flex items-center gap-1 rounded-md border border-card-border px-1.5 py-0.5 text-[9.5px] text-muted-foreground">
                  Urgent only
                </span>
                <span className="inline-flex items-center gap-1 rounded-md border border-card-border px-1.5 py-0.5 text-[9.5px] text-muted-foreground">
                  My facility
                </span>
              </div>

              {/* rows */}
              <div className="mt-3 overflow-hidden rounded-xl border border-card-border">
                {MOCK_QUEUE.map((row) => (
                  <div
                    key={row.name}
                    className={cn(
                      'flex items-center gap-2.5 border-b border-card-border/70 px-2.5 py-2 last:border-b-0',
                      row.urgent ? 'bg-[var(--destructive-subtle)]/60' : 'bg-card',
                    )}
                  >
                    {row.urgent ? (
                      <span className="h-7 w-0.5 shrink-0 rounded-full bg-[var(--destructive)]" />
                    ) : (
                      <span className="h-7 w-0.5 shrink-0 rounded-full bg-transparent" />
                    )}

                    <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-primary-subtle text-[9px] font-semibold text-primary">
                      {row.initials}
                    </span>

                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-1.5">
                        <span className="truncate text-[11px] font-medium">{row.name}</span>
                        <span className="shrink-0 text-[9.5px] text-muted-foreground tabular-nums">
                          {row.age}
                        </span>
                        {row.urgent ? (
                          <AlertTriangle className="size-3 shrink-0 text-[var(--destructive)]" aria-hidden />
                        ) : null}
                      </span>
                      <span className="mt-0.5 block truncate text-[9.5px] text-muted-foreground">
                        {row.complaint} · {row.channel}
                      </span>
                    </span>

                    <CategoryBadge
                      category={row.category}
                      className="hidden shrink-0 px-1.5 text-[9px] md:inline-flex"
                    />
                    <StatusBadge
                      status={row.status}
                      className="hidden shrink-0 px-1.5 text-[9px] lg:inline-flex"
                    />
                    <span className="hidden w-11 shrink-0 text-right text-[9.5px] text-muted-foreground tabular-nums xl:block">
                      {row.wait}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>

      <p className="mt-3 text-center text-[11px] leading-relaxed text-muted-foreground">
        Illustrative interface · synthetic demo data · no real patient information
      </p>
    </div>
  );
}

// -------------------------------------------------------------------- page --

export default function LandingPage() {
  return (
    <div className="min-h-screen bg-background">
      {/* ------------------------------------------------------------ navbar -- */}
      <header className="glass sticky top-0 z-40 border-b border-border">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-3 px-4 sm:px-6">
          <Link href="/" className="flex items-center gap-2.5" aria-label="Triage Support Platform — home">
            <Wordmark />
            <span className="flex min-w-0 flex-col justify-center leading-none">
              <span className="hidden text-[0.9375rem] font-semibold tracking-[-0.01em] sm:block">
                Triage Support
              </span>
              <span className="mt-1 hidden text-[10px] font-medium uppercase tracking-[0.14em] text-muted-foreground sm:block">
                Clinical workflow
              </span>
            </span>
          </Link>

          <nav className="flex items-center gap-1" aria-label="Main">
            <Link
              href="#capabilities"
              className="hidden rounded-lg px-3 py-2 text-sm font-medium text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground lg:block"
            >
              What it does
            </Link>
            <Link
              href="#how-it-works"
              className="hidden rounded-lg px-3 py-2 text-sm font-medium text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground md:block"
            >
              How it works
            </Link>
            <Link
              href="#safeguards"
              className="hidden rounded-lg px-3 py-2 text-sm font-medium text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground md:block"
            >
              Safeguards
            </Link>
            <Link
              href="/intake"
              className="hidden rounded-lg px-3 py-2 text-sm font-medium text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground sm:block"
            >
              Patient intake
            </Link>
            <ThemeToggle className="ml-1" />
            <Button asChild size="sm" variant="outline" className="ml-1">
              <Link href="/login">Sign in</Link>
            </Button>
            <Button asChild size="sm" className={cn('ml-1', GRADIENT)}>
              <Link href="/signup">
                Request account
                <ArrowRight aria-hidden />
              </Link>
            </Button>
          </nav>
        </div>
      </header>

      {/* Keep the mandatory wording verbatim and legible. */}
      <div className="border-b border-amber-200/70 bg-amber-50/80 dark:border-amber-500/25 dark:bg-amber-500/[0.09]">
        <div className="mx-auto flex max-w-6xl items-start gap-2.5 px-4 py-3 sm:px-6">
          <ShieldAlert className="mt-0.5 size-4 shrink-0 text-amber-600 dark:text-amber-400" aria-hidden />
          <p className="text-[0.8125rem] leading-relaxed text-amber-900 dark:text-amber-200">
            <span className="font-semibold">Triage-support prototype.</span> {TRIAGE_DISCLAIMER}
          </p>
        </div>
      </div>

      <main>
        {/* ------------------------------------------------------------ hero -- */}
        <section className="relative overflow-hidden">
          <div aria-hidden className="mesh absolute inset-0" />
          <div aria-hidden className="grid-texture absolute inset-0 opacity-40 dark:opacity-20" />

          <div className="relative mx-auto max-w-6xl px-4 py-14 sm:px-6 lg:py-24">
            <div className="grid items-center gap-12 lg:grid-cols-[1.04fr_1fr] lg:gap-16">
              <div className="animate-fade-up">
                <span className="inline-flex items-center gap-2 rounded-full bg-primary-subtle px-3 py-1.5 text-xs font-medium text-primary ring-1 ring-inset ring-[var(--ring)]/20">
                  <Activity className="size-3.5" aria-hidden />
                  Human-in-the-loop triage support
                </span>

                <h1 className="display-1 mt-5 text-balance">
                  Get the right information to the right clinician,{' '}
                  <span className={cn('bg-clip-text text-transparent', GRADIENT)}>faster</span>.
                </h1>

                <p className="mt-5 max-w-xl text-base leading-relaxed text-muted-foreground">
                  Patients describe their problem in their own language, by voice, by text, or by
                  photographing a report. The platform organises that information, flags configured
                  warning signs, and routes the case through health worker, nurse and doctor review —
                  so a qualified professional decides, with a complete picture in front of them.
                </p>

                <div className="mt-7 flex flex-col gap-3 sm:flex-row sm:items-center">
                  <Button asChild size="lg" className={GRADIENT}>
                    <Link href="/login">
                      Open the dashboards
                      <ArrowRight aria-hidden />
                    </Link>
                  </Button>
                  <Button asChild size="lg" variant="outline">
                    <Link href="/intake">
                      Try patient intake
                      <ChevronRight aria-hidden />
                    </Link>
                  </Button>
                </div>

                <div className="mt-7 flex flex-wrap items-center gap-x-5 gap-y-2 text-xs font-medium text-muted-foreground">
                  <span className="inline-flex items-center gap-1.5">
                    <ShieldCheck className="size-3.5 text-[var(--success)]" aria-hidden />
                    Synthetic demo data only
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <Lock className="size-3.5" aria-hidden />
                    No real patient information
                  </span>
                </div>
              </div>

              <div className="animate-fade-up [animation-delay:140ms]">
                <ProductMockup />
              </div>
            </div>
          </div>
        </section>

        {/* ----------------------------------------------------- stats band -- */}
        <section className="mx-auto max-w-6xl px-4 pb-16 sm:px-6">
          <ul className="grid gap-px overflow-hidden rounded-2xl border border-card-border bg-border shadow-sm sm:grid-cols-2 lg:grid-cols-4">
            {STATS.map((stat) => (
              <li key={stat.label} className="bg-card p-6">
                <span className="inline-flex size-9 items-center justify-center rounded-xl bg-primary-subtle text-primary ring-1 ring-inset ring-[var(--ring)]/15">
                  <stat.icon className="size-4" aria-hidden />
                </span>
                <p className="mt-4 text-[2.25rem] font-semibold leading-none tracking-[-0.03em] tabular-nums">
                  {stat.value}
                </p>
                <p className="mt-2 text-sm font-medium">{stat.label}</p>
                <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">{stat.hint}</p>
              </li>
            ))}
          </ul>
        </section>

        {/* ------------------------------------------------- audience strip -- */}
        <section className="border-y border-border bg-muted/40 py-10">
          <div className="mx-auto max-w-6xl px-4 sm:px-6">
            <p className="text-center text-[11px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">
              Designed for public and workplace health settings
            </p>
            <ul className="mt-6 flex flex-wrap justify-center gap-2">
              {AUDIENCES.map((audience) => (
                <li
                  key={audience.label}
                  className="inline-flex items-center gap-2 rounded-full border border-card-border bg-card px-3.5 py-2 text-xs font-medium shadow-xs transition-colors hover:border-[var(--ring)]/40"
                >
                  <audience.icon className="size-3.5 text-primary" aria-hidden />
                  {audience.label}
                </li>
              ))}
            </ul>
          </div>
        </section>

        {/* --------------------------------------------------- capabilities -- */}
        <section id="capabilities" className="mx-auto max-w-6xl scroll-mt-20 px-4 py-16 sm:px-6 lg:py-20">
          <div className="max-w-3xl">
            <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-primary">
              What it does
            </p>
            <h2 className="display-2 mt-2">Every capability organises information for a human</h2>
            <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
              None of these features makes a clinical decision. They capture, translate, structure and
              route — and they show their work at every step.
            </p>
          </div>

          <div className="mt-9 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {CAPABILITIES.map((item) => (
              <Card key={item.title} interactive className="p-5">
                <span
                  className={cn(
                    'inline-flex size-11 items-center justify-center rounded-xl text-primary-foreground shadow-sm',
                    GRADIENT,
                  )}
                >
                  <item.icon className="size-5" aria-hidden />
                </span>
                <h3 className="mt-4 text-[0.9375rem] font-semibold tracking-[-0.01em]">{item.title}</h3>
                <p className="mt-2 text-[0.8125rem] leading-relaxed text-muted-foreground">{item.body}</p>
              </Card>
            ))}
          </div>
        </section>

        {/* --------------------------------------------- what it will not do -- */}
        <section id="safeguards" className="mx-auto max-w-6xl scroll-mt-20 px-4 pb-16 sm:px-6 lg:pb-20">
          <Panel
            tone="danger"
            icon={<ShieldAlert className="size-4" aria-hidden />}
            title="What this system will not do"
            hint="The boundary is part of the product, not a footnote to it."
            bodyClassName="p-0"
          >
            <ul className="grid gap-x-8 gap-y-3.5 px-5 py-5 sm:grid-cols-2 sm:px-6">
              {LIMITS.map((limit) => (
                <li key={limit} className="flex items-start gap-2.5">
                  <XCircle className="mt-0.5 size-4 shrink-0 text-[var(--destructive)]" aria-hidden />
                  <span className="text-sm leading-relaxed">{limit}</span>
                </li>
              ))}
            </ul>
            <div className="border-t border-red-200/60 bg-card/70 px-5 py-4 sm:px-6 dark:border-red-500/20">
              <p className="flex items-start gap-2 text-xs leading-relaxed text-muted-foreground">
                <ShieldCheck className="mt-0.5 size-3.5 shrink-0 text-[var(--success)]" aria-hidden />
                <span>
                  Every case is reviewed by a qualified healthcare professional, and every automatic
                  decision the platform makes is recorded in an audit log alongside the human decision
                  that followed it.
                </span>
              </p>
            </div>
          </Panel>
        </section>

        {/* -------------------------------------------------- how it works --- */}
        <section
          id="how-it-works"
          className="relative scroll-mt-20 overflow-hidden border-y border-border bg-muted/30 py-16 lg:py-20"
        >
          <div aria-hidden className="grid-texture absolute inset-0 opacity-50 dark:opacity-20" />
          <div className="relative mx-auto grid max-w-6xl gap-10 px-4 sm:px-6 lg:grid-cols-[0.9fr_1fr] lg:gap-16">
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-primary">
                Case lifecycle
              </p>
              <h2 className="display-2 mt-2">Nine steps, with a reviewer at every decision point</h2>
              <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
                The lifecycle is real application state, not a diagram. A case can be sent back for
                more information, escalated, referred or closed — and it returns to the reviewer who
                asked, never to a queue nobody owns.
              </p>

              <figure className="mt-7 rounded-xl border border-card-border bg-card p-5 shadow-sm">
                <blockquote className="text-sm font-medium leading-relaxed">
                  “{URGENCY_SIGNAL_STATEMENT}”
                </blockquote>
                <figcaption className="mt-2 text-xs leading-relaxed text-muted-foreground">
                  What the platform says when a configured warning sign matches. It never names a
                  condition, and it never closes a case on its own.
                </figcaption>
              </figure>
            </div>

            <ol className="relative">
              {WORKFLOW.map((step, index) => (
                <li key={step} className="flex gap-4 pb-5 last:pb-0">
                  <div className="flex flex-col items-center">
                    <span
                      className={cn(
                        'flex size-8 shrink-0 items-center justify-center rounded-full text-[11px] font-semibold text-primary-foreground shadow-sm ring-4 ring-background tabular-nums',
                        GRADIENT,
                      )}
                    >
                      {index + 1}
                    </span>
                    {index < WORKFLOW.length - 1 ? (
                      <span
                        aria-hidden
                        className="mt-1 w-px flex-1 bg-gradient-to-b from-[var(--ring)]/45 to-[var(--ring)]/5"
                      />
                    ) : null}
                  </div>
                  <div className="pt-1.5">
                    <p className="text-sm font-medium leading-snug">{step}</p>
                    {index === 3 ? (
                      <p className="mt-1 flex items-start gap-1.5 text-xs leading-relaxed text-muted-foreground">
                        <ShieldCheck className="mt-0.5 size-3.5 shrink-0 text-[var(--success)]" aria-hidden />
                        Runs without the language model, so it works even when AI is unavailable.
                      </p>
                    ) : null}
                  </div>
                </li>
              ))}
            </ol>
          </div>
        </section>

        {/* ---------------------------------------------------------- roles -- */}
        <section className="mx-auto max-w-6xl px-4 py-16 sm:px-6 lg:py-20">
          <div className="max-w-3xl">
            <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-primary">
              Roles
            </p>
            <h2 className="display-2 mt-2">
              Built around {ALL_ROLES.length} roles, each with its own view
            </h2>
            <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
              Access is enforced on the server against the role, not hidden in the interface. A patient
              sees a status, never clinical detail; an administrator sees the audit trail, never the
              clinical narrative.
            </p>
          </div>

          <div className="mt-9 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {ALL_ROLES.map((role) => {
              const meta = ROLE_DESCRIPTIONS[role];
              return (
                <Card key={role} interactive className="p-5">
                  <span className="inline-flex size-10 items-center justify-center rounded-xl bg-muted text-muted-foreground ring-1 ring-inset ring-card-border">
                    <meta.icon className="size-4.5" aria-hidden />
                  </span>
                  <h3 className="mt-4 text-[0.9375rem] font-semibold tracking-[-0.01em]">
                    {ROLE_LABELS[role]}
                  </h3>
                  <p className="mt-2 text-[0.8125rem] leading-relaxed text-muted-foreground">
                    {meta.body}
                  </p>
                </Card>
              );
            })}
          </div>
        </section>

        {/* ------------------------------------------------------- CTA band -- */}
        <section className="mx-auto max-w-6xl px-4 pb-16 sm:px-6 lg:pb-20">
          <div
            className={cn(
              'relative overflow-hidden rounded-2xl px-6 py-12 text-center shadow-lg sm:px-12 lg:py-14',
              GRADIENT,
            )}
          >
            <span aria-hidden className="grid-texture absolute inset-0 opacity-20" />
            <div className="relative">
              <h2 className="display-2 text-balance text-primary-foreground">
                Every case ends with a person, not a prediction
              </h2>
              <p className="mx-auto mt-4 max-w-2xl text-sm leading-relaxed text-primary-foreground/90">
                Walk the whole flow with synthetic accounts: intake in ten Indian languages, a
                deterministic urgency check, and the health worker, nurse and doctor workspaces.
              </p>
              <div className="mt-8 flex flex-col justify-center gap-3 sm:flex-row">
                <Button
                  asChild
                  size="lg"
                  variant="secondary"
                  className="bg-background text-foreground shadow-lg hover:bg-background/90"
                >
                  <Link href="/login">
                    Open the dashboards
                    <ArrowRight aria-hidden />
                  </Link>
                </Button>
                <Button
                  asChild
                  size="lg"
                  variant="ghost"
                  className="border border-primary-foreground/40 text-primary-foreground hover:bg-primary-foreground/10"
                >
                  <Link href="/intake">
                    Try patient intake
                    <ChevronRight aria-hidden />
                  </Link>
                </Button>
              </div>
            </div>
          </div>
        </section>
      </main>

      {/* ------------------------------------------------------------ footer -- */}
      <footer className="border-t border-border bg-card">
        <div className="mx-auto max-w-6xl px-4 py-12 sm:px-6">
          <div className="grid gap-10 lg:grid-cols-[1.4fr_1fr_1fr_1fr]">
            <div className="max-w-sm">
              <Link href="/" className="flex items-center gap-2.5" aria-label="Triage Support Platform — home">
                <Wordmark />
                <span className="text-[0.9375rem] font-semibold tracking-[-0.01em]">
                  Triage Support
                </span>
              </Link>
              <p className="mt-4 text-xs leading-relaxed text-muted-foreground">
                A human-in-the-loop triage support prototype for government hospitals, primary health
                centres, camps and workplace clinics. Built for demonstration, education and review.
              </p>
              <p className="mt-4 inline-flex items-center gap-1.5 rounded-full border border-card-border bg-muted/60 px-3 py-1.5 text-[11px] font-medium text-muted-foreground">
                <ShieldCheck className="size-3.5" aria-hidden />
                Educational hackathon prototype · synthetic data only
              </p>
            </div>

            {FOOTER_LINKS.map((column) => (
              <nav key={column.title} aria-label={column.title}>
                <h2 className="text-[11px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">
                  {column.title}
                </h2>
                <ul className="mt-4 space-y-2.5">
                  {column.links.map((link) => (
                    <li key={`${column.title}-${link.label}`}>
                      <Link
                        href={link.href}
                        className="text-xs leading-relaxed text-muted-foreground transition-colors hover:text-foreground"
                      >
                        {link.label}
                      </Link>
                    </li>
                  ))}
                </ul>
              </nav>
            ))}
          </div>

          <div className="mt-10 border-t border-border pt-6">
            <p className="text-xs leading-relaxed text-muted-foreground">
              <span className="font-semibold text-foreground">{TRIAGE_DISCLAIMER}</span> Urgency and
              triage categories used in this application are workflow and priority buckets. They are
              not medical diagnoses.
            </p>
          </div>
        </div>
      </footer>
    </div>
  );
}
