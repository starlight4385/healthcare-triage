import { redirect } from 'next/navigation';
import { getCurrentUser } from '@/lib/auth';
import { ROLE_LABELS, ROLES, type RoleKey } from '@/lib/constants';
import { ProfileEditor } from '@/components/account/profile-editor';

export const metadata = { title: 'Your profile' };

/**
 * Staff profile page — lives inside the clinical shell, so the sidebar and
 * topbar stay available. Patients are redirected to their own portal profile.
 */
export default async function ProfilePage() {
  const user = await getCurrentUser();
  if (!user) redirect('/login');
  if (user.roleKey === ROLES.PATIENT) redirect('/portal/profile');

  return (
    <div className="mx-auto w-full max-w-2xl">
      <div className="mb-6">
        <p className="eyebrow">Account</p>
        <h1 className="display-3 mt-2">Your profile</h1>
        <p className="mt-1.5 text-sm text-muted-foreground">
          Signed in as {ROLE_LABELS[user.roleKey as RoleKey]}
          {user.facilityName ? ` · ${user.facilityName}` : ''}. Changes are recorded in the audit
          log.
        </p>
      </div>
      <ProfileEditor />
    </div>
  );
}
