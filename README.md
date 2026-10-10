# Novum Triage — AI-Assisted Healthcare Triage Platform

A human-in-the-loop triage-**support** prototype for public and workplace health settings:
government hospitals, Primary Health Centres (PHCs), public health camps, company clinics,
industrial-estate health units and campus health centres. Patients describe a problem in their own
language — by typing, by speaking, or by photographing a lab report or prescription. The platform
organises that information, runs a transparent, deterministic rule engine over it to flag configured
warning signs, and routes the case through health worker → nurse → doctor review (with medical
officer oversight), so that a qualified professional decides with a complete picture in front of
them. Every automatic action and every human decision is recorded in an append-only audit log, and
the original patient input is preserved permanently alongside any translation or AI-assisted
summary.

> **Educational prototype for triage-support purposes only. This system does not diagnose, prescribe
> treatment, or replace qualified healthcare professionals.**

**Triage categories are workflow/priority buckets, not diagnoses.** `ROUTINE`, `REVIEW`, `URGENT`
and `REFERRAL` route a case to the right reviewer at the right speed; they say nothing about what is
wrong with a person. The system says *"Urgency signal detected — requires qualified professional
review"*, never "you have &lt;condition&gt;".

**All demo data is synthetic.** Names, patients, facilities, registration numbers, phone numbers,
reports and clinical narratives in the seed are invented for demonstration. No real patient
information is used anywhere in this prototype.

---

## 1. What it does

- **Intake in the patient's language.** A four-step, mobile-first wizard (`/intake`) with voice
  recording, typed text and document upload. Ten languages are declared in
  `src/lib/constants.ts` (English, Hindi, Odia, Bengali, Marathi, Tamil, Telugu, Kannada, Gujarati,
  Punjabi).
- **The original words are never rewritten.** `Case.patientNarrative` is immutable. A translation is
  stored beside it in `translatedText`, never over it.
- **Documents are read, not replaced.** Uploaded reports are stored outside the web root with a
  server-generated UUID filename, OCR'd through Mistral, and structured for a human to verify. The
  raw OCR text lives in `OCRResult.rawText`; the human's verified view lives in a separate column.
- **A deterministic safety layer owns urgency.** `src/lib/triageRules.ts` is plain, synchronous,
  offline code — 16 configurable warning-sign rules with multilingual patterns. It records the exact
  phrase that triggered each match, so a reviewer can see *why* a case was flagged.
- **Everything else the AI does is organisation, not judgement.** Summarising, translating,
  extracting symptoms and a timeline, listing missing information, drafting follow-up questions,
  structuring a report, and drafting a referral for a professional to edit and approve.
- **A real workflow state machine.** 13 states, 21 transitions, capability-gated, with mandatory
  human justification on the consequential ones, and exception paths (request information, escalate,
  send directly to a doctor, reopen).
- **Role-based dashboards.** Health worker, nurse, doctor, medical officer and administrator each get
  their own dashboard, queue and navigation (`src/components/layout/nav-config.ts`).
- **A complete audit trail.** Append-only `AuditLog` rows with previous value → new value, actor,
  timestamp and IP/user-agent where available.

## 2. What it explicitly does NOT do

- It does **not diagnose** disease — no condition is ever named as an explanation for symptoms.
- It does **not prescribe or recommend medicines**, dosages or treatments.
- It does **not recommend treatment, procedures or investigations.**
- It does **not replace** doctors, nurses or medical officers. Every case is reviewed by a human.
- It does **not let the language model decide emergency status.** That decision comes from the
  deterministic rule engine (`src/lib/triageRules.ts`); the LLM can raise a category but never lower
  one the rule engine raised (`mergeCategory`).
- It does **not modify, rewrite or delete** the patient's original input. Corrections create new,
  attributed rows that supersede the old ones.
- It does **not make an autonomous referral decision.** An AI-assisted referral draft must be taken
  over by a professional and approved before it can be sent
  (`POST /api/referrals/[id]/approve` refuses to run without human-authored `finalText`).
- It does **not order tests** or send anything to an external facility, and it has no HL7/FHIR
  interface.

