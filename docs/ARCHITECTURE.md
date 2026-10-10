# Architecture — AI-Assisted Healthcare Triage Support Platform

This document is the technical companion to [`../README.md`](../README.md). It describes how a
request travels through the system, why the read layer is centralised, what the AI pipeline does stage
by stage, how provenance is preserved, what the transition executor guarantees, and where the
extension points are.

Everything below describes code that exists in this repository. Where the current implementation
gates a design intent, that is stated explicitly rather than glossed over.

---

## 1. Stack and layering

| Layer | Location | Responsibility |
| --- | --- | --- |
| Routes / pages | `src/app/**` | Server Components for pages, Route Handlers for the REST API. |
| Shared read layer | `src/server/queries.ts` | One implementation of every read, used by both pages and API routes. |
| Domain rules | `src/lib/*` | Constants, permissions, workflow table, rule engine, transition executor, auth, audit, uploads, validation. |
| AI services | `src/services/*` | The only modules that talk to Mistral (chat, OCR, speech). |
| Persistence | `prisma/schema.prisma` + `src/lib/prisma.ts` | 21 models, SQLite by default, PostgreSQL by config. |

Next.js 16.3.5 (App Router) and React 19. There is **no `middleware.ts`** in this project: nothing is
protected implicitly. Authorisation is always an explicit call inside the layout, page or route
handler that needs it, which is easy to audit (`grep -rn "requireCapability" src/app`).

---

## 2. Request lifecycle

### 2.1 Page request (Server Component)

```
Browser
  │  GET /cases/<id>
  ▼
app/(app)/layout.tsx
  │  getCurrentUser()            → reads the httpOnly JWT cookie, loads the user
  │                                and the role's capabilities FRESH from the database
  │  no user   → redirect('/login')
  │  PATIENT   → redirect('/portal')
  │  navForRole(role, capabilities) → sidebar shows only what the role can use
  ▼
app/(app)/cases/[id]/page.tsx
  │  getCaseDetail(caseId)        → src/server/queries.ts
  │  canAccessCase(user, case)    → facility scope, or patient ownership
  │  not allowed → 403 panel (the reviewer is told why, not silently redirected)
  ▼
Client Components (panels, dialogs) render; every mutation is an explicit API call
```

The layout decides what is *visible*. It never decides what is *allowed* — a page component that
somehow rendered still cannot change data, because every mutation goes through an API route that
re-checks the capability server-side.

### 2.2 API request (Route Handler)

```
Browser / fetch
  │  POST /api/cases/<id>/transition   { transitionId, reason, … }
  ▼
withApi(handler)                    src/lib/api.ts
  │  wraps the handler so every response is {ok:true,data} or {ok:false,error}
  │  converts thrown errors → 401/403/404/409/413/415/422/503/500
  ▼
requireCapability('…')              src/lib/auth.ts  (or requireUser() for reads)
  │  AuthenticationError / AuthorizationError → 401 / 403 by withApi
  ▼
parseBody(request, zodSchema)       src/lib/validation.ts
  │  ZodError with field-level messages → 422 VALIDATION_FAILED
  ▼
  ├── READ      → src/server/queries.ts        (scope decided from the caller's capabilities)
  └── WRITE     → applyTransition()            src/lib/caseFlow.ts
                  or a direct Prisma write for non-workflow entities (reports, users, …)
  ▼
recordAudit()                       src/lib/audit.ts
  │  append-only row: actor, action, summary, previousValue, newValue, metadata, ip, user-agent
  │  failures are swallowed and logged to the server console, never surfaced to the user
  ▼
{ ok: true, data: … }
```

Two conventions matter:

- **Capability, not role.** Handlers ask `requireCapability('case:refer')`; they never branch on
  `role === 'DOCTOR'`. Changing a role's permissions in Admin → Permissions therefore changes
  behaviour immediately, without a code change.
- **Scope, not trust.** A facility id or a "mine" flag from the query string is never trusted: the
  scope is derived from the caller's capabilities inside the read layer and the executor.

### 2.3 Where the audit entry comes from

