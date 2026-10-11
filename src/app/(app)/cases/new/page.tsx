import Link from 'next/link';
import { redirect } from 'next/navigation';
import { ShieldOff } from 'lucide-react';

import { prisma } from '@/lib/prisma';
import { getCurrentUser } from '@/lib/auth';
import { can } from '@/lib/permissions';
import { NewCaseForm } from '@/components/case/new-case-form';
import { Panel } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { SectionHeading } from '@/components/ui/stat-card';
import type { FacilityOption } from '@/components/case/use-case-action';

/**
 * /cases/new — staff-facing intake.
 *
 * The page checks `case:create` before rendering the form; the API checks it
 * again on submit. Rendering is presentation, the API is the boundary.
 */

export default async function NewCasePage({
  searchParams,
}: {
  searchParams?: Promise<{ mode?: string }>;
}) {
  const params = searchParams ? await searchParams : undefined;
  const initialMode = params?.mode === 'voice' ? 'voice' : 'form';
  const user = await getCurrentUser();
  if (!user) redirect('/login');

  if (!can(user.capabilities, 'case:create')) {
    return (
      <div className="mx-auto max-w-2xl space-y-4">
        <SectionHeading title="New case" description="Staff-facing intake." />
        <Panel
          tone="danger"
          title="Your role cannot create cases"
          icon={<ShieldOff aria-hidden />}
          hint="This action requires the “Create patient cases” capability."
        >
          <p className="text-sm text-muted-foreground">
            Ask a system administrator to grant your role the <code>case:create</code> capability
            if you need to record cases. You can still read and review cases you are allowed to
            see.
          </p>
          <div className="mt-3">
            <Button asChild variant="outline">
              <Link href="/cases">Back to the triage queue</Link>
            </Button>
          </div>
        </Panel>
      </div>
    );
  }

  const canReadAll = user.capabilities.includes('case:read:all');
  const mayChooseFacility = canReadAll || !user.facilityId;
  const facilities = mayChooseFacility
    ? ((await prisma.facility.findMany({
        where: { isActive: true },
        select: { id: true, name: true, type: true, district: true },
        orderBy: { name: 'asc' },
      })) as FacilityOption[])
    : [];

  return (
    <div className="mx-auto max-w-4xl space-y-4">
      <SectionHeading
        title="New case"
        description="Record a case with the patient present, capture consent, and start AI-assisted processing."
      />
      <NewCaseForm
        staffName={user.fullName}
        staffRoleKey={user.roleKey}
        defaultFacilityId={user.facilityId}
        defaultFacilityName={user.facilityName}
        facilities={facilities}
        mayChooseFacility={mayChooseFacility}
        defaultLanguage={user.preferredLanguage}
        initialMode={initialMode}
      />
    </div>
  );
}

export const dynamic = 'force-dynamic';
