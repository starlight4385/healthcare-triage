import { getCurrentUser } from '@/lib/auth';
import { IntakeWizard } from '@/components/intake/intake-wizard';

/**
 * PUBLIC PATIENT INTAKE — no sign-in required to open this page.
 *
 * The wizard itself is a client component. This server shell only resolves
 * whether a session is currently active, which the wizard surfaces as a small
 * operator note (a camp tablet is usually signed in as a health worker, and
 * without a session the API refuses to create a case).
 */
export const metadata = {
  title: 'Tell us your problem',
};

export default async function IntakePage() {
  const user = await getCurrentUser();

  return <IntakeWizard signedInName={user?.fullName ?? null} />;
}