| Event class | Written by |
| --- | --- |
| Workflow transition (any) | `applyTransition()` step 5, using the transition's own `auditAction` |
| Case creation, consent | `src/app/api/cases/route.ts` |
| AI processing, extraction, OCR, translation, voice transcription, summary generation | `src/app/api/cases/[id]/process/route.ts`, `src/app/api/cases/[id]/summary/route.ts`, `src/app/api/cases/[id]/translate/route.ts`, `src/app/api/ai/transcribe/route.ts`, `src/app/api/reports/[id]/ocr/route.ts` |
| Blocked access attempts | the route that refused it, via `auditUnauthorizedAccess()` |
| Sign-in / sign-out / demo switch | `src/app/api/auth/*` |
| Administration (users, facilities, roles, settings) | the corresponding admin routes |

---

## 3. Why reads go through `src/server/queries.ts`

`src/server/queries.ts` holds one implementation of each read — `listCases`, `getCaseDetail`,
`getShellCounts`, the five dashboards, `listFollowUps`, `listReferrals`, `listNotifications`,
`listPatients`, `listReports`.

1. **A dashboard and its API can never disagree.** The nurse dashboard page and
   `GET /api/dashboard/nurse` both call `getNurseDashboard(user)`; there is no second query to drift
   out of sync, and no "the page says 12, the JSON says 11" class of bug.
2. **Facility scoping lives in exactly one place.** `caseWhere()` turns a `CaseScope`
   (`facility | all | assigned | patient`) into the Prisma `where` clause. Every list is scoped by
   that one function, so a new endpoint cannot accidentally expose another facility's cases.
3. **Privacy is enforced at the query, not the view.** `getMedicalOfficerDashboard` selects a minimal
   field set with no patient identifiers, so the analytics surface cannot leak personal data even if
   a component later tries to render it.
4. **One place to optimise.** Indexes and `select` lists are tuned once for both consumers.

Reads that are inherently page-specific (for example resolving the parsed JSON of the current AI
summary) are still exported as helpers (`resolveCurrentSummary`) so the parsing rule is shared.

---

## 4. The AI pipeline

The pipeline is `POST /api/cases/[id]/process` in `src/app/api/cases/[id]/process/route.ts`. It is the
only route that mutates a case's extracted information, and it is deliberately boring and ordered.

### 4.1 Ordered stages

| # | Stage | What happens | Failure behaviour |
| --- | --- | --- | --- |
| a | Enter extraction | `applyTransition('START_AI_EXTRACTION')` if the case is at `PROCESSING` | Illegal state → 409, nothing written |
| b | OCR | Every `PENDING` report is read from disk and sent to Mistral OCR; the returned markdown is stored verbatim in `OCRResult.rawText`, page count and model recorded | A file that cannot be read is recorded as an explicit `FAILED` OCR row, not an aborted pipeline |
| c | Provider gate | If `MISTRAL_API_KEY` is empty: audit `AI_UNAVAILABLE`, **run the deterministic classification (j–m) with empty AI inputs**, then return **503 AI_UNAVAILABLE** with the required message | No AI row is written, no output invented — but the case is still correctly triaged and queued |
| d | Structured extraction | `extractSymptoms()` → symptoms, summary, advisory category; `identifyMissingInformation()`, `extractTimeline()`, `generateFollowUpQuestions()` run in parallel | `MistralUnavailableError` → 503, nothing written |
| e | Summary row | Previous `CASE_SUMMARY` rows for the case get `isCurrent: false`; a new row is inserted | Append-only: nothing is deleted |
| f | Missing information | Only `OPEN`, `AI_ASSISTED` gap items are replaced; anything a human requested or provided is untouched | — |
| g | Follow-up questions | Only genuinely new question texts are added; answered/dismissed questions are never removed | — |
| h | Symptoms | AI-sourced symptoms are inserted with `source: AI_EXTRACTION`, `originalText` (the quoted phrase) and `confidence`; names already on the case are skipped | Human-entered symptoms are never touched |
| i | Timeline | AI-sourced timeline events are replaced; human entries survive and the AI entries are appended after them | — |
| j | **Deterministic classification** | `runTriageRules()` runs over the free text (chief complaint, narrative, structured note, OCR text, extracted symptom phrases) plus age/gender gates | Pure, synchronous, no network |
| k | Merge | `mergeCategory(ruleCategory, aiSuggestedCategory)` returns the more cautious of the two; the AI can raise but never lower the rule engine's category | — |
| l | Assessment | A `TriageAssessment` row is appended (`method: 'RULE_ENGINE'`, matched rules, previous → new category) and the case's category/priority are set | Flag acknowledgement state is preserved |
| m | Land in the queue | `COMPLETE_AI_EXTRACTION` then `COMPLETE_CLASSIFICATION` fire — only if legal from the case's current state, so re-running the pipeline can never drag a case backwards out of review | — |
| n | Audit | `AI_SUMMARY_GENERATED`, `AI_EXTRACTION`, `TRIAGE_CATEGORY_CHANGED` entries, including the model, prompt version, latency, token count and any safety violations | — |

