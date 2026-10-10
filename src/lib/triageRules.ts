import { TRIAGE_CATEGORY, type TriageCategory } from './constants';

/**
 * ============================================================================
 * DETERMINISTIC TRIAGE SAFETY LAYER
 * ============================================================================
 * This module is deliberately NOT an LLM.
 *
 * Spec requirement: "Do NOT allow the LLM alone to decide emergency status."
 * So the emergency/urgency decision is made here, by transparent, reviewable,
 * testable rules that a clinician or administrator can read and configure.
 *
 * Guarantees:
 *   - Pure and synchronous: same input always produces the same output.
 *   - No network call. Works even when Mistral is unreachable.
 *   - The LLM can never lower a category this layer raised (see mergeCategory).
 *   - Every match records the exact phrase that triggered it, so a reviewer can
 *     see WHY a case was flagged. No black box.
 *
 * The output is a WORKFLOW/PRIORITY category, never a diagnosis. The system
 * says "urgency signal detected — requires qualified professional review",
 * never "you have <disease>".
 */

export interface RuleContext {
  /** Free text: patient narrative plus any health-worker additions. */
  text: string;
  ageYears?: number | null;
  /** Precise age in months, used for infant-specific rules. */
  ageMonths?: number | null;
  gender?: string | null;
  /** Set by a health worker when pregnancy is known/reported. */
  isPregnant?: boolean | null;
  /** Extra observations recorded at screening, e.g. vitals. */
  observations?: string | null;
}

export interface TriageRule {
  id: string;
  code: string;
  /** Reviewer-facing phrasing. Neutral, descriptive, never diagnostic. */
  label: string;
  detail: string;
  severity: 'CRITICAL' | 'HIGH' | 'MODERATE';
  /** The minimum workflow category this rule forces when it matches. */
  forcesCategory: TriageCategory;
  /** Patterns are matched case-insensitively against normalised text. */
  patterns: string[];
  /** Optional demographic gate — lets infant/pregnancy rules stay precise. */
  conditions?: {
    ageUnderMonths?: number;
    ageUnderYears?: number;
    ageOverYears?: number;
    genderIs?: 'FEMALE';
    requiresPregnancy?: boolean;
  };
  /** Shown in the "why was this flagged" explanation panel. */
  rationale: string;
  /** Administrators may switch a rule off from System Settings. */
  configurable: boolean;
  defaultEnabled: boolean;
}

/**
 * Warning-sign rules. Patterns include English, Devanagari Hindi and common
 * romanised Hindi/Odia spellings, because patients type in whichever script
 * their phone keyboard offers. Adding a language = adding patterns here.
 */