The same prohibitions are enforced in three independent layers — see
[Safety and privacy controls](#11-safety-and-privacy-controls) and
[`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md).

---

## 3. Quick start

**Prerequisites**

- **Node.js 20.9 or newer** (required by Next.js 16.3.5). This project was built and verified on
  **Node 24.18.0** with npm 11.16.0.
- No database server is needed: the default `DATABASE_URL` is a local SQLite file.
- No AI key is needed to run the application (see below).

```bash
# 1. install dependencies
npm install

# 2. create your environment file (Git Bash / macOS / Linux)
cp .env.example .env
#    Windows CMD:      copy .env.example .env
#    Windows PowerShell: Copy-Item .env.example .env

# 3. create the database schema (SQLite file ./prisma/dev.db)
npm run db:push

# 4. load the synthetic demo data (and print a demo password)
npm run db:seed

# 5. start the dev server
npm run dev
```

Open <http://localhost:3000>.

### The app runs fully with an EMPTY `MISTRAL_API_KEY`

Leave `MISTRAL_API_KEY=""` and every screen still works: intake, the triage queue, case workspaces,
symptom and report review, transitions, referrals, follow-ups, dashboards, admin, audit. Only the
AI-assisted features are disabled, and they say so instead of inventing output:

> AI processing is temporarily unavailable. Please continue with manual review.

That message is the exact string in `src/lib/constants.ts` (`AI_UNAVAILABLE_MESSAGE`) and travels
through `MistralUnavailableError.userMessage` (`src/services/mistralService.ts`), so the API returns
`503 AI_UNAVAILABLE` and **writes nothing** — no fabricated summary, no invented extraction.

Two precision notes, so nothing here is overstated:

- **The deterministic rule engine runs whether or not a provider is configured.** It needs no key and
  no network — it is ordinary code — and `POST /api/cases/[id]/process` is ordered so that the
  deterministic stages complete *before* the AI-availability check. When Mistral is unavailable the
  route still runs the rule engine, writes the `UrgencyFlag` and `TriageAssessment` rows, sets the
  case's triage category and priority, and moves the case into the health-worker queue; only then does
  it return the `503` above. The AI-assisted extras (summary, follow-up questions, missing
  information, AI-extracted symptoms and timeline) are simply absent, and any AI rows from an earlier
  successful run are left untouched rather than deleted.

  This ordering is deliberate and safety-critical: the emergency decision must not depend on a
  third-party service being reachable. A case submitted with an empty key is therefore genuinely
  triaged. Verified example — a live submission whose Hindi narrative reported breathlessness, chest
  pain and high fever, processed with `MISTRAL_API_KEY=""`, returned `503` with the exact message and
  still produced `triageCategory: URGENT`, `priority: 1`, status `READY_FOR_REVIEW`, and three
  `RULE_ENGINE` flags quoting the triggering phrases (`सीने में दर्द`, `सांस लेने में`, `तेज़ बुखार`) —
  with zero `AISummary` rows fabricated.
- OCR and speech-to-text are also Mistral endpoints, so they too are unavailable mode without a key.
  Reports remain readable, and the reviewer works from the original document.
- A patient session can submit a case, attach reports, record a voice note, **and run the AI pass on
  their own case** — that is the intake flow: documents and their statement go in, the organised
  information and their follow-up questions come out. Ownership is enforced server-side through the
  case's linked patient record (`ai:process` for a patient is scoped to cases they own), the rule
  engine still owns the urgency decision, and a professional still reviews the case.

---

## 4. Demo mode and the demo walkthrough

Set `DEMO_MODE="true"` in `.env` (the shipped default) to enable **one-click sign-in** on the sign-in
page (`/login`) and the **"Demo: switch role"** menu in the top bar of the application shell, for the
six roles below.

**Self-service accounts:** the sign-in page separates patients from the healthcare team, and
`/signup` (also linked from the landing page as "Create account") lets a patient create an account
and sign in immediately, or a health worker / nurse / doctor request one that stays inactive until
a system administrator approves it. Medical Officer and System Administrator accounts are never
self-created. Every signed-in user has a profile page — `/profile` for staff (sidebar "Account"
section and the top-bar account menu), `/portal/profile` for patients — where they edit their own
details and change their password; every change is audit-logged.

### Demo accounts

Defined in `src/lib/demo.ts` (`DEMO_ACCOUNTS` and `DEMO_PATIENT`) and created by `prisma/seed.ts`:

| Email | Role | Person (synthetic) | Facility |
| --- | --- | --- | --- |
| `patient.demo@demo.triage` | Patient | Sunita Behera | PHC Bhubaneswar |
| `asha.patnaik@demo.triage` | Health Worker | Asha Patnaik | PHC Bhubaneswar |
| `worker.ravi@demo.triage` | Health Worker | Ravi Kumar | Kalinga Industrial Health Unit |
| `nurse.rekha@demo.triage` | Nurse | Rekha Das | PHC Bhubaneswar |
| `dr.menon@demo.triage` | Doctor | Dr. Anjali Menon | PHC Bhubaneswar |
| `mo.sahu@demo.triage` | Medical Officer | Dr. Rakesh Sahu | District Hospital Khordha |
| `admin@demo.triage` | System Administrator | Priya Nair | District Hospital Khordha |

The seed also creates two ordinary (non-demo) staff accounts: `nurse.lata@dh.triage` and
`dr.iqbal@dh.triage` at District Hospital Khordha.

### The password

`prisma/seed.ts` contains **no password literal**. It takes the password from `DEMO_PASSWORD` in the
environment when that is set (and then does not print it). When `DEMO_PASSWORD` is unset it generates
a random one and prints it **once**, at the end of the seed run, under
`PASSWORD (randomly generated for this seeding run)`. To pin a known password for a demo run, set it
in `.env` before seeding:

```bash
DEMO_PASSWORD="choose-a-long-demo-password"
```

then re-run `npm run db:seed` (user accounts are upserted, so the password is re-hashed for the
accounts it knows about).

### End-to-end demo scenario

The click-path below follows one case from a Hindi-speaking patient through to closure and the audit
trail. Every account and facility named exists in the seed. The role switcher in the top bar makes
this a two-minute walk.

1. **Sign in as the patient.** On <http://localhost:3000/login>, choose **Patient** in the **Demo
   login** card (`patient.demo@demo.triage`). You land on `/portal`.
2. **Start the intake wizard.** Choose **Start a new case** (or open `/intake`). The wizard has six
   steps, and documents come before the story:
   *before we start* (language + consent) → *your details* → **documents & reports** → *the problem
   (text or voice)* → **check & questions (the AI pass)** → *done*. Tap **Demo: fill with sample
   data** to load the clearly-labelled synthetic Hindi example:
   *"तीन दिन से तेज़ बुखार है और सांस लेने में तकलीफ हो रही है। ..."*
   — "three days of high fever and difficulty breathing, cough worse at night". That narrative
   matches two configured warning signs: `RULE_BREATHING_DIFFICULTY` (CRITICAL → forces URGENT) and
   `RULE_HIGH_FEVER` (HIGH → forces REVIEW). The more cautious category wins, so this case is
   **URGENT**. The demo fill can also generate a sample lab-report PNG so the OCR path is
   demonstrable without hunting for a file.
3. **Documents first, then the story.** On the documents step you can add one or more reports
   (PDF/JPG/PNG), each with a type and label; the case is created here (`POST /api/cases` — case +
   patient + consent in one transaction, consent text stored with a SHA-256 checksum) and each file
   is uploaded against it. Then describe the problem by typing, by speaking, or both — the mic works
   from the first tap because the case already exists; each transcript is appended and labelled with
   its detected language. Continue completes the patient statement (`PATCH /api/cases/[id]`, accepted
   only before review begins) and runs **the AI pass** (`POST /api/cases/[id]/process`) — the
   patient's own session is allowed to run it on their own case. With a Mistral key configured this
   performs OCR on the uploaded documents, extracts key details, builds the timeline, identifies
   missing information, and generates follow-up questions **in the patient's language**. The
   deterministic rule engine classifies the case in the same pass, so urgency never depends on the
   provider being up; if the provider fails the wizard shows the exact *"AI processing is
   temporarily unavailable..."* message and continues to manual review.
4. **The AI asks its questions — out loud.** The check-and-questions step shows only
   patient-appropriate output: what the AI understood (their own words reorganised), their timeline,
   what would help to know, and the follow-up questions. It never shows a triage category, urgency
   flags or the reviewer summary. With **"Read questions aloud"** on (the default), the assistant
   speaks each question in the language chosen in step 1 — the browser's built-in speech engine, no
   extra API — advancing to the next question as each is answered; every question also has its own
   Listen button. Each question offers a **Type / Speak** choice: speaking records the answer, the
   AI transcribes it in the patient's language, and the editable transcript is saved against the
   case (`PATCH /api/cases/[id]/questions/[questionId]`) — the patient always sees and can correct
   what was heard before saving. If the device has no voice for the language (e.g. Odia is missing
   on many desktops), questions fall back to text with a clear notice, and typing always works. The
   case is already sitting in the health worker's queue — the process pass moved it there.
5. **Health worker screens it.** Use the top-bar **Demo: switch role → Health Worker**
   (`asha.patnaik@demo.triage`, PHC Bhubaneswar). Open **Triage Queue** (`/cases`), open the case:
   the AI-assisted summary, the patient's answers, the OCR text from their documents, and the urgency
   flags are all waiting. Choose **Record initial screening** (record vitals/observations and correct
   anything if needed), then **Submit to nurse**. Acknowledging an urgency flag is a deliberate,
   audited act, separate from the category itself.
6. **Nurse review.** Switch to **Nurse** (`nurse.rekha@demo.triage`). The case appears under
   **Assigned Cases** and **Review Queue**. Record **Record nurse review** with findings, use
   **Request information** if something is missing, then **Forward to doctor**.
7. **Doctor review.** Switch to **Doctor** (`dr.menon@demo.triage`). Read the AI-assisted summary (if
   generated), the symptoms with provenance badges, the timeline, the reports/OCR, and the *"why was
   this flagged"* explanation. Then take a final action: **Prepare referral** (reason required),
   **Create follow-up** (due date and reason required), **Continue at facility**, or **Close case**.
   The exception paths are here too: **Request information** (parks the case and returns it to *you*
   when the information arrives), **Escalate to doctor**, and **Reopen case** later.
8. **Medical officer oversight.** Switch to **Medical Officer** (`mo.sahu@demo.triage`). This role
   holds `case:read:all`, so the PHC Bhubaneswar case is visible alongside District Hospital cases,
   and it is the role that holds `case:oversight` — when a case sits at doctor review, **Send for
   medical officer oversight** is the medical officer's own action that moves it into
   `MEDICAL_OFFICER_OVERSIGHT`. From there: record oversight notes, assign/reassign, escalate, review
   the facility analytics on the dashboard, and read the audit log.
9. **Everything is in the audit log.** Switch to **System Administrator** (`admin@demo.triage`) and
   open **Audit Logs** (`/audit-logs`): every step above appears with actor, action, timestamp and
   previous → new value. Each case also has its own **Audit history** tab inside the case workspace.

**Pre-seeded examples you can open immediately** (all synthetic): `TRI-2026-0006` — a Hindi chest-pain
case at the company clinic, category URGENT, waiting in the health worker queue; `TRI-2026-0004` — a
case parked in `AWAITING_INFORMATION` with `resumeState = HEALTH_WORKER_REVIEW`; `TRI-2026-0013` and
`TRI-2026-0014` — referred; `TRI-2026-0015`, `TRI-2026-0016`, `TRI-2026-0017` and `TRI-2026-0018` —
follow-ups scheduled (0015's is already past its due date, and 0017 also has a completed one);
`TRI-2026-0019` and `TRI-2026-0020` — closed. Case `TRI-2026-0015` belongs to the demo patient, so it
is visible in `/portal` when signed in as Sunita Behera. If you run the click-path above, the case you
submit also appears there, linked to that same patient profile.

---

## 5. Environment variables

Every key below exists in `.env.example`.

| Variable | Purpose |
| --- | --- |
| `DATABASE_URL` | Database connection. Defaults to `file:./dev.db` (SQLite, zero setup). A PostgreSQL URL goes here after switching the Prisma provider. |
| `JWT_SECRET` | Signs the session JWT (HS256). **Must be at least 32 characters** or the app refuses to start (`src/lib/auth.ts`). Generate with the command in `.env.example`. |
| `MISTRAL_API_KEY` | **Server-only.** Read exclusively by `src/services/mistralService.ts`; never sent to the browser and never prefixed `NEXT_PUBLIC_`. Empty string = AI unavailable mode. |
| `MISTRAL_CHAT_MODEL` | Chat model used for summaries, extraction, translation, gaps, questions, report structuring, referral drafts and explanations. Default `mistral-large-latest`. |
| `MISTRAL_SMALL_MODEL` | Smaller model held in config for cheaper calls. Default `mistral-small-latest`. |
| `MISTRAL_OCR_MODEL` | Document-understanding model for report OCR. Default `mistral-ocr-latest`. |
| `MISTRAL_AUDIO_MODEL` | Speech-to-text model for voice intake. Default `voxtral-mini-latest`. |
| `UPLOAD_DIR` | Where uploaded reports are stored, relative to the project root or absolute. Files are written outside `public/` and served only through an authenticated route. Default `./uploads`. |
| `MAX_UPLOAD_MB` | Maximum upload size, clamped to 50 MB in `getMaxUploadBytes()`. Default `15`. |
| `DEMO_MODE` | `"true"` enables one-click demo sign-in. **Must be `"false"` (or absent) in any real deployment** — anything other than the exact string `"true"` fails closed. |
| `DATA_RETENTION_DAYS` | Retention window surfaced in Admin → System Settings. Default `90`. |

`DEMO_PASSWORD` is not in `.env.example`; set it yourself if you want to pin the seeded demo
password instead of letting the seed generate one.

---

## 6. Mistral AI setup

1. Create an account and an API key at <https://console.mistral.ai/>.
2. Put it in `.env`: `MISTRAL_API_KEY="..."`. Restart the dev server.
3. Check `GET /api/ai/status` (or the AI panel inside a case) — it reports whether AI is configured
   and which models are selected, without ever exposing the key.

| Model variable | Default | Powers |
| --- | --- | --- |
| `MISTRAL_CHAT_MODEL` | `mistral-large-latest` | Symptom/timeline/gap extraction, case summary, translation, follow-up questions, report structuring, referral drafts, extraction explanation. |
| `MISTRAL_SMALL_MODEL` | `mistral-small-latest` | Small-model slot in the same service (configurable per deployment). |
| `MISTRAL_OCR_MODEL` | `mistral-ocr-latest` | `POST /v1/ocr` document understanding in `src/services/ocrService.ts`. |
| `MISTRAL_AUDIO_MODEL` | `voxtral-mini-latest` | `POST /v1/audio/transcriptions` in `src/services/speechService.ts`. |

**OCR and speech-to-text are Mistral endpoints, not local binaries.** There is no Tesseract, no
Whisper, no Poppler and no system dependency to install: an uploaded PDF/JPEG/PNG/WebP is sent to
Mistral's OCR endpoint as a base64 data URI, and a recording is sent to the transcription endpoint as
multipart form data.

Transport policy (in `src/services/mistralService.ts`): 60-second timeout per request, up to 2
retries with exponential backoff on `429`/`5xx`, JSON response mode requested from the chat endpoint,
one schema-repair round trip if the model's JSON does not match the expected shape, and typed
`MistralUnavailableError` codes (`NOT_CONFIGURED`, `AUTH_FAILED`, `RATE_LIMITED`, `TIMEOUT`,
`NETWORK`, `UPSTREAM_ERROR`, `INVALID_RESPONSE`, `SAFETY_BLOCKED`).

---

## 7. Role capabilities

Capabilities are declared once in `src/lib/permissions.ts` (`CAPABILITIES`,
`DEFAULT_ROLE_CAPABILITIES`) and seeded into the `Role` table. Routes never branch on a role name:
they ask `can(capabilities, 'case:refer')`.

| Capability (`DEFAULT_ROLE_CAPABILITIES`) | Patient | Health Worker | Nurse | Doctor | Medical Officer | System Admin |
| --- | :-: | :-: | :-: | :-: | :-: | :-: |
| `case:create` | ✓ | ✓ | | | | |
| `case:read:facility` | | ✓ | ✓ | ✓ | | |
| `case:read:all` (cross-facility) | | | | | ✓ | ✓ |
| `case:screening` | | ✓ | | | | |
| `case:submit-to-nurse` | | ✓ | | | | |
| `case:submit-to-doctor` | | ✓ | ✓ | | | |
| `case:nurse-review` | | | ✓ | | | |
| `case:doctor-review` | | | | ✓ | | |
| `case:change-triage` | | ✓ | ✓ | ✓ | ✓ | |
| `case:request-info` | ✓ | ✓ | ✓ | ✓ | | |
| `case:escalate` | | ✓ | ✓ | ✓ | ✓ | |
| `case:refer` | | | | ✓ | ✓ | |
| `case:approve-referral` | | | | ✓ | ✓ | |
| `case:follow-up` | | | ✓ | ✓ | ✓ | |
| `case:close` | | | | ✓ | ✓ | |
| `case:reopen` | | | | ✓ | | |
| `case:oversight` | | | | | ✓ | |
| `case:assign` | | | | | ✓ | |
| `case:acknowledge-flag` | | ✓ | ✓ | ✓ | ✓ | |
| `ai:process` / `ai:accept` | ✓ / | ✓ / ✓ | ✓ / ✓ | ✓ / ✓ | | |
| `ocr:run` | ✓ | ✓ | ✓ | ✓ | | |
| `voice:transcribe` | ✓ | ✓ | | | | |
| `case:add-information` | ✓ | ✓ | ✓ | ✓ | ✓ | |
| `analytics:read` | | | | | ✓ | ✓ |
| `audit:read` | | | | | ✓ | ✓ |
| `user:manage` / `facility:manage` / `role:manage` / `settings:manage` | | | | | | ✓ |
| `notification:read` | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |

Notable absences are deliberate. A patient can never change a triage category, record a review,
refer, close a case or accept AI output. A nurse cannot create a case. Only medical officers and
administrators hold `audit:read`.

**Permissions are editable at runtime.** System Administrator → **Permissions** (`/permissions`)
writes the capability set back to `Role.permissionsJson` via `PATCH /api/roles`, and
`getCurrentUser()` re-reads those permissions from the database on every request — so a revoked
capability takes effect immediately, not when the session expires. Hiding a menu item is
*presentation*; the API enforces the same capability independently, and a blocked attempt is written
to the audit log as `UNAUTHORIZED_ACCESS_ATTEMPT`.

---

## 8. The case state machine

**States** — `WORKFLOW_STATE_LABELS` in `src/lib/constants.ts`:

| State | Label | Meaning |
| --- | --- | --- |
| `START` | Start | Declared for completeness; cases are created directly at `PATIENT_INPUT`. |
| `PATIENT_INPUT` | Patient Input | The record exists; nothing submitted yet. |
| `CONSENT` | Consent | Submitted; the consent record is captured here before processing starts. |
| `PROCESSING` | Processing | Consent recorded; processing may begin. |
| `AI_EXTRACTION` | AI Extraction | OCR + structured extraction running. |
| `TRIAGE_CLASSIFICATION` | Triage Classification | Structured information ready; the rule engine assigns the category. |
| `HEALTH_WORKER_REVIEW` | Health Worker Review | In the health worker triage queue. |
| `NURSE_REVIEW` | Nurse Review | With a nurse. |
| `DOCTOR_REVIEW` | Doctor Review | With a doctor. |
| `MEDICAL_OFFICER_OVERSIGHT` | Medical Officer Oversight | Facility-level oversight and monitoring. |
| `AWAITING_INFORMATION` | Awaiting Information | Parked; waiting for the patient or health worker. |
| `FINAL_ACTION` | Final Action | A final action was taken (referral, follow-up, continue, close). |
| `CLOSED` | Closed | Terminal; history stays fully readable. |

**Transitions** — 21 definitions in `TRANSITIONS` in `src/lib/workflow.ts`. Each declares the states
it may fire from, the state it moves to, the operational status it produces, the capability it
requires, whether a written justification is mandatory, and the audit action it records.

| Transition id | From → To | Capability | Reason required |
| --- | --- | --- | --- |
| `SUBMIT_CASE` | `PATIENT_INPUT` → `CONSENT` | `case:create` | |
| `RECORD_CONSENT` | `CONSENT` → `PROCESSING` | `case:create` | |
| `START_AI_EXTRACTION` | `PROCESSING` → `AI_EXTRACTION` | `ai:process` | |
| `COMPLETE_AI_EXTRACTION` | `PROCESSING`/`AI_EXTRACTION` → `TRIAGE_CLASSIFICATION` | `ai:process` | |
| `COMPLETE_CLASSIFICATION` | `TRIAGE_CLASSIFICATION` → `HEALTH_WORKER_REVIEW` | `ai:process` | |
| `HW_RECORD_SCREENING` | `HEALTH_WORKER_REVIEW` → itself | `case:screening` | |
| `HW_FORWARD_TO_NURSE` | `HEALTH_WORKER_REVIEW` → `NURSE_REVIEW` | `case:submit-to-nurse` | |
| `HW_FORWARD_TO_DOCTOR` | `HEALTH_WORKER_REVIEW` → `DOCTOR_REVIEW` | `case:submit-to-doctor` | ✓ |
| `NURSE_RECORD_REVIEW` | `NURSE_REVIEW` → itself | `case:nurse-review` | |
| `NURSE_FORWARD_TO_DOCTOR` | `NURSE_REVIEW` → `DOCTOR_REVIEW` | `case:submit-to-doctor` | |
| `DOCTOR_RECORD_REVIEW` | `DOCTOR_REVIEW` → itself | `case:doctor-review` | |
| `SEND_TO_OVERSIGHT` | `DOCTOR_REVIEW` → `MEDICAL_OFFICER_OVERSIGHT` | `case:oversight` | |
| `OVERSIGHT_RECORD` | `MEDICAL_OFFICER_OVERSIGHT` → itself | `case:oversight` | |
| `PREPARE_REFERRAL` | `DOCTOR_REVIEW`/`MEDICAL_OFFICER_OVERSIGHT`/`NURSE_REVIEW` → `FINAL_ACTION` | `case:refer` | ✓ |
| `CREATE_FOLLOW_UP` | review states → `FINAL_ACTION` | `case:follow-up` | ✓ |
| `CONTINUE_AT_FACILITY` | `DOCTOR_REVIEW`/`MEDICAL_OFFICER_OVERSIGHT` → `FINAL_ACTION` | `case:doctor-review` | ✓ |
| `CLOSE_CASE` | review states + `FINAL_ACTION` → `CLOSED` | `case:close` | ✓ |
| `REQUEST_INFORMATION` | any review state → `AWAITING_INFORMATION` | `case:request-info` | ✓ |
| `RESUME_AFTER_INFORMATION` | `AWAITING_INFORMATION` → `resumeState` | `case:add-information` | |
| `ESCALATE` | review states + `AWAITING_INFORMATION` → `DOCTOR_REVIEW` | `case:escalate` | ✓ |
| `REOPEN_CASE` | `CLOSED`/`FINAL_ACTION` → `DOCTOR_REVIEW` | `case:reopen` | ✓ |

**Exception paths in detail**

- **Request information** (`REQUEST_INFORMATION`) parks the case in `AWAITING_INFORMATION` and stores
  the reviewer's current state in `Case.resumeState`. When the information is provided,
  `RESUME_AFTER_INFORMATION` (which sets `resumeParked: true`) sends the case back to that exact
  state — a request from the doctor returns the case to the doctor, not to triage. The resolver
  falls back to `HEALTH_WORKER_REVIEW` if `resumeState` is missing or itself `AWAITING_INFORMATION`
  (`resolveTargetState()`).
- **Send directly to doctor** (`HW_FORWARD_TO_DOCTOR`) skips the nurse step and requires a written
  reason.
- **Escalate** (`ESCALATE`) jumps straight to `DOCTOR_REVIEW`, requires a reason, and notifies the
  facility's doctor **and** medical officer roles with a `CRITICAL`/`URGENT` notification.
- **Reopen** (`REOPEN_CASE`) moves a closed case back to `DOCTOR_REVIEW`, increments
  `Case.reopenedCount` and requires a reason. The original closure stays in the history untouched.

**One executor.** `applyTransition()` in `src/lib/caseFlow.ts` is the **only** code path permitted to
change `Case.workflowState` or `Case.status` after creation. It validates the transition exists, is
legal from the current state, that the actor holds the declared capability, that the case is within
the actor's facility scope, and that a justification is present where the transition demands one — and
then, in a single transaction, appends the `Review` row, moves the case, creates any follow-up task,
re-assigns the next owner, sends the notification, and updates the parked-state pointer, followed by
an audit entry outside the transaction (so a logging failure can never roll back a clinician's
action).

---

## 9. Database

The default datasource is **SQLite** (`prisma/dev.db`) so the demo runs with zero setup. The schema
in `prisma/schema.prisma` defines **21 models**:

| Area | Models |
| --- | --- |
| Identity | `Role`, `User` |
| Facilities | `Facility` |
| Patients | `Patient`, `Consent` |
| Case core | `Case` |
| Clinical / derived | `Symptom`, `TimelineEvent`, `UploadedReport`, `OCRResult`, `AISummary`, `TriageAssessment`, `UrgencyFlag`, `FollowUpQuestion`, `MissingInfoItem` |
| Human review layer | `Review`, `Referral`, `FollowUp` |
| Governance | `AuditLog`, `Notification`, `Setting` |

**History is append-only.** `Symptom`, `Review`, `TriageAssessment`, `UrgencyFlag`, `AuditLog` and
the referral draft column are never overwritten in place: a correction creates a new row that
supersedes the old one (`supersedesId`, `isAddendum`, `isActive: false`), so a case keeps its full
history.

**Portability.** Enum-like columns are `String` (SQLite has no native enums) and validated by Zod on
every write path (`src/lib/validation.ts`), with the allowed values declared once in
`src/lib/constants.ts`. Structured payloads are `String` columns holding JSON, read through the
defensive helpers in `src/lib/json.ts`.

### Switching to PostgreSQL

No model changes are required.

```bash
# 1. in prisma/schema.prisma change:
#      datasource db { provider = "sqlite" }
#    to:
#      datasource db { provider = "postgresql" }

# 2. point DATABASE_URL at your server
#    DATABASE_URL="postgresql://user:password@localhost:5432/triage?schema=public"

# 3. create the schema (and optionally track migrations)
npx prisma db push
#    or, for a migration history:
npx prisma migrate dev --name init

# 4. reseed the demo data
npm run db:seed
```

`src/lib/prisma.ts` needs no change: it reads `DATABASE_URL` through Prisma's own environment
handling.

---

## 10. Project structure

```
src/
├── app/
│   ├── page.tsx                 Public landing page (purpose, audiences, what it does NOT do)
│   ├── login/page.tsx           Sign-in + demo role buttons (demo mode only)
│   ├── intake/page.tsx          Public four-step patient intake wizard
│   ├── portal/                  Patient status portal (own cases only, no clinical detail)
│   ├── (app)/                   Authenticated clinical shell: dashboard, cases, patients,
│   │                            reports, follow-ups, referrals, notifications, analytics,
│   │                            facility, facilities, users, permissions, settings, audit-logs
│   └── api/                     46 REST route handlers (see the API reference below)
├── components/
│   ├── layout/                  App shell, sidebar, topbar, per-role navigation config
│   ├── ui/                      Design system: button, input, card, badge, dialog, table, tabs,
│   │                            toast, feedback, charts, stat-card, domain badges
│   ├── case/                    Case workspace panels (actions, symptoms, timeline, urgency,
│   │                            reports, AI summary, missing info, questions, referrals,
│   │                            follow-ups, audit, review notes)
│   ├── dashboard/               Per-role dashboards, worklist controls, analytics charts
│   ├── admin/                   User, facility, permission and settings editors
│   ├── intake/                  Intake wizard and new-case form
│   ├── auth/                    Login form
│   └── portal/                  Patient portal client components
├── lib/
│   ├── constants.ts             Single source of truth for every enum-like value and label
│   ├── permissions.ts           Capability catalogue + DEFAULT_ROLE_CAPABILITIES
│   ├── workflow.ts              Transition table + state-machine helpers
│   ├── caseFlow.ts              applyTransition() — the only state-changing executor
│   ├── triageRules.ts           Deterministic, offline warning-sign rule engine
│   ├── auth.ts                  bcrypt hashing, JWT session cookie, requireCapability
│   ├── audit.ts                 Append-only audit logging with secret redaction
│   ├── uploads.ts               Upload validation, magic-byte sniffing, path containment
│   ├── api.ts                   Response envelope, error mapping, withApi() wrapper
│   ├── validation.ts            Zod schemas for every write path
│   ├── demo.ts                  Demo accounts, demo-mode gate, demo patient
│   ├── json.ts / prisma.ts / utils.ts
├── server/
│   └── queries.ts               Shared read layer used by both pages and REST endpoints
└── services/
    ├── mistralService.ts        The only module that calls an LLM (10 capabilities)
    ├── ocrService.ts            Mistral OCR pipeline stage
    └── speechService.ts         Mistral speech-to-text pipeline stage
```

---

## 11. Safety and privacy controls

**Three independent layers keep the LLM non-diagnostic**

1. **System prompt prohibition.** Every call is prefixed with `SAFETY_PREAMBLE` in
   `src/services/mistralService.ts`: do not diagnose, do not prescribe or recommend medicines,
   dosages, treatments or investigations, do not make clinical decisions, do not invent facts, state
   uncertainty plainly.
2. **Output scanning.** `assertNonDiagnostic()` scans every free-text response for diagnostic or
   prescriptive patterns (including Spanish/French variants, because models occasionally answer in
   another language). Offending *sentences* are replaced with a neutral marker — not silently
   dropped — and the violation is returned in the call metadata and recorded in the audit log, so a
   reviewer can see that the model produced something that had to be neutralised. Extracted
   observations, missing-information items, follow-up questions and urgency signals that fail the
   check (or that contain a drug-dose pattern) are filtered out entirely.
3. **The rule engine owns urgency.** `runTriageRules()` is pure, synchronous, offline code. The LLM's
   own `suggestedCategory` is advisory: `mergeCategory()` returns the more cautious of the two, so
   the model can raise a category but never lower one the safety layer raised, and the
   `TriageAssessment` row records `method: 'RULE_ENGINE'`.

**Access control and session handling**

- Capability-based RBAC (`can` / `canAll` / `canAny`); no route branches on a role name.
- Every case route is **facility-scoped**: `canAccessCase()` and the equivalent check inside
  `applyTransition()` compare the case's facility with the actor's, unless the actor holds
  `case:read:all`. A patient only ever reaches their own case (`patient.userId === user.id`).
- Passwords are hashed with **bcrypt, cost 12**; plaintext is never stored, returned or audited.
- Sessions are stateless **HS256 JWTs in an httpOnly, SameSite=Lax cookie** (8-hour TTL, `secure` in
  production). The token carries identity only — permissions are re-read from the database on every
  request.
- Sign-in does not leak account existence: an unknown email, a wrong password and a disabled account
  all return the same 401, and a bcrypt comparison runs even for unknown emails.

**Uploads and documents**

- Validation happens in four independent steps before anything is written: size limit, MIME
  allow-list (PDF/JPEG/PNG/WebP), magic-byte sniffing that must agree with the declared type, and a
  server-generated UUID filename.
- `safeStoredPath()` is the single gateway to the filesystem: it allow-lists the name against a
  strict UUID+extension pattern, reduces it to a basename and verifies the resolved path sits
  directly inside the upload root.
- Files are stored outside `public/` and served **only** through the authenticated
  `GET /api/reports/[id]/file`, which resolves access through the parent case and returns
  `private, no-store`.
- OCR fills a report's `rawText`; the human's verified structured view is a separate column
  (`verifiedSummaryJson`), and the original file is never modified.

**Other controls**

- **Reports and analytics are served only through authenticated routes**; the analytics query selects
  no patient identifiers at all.
- **Append-only audit logging** for logins (including failures), case creation, consent, AI calls,
  OCR, every workflow transition, category and priority changes, assignment, corrections, referrals,
  follow-ups, user/facility/permission/settings changes and blocked access attempts — with previous
  and new value, actor, role, IP and user-agent, and redaction of anything resembling a credential
  (`/password|secret|token|apikey|api_key|authorization/i`).
- **Consent capture** before a case is submitted: the exact consent text, version, checksum, the name
  and relationship of the person giving it, plus IP and user-agent.
- **Synthetic data only**: every seeded patient carries `isSynthetic: true`, and the demo users are
  flagged `isDemoUser`.

---

## 12. API reference

All responses use one envelope:

```jsonc
// success
{ "ok": true, "data": { /* ... */ } }

// failure
{ "ok": false, "error": { "code": "VALIDATION_FAILED", "message": "…", "fieldErrors": { "reason": ["…"] } } }
```

`withApi()` maps thrown errors to status codes: `ZodError` → 422, `AuthenticationError` → 401,
`AuthorizationError` → 403, `ApiError` → its own status, `MistralUnavailableError` → 503
`AI_UNAVAILABLE` with the required user message, anything else → 500 without leaking a stack trace.

| Area | Method & path | Purpose |
| --- | --- | --- |
| Auth | `POST /api/auth/login` | Email + password sign-in; identical 401 for unknown/wrong/disabled. |
| | `POST /api/auth/signup` | Public self-registration: patients are signed in at once; professionals wait inactive for administrator approval; admin-level roles refused. |
| | `POST /api/auth/demo-login` | One-click sign-in for a demo role; requires `DEMO_MODE="true"`, refuses real accounts. |
| | `POST /api/auth/logout` | Clears the session cookie; best-effort. |
| | `GET /api/auth/me` | Signed-in user + freshly loaded capabilities (+ the linked patient record for patients). |
| | `PATCH /api/auth/me` | Edit your own profile; each role may only touch its own fields, email and role never change here. |
| | `POST /api/auth/me/password` | Change your own password (requires the current one; audited, never echoed). |
| | `POST /api/auth/register` | Create a staff account (`user:manage`). |
| Public | `GET /api/public/facilities` | Minimal active-facility list (id/name/type) for the signup form; no auth, nothing operational. |
| Cases | `GET /api/cases` | Triage queue; scope derived from the caller's capabilities. |
| | `POST /api/cases` | Intake: patient + case + consent in one transaction, then `SUBMIT_CASE`/`RECORD_CONSENT`. |
| | `GET /api/cases/[id]` | Full case workspace; facility/ownership scoped. |
| | `PATCH /api/cases/[id]` | Edit case fields; a triage/priority change is an audited human override needing a reason. |
| | `POST /api/cases/[id]/transition` | The single workflow entry point (`applyTransition`). |
| | `POST /api/cases/[id]/process` | The AI-assisted processing pipeline (OCR → extraction → rule engine → queue). |
| | `POST /api/cases/[id]/summary` | Generate/regenerate the AI-assisted summary; previous row is superseded, never deleted. |
| | `PATCH /api/cases/[id]/summary` | Accept or edit the current summary (original model text preserved). |
| | `POST /api/cases/[id]/translate` | Translate the patient's words; both versions kept. |
| | `POST /api/cases/[id]/symptoms` | Add a symptom, or correct one via a superseding row. |
| | `POST /api/cases/[id]/request-info` | Record requested items and park the case via `REQUEST_INFORMATION`. |
| | `POST /api/cases/[id]/missing-info` | Record that requested information was provided (appends, never overwrites). |
| | `POST /api/cases/[id]/follow-up-questions` | Regenerate AI-assisted follow-up questions; answered/dismissed ones are never removed. |
| | `PATCH /api/cases/[id]/questions/[questionId]` | Record the answer to a follow-up question. |
| Reports | `GET /api/reports` | Reports visible to the caller, newest first. |
| | `POST /api/reports` | Upload a report against a case (multipart); validated and stored as `<uuid>.<ext>`. |
| | `POST /api/reports/[id]/ocr` | Run OCR (and optional AI structuring) over a stored report. |
| | `POST /api/reports/[id]/verify` | Human verification of the structured view (raw OCR text stays read-only). |
| | `GET /api/reports/[id]/file` | Authenticated download of the stored document (access via the case). |
| Reviews | `GET /api/reviews` | Review history for a case, oldest first. |
| | `POST /api/reviews` | Append a review or note; the required capability depends on the stage. |
| | `PATCH /api/reviews/[id]` | Add an addendum that supersedes a review; the original row is never edited. |
| Referrals | `GET /api/referrals` | Referrals visible to the caller. |
| | `POST /api/referrals` | Create a referral, optionally with an AI-assisted draft. |
| | `GET /api/referrals/[id]` | One referral with its case and facilities. |
| | `PATCH /api/referrals/[id]` | Edit the human-approved text (`finalText`); the AI draft is untouched. |
| | `POST /api/referrals/[id]/approve` | Professional approval; refused (422) without human-authored text. |
| | `POST /api/referrals/[id]/send` | Send an approved referral; the case moves to the REFERRED final state. |
| | `POST /api/referrals/[id]/acknowledge` | Receiving clinician confirms receipt; the referrer is notified. |
| Follow-ups | `GET /api/followups` | Upcoming follow-ups in the caller's scope. |
| | `POST /api/followups` | Schedule a follow-up (creates the task and moves the case). |
| | `PATCH /api/followups/[id]` | Complete, miss or cancel a follow-up; closing the case is offered, not forced. |
| Notifications | `GET /api/notifications` | Notifications addressed to the user or their role. |
| | `POST /api/notifications` | Mark all directly-addressed notifications as read. |
| | `PATCH /api/notifications/[id]` | Set read state; only the addressee (or the broadcast role) may. |
| Dashboards | `GET /api/dashboard/health-worker` | Intake desk: incoming, awaiting screening, urgent. |
| | `GET /api/dashboard/nurse` | Nurse worklist: assigned, under review, urgent. |
| | `GET /api/dashboard/doctor` | Doctor queue, facility referrals, follow-ups due. |
| | `GET /api/dashboard/medical-officer` | Facility oversight analytics (`?days=`, clamped 7–180, no patient identifiers). |
| | `GET /api/dashboard/admin` | System overview (`analytics:read` or `user:manage`). |
| People & config | `GET /api/patients` | Patient list for staff pickers (facility scoped). |
| | `GET /api/facilities` | Facility list (any authenticated user — forms need it). |
| | `POST /api/facilities` | Create a facility (`facility:manage`). |
| | `PATCH /api/facilities/[id]` | Partial facility update. |
| | `GET /api/users` | Account register (`user:manage`; never selects `passwordHash`). |
| | `POST /api/users` | Create an account. |
| | `PATCH /api/users/[id]` | Edit an account; refuses changes that would leave zero active administrators. |
| | `GET /api/roles` | Roles with capabilities + the full capability catalogue. |
| | `PATCH /api/roles` | Replace a role's capability set (unknown keys rejected; `role:manage` cannot be stripped from SYSTEM_ADMIN). |
| | `GET /api/settings` | All settings merged over the shipped defaults. |
| | `PATCH /api/settings` | Upsert settings. |
| Audit | `GET /api/audit-logs` | Governance view, filtered by case, actor or action (`audit:read`). |
| AI | `GET /api/ai/status` | Whether AI is configured and which models are selected (no key exposure). |
| | `POST /api/ai/transcribe` | Speech-to-text for a recording; returns a verbatim transcript or 503. |

---

## 13. Troubleshooting

**"AI processing is temporarily unavailable. Please continue with manual review."**
This is intended behaviour, not a bug. It means `MISTRAL_API_KEY` is unset/empty, or Mistral was
unreachable (timeout, rate limit, bad key). Nothing is written and no output is invented. Add a key
to `.env` and restart to enable the AI-assisted features; everything else keeps working without one.

**A seeded report opens a 404.**
By design. The seed stores realistic OCR text and verified structured summaries, but it deliberately
writes **no files** to disk — only `UploadedReport` rows whose `fileName` follows the
`<uuid>.<ext>` shape that `safeStoredPath()` allow-lists. The download route therefore 404s for them,
while the review screens show the OCR text, which is what a reviewer reads anyway. Upload a new
report to exercise the full file path.

**The app refuses to start with "JWT_SECRET is missing or shorter than 32 characters".**
Set a strong value in `.env`. Generate one with:

```bash
node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"
```

**Demo accounts are missing / demo sign-in returns "That demo account has not been created yet".**
Run `npm run db:seed`. Demo sign-in also requires `DEMO_MODE="true"`; when the variable is absent the
endpoint fails closed with 403 by design.

**I lost the generated demo password.**
Either set `DEMO_PASSWORD` in `.env` and re-run `npm run db:seed`, or re-run the seed without it and
read the newly printed password (a new random password is generated on each un-pinned seed run and
applied to the demo accounts).

**Reset to clean demo data.**

```bash
npm run db:reset      # prisma db push --force-reset, then re-seed
```

This drops and recreates the schema, so it wipes **everything** — including any accounts created
through the app — and then reseeds the roles, facilities, the nine seeded accounts, settings and the
20 synthetic cases. If `DEMO_PASSWORD` is unset, a fresh random password is generated and printed
again.

A plain `npm run db:seed` is gentler: it upserts roles, facilities, users and settings, and replaces
only the synthetic case data (`TRI-2026-*` cases, `PT-2026-*` patients, `REF-2026-*` referrals). It
re-hashes and updates the password for the seeded accounts on each run.

**The AI panel offers no actions.** Your role lacks `ai:process` / `ai:accept` — check
`GET /api/auth/me` or Admin → Permissions.

**A dashboard is empty.** Queues are facility-scoped. Sign in as an account at the facility where the
cases live, or use a role with `case:read:all` (medical officer, administrator).

---

## 14. Limitations and production hardening

This is an educational prototype. Before it could be used with real patients, at minimum:

- **SQLite is the default.** It is fine for a single-instance demo, but use PostgreSQL for any
  concurrent or multi-user deployment (see [Database](#9-database)).
- **Demo mode and the demo accounts must be removed.** Set `DEMO_MODE="false"` and delete every user
  with `isDemoUser = true`.
- **No e-signature or legal-grade consent capture.** The consent row records the exact text, version,
  checksum, name and relationship, but there is no signature image, no witnessed attestation and no
  formal legal review of the wording.
- **No facility integration and no interoperability.** Nothing is transmitted to another system:
  there is no HL7 v2 or FHIR interface, no hospital information system integration, no laboratory
  interface and no national/regional health exchange.
- **No formal clinical validation or regulatory clearance.** The warning-sign rules are illustrative
  examples, not a validated triage protocol. They have not been reviewed by a clinical safety board,
  and the thresholds would need local clinical governance before any real use.
- **OCR is only as good as the source image.** A poor photo, an unusual layout or a decorative font
  will produce imperfect text. The pipeline is built to make that visible (uncertain-field lists,
  verbatim raw text, human verification) but it cannot make a bad scan good.
- **No scheduled or background job runner.** Follow-up reminders and retention are *stored*
  (settings, due dates, statuses) but nothing dispatches them on a schedule — there is no cron,
  queue or worker in this codebase.
- **The audit log is append-only at the application layer only.** No endpoint updates or deletes an
  `AuditLog` row, and nothing in the app does either, but the database itself does not enforce it. A
  DB-level guarantee (trigger-based, revoked UPDATE/DELETE grants, or a write-once store) would need
  additional work before the log could be treated as tamper-evident.
- **Rate limiting, production logging, backups and disaster recovery are out of scope.** There is no
  brute-force protection beyond the audit log, and no key rotation story for `JWT_SECRET` or the
  Mistral key.

---

## Further reading

- [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) — request lifecycle, the shared read layer, the AI
  pipeline stage by stage, the provenance model, the transition executor's guarantees, ASCII
  data-flow diagrams and extension points.
- `prisma/schema.prisma` — the data model, with the portability and append-only history notes.
- `src/lib/triageRules.ts` — every warning-sign rule, its patterns and its rationale.
- `src/lib/workflow.ts` — the complete transition table.