### 4.2 Degradation, precisely

- **OCR** (`src/services/ocrService.ts`) never throws for an availability problem: it returns
  `status: 'UNAVAILABLE'` (no key) or `'FAILED'` (provider error), with the required user message in
  `errorMessage`. The report stays readable and the reviewer works from the original.
- **Speech-to-text** (`src/services/speechService.ts`) behaves the same way: `UNAVAILABLE` without a
  key, `FAILED` on error, never an invented transcript.
- **LLM extraction, translation, summarising, referral drafting** throw `MistralUnavailableError`,
  which `withApi()` converts to `503 AI_UNAVAILABLE` with
  *"AI processing is temporarily unavailable. Please continue with manual review."* The UI shows that
  message verbatim; no partial or fabricated row is written.
- **The deterministic layer does not depend on any of this.** `runTriageRules()` is pure code: no
  network call, same input → same output, every match carrying the exact phrase that triggered it.
  Stages (j)–(m) are extracted into a single helper, `runDeterministicClassification()`, which the
  route calls on **both** paths:

  1. **Provider unavailable** — the helper runs with empty AI inputs (no AI symptoms, no advisory
     category), so the rule engine still produces the urgency flags, the `TriageAssessment`, the
     category and priority, and the case is moved into the health-worker queue. Only then does the
     route audit `AI_UNAVAILABLE` and emit the 503. AI rows from an earlier successful run are left
     in place; nothing is deleted to simulate a clean slate.
  2. **Provider available** — the helper runs after the AI stages, with the AI-extracted symptom
     phrases included in the rule text and the model's advisory `suggestedCategory` passed to
     `mergeCategory()`, so the AI can raise the category but never lower a rule-engine one.

  This ordering is deliberate and safety-critical. The emergency decision is owned by deterministic
  code precisely so that it cannot be disabled by a third-party outage, a missing key or a rate
  limit; gating it behind the provider check would silently defeat the whole safety layer. The
  module was written for independent execution and the pipeline now honours that.

### 4.3 Non-diagnostic enforcement inside the pipeline

Three layers, described in full in the README:

1. `SAFETY_PREAMBLE` in the system prompt of every call.
2. `assertNonDiagnostic()` on every free-text response. Offending sentences are replaced with a
   neutral marker and the violation is returned in `meta.safety.violations` and audited; symptom,
   observation, question and urgency-signal items that fail are dropped. A second filter rejects any
   signal containing a drug dose pattern (`\b\d+\s*(mg|ml|mcg|g)\b`).
3. The rule engine, not the model, produces the workflow category.

The module also refuses to load in a browser context (`if (typeof window !== 'undefined') throw`), so
the API key cannot be bundled into client JavaScript.

---

## 5. The provenance model

Nothing that was ever said, read or concluded is overwritten. Each fact carries where it came from
and whether a human has taken responsibility for it.

