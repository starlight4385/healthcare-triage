import { PrismaClient } from '@prisma/client';
import { createHash } from 'node:crypto';
import {
  AUDIT_ACTIONS,
  CASE_STATUS,
  FLAG_SOURCE,
  TRIAGE_CATEGORY,
  workflowState,
} from '../src/lib/constants';
import { TRIAGE_COLOR_META, type TriageColorCode } from '../src/lib/triageColor';
import { runTriageRules } from '../src/lib/triageRules';

const prisma = new PrismaClient();

async function getNextCode(prefix: 'case' | 'patient'): Promise<string> {
  const p = prefix === 'case' ? 'CAS-' : 'PAT-';
  const rows =
    prefix === 'case'
      ? await prisma.case.findMany({
          where: { caseCode: { startsWith: p } },
          select: { caseCode: true },
        })
      : await prisma.patient.findMany({
          where: { patientCode: { startsWith: p } },
          select: { patientCode: true },
        });

  const highest = rows.reduce((max, row) => {
    const val = 'caseCode' in row ? row.caseCode : row.patientCode;
    const num = Number.parseInt(val.slice(p.length), 10);
    return Number.isFinite(num) && num > max ? num : max;
  }, 0);

  return `${p}${String(highest + 1).padStart(4, '0')}`;
}

