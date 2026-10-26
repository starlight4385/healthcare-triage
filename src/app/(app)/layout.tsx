import { redirect } from 'next/navigation';
import { getCurrentUser } from '@/lib/auth';
import { ROLES } from '@/lib/constants';
import { getShellCounts } from '@/server/queries';
import { navForRole } from '@/components/layout/nav-config';
import { DisclaimerBar, Sidebar, Topbar, type ShellUser } from '@/components/layout/shell';

/**
 * Authenticated application shell.
 *
 * Authorisation happens here, on the server, before any page renders. A role
 * without dashboard access never reaches a dashboard component at all — the
 * sidebar only decides what is *visible*, never what is *allowed*.
 */
export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await getCurrentUser();

  if (!user) redirect('/login');
  // Patients get the simplified portal, not the clinical workspace.
  if (user.roleKey === ROLES.PATIENT) redirect('/portal');

  const [counts] = await Promise.all([getShellCounts(user)]);
  const sections = navForRole(user.roleKey, user.capabilities);

  const shellUser: ShellUser = {
    id: user.id,
    fullName: user.fullName,
    email: user.email,
    roleKey: user.roleKey,
    facilityName: user.facilityName,
    designation: user.designation,
    capabilities: user.capabilities,
    isDemoUser: user.isDemoUser,
  };

  return (
    <div className="flex min-h-screen">
      <Sidebar counts={counts} sections={sections} />
      <div className="flex min-w-0 flex-1 flex-col">
        <DisclaimerBar />
        <Topbar user={shellUser} />
        <main className="min-w-0 flex-1 bg-transparent p-4 lg:p-8 flex justify-center">
          <div className="w-full max-w-[1440px] space-y-6">{children}</div>
        </main>
      </div>
    </div>
  );
}