| Column | Model(s) | Meaning |
| --- | --- | --- |
| `source` | `Symptom`, `TimelineEvent`, `UrgencyFlag` | `PATIENT`, `AI_EXTRACTION`, `HEALTH_WORKER`, `NURSE`, `DOCTOR`, `MEDICAL_OFFICER`, `RULE_ENGINE`. Drives the provenance badges in the UI. |
| `originalText` | `Symptom` | The verbatim phrase an extracted symptom came from. |
| `confidence` | `Symptom`, `TimelineEvent` | The model's own confidence, shown so a reviewer can prioritise what to check. |
| `isVerified` / `verifiedById` / `verifiedAt` | `Symptom`, `TimelineEvent`, `OCRResult` | A human has confirmed this. AI-extracted rows start unverified. |
| `isActive` + `supersedesId` | `Symptom` | A correction deactivates the old row (kept forever) and inserts a new one linking back to it. |
| `isAddendum` + `supersedesId` | `Review` | A correction to a review is a new row that supersedes the original; the original is never edited. |
| `draftText` vs `finalText` | `Referral` | The AI's proposal and the professional's adopted text are two separate, permanently readable facts. Approval refuses to run without `finalText`. |
| `rawText` vs `verifiedSummaryJson` | `OCRResult` | The engine's verbatim output is read-only; the human's structured interpretation lives in its own column with `verifiedById`/`verifiedAt`. |
| `patientNarrative` vs `translatedText` | `Case` | The patient's own words are immutable; the translation sits beside them. |
| `isCurrent` | `AISummary`, `TriageAssessment` | Regeneration supersedes the previous row rather than deleting it, so the case history shows every version and who accepted which. |
| `originalSummaryText` (inside `contentJson`) | `AISummary` | When a reviewer edits a summary, the model's original wording is moved here, not discarded. |

The same principle governs information that *arrives later*: `POST /api/cases/[id]/missing-info`
appends the supplied value to the case's running note as new, attributed information; it never
replaces the existing note. `POST /api/cases/[id]/symptoms` records a correction as a superseding row
with a mandatory reason.

---

## 6. The transition executor's guarantees

`applyTransition()` in `src/lib/caseFlow.ts` is the only code path allowed to change
`Case.workflowState` or `Case.status` after the initial insert. (The insert itself, in
`POST /api/cases`, writes the starting values once and immediately moves the case through
`SUBMIT_CASE` and `RECORD_CONSENT` via the executor.) It guarantees:

1. **Legality.** The transition id must exist, and its `from` list must contain the case's current
   state — otherwise 409 `INVALID_TRANSITION` with the machine's own explanation.
2. **Capability.** The actor must hold the `requires` capability declared by the transition, using
   the same `canRunTransition()` the UI uses to decide which buttons to render.
3. **Facility scope.** The case must be at the actor's facility unless the actor holds
   `case:read:all`.
4. **Human justification.** A transition with `requiresReason` refuses to fire without a written
   reason (422 with a field error), and the reason is stored in the review row and the audit entry.
5. **Append-only history.** Every transition that records a decision appends a `Review` row first —
   inside the transaction, so the human trace exists even if a later side effect fails. Reviews are
   never updated or deleted; corrections are addenda.
6. **Consistent side effects.** In one transaction: the case moves, `resumeState` bookkeeping is
   updated, the next owner is assigned (`pickAssignee()` prefers the same facility, and leaves the
   case in the shared queue rather than dropping it if nobody is available), timestamps
   (`reviewStartedAt`, `closedAt`, `lastActivityAt`) and `finalAction`/`finalActionNote` are set,
   `reopenedCount` increments on reopen, and a `FollowUp` task is created when the transition carries
   one.
7. **Notifications.** The next owner is notified (unless they are the actor, or the case is heading to
   `FINAL_ACTION`); an escalation additionally broadcasts an `URGENT`/`CRITICAL` notification to the
   doctor and medical officer roles at the facility. A case never silently stalls in a queue.
8. **Resume-state bookkeeping.** `REQUEST_INFORMATION` stores the current state in
   `Case.resumeState`; `RESUME_AFTER_INFORMATION` resolves the target through
   `resolveTargetState()`, so a request from the doctor returns the case to the doctor;
   `ESCALATE` and `REOPEN_CASE` clear the pointer.
