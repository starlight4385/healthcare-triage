import 'server-only';
import { cache } from 'react';
import { prisma } from '@/lib/prisma';
import { parseJsonArray, parseJsonObject } from '@/lib/json';
import { ageBand, percent } from '@/lib/utils';
import {
  CASE_STATUS,
  OPEN_STATUSES,
  ROLES,
  TRIAGE_CATEGORY,
} from '@/lib/constants';
import type { AuthUser } from '@/lib/auth';

/**
 * SHARED READ LAYER
 * -----------------
 * One implementation of each read, used by BOTH the REST GET endpoints and the
 * server components that render pages. Keeping reads here means a dashboard and
 * its API endpoint can never disagree about a number, and facility scoping is
 * applied in exactly one place.
 */

export type CaseScope = 'facility' | 'all' | 'assigned' | 'patient';

export interface CaseListFilters {
  scope: CaseScope;
  userId: string;
  facilityId?: string | null;
  statuses?: string[];
  categories?: string[];
  search?: string;
  urgentOnly?: boolean;
  emergencyOnly?: boolean;
  opdOnly?: boolean;
  excludeEmergency?: boolean;
  awaitingInfo?: boolean;
  take?: number;
  skip?: number;
  sort?: 'recent' | 'priority' | 'oldest';
}

/**
 * Build the Prisma `where` clause for a case query, applying the scope the
 * caller's role is entitled to. Never trust a facility id from the client.
 */
function caseWhere(filters: CaseListFilters) {
  const where: Record<string, unknown> = {};

  if (filters.scope === 'assigned') {
    where.assignedToId = filters.userId;
  } else if (filters.scope === 'facility') {
    where.facilityId = filters.facilityId ?? '__none__';
  } else if (filters.scope === 'patient') {
    where.patient = { userId: filters.userId };
  }
  // scope 'all' adds no facility restriction (oversight/admin roles only).

  if (filters.statuses?.length) where.status = { in: filters.statuses };

  // Emergency vs OPD Triage separation:
  if (filters.urgentOnly || filters.emergencyOnly) {
    where.triageCategory = { in: [TRIAGE_CATEGORY.URGENT, TRIAGE_CATEGORY.ORANGE] };
  } else if (filters.opdOnly || filters.excludeEmergency) {
    if (filters.categories?.length) {
      const allowed = filters.categories.filter(
        (c) => c !== TRIAGE_CATEGORY.URGENT && c !== TRIAGE_CATEGORY.ORANGE,
      );
      where.triageCategory = {
        in: allowed.length ? allowed : [TRIAGE_CATEGORY.REVIEW, TRIAGE_CATEGORY.ROUTINE, TRIAGE_CATEGORY.REFERRAL],
      };
    } else {
      where.triageCategory = {
        in: [TRIAGE_CATEGORY.REVIEW, TRIAGE_CATEGORY.ROUTINE, TRIAGE_CATEGORY.REFERRAL],
      };
    }
  } else if (filters.categories?.length) {
    where.triageCategory = { in: filters.categories };
  }
  if (filters.awaitingInfo) where.status = CASE_STATUS.AWAITING_INFORMATION;

  if (filters.search) {
    const term = filters.search.trim();
    where.OR = [
      { caseCode: { contains: term } },
      { patient: { fullName: { contains: term } } },
      { chiefComplaint: { contains: term } },
    ];
  }

  return where;
}

const CASE_LIST_SELECT = {
  id: true,
  caseCode: true,
  status: true,
  workflowState: true,
  triageCategory: true,
  priority: true,
  preferredLanguage: true,
  chiefComplaint: true,
  createdAt: true,
  submittedAt: true,
  lastActivityAt: true,
  requiresInfo: true,
  patient: { select: { id: true, fullName: true, age: true, ageUnit: true, gender: true } },
  facility: { select: { id: true, name: true, type: true } },
  assignedTo: { select: { id: true, fullName: true, roleKey: true } },
  urgencyFlags: { select: { id: true, severity: true, isAcknowledged: true } },
} as const;

