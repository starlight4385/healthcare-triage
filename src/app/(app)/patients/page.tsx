import Link from 'next/link';
import { Building2, FlaskConical, Languages, Users } from 'lucide-react';
import { prisma } from '@/lib/prisma';
import { getCurrentUser } from '@/lib/auth';
import { listPatients } from '@/server/queries';
import { Panel } from '@/components/ui/card';
import {
  Table,
  TableBody,
  TableCell,
  TableEmpty,
  TableFrame,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { CategoryBadge, StatusBadge } from '@/components/ui/domain-badges';
import { SearchForm } from '@/components/dashboard/worklist-controls';
import { NotPermitted } from '@/components/dashboard/shared';
import { SectionHeading } from '@/components/ui/stat-card';
import { formatDate, initials } from '@/lib/utils';
import { languageLabel } from '@/lib/constants';

export const metadata = { title: 'Patients' };

/**
 * PATIENT REGISTER
 * ----------------
 * The people behind the cases, limited to the caller's scope by `listPatients`.
 * A patient row is a route into their cases — the register exists so a health
 * worker can find someone who has come back to the clinic, not so anyone can
 * browse a population.
 *
 * The search term travels in the URL so a filtered register can be bookmarked
 * or shared, and it is applied on the server.
 */

export default async function PatientsPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string | string[] }>;
}) {
  const user = await getCurrentUser();
  if (!user) return null;

  if (!user.capabilities.includes('case:read:facility') && !user.capabilities.includes('case:read:all')) {
    return <NotPermitted capability="case:read:facility" />;
  }

  const params = await searchParams;
  const rawQuery = Array.isArray(params.q) ? params.q[0] : params.q;
  const search = (rawQuery ?? '').trim().slice(0, 120);

  const [patients, facilities] = await Promise.all([
    listPatients(user, search || undefined),
    prisma.facility.findMany({ select: { id: true, name: true }, orderBy: { name: 'asc' } }),
  ]);

  const facilityName = new Map(facilities.map((facility) => [facility.id, facility.name]));

  return (
    <div className="space-y-5">
      <SectionHeading
        eyebrow={`${user.facilityName ?? 'All facilities'} · Register`}
        title="Patients"
        description={`${patients.length} record${patients.length === 1 ? '' : 's'}${
          search ? ` matching “${search}”` : ''
        }. The register is limited to the facilities your role is allowed to see, and the search runs against that scope only.`}
        action={
          <SearchForm
            defaultValue={search}
            placeholder="Search by patient name"
            label="Search patients by name"
            className="w-full sm:w-80"
          />
        }
      />

      <TableFrame>
        <Table>
          <TableHeader sticky>
            <TableRow>
              <TableHead>Patient code</TableHead>
              <TableHead>Name</TableHead>
              <TableHead>Age / gender</TableHead>
              <TableHead>Language</TableHead>
              <TableHead>Facility</TableHead>
              <TableHead numeric>Cases</TableHead>
              <TableHead>Latest case</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {patients.length === 0 ? (
              <TableEmpty
                colSpan={7}
                icon={<Users className="size-5" />}
                title={search ? 'No patient matches that search' : 'No patient records yet'}
              >
                {search
                  ? 'Try a shorter search term, or clear the search to see the full register for your facility.'
                  : 'Patient records are created when a case is registered at intake.'}
              </TableEmpty>
            ) : (
              patients.map((patient) => {
                const latest = patient.cases[0];
                return (
                  <TableRow key={patient.id}>
                    <TableCell>
                      <span className="flex items-center gap-2.5">
                        <span
                          aria-hidden
                          className="flex size-9 shrink-0 items-center justify-center rounded-full bg-muted text-[0.6875rem] font-semibold text-muted-foreground ring-1 ring-inset ring-border"
                        >
                          {initials(patient.fullName)}
                        </span>
                        <span className="min-w-0">
                          <span className="block rounded-md bg-muted px-1.5 py-0.5 font-mono text-[11px] font-medium ring-1 ring-inset ring-border">
                            {patient.patientCode}
                          </span>
                          <span className="mt-1 block text-[11px] text-muted-foreground">
                            Registered {formatDate(patient.createdAt)}
                          </span>
                        </span>
                      </span>
                    </TableCell>
                    <TableCell className="text-sm">
                      {patient.fullName}
                      {patient.guardianName ? (
                        <span className="mt-0.5 block text-[11px] text-muted-foreground">
                          Guardian: {patient.guardianName}
                        </span>
                      ) : null}
                    </TableCell>
                    <TableCell className="text-sm">
                      {patient.age === null
                        ? '—'
                        : patient.ageUnit === 'months'
                          ? `${patient.age} months`
                          : `${patient.age} years`}
                      <span className="block text-xs text-muted-foreground">
                        {patient.gender
                          ? patient.gender.charAt(0) + patient.gender.slice(1).toLowerCase()
                          : 'Not recorded'}
                      </span>
                    </TableCell>
                    <TableCell className="text-sm">
                      <span className="flex items-center gap-1.5">
                        <Languages className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
                        {languageLabel(patient.preferredLanguage)}
                      </span>
                      <span className="mt-0.5 block text-xs text-muted-foreground">
                        {languageLabel(patient.preferredLanguage, true)}
                      </span>
                    </TableCell>
                    <TableCell className="text-xs">
                      {patient.facilityId ? (
                        <span className="flex items-center gap-1.5">
                          <Building2 className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
                          {facilityName.get(patient.facilityId) ?? '—'}
                        </span>
                      ) : (
                        <span className="text-muted-foreground">—</span>
                      )}
                    </TableCell>
                    <TableCell numeric className="text-sm">
                      {patient._count.cases}
                      <span className="mt-0.5 block text-[11px] text-muted-foreground">
                        {patient._count.cases === 1 ? 'case' : 'cases'}
                      </span>
                    </TableCell>
                    <TableCell>
                      {latest ? (
                        <>
                          <Link
                            href={`/cases/${latest.id}`}
                            className="font-mono text-xs font-semibold text-primary hover:underline"
                          >
                            {latest.caseCode}
                          </Link>
                          <span className="mt-1 flex flex-wrap items-center gap-1.5">
                            <CategoryBadge category={latest.triageCategory} />
                            <StatusBadge status={latest.status} />
                          </span>
                        </>
                      ) : (
                        <span className="text-xs text-muted-foreground">No cases yet</span>
                      )}
                    </TableCell>
                  </TableRow>
                );
              })
            )}
          </TableBody>
        </Table>
      </TableFrame>

      <Panel title="About this register" tone="muted" icon={<FlaskConical />}>
        <ul className="space-y-1.5 text-xs leading-relaxed text-muted-foreground">
          <li>
            All records in this prototype are synthetic. No real patient information is used anywhere in
            this deployment.
          </li>
          <li>
            The register is limited to the facilities your role is allowed to see, and the search runs on
            the server against that scope only — it cannot widen it.
          </li>
          <li>
            A patient row is a route into their cases. The clinical detail lives in the case workspace,
            where access rules are re-checked on every request.
          </li>
        </ul>
      </Panel>
    </div>
  );
}