9. **Audited outcome.** Step 5 writes the audit entry **outside** the transaction, so a logging
   failure can never roll back a clinician's action; `recordAudit()` swallows and console-logs its own
   failures.

---

## 7. Data-flow diagrams

### (a) End-to-end case lifecycle

```
 Patient / Health worker                     System                          Reviewer
 ──────────────────────                      ──────                          ────────
 type / speak / photograph
        │
        ▼
 POST /api/cases ──► patient + case + CONSENT row (one transaction)
        │                    │
        │                    ├── applyTransition(SUBMIT_CASE)     ─► audit: PATIENT_SUBMITTED
        │                    ├── applyTransition(RECORD_CONSENT)  ─► audit: CONSENT_RECORDED
        │                    └── audit: CASE_CREATED
        ▼
 POST /api/cases/[id]/process  (best effort; the intake screen never blocks on it)
        │
        ├── OCR every PENDING report           → OCRResult.rawText (verbatim) + audit
        ├── Mistral extraction (symptoms, timeline, gaps, questions, summary)
        ├── runTriageRules()  ─────────────────► UrgencyFlag rows (exact matched phrase)
        ├── mergeCategory(rule, ai)  ──────────► more cautious category wins
        ├── TriageAssessment row (method: RULE_ENGINE)  + audit: TRIAGE_CATEGORY_CHANGED
        └── COMPLETE_AI_EXTRACTION → COMPLETE_CLASSIFICATION
        │
        ▼
 HEALTH_WORKER_REVIEW  ── screening ──►  NURSE_REVIEW  ── review ──►  DOCTOR_REVIEW
        │                                     │                              │
        │  request info ─► AWAITING_INFORMATION │                             │
        │  escalate ─────► DOCTOR_REVIEW        │                             │
        │                                       │                             ▼
        │                                       │                    FINAL_ACTION
        │                                       │        referral / follow-up / continue / close
        │                                       │                             │
        │                                       │                             ▼
        │                                       │                          CLOSED
        │                                       │                    (reopen → DOCTOR_REVIEW)
        ▼                                       ▼                             ▼
  ────────────────────── append-only history for every step ──────────────────────
  Review rows · AuditLog rows · TriageAssessment rows · Notifications · Follow-up tasks
```

### (b) Input-processing pipeline

```
        TEXT                  VOICE                       REPORT (PDF / JPEG / PNG / WebP)
         │                      │                                    │
         │                POST /api/ai/transcribe               POST /api/reports
         │                (Mistral /audio/transcriptions)     validate: size · MIME allow-list ·
         │                      │                             magic bytes · UUID filename
         │                      │                                    │
         │                transcript verbatim                  stored as <uuid>.<ext>
         │                + detected language                   outside the web root
         │                      │                                    │
         │                      │                             POST /api/reports/[id]/ocr
         │                      │                             (Mistral /ocr → page markdown)
         │                      │                                    │
         │                      │                             OCRResult.rawText (read-only)
         │                      │                                    │
         ▼                      ▼                                    ▼
   Case.patientNarrative   (stored verbatim;              ┌─── human verification ────┐
   (immutable)             original recording never       │  verifiedSummaryJson      │
         │                  stored)                       │  + verifiedById / At      │
         │                      │                         └───────────────────────────┘
         └──────────┬───────────┘                                    │
                    ▼                                                │
        POST /api/cases/[id]/translate  ──► Case.translatedText      │
                    │                                                │
                    ▼                                                ▼
        ┌───────────────────── extractSymptoms / extractTimeline / identifyMissingInformation /
        │                     generateFollowUpQuestions / summarizeReport (Mistral chat, JSON mode)
        ▼
  StructuredCase { symptoms[], timeline[], reportedObservations[], missingInformation[],
                   followUpQuestions[], urgencySignals[], summary, suggestedCategory }
        │
        ├── rows written with source = AI_EXTRACTION, originalText, confidence, isVerified = false
        │
        ▼
  runTriageRules(text, ageYears, ageMonths, gender)        ← deterministic, offline, no LLM
        │
        ▼
  UrgencyFlag rows + TriageAssessment(method = RULE_ENGINE) → Case.triageCategory / priority

  Any stage that cannot run reports "unavailable" and writes nothing — OCR and speech return an
  explicit UNAVAILABLE status; the LLM capabilities raise MistralUnavailableError → 503 with the
  message "AI processing is temporarily unavailable. Please continue with manual review."
```