export async function listCases(filters: CaseListFilters) {
  const orderBy =
    filters.sort === 'priority'
      ? [{ triageCategory: 'asc' as const }, { lastActivityAt: 'desc' as const }]
      : filters.sort === 'oldest'
        ? [{ createdAt: 'asc' as const }]
        : [{ lastActivityAt: 'desc' as const }];

  const [rows, total] = await Promise.all([
    prisma.case.findMany({
      where: caseWhere(filters),
      orderBy: orderBy as never,
      take: filters.take ?? 50,
      skip: filters.skip ?? 0,
      select: CASE_LIST_SELECT,
    }),
    prisma.case.count({ where: caseWhere(filters) }),
  ]);

  // Urgent first, then by most recent activity — the queue order a reviewer wants.
  const priorityRank: Record<string, number> = { URGENT: 1, REFERRAL: 2, REVIEW: 3, ROUTINE: 4 };
  const sorted =
    filters.sort === 'recent' || !filters.sort
      ? [...rows].sort((a, b) => {
          const rank = (priorityRank[a.triageCategory] ?? 9) - (priorityRank[b.triageCategory] ?? 9);
          if (rank !== 0) return rank;
          return b.lastActivityAt.getTime() - a.lastActivityAt.getTime();
        })
      : rows;

  return { cases: sorted, total };
}

/** Full case workspace payload — everything the case detail page renders. */
export const getCaseDetail = cache(async (caseId: string) => {
  return prisma.case.findUnique({
    where: { id: caseId },
    include: {
      patient: { include: { user: { select: { id: true, email: true } } } },
      facility: true,
      createdBy: { select: { id: true, fullName: true, roleKey: true } },
      assignedTo: { select: { id: true, fullName: true, roleKey: true, designation: true } },
      consent: true,
      symptoms: {
        where: { isActive: true },
        orderBy: { createdAt: 'asc' },
        include: { verifiedBy: { select: { fullName: true } } },
      },
      timeline: { orderBy: [{ orderIndex: 'asc' }, { createdAt: 'asc' }] },
      reports: {
        orderBy: { createdAt: 'asc' },
        include: {
          ocrResult: { include: { verifiedBy: { select: { fullName: true } } } },
          uploadedBy: { select: { fullName: true, roleKey: true } },
        },
      },
      summaries: {
        where: { isCurrent: true },
        orderBy: { createdAt: 'desc' },
        include: {
          acceptedBy: { select: { fullName: true } },
          editedBy: { select: { fullName: true } },
        },
      },
      assessments: {
        orderBy: { createdAt: 'desc' },
        include: { assessedBy: { select: { fullName: true, roleKey: true } } },
      },
      urgencyFlags: {
        orderBy: [{ severity: 'asc' }, { createdAt: 'asc' }],
        include: { acknowledgedBy: { select: { fullName: true } } },
      },
      questions: { orderBy: { createdAt: 'asc' } },
      missingInfo: { orderBy: [{ importance: 'asc' }, { createdAt: 'asc' }] },
      reviews: {
        orderBy: { createdAt: 'asc' }, // oldest first: a review history reads chronologically
        include: { reviewer: { select: { fullName: true, roleKey: true, designation: true } } },
      },
      referrals: {
        orderBy: { createdAt: 'desc' },
        include: {
          toFacility: { select: { name: true, type: true, district: true } },
          fromFacility: { select: { name: true, type: true } },
          createdBy: { select: { fullName: true } },
          approvedBy: { select: { fullName: true } },
        },
      },
      followUps: {
        orderBy: { dueDate: 'asc' },
        include: {
          assignedTo: { select: { fullName: true } },
          completedBy: { select: { fullName: true } },
          createdBy: { select: { fullName: true } },
        },
      },
      auditLogs: {
        orderBy: { createdAt: 'desc' },
        take: 200,
        include: { actor: { select: { fullName: true, roleKey: true } } },
      },
    },
  });
});

export type CaseDetail = NonNullable<Awaited<ReturnType<typeof getCaseDetail>>>;

interface ShellCountsData {
  urgent: number;
  assigned: number;
  followUps: number;
  notifications: number;
}

const SHELL_COUNTS_TTL_MS = 60_000;
const shellCountsCache = new Map<string, { data: ShellCountsData; expiresAt: number }>();

