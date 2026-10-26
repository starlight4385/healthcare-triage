'use client';

import * as React from 'react';
import { useRouter } from 'next/navigation';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  FileText,
  Loader2,
  Mic,
  Paperclip,
  Square,
  Trash2,
} from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle, Panel } from '@/components/ui/card';
import { Input, Label, Select, Textarea, Field, Checkbox } from '@/components/ui/input';
import { Alert, AiUnavailableNotice } from '@/components/ui/feedback';
import { useToast } from '@/components/ui/toast';
import { useCaseAction, type FacilityOption } from '@/components/case/use-case-action';
import { VoiceIntakeAssistant } from '@/components/intake/voice-intake-assistant';
import {
  ALLOWED_UPLOAD_MIME,
  REPORT_KINDS,
  ROLE_LABELS,
  TRIAGE_DISCLAIMER,
  languageLabel,
  LANGUAGE_CODES,
  MAX_UPLOAD_BYTES,
  type RoleKey,
} from '@/lib/constants';
import { cn, formatBytes } from '@/lib/utils';

/**
 * STAFF-FACING INTAKE
 * -------------------
 * A health worker records a case on a patient's behalf (often in the field, in
 * the patient's own words and language), captures consent, optionally records
 * the patient speaking, and attaches any documents to hand.
 *
 * The exact same API sequence as the patient intake is used, in the same order:
 *
 *   1. POST /api/cases                  create + consent + SUBMIT_CASE/RECORD_CONSENT
 *   2. POST /api/ai/transcribe          optional voice transcript against the new case
 *   3. PATCH /api/cases/[id]            append the verbatim transcript as attributed info
 *   4. POST /api/reports                each attached document (multipart)
 *   5. POST /api/cases/[id]/process     OCR + AI extraction + the rule engine
 *
 * If AI processing is unavailable at step 2 or 5 the case still exists and is
 * fully usable manually — the required "continue with manual review" message is
 * shown, and nothing is invented to fill the gap.
 *
 * The recording is never stored: only the transcript text, clearly attributed,
 * is appended to the case note. The patient's typed narrative is never rewritten.
 */

const CONSENT_TEXT =
  'The patient (or the person giving consent on their behalf) agrees that the information provided may be recorded and used by health workers, nurses and doctors at this facility to organise and review this case. The information may be translated and summarised by an AI assistant to support triage review. The original information is kept unchanged. This is an educational triage-support prototype: it does not diagnose, prescribe treatment, or replace a qualified healthcare professional. Consent can be withdrawn at any time.';

const AGE_UNITS = [
  { value: 'years', label: 'Years' },
  { value: 'months', label: 'Months' },
];

const GENDERS = [
  { value: '', label: 'Not recorded' },
  { value: 'FEMALE', label: 'Female' },
  { value: 'MALE', label: 'Male' },
  { value: 'OTHER', label: 'Other' },
  { value: 'UNDISCLOSED', label: 'Prefer not to say' },
];

const RELATIONSHIPS = [
  { value: 'SELF', label: 'The patient themselves' },
  { value: 'GUARDIAN', label: 'Parent / guardian' },
];

interface Attachment {
  id: string;
  file: File;
  kind: string;
  label: string;
}