export const TRIAGE_RULES: TriageRule[] = [
  {
    id: 'RULE_CHEST_PAIN',
    code: 'WARNING_SIGN_CHEST_PAIN',
    label: 'Chest pain or pressure reported',
    detail: 'Chest pain, pressure, tightness or heaviness were described.',
    severity: 'CRITICAL',
    forcesCategory: TRIAGE_CATEGORY.URGENT,
    patterns: [
      'chest pain',
      'chest pain',
      'pain in chest',
      'chest pressure',
      'chest tightness',
      'tightness in chest',
      'heavy chest',
      'chest heaviness',
      'pain in the chest',
      'seene me dard',
      'sine me dard',
      'chhati me dard',
      'chaati me dard',
      'सीने में दर्द',
      'छाती में दर्द',
      'सीना जकड़',
      'छाती में जकड़न',
      'ଛାତିରେ ଯନ୍ତ୍ରଣା',
    ],
    rationale:
      'Chest pain is on the configured warning-sign list. It requires review by a qualified professional without delay.',
    configurable: true,
    defaultEnabled: true,
  },
  {
    id: 'RULE_BREATHING_DIFFICULTY',
    code: 'WARNING_SIGN_BREATHING',
    label: 'Difficulty breathing reported',
    detail: 'Breathlessness or difficulty breathing was described.',
    severity: 'CRITICAL',
    forcesCategory: TRIAGE_CATEGORY.URGENT,
    patterns: [
      'difficulty breathing',
      'difficulty in breathing',
      'shortness of breath',
      'short of breath',
      'breathless',
      'cannot breathe',
      "can't breathe",
      'unable to breathe',
      'gasping',
      'saans',
      'sans lene',
      'saans phulna',
      'dam ghutna',
      'सांस लेने में',
      'साँस लेने में',
      'सांस फूल',
      'दम घुट',
      'ଶ୍ୱାସ କଷ୍ଟ',
    ],
    rationale:
      'Breathing difficulty is on the configured warning-sign list. It requires review by a qualified professional without delay.',
    configurable: true,
    defaultEnabled: true,
  },
  {
    id: 'RULE_ALTERED_CONSCIOUSNESS',
    code: 'WARNING_SIGN_CONSCIOUSNESS',
    label: 'Loss of consciousness or seizure reported',
    detail: 'Fainting, unconsciousness, fits or convulsions were described.',
    severity: 'CRITICAL',
    forcesCategory: TRIAGE_CATEGORY.URGENT,
    patterns: [
      'unconscious',
      'unresponsive',
      'fainted',
      'fainting',
      'passed out',
      'seizure',
      'seizures',
      'convulsion',
      'convulsions',
      'fits',
      'behosh',
      'behoshi',
      'chakkar aakar gir',
      'दौरा',
      'बेहोश',
      'मिर्गी',
      'दौरे',
      'ଅଚେତ',
    ],
    rationale:
      'Altered consciousness or seizure activity is on the configured warning-sign list and requires immediate professional review.',
    configurable: true,
    defaultEnabled: true,
  },
  {
    id: 'RULE_SEVERE_BLEEDING',
    code: 'WARNING_SIGN_BLEEDING',
    label: 'Significant bleeding reported',
    detail: 'Heavy or uncontrolled bleeding was described.',
    severity: 'CRITICAL',
    forcesCategory: TRIAGE_CATEGORY.URGENT,
    patterns: [
      'heavy bleeding',
      'severe bleeding',
      'bleeding a lot',
      'lot of blood',
      'blood loss',
      'uncontrolled bleeding',
      'bleeding heavily',
      'khoon beh',
      'khoon zyada',
      'bahut khoon',
      'खून बह',
      'बहुत खून',
      'खून आ रहा',
      'ରକ୍ତସ୍ରାବ',
    ],
    rationale:
      'Significant bleeding is on the configured warning-sign list and requires immediate professional review.',
    configurable: true,
    defaultEnabled: true,
  },
  {
    id: 'RULE_STROKE_SIGNS',
    code: 'WARNING_SIGN_NEURO',
    label: 'Neurological warning signs reported',
    detail: 'Slurred speech, facial droop or one-sided weakness was described.',
    severity: 'CRITICAL',
    forcesCategory: TRIAGE_CATEGORY.URGENT,
    patterns: [
      'slurred speech',
      'cannot speak',
      "can't speak",
      'unable to speak',
      'face drooping',
      'facial droop',
      'drooping face',
      'weakness on one side',
      'one side weakness',
      'paralysis',
      'paralysed',
      'paralyzed',
      'lakwa',
      'laqwa',
      'मुँह टेढ़ा',
      'लकवा',
      'बोलने में परेशानी',
      'बोली साफ नहीं',
      'ପକ୍ଷାଘାତ',
    ],
    rationale:
      'Neurological warning signs are on the configured list and require immediate professional review.',
    configurable: true,
    defaultEnabled: true,
  },
  {
    id: 'RULE_SELF_HARM',
    code: 'WARNING_SIGN_SELF_HARM',
    label: 'Possible self-harm risk reported',
    detail: 'Self-harm or suicidal thoughts were mentioned.',
    severity: 'CRITICAL',
    forcesCategory: TRIAGE_CATEGORY.URGENT,
    patterns: [
      'suicide',
      'suicidal',
      'self harm',
      'self-harm',
      'kill myself',
      'end my life',
      'hurt myself',
      'poison myself',
      'atmahatya',
      'khudkushi',
      'आत्महत्या',
      'खुदकुशी',
      'जान दे',
      'स्वयं को नुकसान',
    ],
    rationale:
      'A possible self-harm risk is on the configured warning-sign list. This requires immediate, sensitive review by a qualified professional.',
    configurable: true,
    defaultEnabled: true,
  },
  {
    id: 'RULE_POISONING',
    code: 'WARNING_SIGN_POISONING',
    label: 'Poisoning or overdose reported',
    detail: 'Ingestion of poison, chemicals or a medicine overdose was described.',
    severity: 'CRITICAL',
    forcesCategory: TRIAGE_CATEGORY.URGENT,
    patterns: [
      'poison',
      'poisoning',
      'overdose',
      'swallowed pesticide',
      'consumed poison',
      'insecticide',
      'snake bite',
      'snakebite',
      'scorpion sting',
      'dog bite',
      'zehreela',
      'zeher',
      'saanp ne kaata',
      'saanp kata',
      'kutta kaata',
      'जहर',
      'ज़हर',
      'जहरीला',
      'सांप ने काटा',
      'साँप ने काटा',
      'कुत्ते ने काटा',
      'बिच्छू',
      'ବିଷ',
    ],
    rationale:
      'Poisoning, envenomation or overdose is on the configured warning-sign list and requires immediate professional review.',
    configurable: true,
    defaultEnabled: true,
  },
  {
    id: 'RULE_PREGNANCY_EMERGENCY',
    code: 'WARNING_SIGN_OBSTETRIC',
    label: 'Pregnancy-related warning signs reported',
    detail: 'Bleeding, severe abdominal pain or reduced fetal movement during pregnancy.',
    severity: 'CRITICAL',
    forcesCategory: TRIAGE_CATEGORY.URGENT,
    patterns: [
      'bleeding during pregnancy',
      'pregnant and bleeding',
      'baby not moving',
      'fetal movement',
      'no movement',
      'labour pain',
      'labor pain',
      'water broke',
      'severe abdominal pain during pregnancy',
      'garbhvati',
      'garbhavati',
      'गर्भावस्था',
      'गर्भवती',
      'प्रसव',
      'बच्चा हिल नहीं',
      'गर्भ में बच्चा',
    ],
    conditions: { genderIs: 'FEMALE' },
    rationale:
      'Pregnancy-related warning signs are on the configured list and require immediate professional review.',
    configurable: true,
    defaultEnabled: true,
  },
  {
    id: 'RULE_INFANT_FEVER',
    code: 'WARNING_SIGN_INFANT_FEVER',
    label: 'Fever in an infant under 3 months',
    detail: 'Fever reported in a very young infant.',
    severity: 'CRITICAL',
    forcesCategory: TRIAGE_CATEGORY.URGENT,
    patterns: ['fever', 'temperature', 'hot body', 'bukhar', 'बुखार', 'জ্বর', 'ଜ୍ୱର'],
    conditions: { ageUnderMonths: 3 },
    rationale:
      'Fever in an infant under 3 months is a configured warning sign and requires professional review.',
    configurable: true,
    defaultEnabled: true,
  },
  {
    id: 'RULE_INFANT_NOT_FEEDING',
    code: 'WARNING_SIGN_INFANT_FEEDING',
    label: 'Infant not feeding or very lethargic',
    detail: 'Poor feeding, no urine output or marked lethargy in an infant.',
    severity: 'HIGH',
    forcesCategory: TRIAGE_CATEGORY.URGENT,
    patterns: [
      'not feeding',
      'stopped feeding',
      'refusing feed',
      'not drinking milk',
      'no urine',
      'not passing urine',
      'very sleepy',
      'lethargic',
      'doodh nahi',
      'peshab nahi',
      'दूध नहीं पी',
      'पेशाब नहीं',
      'बहुत सुस्त',
    ],
    conditions: { ageUnderYears: 1 },
    rationale:
      'Feeding difficulty or lethargy in an infant is a configured warning sign and requires professional review.',
    configurable: true,
    defaultEnabled: true,
  },
  {
    id: 'RULE_HIGH_FEVER',
    code: 'WARNING_SIGN_HIGH_FEVER',
    label: 'Fever reported as high or prolonged',
    detail: 'Very high fever or fever lasting more than five days.',
    severity: 'HIGH',
    forcesCategory: TRIAGE_CATEGORY.REVIEW,
    patterns: [
      'high fever',
      'very high fever',
      'fever 104',
      'fever 105',
      'fever for a week',
      'fever for 5 days',
      'fever for 6 days',
      'fever for 7 days',
      'fever since week',
      'tez bukhar',
      'teez bukhar',
      'तेज बुखार',
      'तेज़ बुखार',
      'हफ्ते से बुखार',
      'ଅଧିକ ଜ୍ୱର',
    ],
    rationale:
      'High or prolonged fever is a configured warning sign. It should be reviewed by a professional.',
    configurable: true,
    defaultEnabled: true,
  },
  {
    id: 'RULE_SEVERE_PAIN',
    code: 'WARNING_SIGN_SEVERE_PAIN',
    label: 'Severe pain reported',
    detail: 'Pain described as severe, unbearable or the worst experienced.',
    severity: 'HIGH',
    forcesCategory: TRIAGE_CATEGORY.REVIEW,
    patterns: [
      'severe pain',
      'unbearable pain',
      'worst pain',
      'extreme pain',
      'excruciating',
      'very bad pain',
      'intense pain',
      'asahniya dard',
      'asahaneey dard',
      'bahut dard',
      'तेज दर्द',
      'असहनीय दर्द',
      'बहुत दर्द',
      'ଅସହ୍ୟ ଯନ୍ତ୍ରଣା',
    ],
    rationale:
      'Severe pain is a configured warning sign. It should be reviewed by a professional.',
    configurable: true,
    defaultEnabled: true,
  },
  {
    id: 'RULE_DEHYDRATION',
    code: 'WARNING_SIGN_DEHYDRATION',
    label: 'Signs of significant dehydration',
    detail: 'Very reduced urine output, sunken eyes or inability to keep fluids down.',
    severity: 'HIGH',
    forcesCategory: TRIAGE_CATEGORY.REVIEW,
    patterns: [
      'no urine',
      'not passing urine',
      'sunken eyes',
      'cannot drink',
      'vomiting everything',
      'continuous vomiting',
      'persistent vomiting',
      'peshab nahi',
      'ulti band nahi',
      'पेशाब नहीं',
      'लगातार उल्टी',
      'बार-बार उल्टी',
      'आँखें धँस',
    ],
    rationale:
      'Signs of dehydration are a configured warning sign. It should be reviewed by a professional.',
    configurable: true,
    defaultEnabled: true,
  },
  {
    id: 'RULE_TRAUMA',
    code: 'WARNING_SIGN_TRAUMA',
    label: 'Injury or accident reported',
    detail: 'A fall, road accident, burn or suspected fracture was described.',
    severity: 'HIGH',
    forcesCategory: TRIAGE_CATEGORY.REVIEW,
    patterns: [
      'accident',
      'road accident',
      'fell down',
      'fall from',
      'fracture',
      'broken bone',
      'burn',
      'burns',
      'injury',
      'head injury',
      'durghatna',
      'gir gaya',
      'gir gayi',
      'hadidi toot',
      'haddi toot',
      'दुर्घटना',
      'गिर गया',
      'गिर गई',
      'हड्डी टूट',
      'जल गया',
      'चोट',
      'दुर्घटନା',
    ],
    rationale:
      'Injury or accident is a configured warning sign. It should be reviewed by a professional.',
    configurable: true,
    defaultEnabled: true,
  },
  {
    id: 'RULE_LONG_DURATION',
    code: 'WARNING_SIGN_DURATION',
    label: 'Symptoms lasting more than two weeks',
    detail: 'A prolonged symptom course was described.',
    severity: 'MODERATE',
    forcesCategory: TRIAGE_CATEGORY.REVIEW,
    patterns: [
      'for a month',
      'for 2 weeks',
      'for two weeks',
      'for 3 weeks',
      'for three weeks',
      'since one month',
      'since 1 month',
      'mahine se',
      'mahina se',
      'hafte se',
      'महीने से',
      'महीना से',
      'हफ्ते से',
      'ମାସରୁ',
    ],
    rationale:
      'A long symptom duration is a configured signal that the case should be reviewed rather than auto-routed as routine.',
    configurable: true,
    defaultEnabled: true,
  },
  {
    id: 'RULE_ELDERLY_FALL_RISK',
    code: 'WARNING_SIGN_ELDERLY',
    label: 'Older adult with multiple reported symptoms',
    detail: 'An older adult reporting a combination of symptoms that warrants review.',
    severity: 'MODERATE',
    forcesCategory: TRIAGE_CATEGORY.REVIEW,
    patterns: ['weakness', 'dizzy', 'dizziness', 'confused', 'kamzori', 'chakkar', 'कमजोरी', 'चक्कर', 'भ्रम'],
    conditions: { ageOverYears: 65 },
    rationale:
      'Non-specific symptoms in an older adult are a configured signal for professional review.',
    configurable: true,
    defaultEnabled: true,
  },
  {
    id: 'RULE_SPECIALIST_REFERRAL',
    code: 'WARNING_SIGN_REFERRAL',
    label: 'Higher facility or specialist referral required',
    detail: 'Patient or provider indicated higher facility care, specialist consultation, or tertiary transfer is required.',
    severity: 'MODERATE',
    forcesCategory: TRIAGE_CATEGORY.REFERRAL,
    patterns: [
      'referral',
      'refer to specialist',
      'specialist consultation',
      'higher facility',
      'tertiary hospital',
      'district hospital',
      'referral required',
      'referral needed',
      'reffer',
      'bade hospital',
      'बड़े अस्पताल',
      'रेफरल',
      'रेफर',
    ],
    rationale:
      'Inter-facility escalation or specialist transfer indicated. The case is routed to the Referral queue for professional review.',
    configurable: true,
    defaultEnabled: true,
  },
];