export function clearShellCountsCache(userId?: string) {
  if (userId) {
    shellCountsCache.delete(userId);
  } else {
    shellCountsCache.clear();
  }
}

/** Compact count set used by the sidebar badges for every role. */
export const getShellCounts = cache(async (user: AuthUser): Promise<ShellCountsData> => {
  const cached = shellCountsCache.get(user.id);
  const now = Date.now();
  if (cached && cached.expiresAt > now) {
    return cached.data;
  }

  const scoped = !user.capabilities.includes('case:read:all');
  const facilityFilter = scoped ? { facilityId: user.facilityId ?? '__none__' } : {};

  const [urgent, assigned, followUps, notifications] = await Promise.all([
    prisma.case.count({
      where: {
        ...facilityFilter,
        triageCategory: { in: [TRIAGE_CATEGORY.URGENT, TRIAGE_CATEGORY.ORANGE] },
        status: { in: OPEN_STATUSES },
      },
    }),
    prisma.case.count({ where: { assignedToId: user.id, status: { in: OPEN_STATUSES } } }),
    prisma.followUp.count({
      where: {
        ...(scoped ? { facilityId: user.facilityId ?? '__none__' } : {}),
        status: { in: ['SCHEDULED', 'DUE'] },
      },
    }),
    prisma.notification.count({
      where: { isRead: false, OR: [{ userId: user.id }, { roleKey: user.roleKey }] },
    }),
  ]);

  const result = { urgent, assigned, followUps, notifications };
  shellCountsCache.set(user.id, { data: result, expiresAt: now + SHELL_COUNTS_TTL_MS });
  return result;
});

// ------------------------------------------------------------- dashboards --

async function statusCounts(where: Record<string, unknown>) {
  const rows = await prisma.case.groupBy({
    by: ['status'],
    where,
    _count: { _all: true },
  });
  const map: Record<string, number> = {};
  for (const row of rows) map[row.status] = row._count._all;
  return map;
}

export async function getHealthWorkerSummary(user: AuthUser) {
  const facilityId = user.facilityId ?? '__none__';

  const [statuses, categories, todaysCount, followUpsCount] = await Promise.all([
    statusCounts({ facilityId }),
    prisma.case.groupBy({ by: ['triageCategory'], where: { facilityId }, _count: { _all: true } }),
    prisma.case.count({
      where: { facilityId, createdAt: { gte: startOfToday() } },
    }),
    prisma.followUp.count({
      where: { facilityId, status: { in: ['SCHEDULED', 'DUE'] } },
    }),
  ]);

  const categoryMap: Record<string, number> = {};
  for (const row of categories) categoryMap[row.triageCategory] = row._count._all;

  const newCases = (statuses[CASE_STATUS.NEW] ?? 0) + (statuses[CASE_STATUS.PROCESSING] ?? 0);
  const urgentFlags =
    (categoryMap[TRIAGE_CATEGORY.URGENT] ?? 0) + (categoryMap[TRIAGE_CATEGORY.ORANGE] ?? 0);

  return {
    cards: {
      newCases,
      waitingForReview: statuses[CASE_STATUS.READY_FOR_REVIEW] ?? 0,
      urgentFlags,
      awaitingInformation: statuses[CASE_STATUS.AWAITING_INFORMATION] ?? 0,
      followUps: followUpsCount,
      submittedToday: todaysCount,
    },
    statuses,
    categories: categoryMap,
  };
}

export async function getHealthWorkerUrgentCases(facilityId: string) {
  return prisma.case.findMany({
    where: {
      facilityId,
      triageCategory: { in: [TRIAGE_CATEGORY.URGENT, TRIAGE_CATEGORY.ORANGE] },
      status: { in: OPEN_STATUSES },
    },
    orderBy: { lastActivityAt: 'desc' },
    take: 6,
    select: CASE_LIST_SELECT,
  });
}