export function NewCaseForm({
  staffName,
  staffRoleKey,
  defaultFacilityId,
  defaultFacilityName,
  facilities,
  mayChooseFacility,
  defaultLanguage,
  initialMode = 'form',
}: {
  staffName: string;
  staffRoleKey: RoleKey;
  defaultFacilityId: string | null;
  defaultFacilityName: string | null;
  facilities: FacilityOption[];
  mayChooseFacility: boolean;
  defaultLanguage: string;
  initialMode?: 'form' | 'voice';
}) {
  const router = useRouter();
  const { toast } = useToast();
  const { run, isPending } = useCaseAction();

  const [entryMode, setEntryMode] = React.useState<'form' | 'voice'>(initialMode);

  const [fullName, setFullName] = React.useState('');
  const [age, setAge] = React.useState('');
  const [ageUnit, setAgeUnit] = React.useState('years');
  const [gender, setGender] = React.useState('');
  const [phone, setPhone] = React.useState('');
  const [village, setVillage] = React.useState('');
  const [guardianName, setGuardianName] = React.useState('');
  const [relationship, setRelationship] = React.useState('SELF');

  const [preferredLanguage, setPreferredLanguage] = React.useState(defaultLanguage);
  const [facilityId, setFacilityId] = React.useState(defaultFacilityId ?? '');
  const [chiefComplaint, setChiefComplaint] = React.useState('');
  const [narrative, setNarrative] = React.useState('');

  const [consentGiven, setConsentGiven] = React.useState(false);
  const [consentGivenByNameInput, setConsentGivenByNameInput] = React.useState('');
  const [consentTouched, setConsentTouched] = React.useState(false);

  const [attachments, setAttachments] = React.useState<Attachment[]>([]);
  const [fieldErrors, setFieldErrors] = React.useState<Record<string, string[]>>({});
  const [unavailable, setUnavailable] = React.useState<string | null>(null);
  const [submissionStage, setSubmissionStage] = React.useState<string | null>(null);

  // ------------------------------------------------------------- voice -----
  const [recording, setRecording] = React.useState(false);
  const [audio, setAudio] = React.useState<Blob | null>(null);
  const [elapsed, setElapsed] = React.useState(0);
  const recorderRef = React.useRef<MediaRecorder | null>(null);
  const chunksRef = React.useRef<Blob[]>([]);

  React.useEffect(() => {
    if (!recording) return;
    const timer = window.setInterval(() => setElapsed((value) => value + 1), 1000);
    return () => window.clearInterval(timer);
  }, [recording]);

  // Consent is usually given by the patient themselves, so the consent-giver
  // name mirrors the patient name until the reviewer edits that field, after
  // which their own text wins. Derived during render rather than copied into
  // state by an effect.
  const consentGivenByName = consentTouched ? consentGivenByNameInput : fullName.trim();

  const busy =
    isPending('create') || isPending('transcribe') || isPending('process') || isPending('upload');

  async function startRecording() {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream);
      chunksRef.current = [];
      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) chunksRef.current.push(event.data);
      };
      recorder.onstop = () => {
        const blob = new Blob(chunksRef.current, { type: recorder.mimeType || 'audio/webm' });
        setAudio(blob);
        stream.getTracks().forEach((track) => track.stop());
      };
      recorder.start();
      recorderRef.current = recorder;
      setElapsed(0);
      setRecording(true);
      setAudio(null);
    } catch {
      toast({
        title: 'Microphone unavailable',
        description:
          'Allow microphone access in the browser, or record the patient’s words as typed text instead.',
        tone: 'warning',
      });
    }
  }

  function stopRecording() {
    recorderRef.current?.stop();
    recorderRef.current = null;
    setRecording(false);
  }

  function addAttachments(files: FileList | null) {
    if (!files) return;
    const accepted: Attachment[] = [];
    for (const file of Array.from(files)) {
      if (file.size > MAX_UPLOAD_BYTES) {
        toast({
          title: `${file.name} is too large`,
          description: `Keep documents under ${formatBytes(MAX_UPLOAD_BYTES)}.`,
          tone: 'warning',
        });
        continue;
      }
      if (!ALLOWED_UPLOAD_MIME.includes(file.type)) {
        toast({
          title: `${file.name} is not a supported document`,
          description: 'Attach a PDF, JPG, PNG or WebP file.',
          tone: 'warning',
        });
        continue;
      }
      accepted.push({
        id: `${file.name}-${file.size}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        file,
        kind: 'LAB_REPORT',
        label: '',
      });
    }
    if (accepted.length) setAttachments((prev) => [...prev, ...accepted]);
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFieldErrors({});
    setUnavailable(null);

    const local: Record<string, string[]> = {};
    if (fullName.trim().length < 2) local['patient.fullName'] = ['Enter the patient’s name.'];
    if (phone.trim().length < 5) local['patient.phone'] = ['Phone number is required.'];
    if (narrative.trim().length < 5) {
      local['patientNarrative'] = [
        'Record what the patient said about the problem (at least a few words).',
      ];
    }
    if (!consentGiven) {
      local['consent.given'] = ['Consent must be recorded before the case can be submitted.'];
    }
    if (consentGivenByName.trim().length < 2) {
      local['consent.givenByName'] = ['Record who gave consent.'];
    }
    if (!facilityId) {
      local['facilityId'] = ['Select the facility where this case is being created.'];
    }
    if (Object.keys(local).length > 0) {
      setFieldErrors(local);
      toast({ title: 'Please complete the highlighted fields.', tone: 'warning' });
      return;
    }

    // 1. create the case (+ patient + consent) --------------------------------
    setSubmissionStage('1/3 Creating case profile & recording consent...');
    const created = await run<{ case: { id: string; caseCode: string } }>({
      key: 'create',
      url: '/api/cases',
      body: {
        patient: {
          fullName: fullName.trim(),
          age: age.trim() === '' ? null : Number(age),
          ageUnit,
          gender: gender || null,
          phone: phone.trim(),
          guardianName: guardianName.trim() || null,
          relationship: relationship === 'GUARDIAN' ? 'Guardian' : null,
          village: village.trim() || null,
        },
        preferredLanguage,
        chiefComplaint: chiefComplaint.trim() || null,
        patientNarrative: narrative.trim(),
        createdVia: 'HEALTH_WORKER',
        facilityId: facilityId || undefined,
        consent: {
          given: true,
          givenByName: consentGivenByName.trim(),
          relationship,
          language: preferredLanguage,
          consentText: CONSENT_TEXT,
        },
      },
      onError: (error) => {
        setSubmissionStage(null);
        setFieldErrors(error.fieldErrors ?? {});
      },
    });

    if (!created?.case?.id) {
      setSubmissionStage(null);
      return;
    }
    const caseId = created.case.id;

    // 2 + 3. optional voice capture, transcribed against the new case ---------
    if (audio) {
      setSubmissionStage('Transcribing voice recording with Groq Whisper...');
      const form = new FormData();
      form.append(
        'audio',
        new File([audio], `intake-voice-${Date.now()}.webm`, {
          type: audio.type || 'audio/webm',
        }),
      );
      form.append('caseId', caseId);
      form.append('language', preferredLanguage);

      const transcript = await run<{ text: string }>({
        key: 'transcribe',
        url: '/api/ai/transcribe',
        formData: form,
      });

      if (transcript?.text) {
        await run({
          key: 'note',
          url: `/api/cases/${caseId}`,
          method: 'PATCH',
          body: {
            // Appended as attributed, verbatim information. The typed narrative
            // above is not modified by this call.
            structuredNote: `[Voice transcript — recorded on the patient’s behalf by ${staffName} (${ROLE_LABELS[staffRoleKey] ?? staffRoleKey}), ${new Date().toISOString()}]\n${transcript.text}`,
          },
          successMessage: 'Voice transcript attached to the case',
          successDescription:
            'It is stored as a verbatim, attributed record for the reviewer to check.',
        });
      } else {
        setUnavailable(
          'The voice recording could not be transcribed. The case was created with the typed information; the recording was not stored.',
        );
      }
    }

    // 4. attachments in parallel -----------------------------------------------
    if (attachments.length > 0) {
      setSubmissionStage(`2/3 Uploading ${attachments.length} document(s)...`);
      const uploadPromises = attachments.map(async (attachment) => {
        const form = new FormData();
        form.append('file', attachment.file);
        form.append('caseId', caseId);
        form.append('kind', attachment.kind);
        if (attachment.label.trim()) form.append('label', attachment.label.trim());
        return run({
          key: 'upload',
          url: '/api/reports',
          formData: form,
        });
      });
      const uploadResults = await Promise.all(uploadPromises);
      if (uploadResults.some((res) => !res)) {
        setUnavailable(
          'One or more documents could not be uploaded. The case exists — you can attach the document from the case page.',
        );
      }
    }

    // 5. AI-assisted processing (OCR + extraction + rule engine) --------------
    setSubmissionStage('3/3 Instant OCR extraction & clinical triage classification...');
    const processed = await run({
      key: 'process',
      url: `/api/cases/${caseId}/process`,
      successMessage: 'Case created',
      successDescription: 'Processing finished — opening the case workspace.',
    });
    if (!processed) {
      setUnavailable(
        'The case was created and is fully usable for manual review. AI-assisted processing can be run later from the case page.',
      );
    }

    setSubmissionStage('Success! Opening case workspace...');
    router.push(`/cases/${caseId}`);
    router.refresh();
  }

  const errorFor = (key: string) => fieldErrors[key]?.[0];

  return (
    <form onSubmit={handleSubmit} className="space-y-4 relative">
      {submissionStage && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-background/80 backdrop-blur-sm p-4 animate-in fade-in duration-200">
          <div className="w-full max-w-md rounded-2xl border border-primary/20 bg-card p-6 shadow-2xl space-y-4 text-center">
            <div className="mx-auto flex size-14 items-center justify-center rounded-2xl bg-primary/10 text-primary">
              <Loader2 className="size-7 animate-spin" />
            </div>
            <div>
              <h3 className="text-lg font-semibold text-foreground">Submitting Case</h3>
              <p className="mt-1 text-sm font-medium text-primary animate-pulse">{submissionStage}</p>
            </div>
            <p className="text-xs text-muted-foreground">
              Processing clinical documents and assigning triage acuity with AI safety rules.
            </p>
          </div>
        </div>
      )}
      {unavailable ? <AiUnavailableNotice detail={unavailable} /> : null}

      <Alert tone="info" title="This records a case, not a diagnosis">
        Triage categories are workflow priority buckets that route a case to the right reviewer.
        They are not diagnoses, and this prototype never prescribes or recommends treatment.
      </Alert>

      {/* -------------------- VOICE MODE NAVIGATION BAR -------------------- */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 rounded-2xl border border-primary/25 bg-primary/5 p-2 shadow-xs">
        <div className="flex flex-1 items-center gap-1.5 bg-background/85 p-1 rounded-xl border border-border/60">
          <button
            type="button"
            onClick={() => setEntryMode('form')}
            className={cn(
              'flex flex-1 items-center justify-center gap-2 rounded-lg py-2.5 px-3 text-xs sm:text-sm font-semibold transition-all cursor-pointer',
              entryMode === 'form'
                ? 'bg-background text-foreground shadow-xs border border-border/80'
                : 'text-muted-foreground hover:text-foreground hover:bg-muted/40',
            )}
          >
            <FileText className="size-4" />
            <span>📝 Standard Form</span>
          </button>

          <button
            type="button"
            onClick={() => setEntryMode('voice')}
            className={cn(
              'flex flex-1 items-center justify-center gap-2 rounded-lg py-2.5 px-3 text-xs sm:text-sm font-semibold transition-all cursor-pointer',
              entryMode === 'voice'
                ? 'bg-primary text-primary-foreground shadow-xs font-bold'
                : 'text-primary hover:bg-primary/10 font-bold',
            )}
          >
            <Mic className={cn('size-4', entryMode === 'voice' ? 'animate-pulse' : '')} />
            <span>🎙️ AI Voice Intake (Gemini Assistant)</span>
            <span className="rounded-full bg-primary-foreground/20 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider">
              Live
            </span>
          </button>
        </div>
      </div>

      {entryMode === 'voice' ? (
        <div className="space-y-4">
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-base flex items-center justify-between">
                <span>Patient Identification &amp; Language</span>
                <span className="text-xs font-normal text-muted-foreground">Required for case creation</span>
              </CardTitle>
            </CardHeader>
            <CardContent className="grid gap-3 sm:grid-cols-2">
              <Field
                label="Patient name"
                htmlFor="voice-fullName"
                required
                error={errorFor('patient.fullName')}
              >
                <Input
                  id="voice-fullName"
                  value={fullName}
                  onChange={(event) => setFullName(event.target.value)}
                  placeholder="e.g. Ramesh Kumar"
                  autoComplete="off"
                />
              </Field>

              <Field
                label="Phone number"
                htmlFor="voice-phone"
                required
                error={errorFor('patient.phone')}
              >
                <Input
                  id="voice-phone"
                  value={phone}
                  onChange={(event) => setPhone(event.target.value)}
                  inputMode="tel"
                  placeholder="e.g. 9876543210"
                />
              </Field>

              <Field
                label="Preferred language"
                htmlFor="voice-preferredLanguage"
                hint="Language spoken by the patient and AI assistant."
              >
                <Select
                  id="voice-preferredLanguage"
                  value={preferredLanguage}
                  onChange={(event) => setPreferredLanguage(event.target.value)}
                >
                  {LANGUAGE_CODES.map((code) => (
                    <option key={code} value={code}>
                      {languageLabel(code)} — {languageLabel(code, true)}
                    </option>
                  ))}
                </Select>
              </Field>

              {mayChooseFacility ? (
                <Field
                  label="Facility"
                  htmlFor="voice-facilityId"
                  required
                  error={errorFor('facilityId')}
                >
                  <Select
                    id="voice-facilityId"
                    value={facilityId}
                    onChange={(event) => setFacilityId(event.target.value)}
                  >
                    <option value="">Select a facility</option>
                    {facilities.map((facility) => (
                      <option key={facility.id} value={facility.id}>
                        {facility.name}
                      </option>
                    ))}
                  </Select>
                </Field>
              ) : (
                <Field label="Facility">
                  <Input value={defaultFacilityName ?? 'No facility linked'} readOnly />
                </Field>
              )}
            </CardContent>
          </Card>

          <VoiceIntakeAssistant
            language={preferredLanguage}
            patientName={fullName}
            initialNarrative={narrative}
            onSyncData={({ chiefComplaint: chief, narrative: narr }) => {
              if (chief) setChiefComplaint(chief);
              if (narr) setNarrative(narr);
            }}
          />

          <Card className="border-primary/20 bg-primary/[0.03]">
            <CardContent className="space-y-4 pt-4">
              <label className="flex items-start gap-3 cursor-pointer">
                <Checkbox
                  checked={consentGiven}
                  onChange={(e) => setConsentGiven(e.target.checked)}
                  className="mt-0.5"
                />
                <span className="text-xs leading-relaxed text-muted-foreground">
                  <strong className="text-foreground">Patient consent captured:</strong> The patient agreed that the recorded symptoms and AI-assisted summary will be used for triage review by the healthcare team.
                </span>
              </label>

              {errorFor('consent.given') ? (
                <p className="text-xs text-[var(--destructive)]">{errorFor('consent.given')}</p>
              ) : null}

              <div className="flex flex-col sm:flex-row items-center justify-between gap-3 pt-2 border-t border-border/60">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setEntryMode('form')}
                  className="w-full sm:w-auto gap-2"
                >
                  <span>Review full form fields</span>
                  <ArrowRight className="size-4" />
                </Button>

                <Button
                  type="submit"
                  size="lg"
                  loading={busy}
                  className="w-full sm:w-auto gap-2 px-6"
                >
                  <CheckCircle2 className="size-4" />
                  <span>Create case with voice intake</span>
                </Button>
              </div>
            </CardContent>
          </Card>
        </div>
      ) : (
        <>
          <Card>
        <CardHeader>
          <CardTitle>Patient</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-3 sm:grid-cols-2">
          <Field
            label="Patient name"
            htmlFor="fullName"
            required
            error={errorFor('patient.fullName')}
            className="sm:col-span-2"
          >
            <Input
              id="fullName"
              value={fullName}
              onChange={(event) => setFullName(event.target.value)}
              autoComplete="off"
            />
          </Field>

          <Field label="Age" htmlFor="age" error={errorFor('patient.age')}>
            <div className="flex gap-2">
              <Input
                id="age"
                inputMode="numeric"
                value={age}
                onChange={(event) => setAge(event.target.value.replace(/[^0-9]/g, ''))}
                placeholder="e.g. 34"
              />
              <Select
                aria-label="Age unit"
                value={ageUnit}
                onChange={(event) => setAgeUnit(event.target.value)}
                className="w-28"
              >
                {AGE_UNITS.map((unit) => (
                  <option key={unit.value} value={unit.value}>
                    {unit.label}
                  </option>
                ))}
              </Select>
            </div>
          </Field>

          <Field label="Gender" htmlFor="gender">
            <Select
              id="gender"
              value={gender}
              onChange={(event) => setGender(event.target.value)}
            >
              {GENDERS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </Select>
          </Field>

          <Field
            label="Phone number"
            htmlFor="phone"
            required
            error={errorFor('patient.phone')}
          >
            <Input
              id="phone"
              value={phone}
              onChange={(event) => setPhone(event.target.value)}
              inputMode="tel"
              placeholder="e.g. 9876543210"
              required
            />
          </Field>

          <Field label="Village / area (optional)" htmlFor="village">
            <Input
              id="village"
              value={village}
              onChange={(event) => setVillage(event.target.value)}
            />
          </Field>

          <Field label="Guardian name (optional)" htmlFor="guardianName">
            <Input
              id="guardianName"
              value={guardianName}
              onChange={(event) => setGuardianName(event.target.value)}
            />
          </Field>

          <Field
            label="Preferred language"
            htmlFor="preferredLanguage"
            hint="Used for the patient’s own words, voice capture and any translation."
          >
            <Select
              id="preferredLanguage"
              value={preferredLanguage}
              onChange={(event) => setPreferredLanguage(event.target.value)}
            >
              {LANGUAGE_CODES.map((code) => (
                <option key={code} value={code}>
                  {languageLabel(code)} — {languageLabel(code, true)}
                </option>
              ))}
            </Select>
          </Field>

          {mayChooseFacility ? (
            <Field
              label="Facility"
              htmlFor="facilityId"
              required
              error={errorFor('facilityId')}
              hint="You can create cases at any facility."
            >
              <Select
                id="facilityId"
                value={facilityId}
                onChange={(event) => setFacilityId(event.target.value)}
              >
                <option value="">Select a facility</option>
                {facilities.map((facility) => (
                  <option key={facility.id} value={facility.id}>
                    {facility.name}
                  </option>
                ))}
              </Select>
            </Field>
          ) : (
            <Field label="Facility" hint="Cases are created at your own facility.">
              <Input value={defaultFacilityName ?? 'No facility linked to your account'} readOnly />
            </Field>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>What the patient reported</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <Field
            label="Chief complaint (short)"
            htmlFor="chiefComplaint"
            hint="A few words, ideally in the patient’s own phrasing."
          >
            <Input
              id="chiefComplaint"
              value={chiefComplaint}
              onChange={(event) => setChiefComplaint(event.target.value)}
              maxLength={300}
              placeholder="e.g. Fever and cough for three days"
            />
          </Field>

          <Field
            label="Description of the problem (the patient’s own words)"
            htmlFor="narrative"
            required
            error={errorFor('patientNarrative')}
            hint="Recorded verbatim and never rewritten by the system. Corrections are added separately and the original is kept."
          >
            <Textarea
              id="narrative"
              value={narrative}
              onChange={(event) => setNarrative(event.target.value)}
              rows={6}
              maxLength={8000}
            />
          </Field>

          {/* ------------------------------------------------ voice capture -- */}
          <div className="rounded-xl border border-dashed border-border bg-muted/30 p-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="flex items-center gap-1.5 text-sm font-medium">
                  <Mic className="size-4 text-muted-foreground" aria-hidden />
                  Record the patient speaking (optional)
                </p>
                <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
                  The recording is not stored. If transcription is unavailable, only the typed
                  information is kept — nothing is invented.
                </p>
              </div>
              <div className="flex items-center gap-2">
                {recording ? (
                  <>
                    <span className="flex items-center gap-1.5 text-xs font-medium text-[var(--destructive)]">
                      <span
                        className="size-2 animate-pulse rounded-full bg-[var(--destructive)]"
                        aria-hidden
                      />
                      Recording {Math.floor(elapsed / 60)}:
                      {String(elapsed % 60).padStart(2, '0')}
                    </span>
                    <Button type="button" variant="destructive" size="sm" onClick={stopRecording}>
                      <Square aria-hidden />
                      Stop
                    </Button>
                  </>
                ) : (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={startRecording}
                    disabled={busy}
                  >
                    <Mic aria-hidden />
                    {audio ? 'Record again' : 'Record voice'}
                  </Button>
                )}
              </div>
            </div>
            {audio ? (
              <p className="mt-2 text-xs text-muted-foreground">
                Recording ready ({formatBytes(audio.size)}). It will be transcribed and attached as a
                verbatim note after the case is created.
              </p>
            ) : null}
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Documents (optional)</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <label className="flex cursor-pointer items-center gap-2.5 rounded-xl border border-dashed border-border p-3.5 text-sm transition-colors duration-150 hover:bg-muted/40">
            <Paperclip className="size-4 text-muted-foreground" aria-hidden />
            <span>Attach lab reports, prescriptions or photos (PDF, JPG, PNG, WebP)</span>
            <input
              type="file"
              multiple
              className="sr-only"
              accept="application/pdf,image/jpeg,image/png,image/webp"
              onChange={(event) => {
                addAttachments(event.target.files);
                event.target.value = '';
              }}
            />
          </label>

          {attachments.length > 0 ? (
            <ul className="space-y-2">
              {attachments.map((attachment) => (
                <li
                  key={attachment.id}
                  className="flex flex-wrap items-end gap-2 rounded-xl border border-border bg-muted/20 p-2.5"
                >
                  <div className="min-w-40 flex-1">
                    <p className="truncate text-xs font-medium">{attachment.file.name}</p>
                    <p className="text-[11px] text-muted-foreground">
                      {formatBytes(attachment.file.size)}
                    </p>
                  </div>
                  <div className="w-40">
                    <Label className="mb-1 block">Document type</Label>
                    <Select
                      value={attachment.kind}
                      onChange={(event) =>
                        setAttachments((prev) =>
                          prev.map((item) =>
                            item.id === attachment.id ? { ...item, kind: event.target.value } : item,
                          ),
                        )
                      }
                    >
                      {Object.entries(REPORT_KINDS).map(([value, label]) => (
                        <option key={value} value={value}>
                          {label}
                        </option>
                      ))}
                    </Select>
                  </div>
                  <div className="w-48">
                    <Label className="mb-1 block">Label (optional)</Label>
                    <Input
                      value={attachment.label}
                      onChange={(event) =>
                        setAttachments((prev) =>
                          prev.map((item) =>
                            item.id === attachment.id
                              ? { ...item, label: event.target.value }
                              : item,
                          ),
                        )
                      }
                      placeholder="e.g. Blood test, PHC"
                    />
                  </div>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() =>
                      setAttachments((prev) => prev.filter((item) => item.id !== attachment.id))
                    }
                    aria-label={`Remove ${attachment.file.name}`}
                  >
                    <Trash2 aria-hidden />
                  </Button>
                </li>
              ))}
            </ul>
          ) : null}
        </CardContent>
      </Card>

      <Panel tone="default" title="Consent">
        <div className="space-y-3">
          <p className="rounded-xl border border-border bg-muted/40 p-3.5 text-xs leading-relaxed text-muted-foreground">
            {CONSENT_TEXT}
          </p>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field
              label="Consent given by"
              htmlFor="consentGivenByName"
              required
              error={errorFor('consent.givenByName')}
            >
              <Input
                id="consentGivenByName"
                value={consentGivenByName}
                onChange={(event) => {
                  setConsentTouched(true);
                  setConsentGivenByNameInput(event.target.value);
                }}
              />
            </Field>
            <Field label="Relationship to patient" htmlFor="relationship">
              <Select
                id="relationship"
                value={relationship}
                onChange={(event) => setRelationship(event.target.value)}
              >
                {RELATIONSHIPS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
          <label className="flex cursor-pointer items-start gap-2 text-sm">
            <Checkbox
              className="mt-0.5"
              checked={consentGiven}
              onChange={(event) => setConsentGiven(event.target.checked)}
            />
            <span>
              Consent has been recorded for this case, in{' '}
              {languageLabel(preferredLanguage)}. The exact consent text shown above is stored with
              the case.
            </span>
          </label>
          {errorFor('consent.given') ? (
            <p role="alert" className="flex items-center gap-1.5 text-xs font-medium text-destructive">
              <AlertTriangle className="size-3.5" aria-hidden />
              {errorFor('consent.given')}
            </p>
          ) : null}
        </div>
      </Panel>
        </>
      )}

      <div className="no-print glass sticky bottom-0 z-10 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border/80 p-4 shadow-xl backdrop-blur-xl">
        <p className="max-w-xl text-[11px] leading-relaxed text-muted-foreground">
          {TRIAGE_DISCLAIMER}
        </p>
        <div className="flex items-center gap-2">
          <Button type="button" variant="outline" className="rounded-full px-5" onClick={() => router.back()} disabled={busy}>
            Cancel
          </Button>
          <Button type="submit" variant="darkPill" size="pill" loading={busy} disabled={busy}>
            {isPending('create')
              ? 'Creating case…'
              : isPending('transcribe')
                ? 'Transcribing…'
                : isPending('upload')
                  ? 'Attaching documents…'
                  : isPending('process')
                    ? 'Running processing…'
                    : 'Create & Screen Case'}
          </Button>
        </div>
      </div>
    </form>
  );
}