### (c) State machine, including exception paths

```
  PATIENT_INPUT ──SUBMIT_CASE──► CONSENT ──RECORD_CONSENT──► PROCESSING
                                                                  │
                                                       START_AI_EXTRACTION
                                                                  ▼
                                                          AI_EXTRACTION
                                                                  │
                                                      COMPLETE_AI_EXTRACTION
                                                                  ▼
                                                       TRIAGE_CLASSIFICATION
                                                                  │
                                                       COMPLETE_CLASSIFICATION
                                                                  ▼
   ┌────────────────────────────────────────────► HEALTH_WORKER_REVIEW ◄─────────────┐
   │                                                    │                            │
   │                          HW_RECORD_SCREENING (self)│                            │
   │                          HW_FORWARD_TO_NURSE ──────┤                            │
   │                          HW_FORWARD_TO_DOCTOR ─────┼──────► (reason required)   │
   │                                                    ▼                            │
   │                                            NURSE_REVIEW                         │
   │                                                    │                            │
   │                          NURSE_RECORD_REVIEW (self)│                            │
   │                          NURSE_FORWARD_TO_DOCTOR ──┼──────► DOCTOR_REVIEW ◄─────┤
   │                                                    ▼            │   ▲           │
   │                                                                 │   │           │
   │                        DOCTOR_RECORD_REVIEW (self)               │   │           │
   │                        SEND_TO_OVERSIGHT ────────────────────────┼───┼──────► MEDICAL_OFFICER_OVERSIGHT
   │                                                                 │   │              │
   │                                                                 │   │   OVERSIGHT_RECORD (self)
   │                                                                 ▼   │              │
   │                                                          FINAL_ACTION ◄────────────┘
   │                                                           │  │   │
   │        PREPARE_REFERRAL ──────────────────────────────────┘  │   │
   │        CREATE_FOLLOW_UP ─────────────────────────────────────┘   │
   │        CONTINUE_AT_FACILITY ─────────────────────────────────────┘
   │        CLOSE_CASE ───────────────────────────────────────────────┴──► CLOSED
   │                                                                        │
   └──────────────────────────── REOPEN_CASE (reason required) ──────────────┘
                     (→ DOCTOR_REVIEW; reopenedCount increments)

  Exception paths (all require a written reason except the resume):
    REQUEST_INFORMATION   any review state ──► AWAITING_INFORMATION
                          stores Case.resumeState = the state it left
    RESUME_AFTER_INFORMATION  AWAITING_INFORMATION ──► Case.resumeState
                          (falls back to HEALTH_WORKER_REVIEW if unset)
    ESCALATE              any review state or AWAITING_INFORMATION ──► DOCTOR_REVIEW
                          notifies DOCTOR and MEDICAL_OFFICER roles at CRITICAL
    REOPEN_CASE           CLOSED / FINAL_ACTION ──► DOCTOR_REVIEW
    HW_FORWARD_TO_DOCTOR  HEALTH_WORKER_REVIEW ──► DOCTOR_REVIEW (skips the nurse)

  START is declared in the state vocabulary but is not reachable: cases are created at
  PATIENT_INPUT and the first transition is SUBMIT_CASE.
```

---

## 8. Extension points

### Adding a language

1. Add the code, label, native name and locale/speech tags to `LANGUAGES` in
   `src/lib/constants.ts`. That single entry makes it available to the intake picker, the portal, the
   translator and the speech service (which passes the code to Mistral as a language hint).
2. Add warning-sign patterns to the relevant rules in `src/lib/triageRules.ts` — patterns are matched
   case-insensitively against normalised text, and the file already mixes English, Devanagari and
   romanised Hindi/Odia spellings. One line per phrase; a script the model handles but the rules do
   not will simply not be flagged, so this is the step that matters clinically.