export async function getHealthWorkerReadyForReview(facilityId: string) {
  return prisma.case.findMany({
    where: {
      facilityId,
      status: CASE_STATUS.READY_FOR_REVIEW,
      triageCategory: { notIn: [TRIAGE_CATEGORY.URGENT, TRIAGE_CATEGORY.ORANGE] },
    },
    orderBy: { lastActivityAt: 'desc' },
    take: 8,
    select: CASE_LIST_SELECT,
  });
}

export async function getFacilityFollowUps(facilityId: string, take = 5) {
  return prisma.followUp.findMany({
    where: { facilityId, status: { in: ['SCHEDULED', 'DUE'] } },
    orderBy: { dueDate: 'asc' },
    take,
    include: { case: { select: { id: true, caseCode: true, patient: { select: { fullName: true } } } } },
  });
}

export async function getHealthWorkerDashboard(user: AuthUser) {
  const facilityId = user.facilityId ?? '__none__';

  const [summary, urgentCases, readyForReview, followUps] = await Promise.all([
    getHealthWorkerSummary(user),
    getHealthWorkerUrgentCases(facilityId),
    getHealthWorkerReadyForReview(facilityId),
    getFacilityFollowUps(facilityId, 5),
  ]);

  return {
    cards: summary.cards,
    statuses: summary.statuses,
    categories: summary.categories,
    urgentCases,
    readyForReview,
    upcomingFollowUps: followUps,
  };
}

export async function getNurseSummary(user: AuthUser) {
  const facilityId = user.facilityId ?? '__none__';

  const [statuses, categories, assignedCount, followUpsCount] = await Promise.all([
    statusCounts({ facilityId }),
    prisma.case.groupBy({
      by: ['triageCategory'],
      where: { facilityId, status: { in: OPEN_STATUSES } },
      _count: { _all: true },
    }),
    prisma.case.count({
      where: { assignedToId: user.id, status: { in: OPEN_STATUSES } },
    }),
    prisma.followUp.count({
      where: { facilityId, status: { in: ['SCHEDULED', 'DUE'] } },
    }),
  ]);

  const catMap: Record<string, number> = {};
  for (const row of categories) catMap[row.triageCategory] = row._count._all;

  const urgentFlags = (catMap[TRIAGE_CATEGORY.URGENT] ?? 0) + (catMap[TRIAGE_CATEGORY.ORANGE] ?? 0);

  return {
    cards: {
      assigned: assignedCount,
      pendingReviews: statuses[CASE_STATUS.UNDER_NURSE_REVIEW] ?? 0,
      urgentFlags,
      missingInformation: statuses[CASE_STATUS.AWAITING_INFORMATION] ?? 0,
      forwardedToDoctor: statuses[CASE_STATUS.UNDER_DOCTOR_REVIEW] ?? 0,
      followUps: followUpsCount,
    },
  };
}

export async function getNurseAssignedCases(userId: string) {
  return prisma.case.findMany({
    where: { assignedToId: userId, status: { in: OPEN_STATUSES } },
    orderBy: { lastActivityAt: 'desc' },
    take: 8,
    select: CASE_LIST_SELECT,
  });
}

export async function getNurseUrgentCases(facilityId: string) {
  return prisma.case.findMany({
    where: {
      facilityId,
      status: { in: OPEN_STATUSES },
      triageCategory: { in: [TRIAGE_CATEGORY.URGENT, TRIAGE_CATEGORY.ORANGE] },
    },
    orderBy: { lastActivityAt: 'desc' },
    take: 8,
    select: CASE_LIST_SELECT,
  });
}

export async function getNurseMissingInfoCases(facilityId: string) {
  return prisma.case.findMany({
    where: { facilityId, status: CASE_STATUS.AWAITING_INFORMATION },
    orderBy: { lastActivityAt: 'desc' },
    take: 6,
    select: CASE_LIST_SELECT,
  });
}

export async function getNurseDashboard(user: AuthUser) {
  const facilityId = user.facilityId ?? '__none__';

  const [summary, assigned, urgent, missingInfo, followUps] = await Promise.all([
    getNurseSummary(user),
    getNurseAssignedCases(user.id),
    getNurseUrgentCases(facilityId),
    getNurseMissingInfoCases(facilityId),
    getFacilityFollowUps(facilityId, 5),
  ]);

  return {
    cards: summary.cards,
    assigned,
    urgent,
    missingInfo,
    upcomingFollowUps: followUps,
  };
}

