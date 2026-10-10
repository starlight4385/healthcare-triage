# Napkin.ai content — AI-Assisted Healthcare Triage System

Paste each section into Napkin.ai separately (Napkin works best on small chunks),
pick the visual style it suggests, then export PNG/SVG and assemble the sections
side by side.

---

## Section 1 — Title block

AI-ASSISTED HEALTHCARE TRIAGE SYSTEM
Human decisions, AI support.
For government hospitals, PHCs, health camps & clinics in India.

---

## Section 2 — How a patient enters (use a numbered process visual)

1. Choose language + give consent
2. Patient details — name, age, village
3. Upload reports & documents — AI reads them (OCR)
4. Describe the problem — speak or type, any language
5. AI check — symptoms, timeline, missing information
6. Review & Send — case created only here

Inside step 5 (use a card/box visual):
- Questions asked ALOUD in the patient's language
- English translation shown beside each question
- Patient answers by typing OR speaking

---

## Section 3 — What happens after Send (use a flowchart visual)

Case created → AI organises the case (summary, symptoms, timeline)
→ Rule engine decides urgency — deterministic, never the AI
→ Health worker reviews
→ Nurse / Doctor decide
→ Outcome: continue at facility • referral • follow-up • close

---

## Section 4 — Six roles, six dashboards (use a cards/grid visual)

- Patient — submits and tracks own cases
- Health Worker — camp intake, assisted registration
- Nurse — triage queue, requests missing info
- Doctor — reviews and decides next step
- Medical Officer — oversight, overrides, analytics
- System Admin — users, facilities, audit logs

---

## Section 5 — Safety by design (use a shield/list visual)

- Never diagnoses, prescribes or recommends treatment
- AI output always labelled, always advisory
- A deterministic rule engine — not the AI — owns urgency
- Works even when AI is down — manual review continues
- Every action recorded in an append-only audit trail
- Patient's original words are immutable

---

## Section 6 — Under the hood (small footer strip)

Next.js + TypeScript + Prisma
Mistral AI: chat • OCR • speech-to-text
10 Indian languages • voice-first • low-bandwidth friendly
Nothing decided automatically — a human always closes the loop
