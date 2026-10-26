import { prisma } from '../src/lib/prisma';
import { TRIAGE_COLOR_META } from '../src/lib/triageColor';

async function main() {
  console.log('Seeding 5-Color Triage Test Cases...');

  const facility = await prisma.facility.findFirst({
    where: { code: 'PHC-BBSR' },
  });
  if (!facility) {
    throw new Error('PHC-BBSR facility not found');
  }

  const drMenon = await prisma.user.findFirst({
    where: { email: 'dr.menon@demo.triage' },
  });
  if (!drMenon) {
    throw new Error('Dr. Anjali Menon not found');
  }

  const casesData = [
    {
      code: 'CAS-0001',
      patientName: 'Vikram Sharma (🔴 Red — Immediate)',
      age: 58,
      gender: 'MALE',
      triageCategory: 'URGENT',
      priority: 1,
      color: 'RED' as const,
      chiefComplaint: 'Crushing retrosternal chest pain with left arm radiation and breathlessness',
      narrative: 'Sudden onset crushing chest pain radiating to left shoulder and jaw for 45 minutes. Associated with severe diaphoresis, dyspnea, and SpO2 88%. Past history of hypertension.',
      assignedToId: null, // Emergency Unit
      assignedRole: null,
      rationale: 'Acuity Level 1 (Immediate / Red): Life-threatening acute coronary syndrome presentation with severe pain and hypoxia. Routed directly to Emergency Unit (< 5 min).',
    },
    {
      code: 'CAS-0002',
      patientName: 'Priya Patel (🟠 Orange — Very Urgent)',
      age: 26,
      gender: 'FEMALE',
      triageCategory: 'ORANGE',
      priority: 2,
      color: 'ORANGE' as const,
      chiefComplaint: 'Acute severe right lower quadrant abdominal pain with fever and vomiting',
      narrative: 'Acute severe pain 9/10 localized to right iliac fossa developing over 6 hours with rebound tenderness, high fever 102.6°F, heart rate 122 bpm, and intractable bilious vomiting.',
      assignedToId: null, // Emergency Unit
      assignedRole: null,
      rationale: 'Acuity Level 2 (Very Urgent / Orange): High-risk surgical abdomen with severe localized peritonitis signs and hemodynamic tachycardia. Routed directly to Emergency Unit (< 15 min).',
    },
    {
      code: 'CAS-0003',
      patientName: 'Pooja Devi (🟡 Yellow — Urgent Review)',
      age: 34,
      gender: 'FEMALE',
      triageCategory: 'REVIEW',
      priority: 3,
      color: 'YELLOW' as const,
      chiefComplaint: 'Persistent high fever for 4 days with productive yellow sputum cough and chills',
      narrative: 'Intermittent moderate-to-high fever peaking at 101.4°F with productive purulent cough and chills. Physiologically stable, SpO2 96%, blood pressure 118/76 mmHg. No respiratory distress.',
      assignedToId: drMenon.id, // OPD Doctor Dr. Anjali Menon
      assignedRole: drMenon.roleKey,
      rationale: 'Acuity Level 3 (Urgent Review / Yellow): Serious lower respiratory tract infection requiring prompt clinician review (30–60 min) but physiologically stable. Routed to OPD Section (Dr. Anjali Menon).',
    },
    {
      code: 'CAS-0004',
      patientName: 'Ramesh Kumar (🟢 Green — Routine)',
      age: 42,
      gender: 'MALE',
      triageCategory: 'ROUTINE',
      priority: 4,
      color: 'GREEN' as const,
      chiefComplaint: 'Mild localized erythematous rash and pruritus on bilateral forearms for 3 days',
      narrative: 'Erythematous itchy patch after handling garden soil and plants. No facial swelling, normal breathing, vitals entirely normal (SpO2 99%, BP 122/80 mmHg). Walking comfortably.',
      assignedToId: drMenon.id, // OPD Doctor Dr. Anjali Menon
      assignedRole: drMenon.roleKey,
      rationale: 'Acuity Level 4 (Routine / Green): Mild localized non-urgent allergic contact dermatitis with completely stable vitals. Standard queue (within 4 hrs). Routed to OPD Section (Dr. Anjali Menon).',
    },
    {
      code: 'CAS-0005',
      patientName: 'Ananya Das (🔵 Blue — Referral)',
      age: 63,
      gender: 'FEMALE',
      triageCategory: 'REFERRAL',
      priority: 5,
      color: 'BLUE' as const,
      chiefComplaint: 'Chronic bilateral knee joint osteoarthritis requiring tertiary orthopedic referral',
      narrative: 'Progressive mechanical knee joint pain over 3 years limiting long-distance ambulation and stair climbing. Patient requests referral letter and specialist orthopedic consultation at District Hospital.',
      assignedToId: drMenon.id, // OPD Doctor Dr. Anjali Menon
      assignedRole: drMenon.roleKey,
      rationale: 'Acuity Level 5 (Referral / Blue): Non-urgent chronic degenerative joint disease suitable for elective tertiary specialist referral. Routed to OPD Section (Dr. Anjali Menon).',
    },
  ];

  for (const item of casesData) {
    const meta = TRIAGE_COLOR_META[item.color];
    const colorPayload = {
      color: item.color,
      colorLabel: meta.label,
      urgencyLevel: meta.level,
      colorHex: meta.hex,
      badgeClass: meta.badgeClass,
      dotClass: meta.dotClass,
      borderClass: meta.borderClass,
      defaultResponseTime: meta.defaultResponseTime,
      targetUnit: meta.targetUnit,
      assignedDoctor: meta.assignedDoctor,
      isEmergency: meta.isEmergency,
      rationale: item.rationale,
      recommendedResponseTime: meta.defaultResponseTime,
      model: 'gemini-3.8-flash',
    };

    const existingCase = await prisma.case.findUnique({
      where: { caseCode: item.code },
      include: { patient: true },
    });

    if (existingCase) {
      await prisma.patient.update({
        where: { id: existingCase.patientId },
        data: {
          fullName: item.patientName,
          age: item.age,
          gender: item.gender,
        },
      });

      await prisma.case.update({
        where: { id: existingCase.id },
        data: {
          triageCategory: item.triageCategory,
          priority: item.priority,
          assignedToId: item.assignedToId,
          assignedRole: item.assignedRole,
          chiefComplaint: item.chiefComplaint,
          patientNarrative: item.narrative,
          status: 'READY_FOR_REVIEW',
          workflowState: 'HEALTH_WORKER_REVIEW',
          lastActivityAt: new Date(),
        },
      });

      await prisma.aISummary.updateMany({
        where: { caseId: existingCase.id, kind: 'TRIAGE_COLOR' },
        data: { isCurrent: false },
      });

      await prisma.aISummary.create({
        data: {
          caseId: existingCase.id,
          kind: 'TRIAGE_COLOR',
          model: 'gemini-3.8-flash',
          promptVersion: 'v1',
          summaryText: item.rationale,
          contentJson: JSON.stringify(colorPayload),
          status: 'ACCEPTED',
          isCurrent: true,
          aiAssisted: true,
          humanReviewed: false,
        },
      });
      console.log(`Updated ${item.code} -> ${item.color} (${item.triageCategory}, Priority ${item.priority}, Unit: ${meta.targetUnit})`);
    } else {
      // Create new patient and case
      const newPatient = await prisma.patient.create({
        data: {
          patientCode: `PT-TEST-${item.code.slice(4)}`,
          fullName: item.patientName,
          age: item.age,
          ageUnit: 'years',
          gender: item.gender,
          facilityId: facility.id,
          preferredLanguage: 'en',
        },
      });

      const newCase = await prisma.case.create({
        data: {
          caseCode: item.code,
          patientId: newPatient.id,
          facilityId: facility.id,
          createdById: drMenon.id,
          createdVia: 'HEALTH_WORKER',
          workflowState: 'HEALTH_WORKER_REVIEW',
          status: 'READY_FOR_REVIEW',
          triageCategory: item.triageCategory,
          priority: item.priority,
          assignedToId: item.assignedToId,
          assignedRole: item.assignedRole,
          preferredLanguage: 'en',
          chiefComplaint: item.chiefComplaint,
          patientNarrative: item.narrative,
          originalLanguage: 'en',
          submittedAt: new Date(),
          lastActivityAt: new Date(),
        },
      });

      await prisma.consent.create({
        data: {
          caseId: newCase.id,
          given: true,
          givenByName: item.patientName,
          relationship: 'SELF',
          language: 'en',
          consentText: 'Test case intake consent acknowledged.',
          version: '1.0',
          checksum: 'test-consent-checksum',
        },
      });

      await prisma.aISummary.create({
        data: {
          caseId: newCase.id,
          kind: 'TRIAGE_COLOR',
          model: 'gemini-3.8-flash',
          promptVersion: 'v1',
          summaryText: item.rationale,
          contentJson: JSON.stringify(colorPayload),
          status: 'ACCEPTED',
          isCurrent: true,
          aiAssisted: true,
          humanReviewed: false,
        },
      });
      console.log(`Created ${item.code} -> ${item.color} (${item.triageCategory}, Priority ${item.priority}, Unit: ${meta.targetUnit})`);
    }
  }

  console.log('Finished seeding 5-color triage test cases successfully.');
}

main()
  .catch((err) => {
    console.error('Seeding error:', err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