export async function getDoctorSummary(user: AuthUser) {
  const facilityId = user.facilityId ?? '__none__';

  const [statuses, categories, referralsCount, followUpsCount, completed] = await Promise.all([
    statusCounts({ facilityId }),
    prisma.case.groupBy({
      by: ['triageCategory'],
      where: { facilityId, status: { in: OPEN_STATUSES } },
      _count: { _all: true },
    }),
    prisma.referral.count({ where: { fromFacilityId: facilityId } }),
    prisma.followUp.count({ where: { facilityId, status: { in: ['SCHEDULED', 'DUE'] } } }),
    prisma.case.count({
      where: { facilityId, status: { in: [CASE_STATUS.CLOSED, CASE_STATUS.CONTINUE_AT_FACILITY] } },
    }),
  ]);

  const catMap: Record<string, number> = {};
  for (const row of categories) catMap[row.triageCategory] = row._count._all;

  const awaitingReview =
    (statuses[CASE_STATUS.UNDER_DOCTOR_REVIEW] ?? 0) + (statuses[CASE_STATUS.READY_FOR_REVIEW] ?? 0);
  const urgent = (catMap[TRIAGE_CATEGORY.URGENT] ?? 0) + (catMap[TRIAGE_CATEGORY.ORANGE] ?? 0);

  return {
    cards: {
      awaitingReview,
      urgent,
      referrals: referralsCount,
      followUps: followUpsCount,
      completedReviews: completed,
    },
  };
}

export async function getDoctorAwaitingReviewCases(facilityId: string) {
  return prisma.case.findMany({
    where: {
      facilityId,
      status: { in: [CASE_STATUS.UNDER_DOCTOR_REVIEW, CASE_STATUS.READY_FOR_REVIEW] },
      triageCategory: { notIn: [TRIAGE_CATEGORY.URGENT, TRIAGE_CATEGORY.ORANGE] },
    },
    orderBy: { lastActivityAt: 'desc' },
    take: 10,
    select: CASE_LIST_SELECT,
  });
}

export async function getDoctorUrgentCases(facilityId: string) {
  return prisma.case.findMany({
    where: {
      facilityId,
      status: { in: OPEN_STATUSES },
      triageCategory: { in: [TRIAGE_CATEGORY.URGENT, TRIAGE_CATEGORY.ORANGE] },
    },
    orderBy: { lastActivityAt: 'desc' },
    take: 8,
    select: CASE_LIST_SELECT,
  });
}

export async function getDoctorReferrals(facilityId: string) {
  return prisma.referral.findMany({
    where: { fromFacilityId: facilityId },
    orderBy: { createdAt: 'desc' },
    take: 6,
    include: {
      case: { select: { id: true, caseCode: true, patient: { select: { fullName: true } } } },
      toFacility: { select: { name: true } },
    },
  });
}

export async function getDoctorDashboard(user: AuthUser) {
  const facilityId = user.facilityId ?? '__none__';

  const [summary, awaitingReview, urgent, referrals, followUps] = await Promise.all([
    getDoctorSummary(user),
    getDoctorAwaitingReviewCases(facilityId),
    getDoctorUrgentCases(facilityId),
    getDoctorReferrals(facilityId),
    getFacilityFollowUps(facilityId, 6),
  ]);

  return {
    cards: summary.cards,
    awaitingReview,
    urgent,
    referrals,
    followUps,
  };
}

/**
 * Medical officer analytics.
 * Aggregation happens over a minimal field set only — no patient identifiers
 * are ever selected here, so the analytics surface cannot leak personal data
 * (spec section 8: "Do not expose unnecessary patient details in analytics").
 */
