# Candidate Kaggle datasets for training / evaluation

Researched 2026-09-21 against the live Kaggle search index (41 triage datasets,
5 Hindi/Indian-language medical datasets). Everything below is free to download
with a Kaggle account.

**Project fit rule:** this system never diagnoses and the deterministic rule
engine (`src/lib/triageRules.ts`) — never a model — owns the urgency decision.
A trained model may only fill the *advisory* slot that
`mergeCategory(ruleCategory, aiSuggestedCategory)` already consumes, or improve
extraction/translation quality. Datasets that pair symptoms with disease names
are usable for vocabulary and evaluation only.

## Tier 1 — direct matches

### 1. multilingual-symptom-triage-india ⭐ best match
- URL: https://www.kaggle.com/datasets/tulsiandhare/multilingual-symptom-triage-india
- Content: 9,064 patient symptom descriptions in **Hindi, English, Hinglish,
  Gujarati, Marathi, Telugu**. Each row pairs `patient_query` with
  `recommended_action` (Emergency Care / Consult Doctor / Home Care) plus age,
  gender, region, severity, comorbidities, clinical outcome.
- Format/size: one CSV, ~508 MB (includes reasoning-trace columns — drop
  `enhanced_prompt` / `enhanced_completion` / `reasoning_trace` to shrink it).
- License: **Unknown.** Fine for internal hackathon training; do NOT
  redistribute or ship it in the repo. The data itself is synthetic
  (generated for HackIndia Healthcare via Llama 3.2 3B LoRA), which matches
  this project's synthetic-data-only policy.
- Use: fine-tune a small classifier `symptom text → advisory category`, or
  mine the Hindi/Hinglish symptom phrasings as few-shot examples for the
  extraction prompts in `src/services/mistralService.ts`.

### 2. rural_india_triage_protocols
- URL: https://www.kaggle.com/datasets/saurabhkumaropz61/adaption-rural-india-triage-protocols
- Content: 11,217 instruction/completion pairs covering acute emergencies in
  rural Indian **Primary Health Centres** — infectious disease, toxicology,
  trauma, paediatric crises — with triage classification and evacuation
  guidance for resource-limited settings. English.
- License: **MIT.**
- Use: domain vocabulary and scenario coverage for the rule engine's warning
  signs and for evaluation cases. CAUTION: it contains field-treatment
  content — use it to *recognise* urgency patterns, never as a source of
  treatment recommendations shown to users.

### 3. indian_symptom_phrases
- URL: https://www.kaggle.com/datasets/mansijad/adaption-indian-symptom-phrases
- Content: pairs of **colloquial Indian symptom descriptions → standardised
  medical terms**. Small, but exactly the mapping the extraction layer needs.
- License: check on page (Adaption platform remaster).
- Use: synonym/normalisation table feeding `runTriageRules` phrase matching,
  and gold labels for evaluating `extractSymptoms()`.

## Tier 2 — useful supporting data

### 4. Community Healthcare MultiSymptoms–Disease Dataset
- URL: https://www.kaggle.com/datasets/arjunnairedu/community-healthcare-multisymptomsdisease-dataset
- Content: 100,000 simulated patient cases, 174 symptoms, 46 disease
  categories, CSV (~36 MB).
- License: **CC BY-SA 4.0** (attribution + share-alike required).
- Use: symptom-co-occurrence statistics to improve "missing information"
  heuristics, and evaluation fixtures. The disease labels are OUT of scope
  for any user-facing output — evaluation only.

### 5. Multilingual Healthcare Text Dataset (Hi, En, Pu)
- URL: https://www.kaggle.com/datasets/kajolagga/multilingual-healthcare-text-dataset-hi-en-pu
- Content: healthcare text in English, Hindi and Punjabi for NLP tasks.
- Use: translation-quality evaluation for `translateText()`.

### 6. medical_patient_dialogues
- URL: https://www.kaggle.com/datasets/mayanksinha1705/adaption-medical-patient-dialogues
- Content: patient dialogues in English and Hindi, including emotional concerns.
- Use: realistic phrasing for follow-up-question generation evaluation.

### 7. NHAMCS 2018-22 (real-world reference)
- URL: https://www.kaggle.com/datasets/reaper0ai/nhamcs-2018-22
- Content: US emergency-department survey records with real triage acuity
  levels and wait times.
- Use: only if you later want to benchmark an acuity classifier against real
  (de-identified) data; not Indian-language.

## Downloading

```bash
pip install kaggle
# then place your API token at ~/.kaggle/kaggle.json (Kaggle → Account → Create API Token)
kaggle datasets download -d tulsiandhare/multilingual-symptom-triage-india
kaggle datasets download -d saurabhkumaropz61/adaption-rural-india-triage-protocols
kaggle datasets download -d mansijad/adaption-indian-symptom-phrases
```

Store downloads OUTSIDE this repo (they are large and the licenses forbid
redistribution for some of them). Suggested location: `../triage-data/`.

## Where a trained model plugs into this codebase

1. Advisory category: the process pipeline already merges a model-suggested
   category with the rule engine's — see `mergeCategory()` in
   `src/lib/triageRules.ts`. The model can RAISE, never lower, the category.
2. Extraction quality: use the colloquial-phrase pairs as few-shot examples in
   the `runStructuredExtraction` prompt, or as an eval harness scoring
   `extractSymptoms()` output against gold labels.
3. Rule-engine vocabulary: new warning-sign phrases discovered in the datasets
   can be added to `TRIAGE_RULES` (transparent, reviewable — preferred over
   black-box classification for urgency).