async function main() {
  console.log('--- Creating 4 Triage Color Test Cases ---');

  const facility = await prisma.facility.findFirst({
    where: { isActive: true },
  });
  if (!facility) throw new Error('No active facility found');

  const staffUser = await prisma.user.findFirst({
    where: { role: { key: { in: ['NURSE', 'DOCTOR', 'HEALTH_WORKER'] } } },
    include: { role: true },
  });
  if (!staffUser) throw new Error('No staff user found');

  console.log(`Using facility: ${facility.name} (${facility.id})`);
  console.log(`Created by: ${staffUser.fullName} (${staffUser.role.key})`);

  // Clean up any previously created test patients/cases
  const existingTestPatients = await prisma.patient.findMany({
    where: { fullName: { contains: 'Test Case' } },
    select: { id: true },
  });
  if (existingTestPatients.length > 0) {
    const ids = existingTestPatients.map((p) => p.id);
    await prisma.case.deleteMany({ where: { patientId: { in: ids } } });
    await prisma.patient.deleteMany({ where: { id: { in: ids } } });
    console.log(`Cleaned up ${ids.length} previous test cases.`);
  }

  const testCasesDef = [
    {
      color: 'RED' as TriageColorCode,
      category: TRIAGE_CATEGORY.URGENT,
      priority: 1,
      patientName: 'Vikram Sharma (Test Case 🔴 Red)',
      age: 52,
      gender: 'MALE',
      phone: '9876543210',
      chiefComplaint: 'Severe acute chest pain radiating to left shoulder and SpO2 88%',
      narrative:
        'Patient presented with sudden severe crushing substernal chest pain for 45 minutes, radiating to the left arm and jaw. Profuse cold sweating, severe breathlessness. SpO2 88%, pulse 115 bpm, BP 160/95 mmHg. Requires immediate emergency clinical evaluation.',
      workflow: workflowState.NURSE_REVIEW,
      status: CASE_STATUS.READY_FOR_REVIEW,
      colorRationale:
        'Acuity Level 1 (Immediate / Red): Severe acute chest pain with radiating discomfort and hypoxia (SpO2 88%). Requires immediate clinical evaluation.',
    },
    {
      color: 'YELLOW' as TriageColorCode,
      category: TRIAGE_CATEGORY.REVIEW,
      priority: 3,
      patientName: 'Pooja Devi (Test Case 🟡 Yellow)',
      age: 29,
      gender: 'FEMALE',
      phone: '9876543211',
      chiefComplaint: 'High fever 102.5°F for 4 days, persistent vomiting and severe dehydration',
      narrative:
        'Patient reports high persistent fever of 102.5°F for 4 days with vomiting everything taken by mouth for the past 14 hours. Severe weakness, dry oral mucosa, dizziness upon standing, and continuous throbbing headache. Clinician review required within 30-60 minutes.',
      workflow: workflowState.NURSE_REVIEW,
      status: CASE_STATUS.READY_FOR_REVIEW,
      colorRationale:
        'Acuity Level 3 (Urgent / Yellow): High fever for 4 days with persistent vomiting and signs of moderate dehydration. Stable vitals but requires timely clinician review.',
    },
    {
      color: 'GREEN' as TriageColorCode,
      category: TRIAGE_CATEGORY.ROUTINE,
      priority: 4,
      patientName: 'Ramesh Kumar (Test Case 🟢 Green)',
      age: 34,
      gender: 'MALE',
      phone: '9876543212',
      chiefComplaint: 'Mild localized skin rash on forearm for 2 days',
      narrative:
        'Patient reports a mild itchy red rash on the right forearm after gardening 2 days ago. No fever, no spreading, no pain, no difficulty breathing, no facial edema. Vital signs are completely normal: BP 120/80, SpO2 99%, Pulse 72. Standard outpatient queue.',
      workflow: workflowState.NURSE_REVIEW,
      status: CASE_STATUS.READY_FOR_REVIEW,
      colorRationale:
        'Acuity Level 4 (Routine / Green): Mild localized non-emergency dermatologic complaint with stable vitals and no systemic warning signs. Standard queue.',
    },
    {
      color: 'BLUE' as TriageColorCode,
      category: TRIAGE_CATEGORY.REFERRAL,
      priority: 2,
      patientName: 'Ananya Das (Test Case 🔵 Blue)',
      age: 61,
      gender: 'FEMALE',
      phone: '9876543213',
      chiefComplaint: 'Diabetic retinopathy screening - referral to district hospital specialist',
      narrative:
        'Patient has known Type 2 Diabetes for 8 years with gradual visual blurring over the last 3 months. Blood sugar controlled (FBS 126 mg/dL). Vitals stable. Referral to higher facility / district hospital ophthalmology specialist is required for dilated fundus evaluation and staging.',
      workflow: workflowState.DOCTOR_REVIEW,
      status: CASE_STATUS.READY_FOR_REVIEW,
      colorRationale:
        'Acuity Level 5 (Referral / Blue): Chronic non-acute diabetic eye presentation requiring specialist referral and inter-facility coordination.',
    },
  ];

  for (const def of testCasesDef) {
    const patientCode = await getNextCode('patient');
    const caseCode = await getNextCode('case');

    // Create Patient
    const patient = await prisma.patient.create({
      data: {
        patientCode,
        fullName: def.patientName,
        age: def.age,
        ageUnit: 'years',
        gender: def.gender,
        phone: def.phone,
        preferredLanguage: 'en',
        facilityId: facility.id,
      },
    });

    // Run rules engine
    const ruleResult = runTriageRules({
      text: `${def.chiefComplaint}\n${def.narrative}`,
      ageYears: def.age,
      gender: def.gender,
    });

    // Create Case
    const caseRecord = await prisma.case.create({
      data: {
        caseCode,
        patientId: patient.id,
        facilityId: facility.id,
        createdById: staffUser.id,
        createdVia: 'HEALTH_WORKER',
        workflowState: def.workflow,
        status: def.status,
        triageCategory: def.category,
        priority: def.priority,
        preferredLanguage: 'en',
        chiefComplaint: def.chiefComplaint,
        patientNarrative: def.narrative,
        originalLanguage: 'en',
        submittedAt: new Date(),
        lastActivityAt: new Date(),
      },
    });

    // Create Consent
    const consentText = 'Standard triage consent given by patient.';
    const checksum = createHash('sha256').update(consentText).digest('hex');
    await prisma.consent.create({
      data: {
        caseId: caseRecord.id,
        given: true,
        givenByName: def.patientName,
        relationship: 'SELF',
        language: 'en',
        consentText,
        version: '1.0',
        checksum,
      },
    });

    // Create Urgency Flags from rules
    for (const match of ruleResult.matches) {
      await prisma.urgencyFlag.create({
        data: {
          caseId: caseRecord.id,
          code: match.code,
          label: match.label,
          detail: match.detail,
          severity: match.severity,
          source: FLAG_SOURCE.RULE_ENGINE,
          matchedText: match.matchedText,
          ruleId: match.ruleId,
          requiresHumanReview: true,
          isAcknowledged: false,
        },
      });
    }

    // Create Triage Assessment
    await prisma.triageAssessment.create({
      data: {
        caseId: caseRecord.id,
        category: def.category,
        priority: def.priority,
        method: 'RULE_ENGINE',
        rationale: ruleResult.explanation || `Assigned ${def.category} priority bucket.`,
        matchedRulesJson: JSON.stringify(ruleResult.matches),
        isOverride: false,
        isCurrent: true,
      },
    });

    // Create Gemini Triage Color Hero Summary
    const colorMeta = TRIAGE_COLOR_META[def.color];
    await prisma.aISummary.create({
      data: {
        caseId: caseRecord.id,
        kind: 'TRIAGE_COLOR',
        model: 'gemini-3.8-flash',
        promptVersion: 'v1',
        summaryText: def.colorRationale,
        contentJson: JSON.stringify({
          color: def.color,
          colorLabel: colorMeta.label,
          urgencyLevel: colorMeta.level,
          colorHex: colorMeta.hex,
          badgeClass: colorMeta.badgeClass,
          dotClass: colorMeta.dotClass,
          defaultResponseTime: colorMeta.defaultResponseTime,
          rationale: def.colorRationale,
          model: 'gemini-3.8-flash',
        }),
        status: 'GENERATED',
        isCurrent: true,
        aiAssisted: true,
        humanReviewed: false,
      },
    });

    // Create Audit
    await prisma.auditLog.create({
      data: {
        caseId: caseRecord.id,
        actorId: staffUser.id,
        actorName: staffUser.fullName,
        actorRole: staffUser.role.key,
        action: AUDIT_ACTIONS.CASE_CREATED,
        entityType: 'Case',
        entityId: caseRecord.id,
        summary: `Test case ${caseCode} created with ${def.category} (${def.color}) triage color`,
        newValue: JSON.stringify({
          caseCode,
          triageCategory: def.category,
          priority: def.priority,
          color: def.color,
        }),
      },
    });

    console.log(
      `✓ Created ${def.color} case: ${caseCode} | Patient: ${def.patientName} | Category: ${def.category} (Priority ${def.priority}) | Flags: ${ruleResult.matches.length}`,
    );
  }

  console.log('\n--- All 4 Triage Color Cases successfully created! ---');
}

main()
  .catch((e) => {
    console.error('Error creating cases:', e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