export async function getMedicalOfficerDashboard(user: AuthUser, days = 30) {
  const scoped = !user.capabilities.includes('case:read:all');
  const where: Record<string, unknown> = scoped ? { facilityId: user.facilityId ?? '__none__' } : {};
  const since = new Date(Date.now() - days * 86_400_000);

  // Group case counts to compute total, pending, and urgent in a single query
  const [caseGroups, today, referralCount, followUpCount, rows, facilities] =
    await Promise.all([
      prisma.case.groupBy({
        by: ['status', 'triageCategory'],
        where,
        _count: { _all: true },
      }),
      prisma.case.count({ where: { ...where, createdAt: { gte: startOfToday() } } }),
      prisma.referral.count({ where: scoped ? { fromFacilityId: user.facilityId ?? '__none__' } : {} }),
      prisma.followUp.count({
        where: { ...(scoped ? { facilityId: user.facilityId ?? '__none__' } : {}), status: { in: ['SCHEDULED', 'DUE'] } },
      }),
      prisma.case.findMany({
        where: { ...where, createdAt: { gte: since } },
        select: {
          id: true,
          status: true,
          triageCategory: true,
          preferredLanguage: true,
          createdAt: true,
          facility: { select: { id: true, name: true, type: true } },
          patient: { select: { age: true, ageUnit: true } },
          reviews: { select: { createdAt: true, stage: true } },
        },
      }),
      prisma.facility.findMany({
        where: { isActive: true },
        select: { id: true, name: true, type: true },
        orderBy: { name: 'asc' },
      }),
    ]);

  let total = 0;
  let pending = 0;
  let urgent = 0;
  const pendingStatuses = new Set<string>([
    CASE_STATUS.READY_FOR_REVIEW,
    CASE_STATUS.UNDER_NURSE_REVIEW,
    CASE_STATUS.UNDER_DOCTOR_REVIEW,
  ]);
  const urgentCategories = new Set<string>([TRIAGE_CATEGORY.URGENT, TRIAGE_CATEGORY.ORANGE]);
  const openStatuses = new Set<string>(OPEN_STATUSES);

  for (const group of caseGroups) {
    const count = group._count._all;
    total += count;
    if (pendingStatuses.has(group.status)) {
      pending += count;
    }
    if (urgentCategories.has(group.triageCategory) && openStatuses.has(group.status)) {
      urgent += count;
    }
  }

  // --- aggregations -------------------------------------------------------
  const byCategory: Record<string, number> = {};
  const byLanguage: Record<string, number> = {};
  const byFacility: Record<string, number> = {};
  const byAge: Record<string, number> = {};
  const byDay: Record<string, number> = {};

  for (const row of rows) {
    byCategory[row.triageCategory] = (byCategory[row.triageCategory] ?? 0) + 1;
    byLanguage[row.preferredLanguage] = (byLanguage[row.preferredLanguage] ?? 0) + 1;
    byFacility[row.facility.name] = (byFacility[row.facility.name] ?? 0) + 1;
    const band = ageBand(row.patient.ageUnit === 'months' && row.patient.age ? 0 : row.patient.age);
    byAge[band] = (byAge[band] ?? 0) + 1;
    const day = row.createdAt.toISOString().slice(0, 10);
    byDay[day] = (byDay[day] ?? 0) + 1;
  }

  // Average time from case creation to the first recorded review.
  const reviewDurations: number[] = [];
  for (const row of rows) {
    if (row.reviews.length === 0) continue;
    const first = row.reviews.reduce((min, r) => (r.createdAt < min ? r.createdAt : min), row.reviews[0].createdAt);
    reviewDurations.push((first.getTime() - row.createdAt.getTime()) / 60_000);
  }
  const avgReviewMinutes =
    reviewDurations.length > 0
      ? Math.round(reviewDurations.reduce((a, b) => a + b, 0) / reviewDurations.length)
      : null;

  const daySeries = Array.from({ length: days }, (_, i) => {
    const date = new Date(Date.now() - (days - 1 - i) * 86_400_000);
    const key = date.toISOString().slice(0, 10);
    return {
      label: date.toLocaleDateString('en-IN', { day: '2-digit', month: 'short' }),
      value: byDay[key] ?? 0,
    };
  });

  // Referral trend, bucketed by week, from completed referrals.
  const referralRows = await prisma.referral.findMany({
    where: {
      ...(scoped ? { fromFacilityId: user.facilityId ?? '__none__' } : {}),
      createdAt: { gte: since },
    },
    select: { createdAt: true, urgency: true, status: true },
  });
  const referralByWeek: Record<string, number> = {};
  for (const r of referralRows) {
    const weekStart = new Date(r.createdAt);
    weekStart.setDate(weekStart.getDate() - weekStart.getDay());
    const key = weekStart.toLocaleDateString('en-IN', { day: '2-digit', month: 'short' });
    referralByWeek[key] = (referralByWeek[key] ?? 0) + 1;
  }

  const facilityWorkload = facilities.map((f) => ({
    id: f.id,
    name: f.name,
    type: f.type,
    cases: byFacility[f.name] ?? 0,
  }));

  return {
    cards: {
      total,
      today,
      pending,
      urgent,
      referrals: referralCount,
      followUps: followUpCount,
      avgReviewMinutes,
      facilityCount: facilities.length,
    },
    byCategory,
    byLanguage,
    byAge,
    byFacility,
    daySeries,
    referralTrend: Object.entries(referralByWeek).map(([label, value]) => ({ label, value })),
    facilityWorkload: facilityWorkload.sort((a, b) => b.cases - a.cases),
    urgentShare: percent(urgent, total),
  };
}