3. Optionally extend `SeedSetting.language.supported` in `src/app/api/settings/route.ts` and
   `prisma/seed.ts` so the setting reflects the new list.

### Adding a triage rule

Add one object to `TRIAGE_RULES` in `src/lib/triageRules.ts`:

```ts
{
  id: 'RULE_…',                 // stable id, used by settings and disabledRuleIds
  code: 'WARNING_SIGN_…',       // stable flag code stored on UrgencyFlag
  label: '…',                   // neutral, reviewer-facing — never diagnostic
  detail: '…',
  severity: 'CRITICAL' | 'HIGH' | 'MODERATE',
  forcesCategory: 'URGENT' | 'REFERRAL' | 'REVIEW' | 'ROUTINE',
  patterns: ['…'],              // matched case-insensitively after normalisation
  conditions: { ageUnderMonths?, ageUnderYears?, ageOverYears?, genderIs?, requiresPregnancy? },
  rationale: '…',               // shown in the "why was this flagged" panel
  configurable: true,
  defaultEnabled: true,
}
```

No other file needs to change: the rule is evaluated on the next processing run, its matches become
`UrgencyFlag` rows with the triggering phrase, and the highest `forcesCategory` across all matches
becomes the deterministic category. Administrators can switch an individual rule off from System
Settings (`triage.rulesDisabled`), which the engine honours through `disabledRuleIds`. Add a fixture
in `prisma/seed.ts` if you want demo data to show it.

### Swapping the AI provider

`src/services/mistralService.ts` is the only module that talks to a model, and it funnels everything
through `mistralFetch()` and `chatJson()`. To swap providers:

1. Reimplement `mistralFetch()` (or `chatJson()`) against the new API — the ten public capabilities
   (`extractSymptoms`, `summarizeCase`, `extractTimeline`, `identifyMissingInformation`,
   `generateFollowUpQuestions`, `translateText`, `summarizeReport`, `structureOCRText`,
   `generateReferralDraft`, `explainInformationExtraction`) keep their signatures.
2. Port OCR (`src/services/ocrService.ts`) and speech (`src/services/speechService.ts`), which call
   the same exported internals (`mistralInternals.mistralFetch`, `.CONFIG`, `.redact`) so transport
   policy stays in one place.
3. Keep the three safety layers: the system-prompt preamble, `assertNonDiagnostic()`, and the rule
   engine's ownership of the category. A provider swap must not weaken them.
4. Update `getMistralStatus()` (surfaced by `GET /api/ai/status`) so the UI still reports availability
   correctly, and keep `MistralUnavailableError` as the failure type — `withApi()` and the UI depend
   on it for the required 503 message.

Because callers only ever see `AiResult<T>` (`data` + `meta` with model, prompt version, latency,
tokens and the safety check), the routes and components need no changes.

### Switching to PostgreSQL

Change `datasource db { provider = "sqlite" }` to `"postgresql"` in `prisma/schema.prisma`, set
`DATABASE_URL`, and run `npx prisma db push` or `npx prisma migrate dev`. **No model changes are
required**: enum-like columns are `String`s validated by Zod in `src/lib/validation.ts`, and JSON
payloads are `String` columns read through `src/lib/json.ts`. `src/lib/prisma.ts` needs no change.
For production, also enable migrations instead of `db push`, put the connection string behind a
secret manager, and review the `@@index` set against real query plans.

---

## 9. Testing and verification notes

- `npm run lint` runs ESLint (`eslint.config.mjs`, `eslint-config-next`).
- Type-check without emitting: `npx tsc --noEmit`.
- `prisma/seed.ts` is idempotent for roles, facilities, users and settings (upserted by unique key);
  only the synthetic case data (`TRI-2026-*` cases, `PT-2026-*` patients, `REF-2026-*` referrals) is
  deleted and recreated. The seed performs no network calls and requires no `MISTRAL_API_KEY`, and the
  urgency flags it stores are produced by running the real `runTriageRules()`.
- Uploaded-report files referenced by seeded rows are intentionally absent from disk, so
  `GET /api/reports/[id]/file` returns 404 for them — the OCR text is what the review screens render.
