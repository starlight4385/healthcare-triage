import 'server-only';
import { createHash } from 'node:crypto';
import { Prisma } from '@prisma/client';

import { prisma } from '@/lib/prisma';
import { requireCapability, requireUser } from '@/lib/auth';
import { applyTransition } from '@/lib/caseFlow';
import { recordAudit } from '@/lib/audit';
import { listCases, type CaseScope } from '@/server/queries';
import { createCaseSchema, listCasesQuerySchema } from '@/lib/validation';
import {
  AUDIT_ACTIONS,
  CASE_STATUS,
  ROLES,
  TRIAGE_CATEGORY,
  workflowState,
} from '@/lib/constants';
import {
  badRequest,
  created,
  forbidden,
  notFound,
  ok,
  parseBody,
  parseQuery,
  withApi,
  getClientIp,
  getUserAgent,
} from '@/lib/api';

/**
 * GET /api/cases — the triage queue.
 *
 * The scope is derived from the caller's capabilities, never from the query
 * string: `case:read:all` sees every facility, `case:read:facility` sees their
 * own, and a patient sees only their own cases.
 *
 * POST /api/cases — intake.
 *
 * A case is created together with its patient record and its consent row in one
 * transaction, then moved through SUBMIT_CASE and RECORD_CONSENT via
 * applyTransition — the only code path permitted to change the workflow state.
 */

/** Sequential, human-readable identifiers: TRI-2026-0001 / PT-2026-0001. */
async function nextCode(
  tx: Prisma.TransactionClient,
  kind: 'case' | 'patient',
): Promise<string> {
  const year = new Date().getFullYear();
  const prefix = `${kind === 'case' ? 'TRI' : 'PT'}-${year}-`;

  // Allocate from the HIGHEST existing number, never the row count: deleting a
  // record makes the two disagree, and a count-based code then collides with an
  // existing one (P2002 on caseCode/patientCode — seen as a 500 on submit).
  const rows =
    kind === 'case'
      ? await tx.case.findMany({
          where: { caseCode: { startsWith: prefix } },
          select: { caseCode: true },
        })
      : await tx.patient.findMany({
          where: { patientCode: { startsWith: prefix } },
          select: { patientCode: true },
        });

  const highest = rows.reduce((max, row) => {
    const value = 'caseCode' in row ? row.caseCode : row.patientCode;
    const suffix = Number.parseInt(value.slice(prefix.length), 10);
    return Number.isFinite(suffix) && suffix > max ? suffix : max;
  }, 0);

  return `${prefix}${String(highest + 1).padStart(4, '0')}`;
}

export const GET = withApi(async (request: Request) => {
  const user = await requireUser();
  const query = parseQuery(request, listCasesQuerySchema);

  const canReadAll = user.capabilities.includes('case:read:all');
  const canReadFacility = user.capabilities.includes('case:read:facility');

  let scope: CaseScope;
  let facilityId: string | null = user.facilityId;

  if (canReadAll) {
    if (query.facilityId) {
      scope = 'facility';
      facilityId = query.facilityId;
    } else {
      scope = 'all';
      facilityId = null;
    }
  } else if (canReadFacility) {
    scope = 'facility';
  } else {
    // Patients (and any role without a case-read capability) only ever see
    // their own cases.
    scope = 'patient';
  }

  // "Assigned to me" takes precedence over the default queue scope.
  if (query.mine === 'true') scope = 'assigned';

  const { cases, total } = await listCases({
    scope,
    userId: user.id,
    facilityId,
    statuses: query.status ? query.status.split(',').map((s) => s.trim()).filter(Boolean) : undefined,
    categories: query.category ? query.category.split(',').map((c) => c.trim()).filter(Boolean) : undefined,
    urgentOnly: query.urgentOnly === 'true',
    search: query.search,
    take: query.take,
    skip: query.skip,
    sort: query.sort,
  });

  return ok({ cases, total, scope });
});