export async function getAdminDashboard() {
  const [userStats, facilitiesByType, caseStats, auditToday] = await Promise.all([
    prisma.user.groupBy({
      by: ['isActive', 'roleKey'],
      _count: { _all: true },
    }),
    prisma.facility.groupBy({
      by: ['type'],
      _count: { _all: true },
    }),
    prisma.case.groupBy({
      by: ['status'],
      _count: { _all: true },
    }),
    prisma.auditLog.count({ where: { createdAt: { gte: startOfToday() } } }),
  ]);

  let users = 0;
  let activeUsers = 0;
  const byRole: Record<string, number> = {};
  for (const row of userStats) {
    users += row._count._all;
    if (row.isActive) activeUsers += row._count._all;
    byRole[row.roleKey] = (byRole[row.roleKey] ?? 0) + row._count._all;
  }

  let facilities = 0;
  const byFacilityType: Record<string, number> = {};
  for (const row of facilitiesByType) {
    facilities += row._count._all;
    byFacilityType[row.type] = row._count._all;
  }

  let cases = 0;
  let closedCases = 0;
  for (const row of caseStats) {
    cases += row._count._all;
    if (row.status === CASE_STATUS.CLOSED) {
      closedCases += row._count._all;
    }
  }

  return {
    cards: { users, activeUsers, facilities, cases, closedCases, auditToday },
    byRole,
    byFacilityType,
  };
}

/** Upcoming follow-ups across the caller's scope, for the follow-up worklist. */
export async function listFollowUps(user: AuthUser, statuses: string[] = ['SCHEDULED', 'DUE']) {
  const scoped = !user.capabilities.includes('case:read:all');
  return prisma.followUp.findMany({
    where: {
      ...(scoped ? { facilityId: user.facilityId ?? '__none__' } : {}),
      status: { in: statuses },
    },
    orderBy: { dueDate: 'asc' },
    include: {
      case: {
        select: {
          id: true,
          caseCode: true,
          triageCategory: true,
          status: true,
          patient: { select: { fullName: true, age: true, phone: true } },
        },
      },
      assignedTo: { select: { fullName: true } },
      facility: { select: { name: true } },
    },
  });
}

export async function listReferrals(user: AuthUser, statuses?: string[]) {
  const scoped = !user.capabilities.includes('case:read:all');
  return prisma.referral.findMany({
    where: {
      ...(scoped ? { fromFacilityId: user.facilityId ?? '__none__' } : {}),
      ...(statuses?.length ? { status: { in: statuses } } : {}),
    },
    orderBy: { createdAt: 'desc' },
    include: {
      case: {
        select: {
          id: true,
          caseCode: true,
          triageCategory: true,
          patient: { select: { fullName: true, age: true } },
        },
      },
      fromFacility: { select: { name: true } },
      toFacility: { select: { name: true, district: true } },
      createdBy: { select: { fullName: true } },
      approvedBy: { select: { fullName: true } },
    },
  });
}