export interface RuleMatch {
  ruleId: string;
  code: string;
  label: string;
  detail: string;
  severity: 'CRITICAL' | 'HIGH' | 'MODERATE';
  forcesCategory: TriageCategory;
  matchedText: string;
  rationale: string;
}

export interface RuleEngineResult {
  matches: RuleMatch[];
  /** Highest-priority category forced by the rules. */
  category: TriageCategory;
  /** True when at least one CRITICAL rule matched. */
  isEmergency: boolean;
  /** Reviewer-facing statement. Never a diagnosis. */
  statement: string;
  /** Plain-language explanation of how the category was reached. */
  explanation: string;
  rulesEvaluated: number;
}

/** Lowercase, collapse whitespace, strip punctuation that breaks phrase match. */
function normalise(text: string): string {
  return ` ${text.toLowerCase().replace(/[.,;:!?"'()[\]{}\-_/\\]/g, ' ').replace(/\s+/g, ' ').trim()} `;
}

function conditionsSatisfied(rule: TriageRule, ctx: RuleContext): boolean {
  const c = rule.conditions;
  if (!c) return true;

  if (c.genderIs && ctx.gender !== c.genderIs) return false;

  if (c.ageUnderMonths !== undefined) {
    const months =
      ctx.ageMonths ??
      (ctx.ageYears !== null && ctx.ageYears !== undefined ? ctx.ageYears * 12 : null);
    if (months === null || months >= c.ageUnderMonths) return false;
  }

  if (c.ageUnderYears !== undefined) {
    if (ctx.ageYears === null || ctx.ageYears === undefined || ctx.ageYears >= c.ageUnderYears) {
      return false;
    }
  }

  if (c.ageOverYears !== undefined) {
    if (ctx.ageYears === null || ctx.ageYears === undefined || ctx.ageYears <= c.ageOverYears) {
      return false;
    }
  }

  return true;
}

