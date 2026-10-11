'use client';

import * as React from 'react';
import Link from 'next/link';
import {
  AlertCircle,
  ArrowLeft,
  Check,
  CheckCircle2,
  ChevronRight,
  CircleHelp,
  ClipboardList,
  FilePlus2,
  FileText,
  History,
  Languages,
  Loader2,
  LogIn,
  MessageCircle,
  Mic,
  MicOff,
  Phone,
  Plus,
  ShieldCheck,
  Sparkles,
  Square,
  Trash2,
  UserRound,
  Volume2,
} from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, Panel } from '@/components/ui/card';
import { Checkbox, Field, Input, Label, Select, Textarea } from '@/components/ui/input';
import { AiAssistBanner, Alert } from '@/components/ui/feedback';
import { AiGeneratedChip } from '@/components/ui/domain-badges';
import { useToast } from '@/components/ui/toast';
import { cn, formatBytes } from '@/lib/utils';
import { QuestionAnswer } from './question-answer';
import { VoiceIntakeAssistant } from './voice-intake-assistant';
import { hasVoiceFor, useQuestionSpeech } from './use-question-speech';
import {
  AI_UNAVAILABLE_MESSAGE,
  ALLOWED_UPLOAD_MIME,
  LANGUAGES,
  LANGUAGE_CODES,
  MAX_UPLOAD_BYTES,
  REPORT_KINDS,
  ROLE_LABELS,
  TONE_CLASSES,
  TRIAGE_DISCLAIMER,
  languageLabel,
  type LanguageCode,
} from '@/lib/constants';

/**
 * PATIENT INTAKE WIZARD — six steps, mobile first, one idea per screen.
 *
 * STEP ORDER (the product-owner flow — documents come FIRST):
 *   1. Before we start   — language + consent (+ non-blocking session check)
 *   2. Your details      — prefilled from the saved patient record when present
 *   3. Documents         — optional; the CASE IS CREATED at this step's Continue
 *   4. What is the problem — text AND voice, both live (the case already exists)
 *   5. Check & questions — the AI pass runs; the patient sees a patient-safe
 *                          summary and answers follow-up questions inline
 *   6. Done              — case reference + what happens next
 *
 * DESIGN CONSTRAINTS (all deliberate):
 *  - Large tap targets (`size="xl"`), large text, single column, generous space.
 *  - Plain language only. Nothing here diagnoses, prescribes or advises treatment.
 *  - The patient's words are never rewritten or removed. A voice transcript is
 *    *appended*; the original recording is not stored by the browser.
 *  - NO triage category, urgency flag, severity, AI summary text, structured
 *    note or staff review is ever rendered here. Step 5 keeps ONLY four
 *    patient-safe lists in component state (see `Understood`); staff fields
 *    from `GET /api/cases/[id]` are mapped away at the fetch boundary and can
 *    never reach the render path.
 *  - Once the case exists (step 3 Continue), steps 1–3 become read-only
 *    "Saved" summaries — they are on the record and no longer editable here.
 *
 * VOICE NOTE
 * `/api/ai/transcribe` requires an existing `caseId`. Under the new order the
 * case is created at step 3 — BEFORE the narrative step — so the microphone is
 * ungated on step 4: no "write a few words first" gate, no extra permission
 * dialog. The consent captured on step 1 is the consent sent with the case.
 */

type Step = 1 | 2 | 3 | 4 | 5 | 6;
type AgeUnit = 'years' | 'months';
type Gender = 'FEMALE' | 'MALE' | 'OTHER' | 'UNDISCLOSED';
type ConsentRelationship = 'SELF' | 'GUARDIAN' | 'HEALTH_WORKER_ON_BEHALF';
type ReportKind = keyof typeof REPORT_KINDS;
type ProcessPhase = 'idle' | 'running' | 'done' | 'unavailable' | 'failed';

interface Transcript {
  text: string;
  detectedLanguage: string | null;
}

interface PendingFile {
  id: string;
  file: File;
  kind: ReportKind;
  label: string;
  status: 'ready' | 'uploading' | 'uploaded' | 'failed';
  error?: string;
}

interface MePatientProfile {
  patientCode: string;
  fullName: string | null;
  age: number | null;
  ageUnit: string | null;
  gender: string | null;
  phone: string | null;
  village: string | null;
  district: string | null;
  state: string | null;
  preferredLanguage: string | null;
  /** Where this patient was last seen; pre-fills the facility picker. */
  facilityId: string | null;
}

interface MeResponse {
  user: {
    id: string;
    fullName: string;
    roleKey: string;
    facilityId: string | null;
    facilityName: string | null;
  };
  capabilities: string[];
  patientProfile: MePatientProfile | null;
}

/** One entry from GET /api/public/facilities. */
interface FacilityOption {
  id: string;
  name: string;
  district: string | null;
}

/**
 * The ONLY case rows step 5 is allowed to show, per the patient-safety rule.
 * Everything else in the case detail (AI summary text, triage category,
 * urgency flags, structured note, reviews…) is mapped away before it can
 * reach component state.
 */
interface Understood {
  symptoms: { id: string; name: string; duration: string | null }[];
  timeline: { id: string; label: string; eventDate: string | null }[];
  missingInfo: { id: string; label: string; detail: string | null; status: string }[];
  questions: {
    id: string;
    question: string;
    questionEn: string | null;
    language: string | null;
    targetRole: string | null;
    status: string;
    answer: string | null;
  }[];
}

const STEPS: { n: Step; title: string }[] = [
  { n: 1, title: 'Before we start' },
  { n: 2, title: 'Your details' },
  { n: 3, title: 'Documents' },
  { n: 4, title: 'The problem' },
  { n: 5, title: 'Check' },
  { n: 6, title: 'Review & send' },
];

/**
 * The exact permission text the person agrees to on step 1. Kept in one string
 * so the screen and the consent record stored on the case say precisely the
 * same words.
 */
const CONSENT_TEXT =
  'This is a triage-support tool. It helps a health worker, nurse or doctor see my problem faster. ' +
  'It does not diagnose my illness, it does not prescribe medicine, and it does not replace a qualified health professional. ' +
  'A health worker will read what I send, and a nurse or doctor will review it before any decision is made. ' +
  'My information is stored securely so my care team can review it, and I can withdraw my permission at any time by telling the health worker.';

const CONSENT_CHECKBOX_LABEL =
  'Yes, I agree — I have read the text above and I give my permission to save and share this information with the care team.';

const RELATIONSHIP_OPTIONS: { value: ConsentRelationship; label: string }[] = [
  { value: 'SELF', label: 'Myself' },
  { value: 'GUARDIAN', label: 'Parent or guardian' },
];

const GENDER_OPTIONS: { value: Gender; label: string }[] = [
  { value: 'FEMALE', label: 'Female' },
  { value: 'MALE', label: 'Male' },
  { value: 'OTHER', label: 'Other' },
  { value: 'UNDISCLOSED', label: 'Prefer not to say' },
];

const VALID_GENDERS = new Set<string>(GENDER_OPTIONS.map((option) => option.value));

const AI_STEP_REASSURANCE =
  'This is fine — a health worker will organise the information and review it with you.';

const AI_CHIP_LABEL = 'AI-assisted — your health worker will check it';

/**
 * Honest staged status for the AI pass: these messages cycle while the request
 * is in flight. Nothing is ever marked "done" before the response arrives.
 */
const PROCESS_STATUS_MESSAGES = [
  'Reading your documents…',
  'Organising what you told us…',
  'Checking for warning signs…',
];

/** Standard sample intake data for clinical testing and validation. */
const SAMPLE = {
  fullName: 'Sunita Behera',
  age: '34',
  gender: 'FEMALE' as Gender,
  phone: '+91 90000 10007',
  village: 'Patrapada',
  district: 'Khordha',
  state: 'Odisha',
  chiefComplaint: 'Fever and breathlessness for three days',
  narrative:
    'तीन दिन से तेज़ बुखार है और सांस लेने में तकलीफ हो रही है। रात में खांसी बढ़ जाती है। पहले पास के क्लिनिक में दिखाया, दवा से आराम नहीं मिला।',
};

const REPORT_ACCEPT = ALLOWED_UPLOAD_MIME.join(',');

// ------------------------------------------------------------------ helpers --

