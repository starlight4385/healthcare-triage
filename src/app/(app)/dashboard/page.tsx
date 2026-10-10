import { redirect } from 'next/navigation';
import { getCurrentUser } from '@/lib/auth';
import { ROLES } from '@/lib/constants';
import { HealthWorkerDashboard } from '@/components/dashboard/health-worker-dashboard';
import { NurseDashboard } from '@/components/dashboard/nurse-dashboard';
import { DoctorDashboard } from '@/components/dashboard/doctor-dashboard';
import { MedicalOfficerDashboard } from '@/components/dashboard/medical-officer-dashboard';
import { AdminDashboard } from '@/components/dashboard/admin-dashboard';

export const metadata = { title: 'Dashboard' };

/**
 * ROLE DASHBOARD ROUTER
 * ---------------------
 * One route, five dashboards. The role is resolved on the server from the
 * session, so the browser cannot ask for a dashboard it is not entitled to —
 * each dashboard component also re-applies the facility scoping in its query.
 *
 * `?days=` only affects the medical officer's analytics window; it is clamped
 * here so a crafted query string cannot request an unbounded aggregation.
 */

const ALLOWED_WINDOWS = [7, 30, 90];

export default async function DashboardPage({
  searchParams,
}: {
  searchParams: Promise<{ days?: string | string[] }>;
}) {
  const user = await getCurrentUser();
  if (!user) redirect('/login');
  if (user.roleKey === ROLES.PATIENT) redirect('/portal');

  const params = await searchParams;
  const raw = Array.isArray(params.days) ? params.days[0] : params.days;
  const parsed = raw ? Number.parseInt(raw, 10) : Number.NaN;
  const days = ALLOWED_WINDOWS.includes(parsed) ? parsed : 30;

  switch (user.roleKey) {
    case ROLES.HEALTH_WORKER:
      return <HealthWorkerDashboard user={user} />;
    case ROLES.NURSE:
      return <NurseDashboard user={user} />;
    case ROLES.DOCTOR:
      return <DoctorDashboard user={user} />;
    case ROLES.MEDICAL_OFFICER:
      return <MedicalOfficerDashboard user={user} days={days} />;
    case ROLES.SYSTEM_ADMIN:
      return <AdminDashboard />;
    default:
      redirect('/dashboard');
  }
}