export const POST = withApi(async (request: Request) => {
  const user = await requireCapability('case:create');
  const body = await parseBody(request, createCaseSchema);
  const ipAddress = getClientIp(request);
  const userAgent = getUserAgent(request);
  const canReadAll = user.capabilities.includes('case:read:all');

  // --- facility resolution -------------------------------------------------
  // Every case must belong to a facility: that is what routes it to the staff
  // who can see it. Normally the facility comes from the account. An account
  // with NO facility — a self-registered patient, or one an administrator has
  // not linked yet — may name the facility it is submitting to, otherwise a
  // walk-in patient could never open a case at all. Everyone else stays pinned
  // to their own facility.
  const facilityId = body.facilityId ?? user.facilityId;
  if (!facilityId) {
    throw badRequest(
      user.roleKey === ROLES.PATIENT
        ? 'Choose the health centre you are submitting this case to.'
        : 'A facility is required to create a case. Ask an administrator to link your account to a facility.',
    );
  }
  const mayChooseFacility = canReadAll || !user.facilityId;
  if (body.facilityId && body.facilityId !== user.facilityId && !mayChooseFacility) {
    throw forbidden('You can only create cases at your own facility.');
  }
  if (body.facilityId) {
    const facility = await prisma.facility.findUnique({
      where: { id: facilityId },
      select: { id: true, isActive: true },
    });
    if (!facility) throw badRequest('That facility does not exist.');
    if (!facility.isActive) throw badRequest('That facility is not active.');
  }

  // --- patient + case + consent, atomically --------------------------------
  const consentVersion = '1.0';
  const consentChecksum = createHash('sha256')
    .update(`${body.consent.consentText}${consentVersion}`)
    .digest('hex');

  const { caseRecord, patientName } = await prisma.$transaction(async (tx) => {
    const patientData = {
      fullName: body.patient.fullName,
      age: body.patient.age ?? null,
      ageUnit: body.patient.ageUnit,
      gender: body.patient.gender ?? null,
      phone: body.patient.phone ?? null,
      preferredLanguage: body.preferredLanguage,
      guardianName: body.patient.guardianName ?? null,
      relationship: body.patient.relationship ?? null,
      addressLine: body.patient.addressLine ?? null,
      village: body.patient.village ?? null,
      district: body.patient.district ?? null,
      state: body.patient.state ?? null,
      facilityId,
    };

    let patientId = body.patientId ?? null;
    let fullName = body.patient.fullName;

    if (patientId) {
      const existingPatient = await tx.patient.findUnique({ where: { id: patientId } });
      if (!existingPatient) throw notFound('That patient record could not be found.');
      if (!canReadAll && existingPatient.facilityId && existingPatient.facilityId !== facilityId) {
        throw forbidden('That patient record belongs to another facility.');
      }
      fullName = existingPatient.fullName;
    } else if (user.roleKey === ROLES.PATIENT) {
      // A patient creating their own case reuses (or creates) the patient row
      // linked to their account, so the case stays reachable from the portal.
      const linked = await tx.patient.findUnique({ where: { userId: user.id } });
      if (linked) {
        patientId = linked.id;
        fullName = linked.fullName;
        // Remember where this patient was first seen, so their next visit
        // pre-fills the facility instead of asking again.
        if (!linked.facilityId) {
          await tx.patient.update({ where: { id: linked.id }, data: { facilityId } });
        }
      } else {
        const newPatient = await tx.patient.create({
          data: { ...patientData, patientCode: await nextCode(tx, 'patient'), userId: user.id },
        });
        patientId = newPatient.id;
        fullName = newPatient.fullName;
      }
    } else {
      const newPatient = await tx.patient.create({
        data: { ...patientData, patientCode: await nextCode(tx, 'patient') },
      });
      patientId = newPatient.id;
      fullName = newPatient.fullName;
    }

    const createdCase = await tx.case.create({
      data: {
        caseCode: await nextCode(tx, 'case'),
        patientId,
        facilityId,
        createdById: user.id,
        createdVia: body.createdVia,
        // The only place workflowState/status are ever written directly: the
        // initial insert. Every later change goes through applyTransition().
        workflowState: workflowState.PATIENT_INPUT,
        status: CASE_STATUS.NEW,
        triageCategory: TRIAGE_CATEGORY.REVIEW,
        priority: 3,
        preferredLanguage: body.preferredLanguage,
        chiefComplaint: body.chiefComplaint ?? null,
        patientNarrative: body.patientNarrative,
        originalLanguage: body.preferredLanguage,
        lastActivityAt: new Date(),
      },
    });

    await tx.consent.create({
      data: {
        caseId: createdCase.id,
        given: true,
        givenByName: body.consent.givenByName,
        relationship: body.consent.relationship,
        language: body.consent.language,
        consentText: body.consent.consentText,
        version: consentVersion,
        checksum: consentChecksum,
        ipAddress,
        userAgent,
      },
    });

    return { caseRecord: createdCase, patientName: fullName };
  });

  // --- patient submits and consents in the same flow ------------------------
  await applyTransition({
    caseId: caseRecord.id,
    transitionId: 'SUBMIT_CASE',
    actor: user,
    ipAddress,
    userAgent,
  });

  const consented = await applyTransition({
    caseId: caseRecord.id,
    transitionId: 'RECORD_CONSENT',
    actor: user,
    notes: `Consent given by ${body.consent.givenByName} (${body.consent.relationship}).`,
    ipAddress,
    userAgent,
  });

  await prisma.case.update({
    where: { id: caseRecord.id },
    data: { submittedAt: new Date() },
  });

  await recordAudit({
    caseId: caseRecord.id,
    actor: { id: user.id, name: user.fullName, role: user.roleKey },
    action: AUDIT_ACTIONS.CASE_CREATED,
    entityType: 'Case',
    entityId: caseRecord.id,
    summary: `Case ${caseRecord.caseCode} created for ${patientName}`,
    newValue: {
      caseCode: caseRecord.caseCode,
      status: CASE_STATUS.NEW,
      workflowState: workflowState.PATIENT_INPUT,
      facilityId,
      createdVia: body.createdVia,
    },
    metadata: { patientId: caseRecord.patientId, preferredLanguage: body.preferredLanguage },
    ipAddress,
    userAgent,
  });

  await recordAudit({
    caseId: caseRecord.id,
    actor: { id: user.id, name: user.fullName, role: user.roleKey },
    action: AUDIT_ACTIONS.CONSENT_RECORDED,
    entityType: 'Consent',
    entityId: caseRecord.id,
    summary: `Consent recorded for case ${caseRecord.caseCode} (version ${consentVersion})`,
    newValue: {
      given: true,
      givenByName: body.consent.givenByName,
      relationship: body.consent.relationship,
      language: body.consent.language,
      version: consentVersion,
      checksum: consentChecksum,
    },
    ipAddress,
    userAgent,
  });

  return created({
    case: {
      id: caseRecord.id,
      caseCode: caseRecord.caseCode,
      status: consented.toStatus,
      workflowState: consented.toState,
      triageCategory: caseRecord.triageCategory,
      priority: caseRecord.priority,
      facilityId: caseRecord.facilityId,
      patientId: caseRecord.patientId,
      preferredLanguage: caseRecord.preferredLanguage,
      createdAt: caseRecord.createdAt,
    },
  });
});

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
