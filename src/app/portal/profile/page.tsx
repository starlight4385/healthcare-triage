import { ProfileEditor } from '@/components/account/profile-editor';

export const metadata = { title: 'My profile' };

/**
 * Patient profile — rendered inside the patient portal layout (calm,
 * single-column, disclaimer at top). Staff never reach it: the portal layout
 * redirects non-patients to the clinical shell.
 */
export default function PortalProfilePage() {
  return (
    <div className="space-y-5">
      <div>
        <p className="eyebrow">My account</p>
        <h1 className="display-3 mt-2">My profile</h1>
        <p className="mt-1.5 text-sm text-muted-foreground">
          These details fill your intake automatically. You can change them at any time.
        </p>
      </div>
      <ProfileEditor />
    </div>
  );
}