export async function listNotifications(user: AuthUser, unreadOnly = false) {
  return prisma.notification.findMany({
    where: {
      OR: [{ userId: user.id }, { roleKey: user.roleKey }],
      ...(unreadOnly ? { isRead: false } : {}),
    },
    orderBy: { createdAt: 'desc' },
    take: 100,
    include: { case: { select: { id: true, caseCode: true } } },
  });
}

export async function listPatients(user: AuthUser, search?: string) {
  const scoped = !user.capabilities.includes('case:read:all');
  return prisma.patient.findMany({
    where: {
      ...(scoped ? { facilityId: user.facilityId ?? '__none__' } : {}),
      ...(search ? { fullName: { contains: search } } : {}),
    },
    orderBy: { createdAt: 'desc' },
    take: 100,
    include: {
      _count: { select: { cases: true } },
      cases: {
        orderBy: { createdAt: 'desc' },
        take: 1,
        select: { id: true, caseCode: true, status: true, triageCategory: true, createdAt: true },
      },
    },
  });
}

export async function listReports(user: AuthUser) {
  const scoped = !user.capabilities.includes('case:read:all');
  return prisma.uploadedReport.findMany({
    where: scoped
      ? { case: { facilityId: user.facilityId ?? '__none__' } }
      : {},
    orderBy: { createdAt: 'desc' },
    take: 100,
    include: {
      case: {
        select: { id: true, caseCode: true, patient: { select: { fullName: true } } },
      },
      uploadedBy: { select: { fullName: true } },
      ocrResult: { select: { status: true, pageCount: true, processedAt: true } },
    },
  });
}

/** Parsed helper: the current AI summary plus its structured payload. */
export function resolveCurrentSummary(caseRecord: CaseDetail) {
  const summary = caseRecord.summaries.find((s) => s.kind === 'CASE_SUMMARY') ?? null;
  if (!summary) return null;
  return {
    ...summary,
    content: parseJsonObject<Record<string, unknown>>(summary.contentJson),
    safetyViolations: parseJsonArray<{ reason: string; excerpt: string }>(
      parseJsonObject<{ safetyViolations?: unknown }>(summary.contentJson).safetyViolations
        ? JSON.stringify(
            parseJsonObject<{ safetyViolations: unknown }>(summary.contentJson).safetyViolations,
          )
        : '[]',
    ),
  };
}

export function startOfToday(): Date {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  return d;
}

export const ROLE_OPTIONS = Object.values(ROLES);

import {
  TRIAGE_COLOR_META,
  type GeminiTriageColorResult,
  type TriageColorCode,
} from '@/services/geminiService';

export function resolveCurrentTriageColor(caseRecord: CaseDetail): GeminiTriageColorResult {
  const summary = caseRecord.summaries.find((s) => s.kind === 'TRIAGE_COLOR');
  if (summary) {
    try {
      const parsed = parseJsonObject(summary.contentJson) as unknown as GeminiTriageColorResult;
      if (parsed?.color && TRIAGE_COLOR_META[parsed.color as TriageColorCode]) {
        return parsed;
      }
    } catch {
      // fallback
    }
  }

  let color: TriageColorCode = 'YELLOW';
  if (caseRecord.triageCategory === 'URGENT' || caseRecord.priority === 1) color = 'RED';
  else if (caseRecord.triageCategory === 'ORANGE' || caseRecord.priority === 2) color = 'ORANGE';
  else if (caseRecord.triageCategory === 'REVIEW' || caseRecord.priority === 3) color = 'YELLOW';
  else if (caseRecord.triageCategory === 'ROUTINE' || caseRecord.priority === 4) color = 'GREEN';
  else if (caseRecord.triageCategory === 'REFERRAL' || caseRecord.priority >= 5) color = 'BLUE';

  const meta = TRIAGE_COLOR_META[color];
  return {
    color,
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
    rationale: `Acuity color aligned with active workflow category (${caseRecord.triageCategory}).`,
    recommendedResponseTime: meta.defaultResponseTime,
    generatedAt: caseRecord.createdAt.toISOString(),
    model: 'triage-scale-heuristic',
  };
}