export interface RuleEngineOptions {
  /** Rule ids switched off by an administrator in System Settings. */
  disabledRuleIds?: string[];
  /** Override the enabled state of a specific rule. */
  enabledOverrides?: Record<string, boolean>;
}

/**
 * Run the deterministic safety layer. Pure function — no I/O, no LLM.
 */
export function runTriageRules(
  ctx: RuleContext,
  options: RuleEngineOptions = {},
): RuleEngineResult {
  const haystack = normalise(
    [ctx.text, ctx.observations].filter(Boolean).join(' \n '),
  );
  const disabled = new Set(options.disabledRuleIds ?? []);

  const matches: RuleMatch[] = [];
  let evaluated = 0;

  for (const rule of TRIAGE_RULES) {
    const enabled = options.enabledOverrides?.[rule.id] ?? rule.defaultEnabled;
    if (!enabled || disabled.has(rule.id)) continue;
    evaluated += 1;

    if (!conditionsSatisfied(rule, ctx)) continue;

    for (const pattern of rule.patterns) {
      const needle = normalise(pattern);
      const idx = haystack.indexOf(needle);
      if (idx >= 0) {
        const matchedText = haystack.slice(idx, idx + needle.length).trim();
        matches.push({
          ruleId: rule.id,
          code: rule.code,
          label: rule.label,
          detail: rule.detail,
          severity: rule.severity,
          forcesCategory: rule.forcesCategory,
          matchedText,
          rationale: rule.rationale,
        });
        break; // one match per rule is enough
      }
    }
  }

  // Highest forced category wins.
  const rank: Record<TriageCategory, number> = {
    [TRIAGE_CATEGORY.URGENT]: 5,
    [TRIAGE_CATEGORY.ORANGE]: 4,
    [TRIAGE_CATEGORY.REVIEW]: 3,
    [TRIAGE_CATEGORY.REFERRAL]: 2,
    [TRIAGE_CATEGORY.ROUTINE]: 1,
  };

  let category: TriageCategory = TRIAGE_CATEGORY.ROUTINE;
  for (const m of matches) {
    if (rank[m.forcesCategory] > rank[category]) category = m.forcesCategory;
  }

  const criticalMatches = matches.filter((m) => m.severity === 'CRITICAL');
  const isEmergency = criticalMatches.length > 0;

  if (matches.length === 0) {
    return {
      matches: [],
      category,
      isEmergency: false,
      statement: 'No configured warning signs were detected in the information provided.',
      explanation: `The safety layer checked ${evaluated} configured warning-sign rules against the reported information and found no matches. This is not an all-clear — a professional still reviews the case.`,
      rulesEvaluated: evaluated,
    };
  }

  return {
    matches,
    category,
    isEmergency,
    statement:
      'Urgency signal detected — requires qualified professional review.',
    explanation: `${matches.length} of ${evaluated} configured warning-sign rules matched. The workflow category was set to ${category} by the deterministic safety layer. Signals are listed below with the exact phrase that triggered each one.`,
    rulesEvaluated: evaluated,
  };
}

/**
 * Merge the rule engine's category with a category suggested by AI or a human.
 * The result is always the more cautious of the two: the LLM can raise a
 * category but can never lower one the safety layer raised.
 */
export function mergeCategory(
  ruleCategory: TriageCategory,
  other: TriageCategory | null | undefined,
): { category: TriageCategory; cappedByRules: boolean } {
  if (!other) return { category: ruleCategory, cappedByRules: false };
  const rank: Record<TriageCategory, number> = {
    [TRIAGE_CATEGORY.URGENT]: 5,
    [TRIAGE_CATEGORY.ORANGE]: 4,
    [TRIAGE_CATEGORY.REVIEW]: 3,
    [TRIAGE_CATEGORY.REFERRAL]: 2,
    [TRIAGE_CATEGORY.ROUTINE]: 1,
  };
  const cappedByRules = rank[other] < rank[ruleCategory];
  return { category: cappedByRules ? ruleCategory : other, cappedByRules };
}