function makeRequestId(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID();
  return `intake-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function isLanguageCode(value: string | null | undefined): value is LanguageCode {
  return typeof value === 'string' && value in LANGUAGES;
}

function nativeLanguageName(code: LanguageCode): string {
  return LANGUAGES[code].native;
}

function describeDetectedLanguage(code: string | null): string {
  if (!code) return 'Language not detected';
  const known = (LANGUAGES as Record<string, { label: string; native: string } | undefined>)[code];
  if (!known) return code.toUpperCase();
  return `${known.native} · ${known.label}`;
}

function relationshipLabel(value: ConsentRelationship): string {
  return RELATIONSHIP_OPTIONS.find((option) => option.value === value)?.label ?? value;
}

function pickAudioMimeType(): string {
  if (typeof window === 'undefined' || typeof window.MediaRecorder === 'undefined') return '';
  const candidates = [
    'audio/webm;codecs=opus',
    'audio/webm',
    'audio/ogg;codecs=opus',
    'audio/mp4',
  ];
  for (const type of candidates) {
    if (MediaRecorder.isTypeSupported(type)) return type;
  }
  return '';
}

function audioFileNameFor(mimeType: string): string {
  const base = mimeType || 'audio/webm';
  if (base.includes('ogg')) return 'recording.ogg';
  if (base.includes('mp4') || base.includes('m4a')) return 'recording.m4a';
  if (base.includes('mpeg') || base.includes('mp3')) return 'recording.mp3';
  if (base.includes('wav')) return 'recording.wav';
  return 'recording.webm';
}

/**
 * Browser capability probe for `MediaRecorder`.
 *
 * Read through `useSyncExternalStore` rather than a mount effect: the server
 * snapshot is `null` ("still checking"), the client snapshot is the real answer,
 * so there is no hydration mismatch and no setState inside an effect.
 */
function subscribeToCapabilities(): () => void {
  return () => {};
}

function canRecordAudio(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.MediaRecorder !== 'undefined' &&
    typeof navigator !== 'undefined' &&
    Boolean(navigator.mediaDevices?.getUserMedia)
  );
}

function serverCapabilitySnapshot(): null {
  return null;
}

/**
 * Draw a sample laboratory report as a PNG on a `<canvas>` and hand
 * it back as a real `File`, so the documents→OCR path can be tested without
 * hunting for a local file. Called from a click handler only — never in render.
 */
function makeSampleLabReportFile(): Promise<File> {
  return new Promise((resolve, reject) => {
    try {
      const canvas = document.createElement('canvas');
      canvas.width = 850;
      canvas.height = 1100;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        reject(new Error('Canvas is not available in this browser.'));
        return;
      }
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.fillStyle = '#111111';

      ctx.font = 'bold 40px Georgia, serif';
      ctx.fillText('PHC Bhubaneswar', 60, 100);
      ctx.font = '28px Georgia, serif';
      ctx.fillText('Laboratory Report', 60, 145);
      ctx.fillRect(60, 175, 730, 2);

      ctx.font = '24px Georgia, serif';
      ctx.fillText('Patient name: ____________________', 60, 240);
      ctx.fillText('Age / Sex: ______ / ______', 60, 282);
      const today = new Date().toLocaleDateString('en-IN', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
      });
      ctx.fillText(`Report date: ${today}`, 60, 324);

      ctx.fillRect(60, 370, 730, 2);
      const lines = [
        'Haemoglobin: 9.2 g/dL (12.0–15.0)',
        'Fasting glucose: 168 mg/dL (70–110)',
        'Platelets: 140 x10^9/L (150–400)',
        'Total leukocyte count: 12.4 x10^9/L (4.0–11.0)',
        'Creatinine: 1.1 mg/dL (0.6–1.3)',
      ];
      ctx.font = '26px Georgia, serif';
      lines.forEach((line, index) => ctx.fillText(line, 60, 440 + index * 56));

      ctx.font = '18px Georgia, serif';
      ctx.fillText('Diagnostic Laboratory Report — Blood Count & Metabolic Panel', 60, 1030);

      canvas.toBlob((blob) => {
        if (!blob) {
          reject(new Error('The sample report could not be created.'));
          return;
        }
        resolve(new File([blob], 'sample-lab-report.png', { type: 'image/png' }));
      }, 'image/png');
    } catch (error) {
      reject(error instanceof Error ? error : new Error('The sample report could not be created.'));
    }
  });
}

// ================================================================== wizard ==

export function IntakeWizard({ signedInName }: { signedInName: string | null }) {
  const { toast } = useToast();

  const [step, setStep] = React.useState<Step>(1);

  // --- session (checked on mount, never blocks the page) --------------------
  const [sessionState, setSessionState] = React.useState<'checking' | 'anonymous' | 'signed-in'>(
    signedInName ? 'signed-in' : 'checking',
  );
  const [me, setMe] = React.useState<MeResponse | null>(null);
  const [facilityOptions, setFacilityOptions] = React.useState<FacilityOption[] | null>(null);
  const [pickedFacilityId, setPickedFacilityId] = React.useState('');

  /**
   * A case must belong to a facility — that is what routes it to the staff who
   * can see it. An account that already has one never needs the picker; a
   * self-registered patient whose account has none is asked where they are.
   * The value is derived rather than copied into state, and a facility already
   * remembered on the patient's own record is used until they choose another.
   */
  const needsFacilityChoice = Boolean(me) && !me?.user.facilityId;
  const chosenFacilityId = pickedFacilityId || me?.patientProfile?.facilityId || '';
  // Display name for the review step: the picked centre, or the account's own.
  const chosenFacilityName = needsFacilityChoice
    ? ((facilityOptions ?? []).find((facility) => facility.id === chosenFacilityId)?.name ?? null)
    : ((me?.user.facilityName ?? null) as string | null);

  React.useEffect(() => {
    if (!needsFacilityChoice || facilityOptions !== null) return;
    let cancelled = false;
    fetch('/api/public/facilities')
      .then((response) => response.json())
      .then((payload) => {
        if (!cancelled && payload?.ok) setFacilityOptions(payload.data.facilities);
      })
      .catch(() => {
        // The picker simply shows an empty list; the API still validates.
      });
    return () => {
      cancelled = true;
    };
  }, [needsFacilityChoice, facilityOptions]);
  const [sessionError, setSessionError] = React.useState<string | null>(null);
  const [demoLoggingIn, setDemoLoggingIn] = React.useState(false);
  const [sessionRefresh, setSessionRefresh] = React.useState(0);

  // --- step 1: language + consent -------------------------------------------
  const [language, setLanguage] = React.useState<LanguageCode>('en');
  const [consentAgreed, setConsentAgreed] = React.useState(false);
  const [consentName, setConsentName] = React.useState('');
  const [consentRelationship, setConsentRelationship] =
    React.useState<ConsentRelationship>('SELF');
  const [consentError, setConsentError] = React.useState<string | null>(null);

  // --- step 2: who is unwell ------------------------------------------------
  const [fullName, setFullName] = React.useState('');
  const [age, setAge] = React.useState('');
  const [ageUnit, setAgeUnit] = React.useState<AgeUnit>('years');
  const [gender, setGender] = React.useState<Gender | ''>('');
  const [phone, setPhone] = React.useState('');
  const [village, setVillage] = React.useState('');
  const [district, setDistrict] = React.useState('');
  const [stateName, setStateName] = React.useState('');
  const [guardianName, setGuardianName] = React.useState('');
  const [guardianRelationship, setGuardianRelationship] = React.useState('');

  // --- step 3: documents ----------------------------------------------------
  const [files, setFiles] = React.useState<PendingFile[]>([]);
  const [fileErrors, setFileErrors] = React.useState<string[]>([]);
  const [demoReportError, setDemoReportError] = React.useState<string | null>(null);
  const [progressText, setProgressText] = React.useState<string | null>(null);

  // --- step 4: the problem --------------------------------------------------
  const [narrative, setNarrative] = React.useState('');
  const [chiefComplaint, setChiefComplaint] = React.useState('');
  const [transcripts, setTranscripts] = React.useState<Transcript[]>([]);

  // --- the case (created ONLY at step 6's Send — no ticket exists before) ---
  const [caseId, setCaseId] = React.useState<string | null>(null);
  const [caseCode, setCaseCode] = React.useState<string | null>(null);
  const [sending, setSending] = React.useState(false);
  const [submitted, setSubmitted] = React.useState(false);
  const [sendWarning, setSendWarning] = React.useState<string | null>(null);
  const [formError, setFormError] = React.useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = React.useState<Record<string, string[]>>({});

  // --- step 5: the AI check -------------------------------------------------
  const [processPhase, setProcessPhase] = React.useState<ProcessPhase>('idle');
  const [processError, setProcessError] = React.useState<string | null>(null);
  const [statusIndex, setStatusIndex] = React.useState(0);
  const [understood, setUnderstood] = React.useState<Understood | null>(null);
  /**
   * The question the assistant is currently "asking" — set to the FIRST pending
   * question when the AI pass finishes, advanced after each saved answer. It
   * drives the per-question highlight and the read-aloud autoplay.
   */
  const [activeQuestionId, setActiveQuestionId] = React.useState<string | null>(null);
  /** Master switch: the assistant reads each question aloud (default ON). */
  const [readAloud, setReadAloud] = React.useState(true);
  /** Tracks on-demand generation of additional follow-up questions. */
  const [generatingMoreQuestions, setGeneratingMoreQuestions] = React.useState(false);

  // The wizard's own speech instance: it exists for the capability check and
  // the master "stop" on leaving step 5 — the question cards own their speech.
  const questionSpeech = useQuestionSpeech();

  // --- voice ----------------------------------------------------------------
  const voiceAvailable = React.useSyncExternalStore<boolean | null>(
    subscribeToCapabilities,
    canRecordAudio,
    serverCapabilitySnapshot,
  );
  const voiceSupport: 'checking' | 'supported' | 'unsupported' =
    voiceAvailable === null ? 'checking' : voiceAvailable ? 'supported' : 'unsupported';
  const [recording, setRecording] = React.useState(false);
  const [elapsedSeconds, setElapsedSeconds] = React.useState(0);
  const [transcribing, setTranscribing] = React.useState(false);
  const [voiceError, setVoiceError] = React.useState<string | null>(null);
  const [aiNotice, setAiNotice] = React.useState<string | null>(null);

  const recorderRef = React.useRef<MediaRecorder | null>(null);
  const chunksRef = React.useRef<Blob[]>([]);
  const streamRef = React.useRef<MediaStream | null>(null);
  const timerRef = React.useRef<number | null>(null);
  const requestIdRef = React.useRef<string>('');
  const fileSeqRef = React.useRef(0);
  /**
   * Mirror of `caseId` for async callbacks. `recorder.onstop` fires long after
   * the render that created it, so it must read the id from a ref rather than
   * from a closure that may predate the case being created.
   */
  const caseIdRef = React.useRef<string | null>(null);
  /** Guards against double-firing the stateless analyze pass (double tap). */
  const analyzeInFlightRef = React.useRef(false);

  // Never leave the microphone hot on navigation.
  React.useEffect(() => {
    return () => {
      if (timerRef.current !== null) window.clearInterval(timerRef.current);
      const recorder = recorderRef.current;
      if (recorder) {
        // Detach first: leaving the page must not fire a transcription request.
        recorder.onstop = null;
        recorder.ondataavailable = null;
        try {
          recorder.stop();
        } catch {
          /* already stopped */
        }
      }
      streamRef.current?.getTracks().forEach((track) => track.stop());
    };
  }, []);

  // --------------------------------------------------------------- session --

  const loadSession = React.useCallback(async () => {
    try {
      const response = await fetch('/api/auth/me');
      const payload = await response.json().catch(() => null);
      if (!response.ok || !payload?.ok) {
        setSessionState('anonymous');
        return;
      }
      const data = payload.data as MeResponse;
      setMe(data);
      setSessionState('signed-in');

      // A returning patient should not have to retype demographics. Only
      // EMPTY fields are ever filled, so nothing the person typed is replaced.
      const profile = data.patientProfile;
      if (profile) {
        setFullName((prev) => (prev.trim() ? prev : (profile.fullName ?? '')));
        if (profile.age != null) setAge((prev) => (prev.trim() ? prev : String(profile.age)));
        if (profile.ageUnit === 'months') setAgeUnit('months');
        setGender((prev) => prev || (VALID_GENDERS.has(profile.gender ?? '') ? (profile.gender as Gender) : ''));
        setPhone((prev) => (prev.trim() ? prev : (profile.phone ?? '')));
        setVillage((prev) => (prev.trim() ? prev : (profile.village ?? '')));
        setDistrict((prev) => (prev.trim() ? prev : (profile.district ?? '')));
        setStateName((prev) => (prev.trim() ? prev : (profile.state ?? '')));
        setLanguage((prev) => {
          if (prev !== 'en') return prev;
          return isLanguageCode(profile.preferredLanguage) ? profile.preferredLanguage : prev;
        });
      }
    } catch {
      setSessionState('anonymous');
    }
  }, []);

  const lastSessionRefreshRef = React.useRef(-1);
  React.useEffect(() => {
    if (lastSessionRefreshRef.current === sessionRefresh) return;
    lastSessionRefreshRef.current = sessionRefresh;
    void loadSession();
  }, [sessionRefresh, loadSession]);

  async function continueAsDemoHealthWorker() {
    setDemoLoggingIn(true);
    setSessionError(null);
    try {
      const response = await fetch('/api/auth/demo-login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ role: 'HEALTH_WORKER' }),
      });
      const payload = await response.json().catch(() => null);
      if (!response.ok || !payload?.ok) {
        setSessionError(
          payload?.error?.message ??
            'We could not sign in the demo health worker. Use Sign in below instead.',
        );
        return;
      }
      setSessionRefresh((n) => n + 1);
      toast({
        title: 'Signed in as the demo health worker',
        description: 'You can now fill in the intake for the patient in front of you.',
        tone: 'success',
      });
    } catch {
      setSessionError('We could not reach the service. Please check the connection and try again.');
    } finally {
      setDemoLoggingIn(false);
    }
  }

  // -------------------------------------------------------------- derived ---

  const caseCreated = caseId !== null;
  const effectiveConsentName = consentName.trim() || fullName.trim();
  const savedRecordCode = me?.patientProfile?.patientCode ?? null;
  const numericAge = age.trim() === '' ? null : Number(age);
  const ageIsKnown = numericAge !== null && Number.isFinite(numericAge);
  const ageInYears = ageIsKnown
    ? ageUnit === 'years'
      ? (numericAge as number)
      : Math.floor((numericAge as number) / 12)
    : null;
  const showGuardian = !ageIsKnown || (ageInYears !== null && ageInYears < 18);

  const err = (key: string) => fieldErrors[key]?.[0];

  function clearFieldErrors(...keys: string[]) {
    if (keys.length === 0) return;
    setFieldErrors((prev) => {
      const next = { ...prev };
      for (const key of keys) delete next[key];
      return next;
    });
  }

  function scrollToTop() {
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  // --------------------------------------------------------------- creating --

  function buildCreatePayload() {
    const patient: Record<string, unknown> = {
      fullName: fullName.trim(),
      ageUnit,
    };
    if (ageIsKnown) patient.age = numericAge;
    if (gender) patient.gender = gender;
    patient.phone = phone.trim();
    if (guardianName.trim()) patient.guardianName = guardianName.trim();
    if (guardianRelationship.trim()) patient.relationship = guardianRelationship.trim();
    if (village.trim()) patient.village = village.trim();
    if (district.trim()) patient.district = district.trim();
    if (stateName.trim()) patient.state = stateName.trim();

    return {
      patient,
      preferredLanguage: language,
      // The case is created ONLY at step 6's Send, so the patient's own words
      // and complaint exist by then and go straight into the create payload.
      patientNarrative: narrative.trim(),
      ...(chiefComplaint.trim() ? { chiefComplaint: chiefComplaint.trim() } : {}),
      createdVia: 'PATIENT_SELF' as const,
      // Sent only when the account has no facility of its own; the API accepts
      // the caller's choice in that case and remembers it on the patient record.
      // When the account already has a facility, nothing is sent — a remembered
      // patient-record facility that differs from the account's would be a 403.
      ...(needsFacilityChoice && chosenFacilityId ? { facilityId: chosenFacilityId } : {}),
      consent: {
        given: true as const,
        givenByName: effectiveConsentName,
        relationship: consentRelationship,
        language,
        consentText: CONSENT_TEXT,
      },
      clientRequestId: requestIdRef.current || undefined,
    };
  }

  /**
   * POST /api/cases — the only place a case is created. The wizard calls it
   * exclusively from step 6's Send (submitEverything), when every answer,
   * document and word the patient entered is already known.
   */
  async function createCase(): Promise<
    | { ok: true; id: string; code: string }
    | { ok: false; message: string; fieldErrors: Record<string, string[]> }
  > {
    if (!requestIdRef.current) requestIdRef.current = makeRequestId();
    setFormError(null);
    setFieldErrors({});
    try {
      const response = await fetch('/api/cases', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(buildCreatePayload()),
      });
      const payload = await response.json().catch(() => null);

      if (!response.ok || !payload?.ok) {
        const fieldErrorsFromApi = (payload?.error?.fieldErrors ?? {}) as Record<string, string[]>;
        setFieldErrors(fieldErrorsFromApi);
        return {
          ok: false,
          message: createErrorMessage(
            response.status,
            payload?.error?.message,
            (payload?.error?.details as { capability?: string } | undefined)?.capability,
          ),
          fieldErrors: fieldErrorsFromApi,
        };
      }

      const created = payload.data.case as { id: string; caseCode: string };
      caseIdRef.current = created.id;
      setCaseId(created.id);
      setCaseCode(created.caseCode);
      return { ok: true, id: created.id, code: created.caseCode };
    } catch {
      return {
        ok: false,
        message: 'We could not reach the service. Please check the connection and try again.',
        fieldErrors: {},
      };
    }
  }

  function createErrorMessage(status: number, apiMessage?: string, missingCapability?: string): string {
    if (status === 401) {
      return 'No one is signed in on this device. Please sign in (or continue as the demo patient) and try again.';
    }
    if (status === 403) {
      // A missing case:create means an oversight account (administrator or
      // medical officer) is signed in. Those roles review cases and never
      // submit them, so say that instead of a generic "device" excuse. Any
      // other 403 (e.g. cross-facility) carries a specific API message.
      if (missingCapability === 'case:create') {
        return 'The account signed in on this device cannot send cases — administrator and medical officer accounts review cases, they do not submit them. Sign in as yourself or as a health worker, then try again.';
      }
      return apiMessage ?? 'This device is not set up to send information. Please ask a health worker for help.';
    }
    return apiMessage ?? 'We could not save the information. Please check the form and try again.';
  }

  function goToErrorStep(errors: Record<string, string[]>) {
    const keys = Object.keys(errors);
    if (keys.some((key) => key.startsWith('consent.'))) setStep(1);
    else if (keys.some((key) => key.startsWith('patient.') || key === 'preferredLanguage'))
      setStep(2);
  }

  // ------------------------------------------------------------------ voice --

  function stopEverything() {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    try {
      recorderRef.current?.stop();
    } catch {
      /* already stopped */
    }
    recorderRef.current = null;
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    setRecording(false);
  }

  async function beginRecording() {
    setVoiceError(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;

      const mimeType = pickAudioMimeType();
      const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
      recorderRef.current = recorder;
      chunksRef.current = [];

      recorder.ondataavailable = (event: BlobEvent) => {
        if (event.data && event.data.size > 0) chunksRef.current.push(event.data);
      };
      recorder.onerror = () => {
        stopEverything();
        setVoiceError('The recording stopped unexpectedly. Please try again, or type your description.');
      };
      recorder.onstop = () => {
        const chunks = chunksRef.current;
        chunksRef.current = [];
        streamRef.current?.getTracks().forEach((track) => track.stop());
        streamRef.current = null;
        if (timerRef.current !== null) {
          window.clearInterval(timerRef.current);
          timerRef.current = null;
        }
        setRecording(false);

        const type = recorder.mimeType || mimeType || 'audio/webm';
        const blob = new Blob(chunks, { type });
        if (blob.size === 0) {
          setVoiceError('Nothing was recorded. Please try again, or type your description.');
          return;
        }
        void transcribe(blob);
      };

      setElapsedSeconds(0);
      recorder.start(1000);
      setRecording(true);
      // Seconds counted on a plain interval: a recording indicator only needs
      // to tick, and this keeps the component free of clock reads.
      timerRef.current = window.setInterval(() => {
        setElapsedSeconds((prev) => prev + 1);
      }, 1000);
    } catch (error) {
      stopEverything();
      const name = error instanceof DOMException ? error.name : '';
      if (name === 'NotAllowedError' || name === 'SecurityError') {
        setVoiceError(
          'The microphone is blocked on this device. Allow the microphone in your browser settings, then try again — or type your description below. Typing works just as well.',
        );
      } else if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
        setVoiceError(
          'No microphone was found on this device. Please type your description instead — it works just as well.',
        );
      } else {
        setVoiceError('We could not start the microphone. Please type your description instead.');
      }
    }
  }

  /**
   * UNGATED — no case exists yet (it is created at step 6's Send), so there is
   * no "write a few words first" check and no extra permission dialog. The
   * recording is transcribed statelessly and held in the draft.
   */
  function handleMicTap() {
    setVoiceError(null);
    setAiNotice(null);
    void beginRecording();
  }

  async function transcribe(blob: Blob) {
    setTranscribing(true);
    setVoiceError(null);
    try {
      const form = new FormData();
      form.append('audio', blob, audioFileNameFor(blob.type));
      // No case exists during the wizard — the route transcribes statelessly
      // and nothing is persisted server-side.
      const targetCaseId = caseIdRef.current;
      if (targetCaseId) form.append('caseId', targetCaseId);
      if (language) form.append('language', language);

      const response = await fetch('/api/ai/transcribe', { method: 'POST', body: form });
      const payload = await response.json().catch(() => null);

      if (!response.ok || !payload?.ok) {
        const code = payload?.error?.code as string | undefined;
        if (response.status === 503 || code === 'AI_UNAVAILABLE') {
          // Exactly the required wording — never an invented transcript.
          setAiNotice(AI_UNAVAILABLE_MESSAGE);
          setVoiceError('This is usually brief — please wait a few seconds and press the microphone again, or type your description below.');
        } else if (response.status === 401) {
          setVoiceError(
            'Please sign in on this device to use the microphone. You can type your description instead.',
          );
        } else if (response.status === 403) {
          setVoiceError(
            'Voice input is not available for this case. You can type your description instead.',
          );
        } else {
          setVoiceError(
            payload?.error?.message ??
              'We could not turn the recording into text. You can type your description instead.',
          );
        }
        return;
      }

      const text = String(payload.data?.text ?? '').trim();
      const detectedLanguage = (payload.data?.detectedLanguage as string | null) ?? null;
      if (!text) {
        setVoiceError('No speech was recognised. Please try again, or type your description.');
        return;
      }

      setNarrative((prev) => (prev.trim() ? `${prev.trim()}\n${text}` : text));
      setTranscripts((prev) => [...prev, { text, detectedLanguage }]);
      toast({ title: 'Voice added to your description', tone: 'success' });
    } catch {
      setVoiceError('We could not send the recording. You can type your description instead.');
    } finally {
      setTranscribing(false);
    }
  }

  // -------------------------------------------------------------- documents --

  function nextFileId(): string {
    fileSeqRef.current += 1;
    return `doc-${fileSeqRef.current}`;
  }

  function addFiles(list: FileList | null) {
    if (!list || list.length === 0) return;
    setFileErrors([]);
    setDemoReportError(null);
    const accepted: PendingFile[] = [];
    const problems: string[] = [];
    for (const picked of Array.from(list)) {
      if (!ALLOWED_UPLOAD_MIME.includes(picked.type)) {
        problems.push(`"${picked.name}" is not a PDF, JPG, PNG or WebP file.`);
        continue;
      }
      if (picked.size > MAX_UPLOAD_BYTES) {
        problems.push(
          `"${picked.name}" is ${formatBytes(picked.size)}. The limit is 15 MB — please choose a smaller file or take a clear photo.`,
        );
        continue;
      }
      accepted.push({ id: nextFileId(), file: picked, kind: 'LAB_REPORT', label: '', status: 'ready' });
    }
    if (accepted.length > 0) setFiles((prev) => [...prev, ...accepted]);
    setFileErrors(problems);
  }

  function updateFileItem(id: string, patch: Partial<PendingFile>) {
    setFiles((prev) => prev.map((item) => (item.id === id ? { ...item, ...patch } : item)));
  }

  function removeFile(id: string) {
    setFiles((prev) => prev.filter((item) => item.id !== id));
    setFileErrors([]);
  }

  async function addSampleReport() {
    setDemoReportError(null);
    setFileErrors([]);
    try {
      const file = await makeSampleLabReportFile();
      setFiles((prev) => [
        ...prev,
        { id: nextFileId(), file, kind: 'LAB_REPORT', label: 'Sample lab report', status: 'ready' },
      ]);
      toast({
        title: 'Sample lab report added',
        description: 'Sample report loaded. It will be uploaded and processed when you continue.',
        tone: 'info',
      });
    } catch {
      setDemoReportError(
        'The sample report could not be created on this device. You can still pick a file yourself.',
      );
    }
  }

  async function uploadOne(item: PendingFile, index: number, total: number): Promise<boolean> {
    const target = caseIdRef.current;
    if (!target) return false;
    updateFileItem(item.id, { status: 'uploading', error: undefined });
    setProgressText(`Reading report ${index} of ${total}…`);
    try {
      const form = new FormData();
      form.append('file', item.file);
      form.append('caseId', target);
      form.append('kind', item.kind);
      // `label` is capped at 160 characters by the upload schema.
      form.append('label', (item.label.trim() || item.file.name).slice(0, 160));
      const response = await fetch('/api/reports', { method: 'POST', body: form });
      const payload = await response.json().catch(() => null);
      if (!response.ok || !payload?.ok) {
        updateFileItem(item.id, {
          status: 'failed',
          error: payload?.error?.message ?? 'We could not send this file.',
        });
        return false;
      }
      updateFileItem(item.id, { status: 'uploaded' });
      return true;
    } catch {
      updateFileItem(item.id, {
        status: 'failed',
        error: 'We could not reach the service. Please try again.',
      });
      return false;
    }
  }

  /**
   * Step 3's Continue: nothing is sent yet — the documents stay staged on the
   * device and the case (ticket) is created only at step 6's Send. Upload
   * failures surface there, with a retry that skips nothing already sent.
   */
  function continueFromDocuments() {
    setFormError(null);
    setStep(4);
    scrollToTop();
  }

  // ------------------------------------------------------ steps 1 / 2 / 4 ---

  function handleStartContinue() {
    setFormError(null);
    if (!consentAgreed) {
      setConsentError('Please tick the box below to give your permission. You cannot continue without it.');
      return;
    }
    if (effectiveConsentName.trim().length < 2) {
      setConsentError('Please write the name of the person giving permission.');
      return;
    }
    setConsentError(null);
    clearFieldErrors('consent.givenByName');
    setStep(2);
    scrollToTop();
  }

  function handleDetailsContinue() {
    setFormError(null);
    if (fullName.trim().length < 2) {
      setFieldErrors((prev) => ({
        ...prev,
        'patient.fullName': ['Please write the patient’s full name.'],
      }));
      return;
    }
    if (phone.trim().length < 5) {
      setFieldErrors((prev) => ({
        ...prev,
        'patient.phone': ['Please enter a contact phone number.'],
      }));
      return;
    }
    if (age.trim() !== '' && !ageIsKnown) {
      setFieldErrors((prev) => ({
        ...prev,
        'patient.age': ['Please write the age in numbers, or leave it empty.'],
      }));
      return;
    }
    clearFieldErrors('patient.fullName', 'patient.phone', 'patient.age');
    setStep(3);
    scrollToTop();
  }

  /**
   * Step 5 entry: reset the AI check and run the stateless analyze pass.
   * Nothing is saved anywhere — the case does not exist yet.
   */
  function beginCheckStep() {
    if (analyzeInFlightRef.current) return;
    setProcessPhase('running');
    setProcessError(null);
    setStatusIndex(0);
    setUnderstood(null);
    setActiveQuestionId(null);
    setStep(5);
    scrollToTop();
    void runAnalyzePass();
  }

  /**
   * Step 4's Continue: validate the narrative locally and move on. The words
   * are sent with the case when the whole wizard is submitted at step 6.
   */
  function handleProblemContinue() {
    setFormError(null);
    if (narrative.trim().length === 0) {
      setFieldErrors((prev) => ({
        ...prev,
        patientNarrative: [
          'Please write or speak a few words about the problem — whatever you can say is enough.',
        ],
      }));
      return;
    }
    clearFieldErrors('patientNarrative');
    beginCheckStep();
  }

  // ------------------------------------------------------------- AI check ---

  /**
   * The stateless analyze pass runs when step 5 is entered. NO case exists
   * yet, so nothing is persisted: the staged documents are OCR'd in memory
   * and discarded, and the response is ONLY the four patient-safe lists — no
   * AI summary text, triage category, urgency flags, structured note or
   * reviews ever reach component state.
   */
  async function runAnalyzePass() {
    if (analyzeInFlightRef.current) return;
    analyzeInFlightRef.current = true;
    try {
      const form = new FormData();
      form.append('narrative', narrative.trim());
      form.append('preferredLanguage', language);
      if (chiefComplaint.trim()) form.append('chiefComplaint', chiefComplaint.trim());
      if (ageIsKnown && ageInYears !== null) form.append('ageYears', String(ageInYears));
      if (gender) form.append('gender', gender);
      // The staged reports travel along so the AI can base questions on them;
      // they are read statelessly here and uploaded for real at Send.
      for (const item of files.slice(0, 6)) {
        form.append('file', item.file);
        form.append('label', (item.label.trim() || item.file.name).slice(0, 160));
      }
      const response = await fetch('/api/ai/intake-analyze', { method: 'POST', body: form });
      const payload = await response.json().catch(() => null);
      if (response.status === 503 || payload?.error?.code === 'AI_UNAVAILABLE') {
        // No AI output is fabricated. The patient continues; at Send the
        // deterministic rule engine still classifies the case for staff.
        setProcessPhase('unavailable');
        return;
      }
      if (!response.ok || !payload?.ok) {
        setProcessError(payload?.error?.message ?? 'We could not run the automatic check just now.');
        setProcessPhase('failed');
        return;
      }

      const data = payload.data as Omit<Understood, never> | null;
      const questions = data?.questions ?? [];
      setUnderstood({
        symptoms: data?.symptoms ?? [],
        timeline: data?.timeline ?? [],
        missingInfo: data?.missingInfo ?? [],
        questions,
      });
      // The assistant starts asking at the first question still awaiting an
      // answer (this triggers the read-aloud autoplay on that card).
      const firstPending = questions.find((row) => row.status !== 'ANSWERED' && !row.answer);
      setActiveQuestionId(firstPending?.id ?? null);
      setProcessPhase('done');
    } catch {
      setProcessError('We could not reach the service. Please check the connection.');
      setProcessPhase('failed');
    } finally {
      analyzeInFlightRef.current = false;
    }
  }

  async function handleGenerateMoreQuestions() {
    if (generatingMoreQuestions || !understood) return;
    setGeneratingMoreQuestions(true);
    try {
      const existing = understood.questions.map((q) => q.question);
      const answers = understood.questions
        .filter((q) => Boolean(q.answer))
        .map((q) => ({ question: q.question, answer: q.answer as string }));

      const res = await fetch('/api/ai/generate-questions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          narrative: narrative.trim(),
          chiefComplaint: chiefComplaint.trim(),
          preferredLanguage: language,
          existingQuestions: existing,
          existingAnswers: answers,
        }),
      });

      const payload = await res.json().catch(() => null);
      if (!res.ok || !payload?.ok || !payload.data?.questions?.length) {
        toast({
          title: 'No more questions right now',
          description: payload?.error?.message ?? 'Our assistant has asked all key initial questions for these symptoms.',
          tone: 'info',
        });
        return;
      }

      const newQuestions = payload.data.questions;
      setUnderstood((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          questions: [...prev.questions, ...newQuestions],
        };
      });
      toast({
        title: 'New questions added',
        description: `Added ${newQuestions.length} more follow-up question(s).`,
        tone: 'success',
      });
    } catch {
      toast({
        title: 'Could not reach question service',
        description: 'Please check your connection and try again.',
        tone: 'warning',
      });
    } finally {
      setGeneratingMoreQuestions(false);
    }
  }

  /**
   * Step 6's Send — the ONLY moment a case (ticket) is created. Everything
   * the patient entered lives in component state until here, so no half-made
   * ticket ever reaches the staff queues. The sequence is resumable: whatever
   * already succeeded is skipped on retry (creation via caseIdRef, uploads
   * via per-file status, answers and the AI run are idempotent server-side).
   */
  async function submitEverything() {
    if (sending) return;
    setFormError(null);
    setSendWarning(null);
    setSending(true);
    try {
      // 1. Create the case — now with the narrative and complaint included.
      let id = caseIdRef.current;
      if (!id) {
        const created = await createCase();
        if (!created.ok) {
          setFormError(created.message);
          goToErrorStep(created.fieldErrors);
          return;
        }
        id = created.id;
        toast({
          title: `Your case was saved (${created.code})`,
          description: 'Now sending your documents and answers…',
          tone: 'info',
        });
      }

      // 2. Upload the staged documents.
      const pending = files.filter((item) => item.status !== 'uploaded');
      if (pending.length > 0) {
        let failed = 0;
        for (let index = 0; index < pending.length; index += 1) {
          const done = await uploadOne(pending[index], index + 1, pending.length);
          if (!done) failed += 1;
        }
        setProgressText(null);
        if (failed > 0) {
          setSendWarning(
            'Your case is saved, but some files did not send. Press Send again to retry — or continue without them, a health worker can add the document later.',
          );
          return;
        }
      }

      // 3. Attach the step-5 answers to the case (idempotent).
      const answered = (understood?.questions ?? []).filter((row) => row.answer);
      if (answered.length > 0) {
        const answersResponse = await fetch(`/api/cases/${id}/intake-answers`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            answers: answered.map((row) => ({
              question: row.question,
              ...(row.questionEn ? { questionEn: row.questionEn } : {}),
              answer: row.answer ?? '',
              ...(row.language ? { language: row.language } : {}),
            })),
          }),
        });
        if (!answersResponse.ok) {
          setSendWarning(
            'Your case is saved, but your answers could not be attached just now. Press Send again to retry.',
          );
          return;
        }
      }

      // 4. Run the real, persisted AI + rule-engine pass and land the case in
      //    the triage queue. AI-unavailable is NOT a failure: the rule engine
      //    has already classified and queued the case server-side.
      const processResponse = await fetch(`/api/cases/${id}/process`, { method: 'POST' });
      const processPayload = await processResponse.json().catch(() => null);
      if (processResponse.status === 503 || processPayload?.error?.code === 'AI_UNAVAILABLE') {
        setProcessPhase('unavailable');
      } else if (!processResponse.ok || !processPayload?.ok) {
        setSendWarning(
          `Your case is saved${caseCode ? ` (${caseCode})` : ''}, but the automatic check could not run just now. A health worker will review it — you can also press Send again to retry the check.`,
        );
        setSubmitted(true);
        return;
      } else {
        setProcessPhase('done');
      }

      setSubmitted(true);
      scrollToTop();
    } catch {
      setFormError('We could not reach the service. Please check the connection and try again.');
    } finally {
      setSending(false);
    }
  }

  // Honest staged status: the message cycles while the request is in flight.
  React.useEffect(() => {
    if (processPhase !== 'running') return;
    const timer = window.setInterval(() => {
      setStatusIndex((prev) => (prev + 1) % PROCESS_STATUS_MESSAGES.length);
    }, 6000);
    return () => window.clearInterval(timer);
  }, [processPhase]);

  /**
   * A question card saved an answer: fold it into the patient-safe `understood`
   * state, then advance the assistant to the NEXT pending question so it asks
   * its way down the list. When nothing is left, `activeQuestionId` becomes
   * null and StepCheck shows the "all answered" confirmation.
   */
  function handleQuestionAnswered(questionId: string, answer: string) {
    setUnderstood((prev) =>
      prev
        ? {
            ...prev,
            questions: prev.questions.map((row) =>
              row.id === questionId ? { ...row, status: 'ANSWERED', answer } : row,
            ),
          }
        : prev,
    );
    const remaining = (understood?.questions ?? []).filter(
      (row) => row.id !== questionId && row.status !== 'ANSWERED' && !row.answer,
    );
    setActiveQuestionId(remaining[0]?.id ?? null);
  }

  /** The assistant moves the patient's attention to the question being asked. */
  const scrollToQuestion = React.useCallback((questionId: string) => {
    if (typeof document === 'undefined') return;
    // Follow-up question ids are cuids — letters and digits only.
    document
      .querySelector(`[data-question-id="${questionId}"]`)
      ?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, []);

  // Leaving step 5 must silence the assistant (each card's own cleanup also
  // cancels on unmount; this covers the step change while anything is speaking).
  React.useEffect(() => {
    if (step === 5) return;
    questionSpeech.stop();
  }, [step, questionSpeech]);

  // ------------------------------------------------------------------ demo ---

  function fillDemoData() {
    // Only empty fields are filled, so nothing a person typed is ever replaced.
    if (!fullName.trim()) setFullName(SAMPLE.fullName);
    if (!age.trim()) setAge(SAMPLE.age);
    if (!gender) setGender(SAMPLE.gender);
    if (!phone.trim()) setPhone(SAMPLE.phone);
    if (!village.trim()) setVillage(SAMPLE.village);
    if (!district.trim()) setDistrict(SAMPLE.district);
    if (!stateName.trim()) setStateName(SAMPLE.state);
    if (!narrative.trim()) setNarrative(SAMPLE.narrative);
    if (!chiefComplaint.trim()) setChiefComplaint(SAMPLE.chiefComplaint);
    setLanguage('hi');
    toast({
      title: 'Sample data filled',
      description: 'Sample intake details populated. You can edit any field before submitting.',
      tone: 'info',
    });
  }

  // ================================================================== render ==

  const failedFileCount = files.filter((item) => item.status === 'failed').length;

  return (
    <div className="space-y-5 pb-10">
      <StepIndicator step={step} />

      {/* ------------------------------------------------ session (never blocks) */}
      {sessionState === 'checking' ? (
        <p className="flex items-center justify-center gap-2 text-center text-[11px] text-muted-foreground">
          <Loader2 className="size-3 animate-spin" aria-hidden />
          Checking who is signed in…
        </p>
      ) : sessionState === 'anonymous' ? (
        <Card className="border-amber-200 bg-amber-50/70 shadow-xs dark:border-amber-500/25 dark:bg-amber-500/[0.07]">
          <CardContent className="space-y-3 p-4">
            <div className="flex items-start gap-2.5">
              <span
                aria-hidden
                className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-amber-100 text-amber-700 dark:bg-amber-500/20 dark:text-amber-300"
              >
                <LogIn className="size-4" />
              </span>
              <div className="min-w-0">
                <p className="text-sm font-semibold">A health worker must be signed in</p>
                <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                  Intake is run by a health worker on behalf of the patient. Sign in with a health
                  worker account to open a case — patients do not submit cases themselves.
                </p>
              </div>
            </div>
            {sessionError ? <Alert tone="warning" title={sessionError} /> : null}
            <div className="flex flex-col gap-2 sm:flex-row">
              <Button
                type="button"
                className="sm:flex-1"
                loading={demoLoggingIn}
                onClick={continueAsDemoHealthWorker}
              >
                <UserRound className="size-5" aria-hidden />
                Continue as demo health worker
              </Button>
              <Button type="button" variant="outline" className="sm:flex-1" asChild>
                <Link href="/login">Sign in</Link>
              </Button>
            </div>
          </CardContent>
        </Card>
      ) : me ? (
        <p className="text-center text-[11px] text-muted-foreground">
          Signed in on this device:{' '}
          <span className="font-medium text-foreground">{me.user.fullName}</span>
          {me.user.roleKey && ROLE_LABELS[me.user.roleKey as keyof typeof ROLE_LABELS]
            ? ` · ${ROLE_LABELS[me.user.roleKey as keyof typeof ROLE_LABELS]}`
            : ''}
        </p>
      ) : signedInName ? (
        <p className="text-center text-[11px] text-muted-foreground">
          Signed in on this device: <span className="font-medium text-foreground">{signedInName}</span>
        </p>
      ) : null}

      {/* Only health workers open cases — say so before the form, not only as
          an error after everything has been filled in. */}
      {me && !me.capabilities.includes('case:create') ? (
        <Alert tone="warning" title="This account cannot open intake cases">
          <p>
            Only health worker accounts create cases, and a nurse approves each one. To run an
            intake, sign in as a health worker on the{' '}
            <Link href="/login" className="font-medium underline underline-offset-2">
              sign-in page
            </Link>
            .
          </p>
        </Alert>
      ) : null}

      {/* ----------------------------------------------------------- the steps */}
      {step === 1 ? (
        caseCreated ? (
          <SavedStartSummary
            caseCode={caseCode}
            language={language}
            consentName={effectiveConsentName}
            consentRelationship={consentRelationship}
            onContinue={() => {
              setStep(2);
              scrollToTop();
            }}
          />
        ) : (
          <StepStart
            language={language}
            onLanguageChange={setLanguage}
            consentAgreed={consentAgreed}
            setConsentAgreed={setConsentAgreed}
            consentName={consentName}
            setConsentName={setConsentName}
            effectiveConsentName={effectiveConsentName}
            consentRelationship={consentRelationship}
            setConsentRelationship={setConsentRelationship}
            consentError={consentError}
            consentNameError={err('consent.givenByName')}
            onNext={handleStartContinue}
          />
        )
      ) : null}

      {step === 2 ? (
        caseCreated ? (
          <SavedDetailsSummary
            caseCode={caseCode}
            rows={detailsSummaryRows({
              fullName,
              age,
              ageUnit,
              gender,
              phone,
              village,
              district,
              stateName,
              guardianName,
              guardianRelationship,
            })}
            onContinue={() => {
              setStep(3);
              scrollToTop();
            }}
            onBack={() => setStep(1)}
          />
        ) : (
          <StepDetails
            fullName={fullName}
            setFullName={setFullName}
            age={age}
            setAge={setAge}
            ageUnit={ageUnit}
            setAgeUnit={setAgeUnit}
            gender={gender}
            setGender={setGender}
            phone={phone}
            setPhone={setPhone}
            village={village}
            setVillage={setVillage}
            district={district}
            setDistrict={setDistrict}
            stateName={stateName}
            setStateName={setStateName}
            guardianName={guardianName}
            setGuardianName={setGuardianName}
            guardianRelationship={guardianRelationship}
            setGuardianRelationship={setGuardianRelationship}
            showGuardian={showGuardian}
            savedRecordCode={savedRecordCode}
            err={err}
            onDemoFill={fillDemoData}
            onNext={handleDetailsContinue}
            onBack={() => setStep(1)}
          />
        )
      ) : null}

      {step === 3 ? (
        caseCreated ? (
          <SavedDocumentsSummary
            caseCode={caseCode}
            files={files}
            onContinue={() => {
              setStep(4);
              scrollToTop();
            }}
            onBack={() => setStep(2)}
          />
        ) : (
          <StepDocuments
            files={files}
            fileErrors={fileErrors}
            onAddFiles={addFiles}
            onRemoveFile={removeFile}
            onKindChange={(id, kind) => updateFileItem(id, { kind })}
            onLabelChange={(id, label) => updateFileItem(id, { label })}
            onAddSampleReport={addSampleReport}
            demoReportError={demoReportError}
            formError={formError}
            onNext={continueFromDocuments}
            onBack={() => setStep(2)}
            needsFacilityChoice={needsFacilityChoice}
            facilityOptions={facilityOptions}
            chosenFacilityId={chosenFacilityId}
            onFacilityChange={setPickedFacilityId}
          />
        )
      ) : null}

      {step === 4 ? (
        <StepProblem
          narrative={narrative}
          setNarrative={setNarrative}
          narrativeError={err('patientNarrative')}
          chiefComplaint={chiefComplaint}
          setChiefComplaint={setChiefComplaint}
          transcripts={transcripts}
          voiceSupport={voiceSupport}
          recording={recording}
          elapsedSeconds={elapsedSeconds}
          transcribing={transcribing}
          voiceError={voiceError}
          aiNotice={aiNotice}
          formError={formError}
          caseCode={caseCode}
          language={language}
          patientName={fullName}
          onMicTap={handleMicTap}
          onStop={stopEverything}
          onNext={handleProblemContinue}
          onBack={() => setStep(3)}
        />
      ) : null}

      {step === 5 ? (
        <StepCheck
          phase={processPhase}
          statusIndex={statusIndex}
          processError={processError}
          understood={understood}
          caseId={caseId}
          patientLanguage={language}
          speechSupported={questionSpeech.supported}
          deviceHasVoice={hasVoiceFor(language)}
          readAloud={readAloud}
          onReadAloudChange={(value) => {
            setReadAloud(value);
            if (!value) questionSpeech.stop(); // switching off must stop mid-question
          }}
          activeQuestionId={activeQuestionId}
          onAnswered={handleQuestionAnswered}
          onSpeakingNext={scrollToQuestion}
          onGenerateMoreQuestions={handleGenerateMoreQuestions}
          generatingMoreQuestions={generatingMoreQuestions}
          onContinue={() => {
            setStep(6);
            scrollToTop();
          }}
          onRetryProcess={() => {
            setProcessPhase('running');
            void runAnalyzePass();
          }}
        />
      ) : null}

      {step === 6 ? (
        submitted ? (
          <StepDone
            caseCode={caseCode}
            language={language}
            uploadProblem={failedFileCount > 0}
            aiUnavailable={processPhase === 'unavailable'}
          />
        ) : (
          <StepReviewSend
            fullName={fullName}
            age={age}
            ageUnit={ageUnit}
            facilityName={chosenFacilityName}
            language={language}
            fileCount={files.length}
            narrative={narrative}
            questionsTotal={understood?.questions.length ?? 0}
            questionsAnswered={(understood?.questions ?? []).filter((row) => row.answer).length}
            consentName={effectiveConsentName}
            sendWarning={sendWarning}
            formError={formError}
            progressText={progressText}
            sending={sending}
            onSend={submitEverything}
            onBack={() => setStep(4)}
          />
        )
      ) : null}
    </div>
  );
}

// ================================================================ sub-views ==

function StepIndicator({ step }: { step: Step }) {
  const current = STEPS[step - 1];
  return (
    <div className="space-y-2.5">
      <div className="flex items-baseline justify-between gap-3">
        <p className="text-sm font-semibold">
          Step {step} of {STEPS.length}
        </p>
        <p className="text-xs font-medium text-muted-foreground">{current.title}</p>
      </div>

      {/* One marker per step: filled when done, ringed when current, muted when ahead. */}
      <ol
        className="flex items-center gap-1.5"
        role="progressbar"
        aria-valuemin={1}
        aria-valuemax={STEPS.length}
        aria-valuenow={step}
        aria-valuetext={`Step ${step} of ${STEPS.length}: ${current.title}`}
      >
        {STEPS.map((entry) => {
          const done = entry.n < step;
          const active = entry.n === step;
          return (
            <li key={entry.n} className="flex flex-1 items-center gap-1.5">
              <span
                aria-hidden
                className={cn(
                  'flex size-7 shrink-0 items-center justify-center rounded-full text-[11px] font-semibold tabular-nums transition-colors',
                  done
                    ? 'bg-[image:var(--gradient-brand)] text-primary-foreground'
                    : active
                      ? 'bg-primary-subtle text-primary ring-2 ring-[var(--ring)]'
                      : 'bg-muted text-muted-foreground ring-1 ring-inset ring-border',
                )}
              >
                {done ? <Check className="size-3.5" /> : entry.n}
              </span>
              {entry.n < STEPS.length ? (
                <span
                  aria-hidden
                  className={cn(
                    'h-1 flex-1 rounded-full transition-colors',
                    done ? 'bg-primary/50' : 'bg-border',
                  )}
                />
              ) : null}
            </li>
          );
        })}
      </ol>
    </div>
  );
}

function StepShell({
  title,
  intro,
  children,
  footer,
}: {
  title: string;
  intro: string;
  children: React.ReactNode;
  footer: React.ReactNode;
}) {
  return (
    <Card className="animate-fade-up scroll-mt-24 rounded-2xl shadow-md">
      <CardContent className="space-y-7 p-5 sm:p-7">
        <div className="space-y-2">
          <h1 className="display-2">{title}</h1>
          <p className="text-[0.9375rem] leading-relaxed text-muted-foreground">{intro}</p>
        </div>
        {children}
        <div className="space-y-2.5 border-t border-border/70 pt-5">{footer}</div>
      </CardContent>
    </Card>
  );
}

const bigField = 'h-14 text-base';

// ------------------------------------------------------------------ step 1 --

interface StepStartProps {
  language: LanguageCode;
  onLanguageChange: (value: LanguageCode) => void;
  consentAgreed: boolean;
  setConsentAgreed: (value: boolean) => void;
  consentName: string;
  setConsentName: (value: string) => void;
  effectiveConsentName: string;
  consentRelationship: ConsentRelationship;
  setConsentRelationship: (value: ConsentRelationship) => void;
  consentError: string | null;
  consentNameError?: string;
  onNext: () => void;
}

function StepStart(props: StepStartProps) {
  return (
    <StepShell
      title="Before we start"
      intro="Choose your language, then read what this tool does — and give your permission to continue."
      footer={
        <>
          {props.consentError ? <Alert tone="warning" title={props.consentError} /> : null}
          <Button type="button" size="xl" className="w-full" onClick={props.onNext}>
            Next: your details
            <ChevronRight className="size-5" aria-hidden />
          </Button>
        </>
      }
    >
      {/* Language first, with the native name shown large — this is the one
          choice that must be obvious before anything is read. It is sent as
          `preferredLanguage` and used as the voice transcription hint. */}
      <section className="space-y-3 rounded-2xl border border-[var(--ring)]/30 bg-[image:var(--gradient-surface)] p-4 shadow-sm">
        <div className="flex items-start gap-2.5">
          <span
            aria-hidden
            className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary-subtle text-primary"
          >
            <Languages className="size-4" />
          </span>
          <div className="min-w-0">
            <Label className="text-base">Choose your language</Label>
            <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
              अपनी भाषा चुनें · ଆପଣଙ୍କ ଭାଷା ବାଛନ୍ତୁ
            </p>
          </div>
        </div>
        <div className="grid grid-cols-2 gap-2">
          {LANGUAGE_CODES.map((code) => {
            const active = code === props.language;
            return (
              <button
                key={code}
                type="button"
                aria-pressed={active}
                onClick={() => props.onLanguageChange(code)}
                className={cn(
                  'flex min-h-16 flex-col items-start justify-center gap-0.5 rounded-xl border px-3.5 py-2.5 text-left transition-all duration-150',
                  active
                    ? 'border-[var(--ring)]/60 bg-primary-subtle shadow-sm ring-1 ring-[var(--ring)]/40'
                    : 'border-card-border bg-card hover:bg-secondary',
                )}
              >
                <span className="flex w-full items-center justify-between gap-2">
                  <span className="text-lg font-semibold leading-tight">
                    {nativeLanguageName(code)}
                  </span>
                  {active ? (
                    <Check className="size-4 shrink-0 text-primary" aria-hidden />
                  ) : null}
                </span>
                <span className="text-[11px] text-muted-foreground">{LANGUAGES[code].label}</span>
              </button>
            );
          })}
        </div>
        <p className="text-xs leading-relaxed text-muted-foreground">
          Your choice is saved with your case. Forms stay in English, but the health worker will see
          your language — and your spoken words are read in it too.
        </p>
      </section>

      {/* What this tool is — and what it is not. The full consent text stays
          visible so the checkbox below is never agreeing to hidden words. */}
      <section className="space-y-3 rounded-2xl border border-card-border bg-muted/40 p-4">
        <div className="flex items-center gap-2">
          <ShieldCheck className="size-4 text-muted-foreground" aria-hidden />
          <p className="text-[0.9375rem] font-medium">What this tool is — and what it is not</p>
        </div>
        <div className="rounded-xl border border-card-border bg-card p-3.5">
          <p className="text-[0.8125rem] leading-relaxed">{CONSENT_TEXT}</p>
        </div>
      </section>

      <label className="flex items-start gap-3 rounded-xl border border-card-border bg-card p-4 shadow-xs">
        <Checkbox
          className="mt-0.5 size-5"
          checked={props.consentAgreed}
          onChange={(event) => props.setConsentAgreed(event.target.checked)}
        />
        <span className="text-sm leading-relaxed">{CONSENT_CHECKBOX_LABEL}</span>
      </label>

      <div className="grid gap-3 sm:grid-cols-2">
        <Field
          label="Name of the person giving permission"
          htmlFor="consent-name"
          required
          error={props.consentNameError ?? props.consentError ?? undefined}
        >
          <Input
            id="consent-name"
            className={bigField}
            autoComplete="name"
            value={props.consentName}
            onChange={(event) => props.setConsentName(event.target.value)}
            placeholder={props.effectiveConsentName || 'Their name'}
          />
        </Field>
        <Field label="This permission is given by" htmlFor="consent-relationship" required>
          <Select
            id="consent-relationship"
            className={bigField}
            value={props.consentRelationship}
            onChange={(event) =>
              props.setConsentRelationship(event.target.value as ConsentRelationship)
            }
          >
            {RELATIONSHIP_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </Select>
        </Field>
      </div>

      <p className="text-xs leading-relaxed text-muted-foreground">
        Your own words are never changed by this system. If you want to withdraw your permission,
        tell the health worker at your health centre.
      </p>
    </StepShell>
  );
}

// ------------------------------------------------------------------ step 2 --

interface DetailsState {
  fullName: string;
  age: string;
  ageUnit: AgeUnit;
  gender: Gender | '';
  phone: string;
  village: string;
  district: string;
  stateName: string;
  guardianName: string;
  guardianRelationship: string;
}

function detailsSummaryRows(state: DetailsState): { label: string; value: string }[] {
  const rows: { label: string; value: string }[] = [
    { label: 'Name', value: state.fullName.trim() },
    {
      label: 'Age',
      value: state.age.trim()
        ? `${state.age.trim()} ${state.ageUnit === 'months' ? 'months' : 'years'}`
        : '',
    },
    {
      label: 'Gender',
      value: GENDER_OPTIONS.find((option) => option.value === state.gender)?.label ?? '',
    },
    { label: 'Phone', value: state.phone.trim() },
    { label: 'Village / town', value: state.village.trim() },
    { label: 'District', value: state.district.trim() },
    { label: 'State', value: state.stateName.trim() },
    {
      label: 'Guardian',
      value: [state.guardianName.trim(), state.guardianRelationship.trim()]
        .filter(Boolean)
        .join(' · '),
    },
  ];
  return rows.filter((row) => row.value !== '');
}

interface StepDetailsProps extends DetailsState {
  setFullName: (value: string) => void;
  setAge: (value: string) => void;
  setAgeUnit: (value: AgeUnit) => void;
  setGender: (value: Gender | '') => void;
  setPhone: (value: string) => void;
  setVillage: (value: string) => void;
  setDistrict: (value: string) => void;
  setStateName: (value: string) => void;
  setGuardianName: (value: string) => void;
  setGuardianRelationship: (value: string) => void;
  showGuardian: boolean;
  savedRecordCode: string | null;
  err: (key: string) => string | undefined;
  onDemoFill: () => void;
  onNext: () => void;
  onBack: () => void;
}

function StepDetails(props: StepDetailsProps) {
  return (
    <StepShell
      title="Your details"
      intro="We only ask for what the health worker needs. If something does not apply, leave it empty."
      footer={
        <>
          <Button type="button" size="xl" className="w-full" onClick={props.onNext}>
            Next: your reports
            <ChevronRight className="size-5" aria-hidden />
          </Button>
          <Button type="button" variant="ghost" size="lg" className="w-full" onClick={props.onBack}>
            <ArrowLeft className="size-4" aria-hidden />
            Back
          </Button>
        </>
      }
    >
      {props.savedRecordCode ? (
        <div className="flex items-start gap-2.5 rounded-xl border border-emerald-200 bg-emerald-50/70 p-3.5 dark:border-emerald-500/25 dark:bg-emerald-500/[0.08]">
          <CheckCircle2
            className="mt-0.5 size-4 shrink-0 text-emerald-600 dark:text-emerald-300"
            aria-hidden
          />
          <p className="text-xs leading-relaxed text-emerald-900 dark:text-emerald-200">
            From your saved record · <span className="font-semibold">{props.savedRecordCode}</span>.
            Your details below are already filled in — the case will use this record.
          </p>
        </div>
      ) : null}

      <Field
        label="Full name of the patient"
        htmlFor="intake-name"
        required
        error={props.err('patient.fullName')}
      >
        <Input
          id="intake-name"
          className={bigField}
          autoComplete="name"
          value={props.fullName}
          onChange={(event) => props.setFullName(event.target.value)}
          aria-invalid={Boolean(props.err('patient.fullName'))}
          placeholder="For example: Sunita Behera"
        />
      </Field>

      <div className="grid gap-4 sm:grid-cols-2">
        <Field
          label="Age"
          htmlFor="intake-age"
          hint="Leave empty if you are not sure."
          error={props.err('patient.age')}
        >
          <div className="flex gap-2">
            <Input
              id="intake-age"
              className={bigField}
              inputMode="numeric"
              type="number"
              min={0}
              max={130}
              value={props.age}
              onChange={(event) => props.setAge(event.target.value)}
              placeholder="34"
            />
            <Select
              className={cn(bigField, 'w-32')}
              aria-label="Age unit"
              value={props.ageUnit}
              onChange={(event) => props.setAgeUnit(event.target.value as AgeUnit)}
            >
              <option value="years">Years</option>
              <option value="months">Months</option>
            </Select>
          </div>
        </Field>

        <Field label="Gender" htmlFor="intake-gender" error={props.err('patient.gender')}>
          <Select
            id="intake-gender"
            className={bigField}
            value={props.gender}
            onChange={(event) => props.setGender(event.target.value as Gender | '')}
          >
            <option value="">Not saying</option>
            {GENDER_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </Select>
        </Field>
      </div>

      {props.showGuardian ? (
        <div className="grid gap-4 rounded-xl border border-sky-200 bg-sky-50/70 p-4 sm:grid-cols-2 dark:border-sky-500/25 dark:bg-sky-500/[0.08]">
          <p className="text-xs leading-relaxed text-sky-900 sm:col-span-2 dark:text-sky-200">
            {props.age.trim() === ''
              ? 'Age is not known, so please tell us who is bringing the patient.'
              : 'The patient is under 18, so please tell us who is bringing them.'}
          </p>
          <Field
            label="Parent / guardian name"
            htmlFor="intake-guardian"
            error={props.err('patient.guardianName')}
          >
            <Input
              id="intake-guardian"
              className={bigField}
              value={props.guardianName}
              onChange={(event) => props.setGuardianName(event.target.value)}
              placeholder="Their name"
            />
          </Field>
          <Field
            label="Relationship to the patient"
            htmlFor="intake-guardian-relationship"
            error={props.err('patient.relationship')}
          >
            <Input
              id="intake-guardian-relationship"
              className={bigField}
              value={props.guardianRelationship}
              onChange={(event) => props.setGuardianRelationship(event.target.value)}
              placeholder="Mother, father, aunt…"
            />
          </Field>
        </div>
      ) : null}

      <Field
        label="Phone number"
        htmlFor="intake-phone"
        required
        hint="Contact phone number where the care team can reach you."
        error={props.err('patient.phone')}
      >
        <Input
          id="intake-phone"
          className={bigField}
          type="tel"
          inputMode="tel"
          autoComplete="tel"
          value={props.phone}
          onChange={(event) => props.setPhone(event.target.value)}
          placeholder="+91 90000 00000"
          required
        />
      </Field>

      <div className="grid gap-4 sm:grid-cols-3">
        <Field label="Village / town (optional)" htmlFor="intake-village" error={props.err('patient.village')}>
          <Input
            id="intake-village"
            className={bigField}
            value={props.village}
            onChange={(event) => props.setVillage(event.target.value)}
          />
        </Field>
        <Field label="District (optional)" htmlFor="intake-district" error={props.err('patient.district')}>
          <Input
            id="intake-district"
            className={bigField}
            value={props.district}
            onChange={(event) => props.setDistrict(event.target.value)}
          />
        </Field>
        <Field label="State (optional)" htmlFor="intake-state" error={props.err('patient.state')}>
          <Input
            id="intake-state"
            className={bigField}
            value={props.stateName}
            onChange={(event) => props.setStateName(event.target.value)}
          />
        </Field>
      </div>

      <button
        type="button"
        onClick={props.onDemoFill}
        className="w-full rounded-xl border border-dashed border-border px-4 py-3 text-left text-xs leading-relaxed text-muted-foreground transition-colors hover:bg-secondary"
      >
        <span className="font-medium text-foreground">Pre-fill sample intake</span> — standard
        clinical intake example. Pre-fills standard test information that you can review and edit.
        Empty fields only; nothing is sent automatically.
      </button>
    </StepShell>
  );
}

// ------------------------------------------------------------------ step 3 --

interface StepDocumentsProps {
  files: PendingFile[];
  fileErrors: string[];
  onAddFiles: (files: FileList | null) => void;
  onRemoveFile: (id: string) => void;
  onKindChange: (id: string, kind: ReportKind) => void;
  onLabelChange: (id: string, label: string) => void;
  onAddSampleReport: () => void;
  demoReportError: string | null;
  formError: string | null;
  onNext: () => void;
  onBack: () => void;
  /** True when the signed-in account has no facility and must choose one. */
  needsFacilityChoice: boolean;
  facilityOptions: FacilityOption[] | null;
  chosenFacilityId: string;
  onFacilityChange: (id: string) => void;
}

function StepDocuments(props: StepDocumentsProps) {
  return (
    <StepShell
      title="Add your reports"
      intro="If you have a lab report, a prescription, or a photo of a document, add it here. Our assistant reads it so you don’t have to type it out. You can also skip this."
      footer={
        <>
          {props.formError ? (
            <Alert
              tone="danger"
              title="Your information was not saved"
              icon={<AlertCircle className="size-4" aria-hidden />}
            >
              {props.formError}
            </Alert>
          ) : null}
          <Button
            type="button"
            size="xl"
            className="w-full"
            disabled={props.needsFacilityChoice && !props.chosenFacilityId}
            onClick={props.onNext}
          >
            <ShieldCheck className="size-5" aria-hidden />
            {props.needsFacilityChoice && !props.chosenFacilityId
              ? 'Choose a health centre to continue'
              : 'Continue'}
          </Button>
          <p className="text-xs leading-relaxed text-muted-foreground">
            Your documents are kept on this device for now — they are sent only when you press Send
            on the last step.
          </p>
          <Button type="button" variant="ghost" size="lg" className="w-full" onClick={props.onBack}>
            <ArrowLeft className="size-4" aria-hidden />
            Back
          </Button>
        </>
      }
    >
      {props.needsFacilityChoice ? (
        <section className="space-y-3">
          <div>
            <p className="text-[0.9375rem] font-medium">Where should this go?</p>
            <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
              Your account is not linked to a health centre yet. Choose the one you are at today —
              the case goes straight to its health workers, nurses and doctors.
            </p>
          </div>
          <Field label="Health centre" htmlFor="intake-facility" required>
            <Select
              id="intake-facility"
              value={props.chosenFacilityId}
              onChange={(event) => props.onFacilityChange(event.target.value)}
            >
              <option value="">
                {props.facilityOptions === null
                  ? 'Loading health centres…'
                  : 'Select a health centre'}
              </option>
              {(props.facilityOptions ?? []).map((facility) => (
                <option key={facility.id} value={facility.id}>
                  {facility.name}
                  {facility.district ? ` — ${facility.district}` : ''}
                </option>
              ))}
            </Select>
          </Field>
        </section>
      ) : null}

      <section className="space-y-3">
        <div className="flex items-center gap-2">
          <FileText className="size-4 text-muted-foreground" aria-hidden />
          <p className="text-[0.9375rem] font-medium">Your documents (optional)</p>
        </div>
        <input
          id="intake-reports"
          type="file"
          multiple
          accept={REPORT_ACCEPT}
          onChange={(event) => {
            props.onAddFiles(event.target.files);
            event.target.value = '';
          }}
          className="block w-full cursor-pointer rounded-xl border border-input bg-card px-3.5 py-4 text-sm shadow-xs file:mr-3 file:rounded-lg file:border-0 file:bg-secondary file:px-4 file:py-2.5 file:text-sm file:font-medium file:text-secondary-foreground"
        />
        <p className="text-xs leading-relaxed text-muted-foreground">
          PDF, JPG, PNG or WebP · up to 15 MB each. A clear photo of the paper is fine. You can add
          more than one.
        </p>

        {props.fileErrors.length > 0 ? (
          <div className="space-y-1">
            {props.fileErrors.map((message) => (
              <p key={message} role="alert" className="text-xs font-semibold text-red-700 dark:text-red-300">
                {message}
              </p>
            ))}
          </div>
        ) : null}
      </section>

      {props.files.length > 0 ? (
        <ul className="space-y-3">
          {props.files.map((item) => (
            <li key={item.id} className="rounded-xl border border-card-border bg-card p-3.5 shadow-xs">
              <div className="flex items-start gap-3">
                <span
                  aria-hidden
                  className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-primary-subtle text-primary"
                >
                  <FileText className="size-5" />
                </span>
                <div className="min-w-0 flex-1 space-y-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium">{item.file.name}</p>
                      <p className="text-xs text-muted-foreground">{formatBytes(item.file.size)}</p>
                    </div>
                    {item.status === 'uploading' ? (
                      <Badge tone="processing" dot>
                        Sending…
                      </Badge>
                    ) : item.status === 'uploaded' ? (
                      <Badge tone="routine" dot>
                        Sent
                      </Badge>
                    ) : (
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        aria-label={`Remove ${item.file.name}`}
                        onClick={() => props.onRemoveFile(item.id)}
                      >
                        <Trash2 className="size-4" aria-hidden />
                      </Button>
                    )}
                  </div>

                  <div className="grid gap-2.5 sm:grid-cols-2">
                      <Field label="What kind is it?" htmlFor={`file-kind-${item.id}`}>
                        <Select
                          id={`file-kind-${item.id}`}
                          className="h-11"
                          value={item.kind}
                          onChange={(event) =>
                            props.onKindChange(item.id, event.target.value as ReportKind)
                          }
                        >
                          {Object.entries(REPORT_KINDS).map(([value, kindLabel]) => (
                            <option key={value} value={value}>
                              {kindLabel}
                            </option>
                          ))}
                        </Select>
                      </Field>
                      <Field
                        label="Name it, if you like (optional)"
                        htmlFor={`file-label-${item.id}`}
                      >
                        <Input
                          id={`file-label-${item.id}`}
                          className="h-11"
                          value={item.label}
                          maxLength={160}
                          placeholder="For example: blood test from March"
                          onChange={(event) => props.onLabelChange(item.id, event.target.value)}
                        />
                      </Field>
                    </div>
                </div>
              </div>
            </li>
          ))}
        </ul>
      ) : null}

      {props.demoReportError ? (
        <Alert tone="warning" title={props.demoReportError} />
      ) : null}

      <button
        type="button"
        onClick={props.onAddSampleReport}
        className="w-full rounded-xl border border-dashed border-border px-4 py-3 text-left text-xs leading-relaxed text-muted-foreground transition-colors hover:bg-secondary"
      >
        <span className="flex items-center gap-1.5 font-medium text-foreground">
          <FilePlus2 className="size-3.5" aria-hidden />
          Attach sample lab report
        </span>{' '}
        — loads an illustrative laboratory report image so you can test document OCR
        without selecting an external file. It is sent only when you continue.
      </button>
    </StepShell>
  );
}

// ------------------------------------------------------------------ step 4 --

interface StepProblemProps {
  narrative: string;
  setNarrative: (value: string) => void;
  narrativeError?: string;
  chiefComplaint: string;
  setChiefComplaint: (value: string) => void;
  transcripts: Transcript[];
  voiceSupport: 'checking' | 'supported' | 'unsupported';
  recording: boolean;
  elapsedSeconds: number;
  transcribing: boolean;
  voiceError: string | null;
  aiNotice: string | null;
  formError: string | null;
  caseCode: string | null;
  language: string;
  patientName?: string;
  onMicTap: () => void;
  onStop: () => void;
  onNext: () => void;
  onBack: () => void;
}

function StepProblem(props: StepProblemProps) {
  const [mode, setMode] = React.useState<'voice-assistant' | 'manual'>('voice-assistant');

  return (
    <StepShell
      title="What is the problem?"
      intro="Describe it in your own words. Use our interactive Gemini AI Voice Assistant or type manually — both extract clinical details for the triage team."
      footer={
        <>
          {props.formError ? (
            <Alert
              tone="danger"
              title="Your description was not saved"
              icon={<AlertCircle className="size-4" aria-hidden />}
            >
              {props.formError}
            </Alert>
          ) : null}
          <Button type="button" size="xl" className="w-full" onClick={props.onNext}>
            Check my information
            <ChevronRight className="size-5" aria-hidden />
          </Button>
          <Button type="button" variant="ghost" size="lg" className="w-full" onClick={props.onBack}>
            <ArrowLeft className="size-4" aria-hidden />
            Back
          </Button>
        </>
      }
    >
      {/* Mode Switcher */}
      <div className="flex rounded-xl border border-border/80 bg-muted/40 p-1 mb-2">
        <button
          type="button"
          onClick={() => setMode('voice-assistant')}
          className={cn(
            'flex flex-1 items-center justify-center gap-2 rounded-lg py-2.5 text-xs sm:text-sm font-semibold transition-all cursor-pointer',
            mode === 'voice-assistant'
              ? 'bg-background text-foreground shadow-xs border border-border/40'
              : 'text-muted-foreground hover:text-foreground',
          )}
        >
          <Mic className="size-4 text-primary" />
          <span>🎙️ AI Voice Intake Assistant</span>
        </button>
        <button
          type="button"
          onClick={() => setMode('manual')}
          className={cn(
            'flex flex-1 items-center justify-center gap-2 rounded-lg py-2.5 text-xs sm:text-sm font-semibold transition-all cursor-pointer',
            mode === 'manual'
              ? 'bg-background text-foreground shadow-xs border border-border/40'
              : 'text-muted-foreground hover:text-foreground',
          )}
        >
          <FileText className="size-4" />
          <span>📝 Manual Notes &amp; Dictation</span>
        </button>
      </div>

      {mode === 'voice-assistant' ? (
        <div className="space-y-4">
          <VoiceIntakeAssistant
            language={props.language}
            patientName={props.patientName}
            initialNarrative={props.narrative}
            onSyncData={({ chiefComplaint, narrative }) => {
              if (chiefComplaint) props.setChiefComplaint(chiefComplaint);
              if (narrative) props.setNarrative(narrative);
            }}
          />

          <div className="flex items-center justify-between rounded-xl bg-muted/30 px-3 py-2 text-xs text-muted-foreground">
            <span>Prefer writing a manual description?</span>
            <button
              type="button"
              onClick={() => setMode('manual')}
              className="font-semibold text-primary underline underline-offset-2 hover:opacity-80 cursor-pointer"
            >
              Switch to manual text box
            </button>
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          <Field
            label="Tell us what is happening"
            htmlFor="intake-narrative"
            required
            error={props.narrativeError}
            hint="For example: how long, how bad, what makes it worse."
          >
            <Textarea
              id="intake-narrative"
              className="min-h-40 text-base leading-relaxed"
              value={props.narrative}
              maxLength={8000}
              onChange={(event) => props.setNarrative(event.target.value)}
              aria-invalid={Boolean(props.narrativeError)}
              placeholder="Write or speak here…"
            />
          </Field>

          {/* ---------------------------------------------------------- voice */}
          {props.voiceSupport === 'unsupported' ? (
            <Alert tone="info" title="Speaking is not available on this device">
              You can type your answer above — typing works just as well, and a health worker can also
              write down what you say.
            </Alert>
          ) : (
            <section className="space-y-3 rounded-2xl border border-card-border bg-muted/40 p-4">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Mic className="size-4 text-muted-foreground" aria-hidden />
                  <p className="text-[0.9375rem] font-medium">Speak instead of typing</p>
                </div>
                {props.voiceSupport === 'checking' ? (
                  <Badge variant="outline">Checking…</Badge>
                ) : null}
              </div>

              {props.recording ? (
                <div className="space-y-3">
                  <div className={cn('flex items-center gap-2 text-sm font-semibold', TONE_CLASSES.urgent.text)}>
                    <span
                      className={cn('size-2.5 animate-pulse rounded-full', TONE_CLASSES.urgent.dot)}
                      aria-hidden
                    />
                    Recording… {props.elapsedSeconds}s
                  </div>
                  <Button
                    type="button"
                    size="xl"
                    variant="destructive"
                    className="w-full"
                    onClick={props.onStop}
                  >
                    <Square className="size-5" aria-hidden />
                    Stop and add my words
                  </Button>
                </div>
              ) : (
                <Button
                  type="button"
                  size="xl"
                  variant="outline"
                  className="w-full"
                  onClick={props.onMicTap}
                  loading={props.transcribing}
                  disabled={props.voiceSupport !== 'supported'}
                >
                  {props.transcribing ? (
                    'Turning your words into text…'
                  ) : (
                    <>
                      <Mic className="size-5" aria-hidden />
                      Press to speak
                    </>
                  )}
                </Button>
              )}

              {props.aiNotice ? <Alert tone="warning" title={props.aiNotice} /> : null}
              {props.voiceError ? (
                <Alert tone="warning" title="Microphone">
                  {props.voiceError}
                </Alert>
              ) : null}

              {props.transcripts.length > 0 ? (
                <div className="space-y-2">
                  {props.transcripts.map((entry, index) => (
                    <div
                      key={index}
                      className="rounded-xl border border-violet-200/80 bg-violet-50/50 p-3.5 dark:border-violet-500/25 dark:bg-violet-500/[0.08]"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-[11px] font-semibold uppercase tracking-[0.06em] text-violet-900 dark:text-violet-200">
                          Original transcription — {describeDetectedLanguage(entry.detectedLanguage)}
                        </span>
                        <AiGeneratedChip label="AI-assisted — unverified" />
                      </div>
                      <p className="mt-2 text-sm leading-relaxed">{entry.text}</p>
                      <p className="mt-1.5 text-[11px] text-muted-foreground">
                        Added to your description above. You can edit it, or add more.
                      </p>
                    </div>
                  ))}
                </div>
              ) : null}
            </section>
          )}

          {props.voiceSupport === 'unsupported' ? (
            <p className="text-xs text-muted-foreground">
              <MicOff className="mr-1 inline size-3" aria-hidden />
              Typing is always available.
            </p>
          ) : null}

          <Field
            label="In one line, what is the main problem? (optional)"
            htmlFor="intake-chief"
            hint="For example: fever and cough for three days."
          >
            <Input
              id="intake-chief"
              className={bigField}
              value={props.chiefComplaint}
              maxLength={300}
              onChange={(event) => props.setChiefComplaint(event.target.value)}
              placeholder="The main problem, in one line"
            />
          </Field>

          {props.caseCode ? (
            <p className="text-xs text-muted-foreground">
              Your case <span className="font-mono font-semibold text-foreground">{props.caseCode}</span>{' '}
              is already saved — these words are added to it.
            </p>
          ) : null}
        </div>
      )}
    </StepShell>
  );
}

// ------------------------------------------------------------------ step 5 --

function StepCheck({
  phase,
  statusIndex,
  processError,
  understood,
  caseId,
  patientLanguage,
  speechSupported,
  deviceHasVoice,
  readAloud,
  onReadAloudChange,
  activeQuestionId,
  onAnswered,
  onSpeakingNext,
  onGenerateMoreQuestions,
  generatingMoreQuestions,
  onContinue,
  onRetryProcess,
}: {
  phase: ProcessPhase;
  statusIndex: number;
  processError: string | null;
  understood: Understood | null;
  caseId: string | null;
  patientLanguage: LanguageCode;
  speechSupported: boolean;
  deviceHasVoice: boolean;
  readAloud: boolean;
  onReadAloudChange: (value: boolean) => void;
  activeQuestionId: string | null;
  onAnswered: (questionId: string, answer: string) => void;
  onSpeakingNext?: (questionId: string) => void;
  onGenerateMoreQuestions?: () => void;
  generatingMoreQuestions?: boolean;
  onContinue: () => void;
  onRetryProcess: () => void;
}) {
  return (
    <StepShell
      title="Check & questions"
      intro="We organised what you told us and noted a few questions. Please check it and answer what you can — your health worker will go through everything with you."
      footer={
        phase === 'running' ? (
          <p className="text-center text-xs text-muted-foreground">
            You can keep this page open — this block updates by itself.
          </p>
        ) : phase === 'done' ? (
          <>
            <Button type="button" size="xl" className="w-full" onClick={onContinue}>
              Continue to the last step
              <ChevronRight className="size-5" aria-hidden />
            </Button>
            <p className="text-xs leading-relaxed text-muted-foreground">
              Answering is optional — a health worker will ask you anything unanswered in person.
              Nothing is sent until you press Send on the last step.
            </p>
          </>
        ) : (
          <Button type="button" size="xl" className="w-full" onClick={onContinue}>
            Continue
          </Button>
        )
      }
    >
      {phase === 'running' ? (
        <div className="rounded-2xl border border-violet-200/80 bg-gradient-to-b from-violet-50/70 to-card p-5 dark:border-violet-500/25 dark:from-violet-500/[0.07]">
          <div className="flex items-center gap-3">
            <span
              aria-hidden
              className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-violet-100 text-violet-600 dark:bg-violet-500/20 dark:text-violet-300"
            >
              <Loader2 className="size-5 animate-spin" />
            </span>
            <div className="min-w-0">
              <p className="text-[0.9375rem] font-semibold">Checking your information</p>
              <p className="text-xs text-muted-foreground">This usually takes under a minute.</p>
            </div>
          </div>
          <p aria-live="polite" role="status" className="mt-4 text-sm text-muted-foreground">
            {PROCESS_STATUS_MESSAGES[statusIndex]}
          </p>
          <div className="mt-3 flex gap-1.5" aria-hidden>
            {PROCESS_STATUS_MESSAGES.map((message, index) => (
              <span
                key={message}
                className={cn(
                  'h-1.5 rounded-full transition-all duration-300',
                  index === statusIndex
                    ? 'w-6 bg-violet-500 dark:bg-violet-400'
                    : 'w-1.5 bg-violet-200 dark:bg-violet-500/30',
                )}
              />
            ))}
          </div>
        </div>
      ) : null}

      {phase === 'unavailable' ? (
        <div className="space-y-4">
          <Alert tone="warning" title={AI_UNAVAILABLE_MESSAGE}>
            {AI_STEP_REASSURANCE}
          </Alert>
          <p className="text-sm leading-relaxed text-muted-foreground">
            Everything you told us and your documents are saved safely. Nothing more is needed from
            you right now.
          </p>
        </div>
      ) : null}

      {phase === 'failed' ? (
        <div className="space-y-4">
          <Alert tone="warning" title="We could not run the automatic check just now">
            {processError} {AI_STEP_REASSURANCE}
          </Alert>
          <p className="text-sm leading-relaxed text-muted-foreground">
            Everything you told us and your documents are saved safely. Nothing more is needed from
            you right now.
          </p>
          {/* A transient network drop is the usual cause — retrying is safe:
              the server-side steps are guarded by the case's current state. */}
          <Button variant="outline" onClick={onRetryProcess}>
            Try again
          </Button>
        </div>
      ) : null}

      {phase === 'done' && understood ? (
        <div className="space-y-5">
          <AiAssistBanner label={AI_CHIP_LABEL} className="max-w-full" />

          {/* What we understood — the patient's own words, reorganised. */}
          <Panel
            tone="ai"
            title="What we understood"
            icon={<ClipboardList />}
            action={<AiGeneratedChip />}
          >
            {understood.symptoms.length === 0 ? (
              <p className="text-sm leading-relaxed text-muted-foreground">
                We could not pick out individual symptoms from what you told us. Your health worker
                will read your full description.
              </p>
            ) : (
              <ul className="flex flex-wrap gap-2">
                {understood.symptoms.map((symptom) => (
                  <li
                    key={symptom.id}
                    className="inline-flex items-center gap-1.5 rounded-full border border-card-border bg-card px-3 py-1.5 text-sm font-medium shadow-xs"
                  >
                    {symptom.name}
                    {symptom.duration ? (
                      <span className="text-xs font-normal text-muted-foreground">
                        · {symptom.duration}
                      </span>
                    ) : null}
                  </li>
                ))}
              </ul>
            )}
            <p className="mt-3 text-xs leading-relaxed text-muted-foreground">
              These are your own words, reorganised. You can correct this with your health worker.
            </p>
          </Panel>

          {/* Your timeline */}
          <Panel tone="ai" title="Your timeline" icon={<History />} action={<AiGeneratedChip />}>
            {understood.timeline.length === 0 ? (
              <p className="text-sm leading-relaxed text-muted-foreground">
                No dates were picked out from what you told us.
              </p>
            ) : (
              <ol className="space-y-2.5">
                {understood.timeline.map((event) => (
                  <li key={event.id} className="flex items-start gap-2.5">
                    <span
                      aria-hidden
                      className="mt-1.5 size-1.5 shrink-0 rounded-full bg-primary"
                    />
                    <p className="text-sm leading-relaxed">
                      {event.label}
                      {event.eventDate ? (
                        <span className="text-muted-foreground"> — {event.eventDate}</span>
                      ) : null}
                    </p>
                  </li>
                ))}
              </ol>
            )}
          </Panel>

          {/* It would help to know */}
          <Panel
            tone="ai"
            title="It would help to know"
            icon={<CircleHelp />}
            action={<AiGeneratedChip />}
          >
            {understood.missingInfo.length === 0 ? (
              <p className="text-sm leading-relaxed text-muted-foreground">
                Nothing important is missing right now.
              </p>
            ) : (
              <ul className="space-y-2">
                {understood.missingInfo.map((item) => (
                  <li key={item.id} className="rounded-xl border border-card-border bg-card p-3.5">
                    <p className="text-sm font-medium leading-relaxed">
                      It would help to know: {item.label}
                    </p>
                    {item.detail ? (
                      <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                        {item.detail}
                      </p>
                    ) : null}
                    <p className="mt-2 text-[11px] font-medium uppercase tracking-[0.05em] text-muted-foreground">
                      {item.status === 'REQUESTED' ? 'Your care team has asked for this' : 'Noted for your visit'}
                    </p>
                  </li>
                ))}
              </ul>
            )}
            <p className="mt-3 text-xs leading-relaxed text-muted-foreground">
              A health worker may ask you about these.
            </p>
          </Panel>

          {/* A few questions for you — each one is asked aloud and can be
              answered by typing OR by speaking, per question. */}
          <Panel
            tone="ai"
            title="A few questions for you"
            icon={<MessageCircle />}
            action={<AiGeneratedChip />}
          >
            {understood.questions.length === 0 ? (
              <div className="space-y-3">
                <p className="text-sm leading-relaxed text-muted-foreground">
                  We did not think of extra questions — your health worker will ask anything needed in
                  person.
                </p>
                {onGenerateMoreQuestions ? (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="gap-2 text-xs font-medium"
                    onClick={onGenerateMoreQuestions}
                    disabled={generatingMoreQuestions}
                    loading={generatingMoreQuestions}
                  >
                    <Plus className="size-3.5" aria-hidden />
                    Generate questions
                  </Button>
                ) : null}
              </div>
            ) : (
              <div className="space-y-3">
                {speechSupported ? (
                  <label className="flex items-start gap-2.5 rounded-xl border border-card-border bg-muted/40 p-3">
                    <Checkbox
                      checked={readAloud}
                      onChange={(event) => onReadAloudChange(event.target.checked)}
                      className="mt-0.5"
                      aria-label="Read questions aloud"
                    />
                    <span className="min-w-0">
                      <span className="block text-sm font-semibold">Read questions aloud</span>
                      <span className="mt-0.5 block text-xs leading-relaxed text-muted-foreground">
                        The assistant will read each question out loud with Gemini AI Voice.
                      </span>
                    </span>
                  </label>
                ) : null}

                {!deviceHasVoice ? (
                  <p className="text-xs leading-relaxed text-muted-foreground">
                    Your device can’t speak {nativeLanguageName(patientLanguage)} — questions are
                    shown as text.
                  </p>
                ) : null}

                <ul className="space-y-3">
                  {understood.questions.map((question, position) => (
                    <QuestionAnswer
                      key={question.id}
                      index={position + 1}
                      total={understood.questions.length}
                      question={question}
                      caseId={caseId ?? undefined}
                      patientLanguage={patientLanguage}
                      active={question.id === activeQuestionId}
                      autoSpeak={readAloud}
                      onAnswered={onAnswered}
                      onSpeakingNext={onSpeakingNext ? () => onSpeakingNext(question.id) : undefined}
                    />
                  ))}
                </ul>

                {onGenerateMoreQuestions ? (
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-card-border/60">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="gap-2 text-xs font-medium hover:bg-muted"
                      onClick={onGenerateMoreQuestions}
                      disabled={generatingMoreQuestions}
                      loading={generatingMoreQuestions}
                    >
                      <Sparkles className="size-3.5 text-primary" aria-hidden />
                      Ask more questions
                    </Button>
                    <span className="text-[11px] text-muted-foreground">
                      {understood.questions.length} question{understood.questions.length === 1 ? '' : 's'} suggested
                    </span>
                  </div>
                ) : null}

                {understood.questions.every(
                  (question) => question.status === 'ANSWERED' || Boolean(question.answer),
                ) ? (
                  <div className="flex items-start gap-2.5 rounded-xl border border-emerald-200 bg-emerald-50/70 p-3.5 dark:border-emerald-500/25 dark:bg-emerald-500/[0.08]">
                    <CheckCircle2
                      className="mt-0.5 size-4 shrink-0 text-emerald-600 dark:text-emerald-300"
                      aria-hidden
                    />
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-emerald-800 dark:text-emerald-200">
                        All questions answered
                      </p>
                      <p className="mt-0.5 text-xs leading-relaxed text-emerald-900/80 dark:text-emerald-100/80">
                        Thank you — your answers will be sent with your case when you finish.
                      </p>
                    </div>
                  </div>
                ) : null}
              </div>
            )}
            <p className="mt-3 text-xs leading-relaxed text-muted-foreground">
              Answering is optional — a health worker will ask you anything unanswered in person.
            </p>
          </Panel>
        </div>
      ) : null}
    </StepShell>
  );
}

// ------------------------------------------------------------------ step 6 --

/**
 * StepReviewSend — the FINAL step and the only one that touches the server.
 * The case (ticket) is created here, in one resumable sequence: create →
 * upload documents → attach answers → run the AI + rule-engine pass. Until
 * Send is pressed, no reference number exists and staff queues see nothing.
 */
function StepReviewSend(props: {
  fullName: string;
  age: string;
  ageUnit: AgeUnit;
  facilityName: string | null;
  language: LanguageCode;
  fileCount: number;
  narrative: string;
  questionsTotal: number;
  questionsAnswered: number;
  consentName: string;
  sendWarning: string | null;
  formError: string | null;
  progressText: string | null;
  sending: boolean;
  onSend: () => void;
  onBack: () => void;
}) {
  const narrativePreview = props.narrative.trim();

  return (
    <StepShell
      title="Check & send"
      intro="One last look. Nothing has been sent yet — your reference number appears only after you press Send."
      footer={
        <>
          {props.progressText ? (
            <p role="status" className="flex items-center gap-2 text-sm font-medium">
              <Loader2 className="size-4 animate-spin text-primary" aria-hidden />
              {props.progressText}
            </p>
          ) : null}
          {props.sendWarning ? (
            <Alert tone="warning" title="Almost there">
              {props.sendWarning}
            </Alert>
          ) : null}
          {props.formError ? (
            <Alert
              tone="danger"
              title="Your information was not saved"
              icon={<AlertCircle className="size-4" aria-hidden />}
            >
              {props.formError}
            </Alert>
          ) : null}
          <Button type="button" size="xl" className="w-full" loading={props.sending} onClick={props.onSend}>
            <ShieldCheck className="size-5" aria-hidden />
            Send everything
          </Button>
          <p className="text-xs leading-relaxed text-muted-foreground">
            Sending creates your case with a health centre and takes a short while — please keep
            this page open.
          </p>
          <Button type="button" variant="ghost" size="lg" className="w-full" onClick={props.onBack}>
            <ArrowLeft className="size-4" aria-hidden />
            Back
          </Button>
        </>
      }
    >
      <div className="space-y-2.5 rounded-xl border border-card-border bg-muted/40 p-4">
        <SavedRow label="Patient" value={props.fullName.trim() || '—'} />
        {props.age.trim() !== '' ? (
          <SavedRow
            label="Age"
            value={`${props.age} ${props.ageUnit === 'years' ? 'years' : 'months'}`}
          />
        ) : null}
        <SavedRow label="Health centre" value={props.facilityName ?? '—'} />
        <SavedRow label="Language" value={languageLabel(props.language)} />
        <SavedRow
          label="Documents"
          value={props.fileCount === 0 ? 'None added' : `${props.fileCount} added`}
        />
        <SavedRow
          label="Questions answered"
          value={props.questionsTotal === 0 ? '—' : `${props.questionsAnswered} of ${props.questionsTotal}`}
        />
        <SavedRow label="Consent given by" value={props.consentName} />
      </div>

      {narrativePreview ? (
        <div className="space-y-2 rounded-xl border border-card-border bg-muted/40 p-4">
          <p className="text-xs font-medium uppercase tracking-[0.05em] text-muted-foreground">
            In your own words
          </p>
          <p className="text-sm leading-relaxed">{narrativePreview}</p>
        </div>
      ) : null}

      <p className="flex items-start gap-2 text-xs leading-relaxed text-muted-foreground">
        <ShieldCheck className="mt-0.5 size-3.5 shrink-0 text-primary" aria-hidden />
        Sending cannot be undone from this device — if something above is wrong, press Back and
        change it first.
      </p>
    </StepShell>
  );
}

function StepDone({
  caseCode,
  language,
  uploadProblem,
  aiUnavailable,
}: {
  caseCode: string | null;
  language: LanguageCode;
  uploadProblem: boolean;
  aiUnavailable: boolean;
}) {
  return (
    <Card className="animate-fade-up overflow-hidden rounded-2xl shadow-md">
      <CardContent className="space-y-7 p-5 text-center sm:p-7">
        <div className="space-y-3">
          <span
            aria-hidden
            className="mx-auto flex size-14 items-center justify-center rounded-2xl bg-[image:var(--gradient-brand)] text-primary-foreground shadow-sm"
          >
            <CheckCircle2 className="size-7" />
          </span>
          <h1 className="display-2 text-balance">Thank you, your information has been sent</h1>
          <p className="inline-flex items-center gap-1.5 text-sm font-medium text-muted-foreground">
            <span aria-hidden className={cn('size-2 rounded-full', TONE_CLASSES.processing.dot)} />
            A health worker will look at it now
          </p>
          <p className="text-xs text-muted-foreground">
            Saved in {languageLabel(language, true)} · {languageLabel(language)}
          </p>
        </div>

        {/* The reference number is the one thing a patient must be able to find
            again — it is deliberately the largest element on the screen. */}
        <div className="ring-gradient rounded-2xl bg-[image:var(--gradient-surface)] px-4 py-6 shadow-sm">
          <p className="text-[11px] font-semibold uppercase tracking-[0.1em] text-muted-foreground">
            Your reference number
          </p>
          <p className="mt-2 break-all font-mono text-4xl font-bold tracking-wider text-primary sm:text-5xl">
            {caseCode ?? '—'}
          </p>
          <p className="mt-3 text-xs leading-relaxed text-muted-foreground">
            Write this down or take a photo of it. Show it at the health centre.
          </p>
        </div>

        <div className="space-y-3 rounded-2xl border border-card-border bg-muted/40 p-4 text-left">
          <h2 className="text-[0.9375rem] font-semibold">What happens next</h2>
          <ul className="space-y-2.5 text-sm leading-relaxed text-muted-foreground">
            <li className="flex gap-2.5">
              <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden />
              <span>A health worker will look at the information you sent.</span>
            </li>
            <li className="flex gap-2.5">
              <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden />
              <span>
                A nurse approves every case before it moves on, and a doctor reviews it before any
                decision is made.
              </span>
            </li>
            <li className="flex gap-2.5">
              <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden />
              <span>
                If more information is needed, someone will contact the patient on the phone number
                you gave.
              </span>
            </li>
            <li className="flex gap-2.5">
              <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden />
              <span>
                If the patient feels much worse, do not wait — go to the nearest health centre.
              </span>
            </li>
          </ul>
        </div>

        {uploadProblem ? (
          <Alert tone="warning" title="One of your files could not be sent">
            A health worker can add the document later — please show the paper or photo when you are
            called.
          </Alert>
        ) : null}

        {aiUnavailable ? (
          <Alert tone="info" title="The automatic check could not run just now">
            {AI_STEP_REASSURANCE}
          </Alert>
        ) : null}

        <div className="space-y-3 pt-1">
          <Button asChild variant="ghost" size="lg" className="w-full">
            <a href="/intake">Start another case</a>
          </Button>
          <p className="flex items-center justify-center gap-1.5 text-xs text-muted-foreground">
            <Phone className="size-3.5" aria-hidden />
            Questions? Speak to the health worker at your health centre.
          </p>
        </div>

        <p className="rounded-xl border border-amber-200/70 bg-amber-50/80 p-3.5 text-left text-[11px] leading-relaxed text-amber-900 dark:border-amber-500/25 dark:bg-amber-500/[0.09] dark:text-amber-200">
          {TRIAGE_DISCLAIMER}
        </p>

        <p className="flex items-center justify-center gap-1.5 text-[11px] text-muted-foreground">
          <Volume2 className="size-3.5" aria-hidden />
          Unclear about anything? Ask the health worker to read it with you.
        </p>
      </CardContent>
    </Card>
  );
}

// ------------------------------------------------- read-only saved summaries --

function SavedRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5">
      <span className="text-xs font-medium uppercase tracking-[0.05em] text-muted-foreground">
        {label}
      </span>
      <span className="text-sm font-medium">{value}</span>
    </div>
  );
}

function SavedStepShell({
  title,
  caseCode,
  children,
  onContinue,
  onBack,
}: {
  title: string;
  caseCode: string | null;
  children: React.ReactNode;
  onContinue: () => void;
  onBack?: () => void;
}) {
  return (
    <Card className="animate-fade-up scroll-mt-24 rounded-2xl shadow-md">
      <CardContent className="space-y-5 p-5 sm:p-7">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h1 className="display-2">{title}</h1>
          <Badge tone="routine" dot>
            Saved
          </Badge>
        </div>

        <div className="ring-gradient rounded-xl bg-[image:var(--gradient-surface)] px-4 py-3">
          <p className="text-[11px] font-semibold uppercase tracking-[0.1em] text-muted-foreground">
            Saved for case
          </p>
          <p className="mt-0.5 font-mono text-lg font-bold tracking-wide text-primary">
            {caseCode ?? '—'}
          </p>
        </div>

        <p className="text-sm leading-relaxed text-muted-foreground">
          This step is complete and saved with your case, so it can no longer be changed here. If
          something is wrong, tell your health worker.
        </p>

        <div className="space-y-2.5 rounded-xl border border-card-border bg-muted/40 p-4">{children}</div>

        <div className="space-y-2.5 border-t border-border/70 pt-5">
          <Button type="button" size="xl" className="w-full" onClick={onContinue}>
            Continue
            <ChevronRight className="size-5" aria-hidden />
          </Button>
          {onBack ? (
            <Button type="button" variant="ghost" size="lg" className="w-full" onClick={onBack}>
              <ArrowLeft className="size-4" aria-hidden />
              Back
            </Button>
          ) : null}
        </div>
      </CardContent>
    </Card>
  );
}

function SavedStartSummary({
  caseCode,
  language,
  consentName,
  consentRelationship,
  onContinue,
}: {
  caseCode: string | null;
  language: LanguageCode;
  consentName: string;
  consentRelationship: ConsentRelationship;
  onContinue: () => void;
}) {
  return (
    <SavedStepShell title="Before we start" caseCode={caseCode} onContinue={onContinue}>
      <SavedRow
        label="Language"
        value={`${languageLabel(language, true)} · ${languageLabel(language)}`}
      />
      <SavedRow
        label="Permission given by"
        value={`${consentName || '—'} (${relationshipLabel(consentRelationship)})`}
      />
      <p className="pt-1 text-xs leading-relaxed text-muted-foreground">
        Your permission and language choice are recorded on the case.
      </p>
    </SavedStepShell>
  );
}

function SavedDetailsSummary({
  caseCode,
  rows,
  onContinue,
  onBack,
}: {
  caseCode: string | null;
  rows: { label: string; value: string }[];
  onContinue: () => void;
  onBack: () => void;
}) {
  return (
    <SavedStepShell title="Your details" caseCode={caseCode} onContinue={onContinue} onBack={onBack}>
      {rows.length === 0 ? (
        <p className="text-sm text-muted-foreground">No details were recorded.</p>
      ) : (
        rows.map((row) => <SavedRow key={row.label} label={row.label} value={row.value} />)
      )}
    </SavedStepShell>
  );
}

function SavedDocumentsSummary({
  caseCode,
  files,
  onContinue,
  onBack,
}: {
  caseCode: string | null;
  files: PendingFile[];
  onContinue: () => void;
  onBack: () => void;
}) {
  const anyFailed = files.some((item) => item.status === 'failed');
  return (
    <SavedStepShell title="Add your reports" caseCode={caseCode} onContinue={onContinue} onBack={onBack}>
      {files.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          No documents were added. You continued without them — a health worker can add documents
          later.
        </p>
      ) : (
        files.map((item) => (
          <div key={item.id} className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="truncate text-sm font-medium">{item.label.trim() || item.file.name}</p>
              <p className="text-xs text-muted-foreground">
                {formatBytes(item.file.size)} · {REPORT_KINDS[item.kind]}
              </p>
            </div>
            {item.status === 'uploaded' ? (
              <Badge tone="routine" dot>
                Sent
              </Badge>
            ) : item.status === 'failed' ? (
              <Badge tone="warning" dot>
                Not sent
              </Badge>
            ) : (
              <Badge variant="outline">Not sent yet</Badge>
            )}
          </div>
        ))
      )}
      {anyFailed ? (
        <p className="pt-1 text-xs leading-relaxed text-amber-800 dark:text-amber-200">
          A file could not be sent — a health worker can add it when you are called.
        </p>
      ) : null}
    </SavedStepShell>
  );
}
