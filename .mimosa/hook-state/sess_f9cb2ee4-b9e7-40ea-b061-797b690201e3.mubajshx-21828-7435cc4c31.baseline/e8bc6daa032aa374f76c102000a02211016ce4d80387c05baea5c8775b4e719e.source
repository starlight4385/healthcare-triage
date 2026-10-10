import { Building2, CheckCircle2, MapPin, PieChart, SlidersHorizontal, XCircle } from 'lucide-react';
import { prisma } from '@/lib/prisma';
import { getCurrentUser } from '@/lib/auth';
import { Card, CardContent, Panel } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { BarChart, type Datum } from '@/components/ui/charts';
import { StatCard, SectionHeading } from '@/components/ui/stat-card';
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
import {
  CreateFacilityDialog,
  FacilityRowActions,
  type AdminFacilityRow,
} from '@/components/admin/facility-admin';
import { FilterSelect } from '@/components/dashboard/worklist-controls';
import { NotPermitted } from '@/components/dashboard/shared';
import {
  FACILITY_LEVELS,
  FACILITY_TYPES,
  FACILITY_TYPE_LABELS,
  type FacilityType,
  type ToneKey,
} from '@/lib/constants';

export const metadata = { title: 'Facilities' };

/**
 * FACILITY ADMINISTRATION
 * ----------------------
 * Every facility in the deployment with its case count, plus the type
 * distribution. The chart answers the question "what kind of health settings
 * does this deployment actually serve?" — useful when tuning triage rules for a
 * campus clinic versus a district hospital.
 */

/** Where each facility type sits in the care pathway — its identity colour. */
const TYPE_TONE: Record<string, ToneKey> = {
  GOVERNMENT_HOSPITAL: 'referral',
  PHC: 'review',
  CAMPUS_CLINIC: 'new',
  INDUSTRIAL_HEALTH_UNIT: 'processing',
  COMPANY_CLINIC: 'indigo',
  PUBLIC_HEALTH_CAMP: 'followup',
};

const LEVEL_TONE: Record<string, ToneKey> = {
  PRIMARY: 'routine',
  SECONDARY: 'review',
  TERTIARY: 'referral',
};

export default async function FacilitiesPage({
  searchParams,
}: {
  searchParams: Promise<{ type?: string | string[]; active?: string | string[] }>;
}) {
  const user = await getCurrentUser();
  if (!user) return null;

  if (!user.capabilities.includes('facility:manage')) {
    return <NotPermitted capability="facility:manage" />;
  }

  const params = await searchParams;
  const first = (value: string | string[] | undefined) =>
    (Array.isArray(value) ? value[0] : value)?.trim() ?? '';
  const typeParam = first(params.type);
  const typeFilter = (Object.values(FACILITY_TYPES) as string[]).includes(typeParam) ? typeParam : '';
  const activeParam = first(params.active);

  const [facilities, typeCounts] = await Promise.all([
    prisma.facility.findMany({
      where: {
        ...(typeFilter ? { type: typeFilter } : {}),
        ...(activeParam === 'true' ? { isActive: true } : activeParam === 'false' ? { isActive: false } : {}),
      },
      orderBy: [{ isActive: 'desc' }, { name: 'asc' }],
      select: {
        id: true,
        code: true,
        name: true,
        type: true,
        level: true,
        district: true,
        state: true,
        address: true,
        contactPhone: true,
        contactEmail: true,
        isActive: true,
        _count: { select: { cases: true, users: true } },
      },
    }),
    prisma.facility.groupBy({ by: ['type'], _count: { _all: true } }),
  ]);

  const rows: AdminFacilityRow[] = facilities.map((facility) => ({
    id: facility.id,
    code: facility.code,
    name: facility.name,
    type: facility.type,
    level: facility.level,
    district: facility.district,
    state: facility.state,
    address: facility.address,
    contactPhone: facility.contactPhone,
    contactEmail: facility.contactEmail,
    isActive: facility.isActive,
  }));

  const distribution: Datum[] = typeCounts
    .map((row) => ({
      label: FACILITY_TYPE_LABELS[row.type as FacilityType] ?? row.type,
      value: row._count._all,
    }))
    .sort((a, b) => b.value - a.value);

  const activeCount = rows.filter((row) => row.isActive).length;
  const totalCases = facilities.reduce((sum, facility) => sum + facility._count.cases, 0);
  const filtered = Boolean(typeFilter || activeParam);

  return (
    <div className="space-y-5">
      <SectionHeading
        eyebrow="Administration"
        title="Facilities"
        description={`${rows.length} facilit${rows.length === 1 ? 'y' : 'ies'} shown · ${activeCount} active. Facilities route every case, referral and follow-up in the deployment.`}
        action={<CreateFacilityDialog />}
      />

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          label="Facilities"
          value={rows.length}
          hint="Matching the current filters"
          icon={<Building2 />}
          tone="indigo"
        />
        <StatCard
          label="Active"
          value={activeCount}
          hint="Available for new cases"
          icon={<CheckCircle2 />}
          tone="routine"
        />
        <StatCard
          label="Inactive"
          value={rows.length - activeCount}
          hint="History kept, not offered"
          icon={<XCircle />}
          tone="closed"
        />
        <StatCard
          label="Cases recorded"
          value={totalCases}
          hint="Across the facilities shown"
          icon={<PieChart />}
          tone="new"
        />
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Panel
          title="Facility type distribution"
          hint="How many facilities of each type are registered."
          icon={<PieChart />}
        >
          <BarChart data={distribution} unit="facilities" emptyLabel="No facilities registered" />
        </Panel>

        <Panel
          title="Filters"
          hint="Applied on the server, so a filtered list can be bookmarked or shared."
          icon={<SlidersHorizontal />}
        >
          <div className="grid gap-3 sm:grid-cols-2">
            <FilterSelect
              paramName="type"
              value={typeFilter}
              label="Filter by facility type"
              allLabel="All types"
              options={(Object.keys(FACILITY_TYPE_LABELS) as FacilityType[]).map((type) => ({
                value: type,
                label: FACILITY_TYPE_LABELS[type],
              }))}
            />
            <FilterSelect
              paramName="active"
              value={['true', 'false'].includes(activeParam) ? activeParam : ''}
              label="Filter by active state"
              allLabel="Active and inactive"
              options={[
                { value: 'true', label: 'Active only' },
                { value: 'false', label: 'Inactive only' },
              ]}
            />
          </div>
          <p className="mt-3.5 text-[11px] leading-relaxed text-muted-foreground">
            Facility levels follow the configured pathway (
            {Object.values(FACILITY_LEVELS).join(', ').toLowerCase()}). A facility code is immutable in
            meaning: renaming a facility is safe, but reusing a retired code would attach new cases to
            an old identity.
          </p>
        </Panel>
      </div>

      <TableFrame>
        <Table>
          <TableHeader sticky>
            <TableRow>
              <TableHead>Facility</TableHead>
              <TableHead>Code</TableHead>
              <TableHead>Type</TableHead>
              <TableHead>Level</TableHead>
              <TableHead>District / state</TableHead>
              <TableHead>Contact</TableHead>
              <TableHead numeric>Cases</TableHead>
              <TableHead numeric>Users</TableHead>
              <TableHead>Status</TableHead>
              <TableHead className="text-right">Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.length === 0 ? (
              <TableEmpty
                colSpan={10}
                icon={<Building2 className="size-5" />}
                title={filtered ? 'No facilities match' : 'No facilities registered'}
              >
                {filtered
                  ? 'Clear the filters to see every registered facility, or add the one you are looking for.'
                  : 'Add the first facility with the button above. Every case, referral and follow-up is routed through a facility.'}
              </TableEmpty>
            ) : (
              rows.map((row) => {
                const record = facilities.find((facility) => facility.id === row.id);
                return (
                  <TableRow key={row.id} className={row.isActive ? undefined : 'opacity-60'}>
                    <TableCell>
                      <span className="flex items-center gap-2.5">
                        <span
                          aria-hidden
                          className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground ring-1 ring-inset ring-border"
                        >
                          <Building2 className="size-4" />
                        </span>
                        <span className="min-w-0">
                          <span className="block truncate text-sm font-medium">{row.name}</span>
                          {row.district || row.state ? (
                            <span className="mt-0.5 flex items-center gap-1 text-[11px] text-muted-foreground">
                              <MapPin className="size-3" aria-hidden />
                              {[row.district, row.state].filter(Boolean).join(', ')}
                            </span>
                          ) : null}
                        </span>
                      </span>
                    </TableCell>
                    <TableCell>
                      <span className="rounded-md bg-muted px-1.5 py-0.5 font-mono text-[11px] font-medium ring-1 ring-inset ring-border">
                        {row.code}
                      </span>
                    </TableCell>
                    <TableCell>
                      <Badge tone={TYPE_TONE[row.type] ?? 'neutral'} dot>
                        {FACILITY_TYPE_LABELS[row.type as FacilityType] ?? row.type}
                      </Badge>
                    </TableCell>
                    <TableCell>
                      <Badge tone={LEVEL_TONE[row.level] ?? 'neutral'}>{row.level.toLowerCase()}</Badge>
                    </TableCell>
                    <TableCell className="text-xs text-muted-foreground">
                      {[row.district, row.state].filter(Boolean).join(', ') || '—'}
                    </TableCell>
                    <TableCell className="text-xs text-muted-foreground">
                      {row.contactPhone ? <span className="block">{row.contactPhone}</span> : null}
                      {row.contactEmail ? <span className="block">{row.contactEmail}</span> : null}
                      {!row.contactPhone && !row.contactEmail ? '—' : null}
                    </TableCell>
                    <TableCell numeric className="text-sm">
                      {record?._count.cases ?? 0}
                    </TableCell>
                    <TableCell numeric className="text-sm">
                      {record?._count.users ?? 0}
                    </TableCell>
                    <TableCell>
                      <Badge tone={row.isActive ? 'routine' : 'closed'} dot>
                        {row.isActive ? 'Active' : 'Inactive'}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-right">
                      <FacilityRowActions facility={row} />
                    </TableCell>
                  </TableRow>
                );
              })
            )}
          </TableBody>
        </Table>
      </TableFrame>

      <Card>
        <CardContent className="p-4">
          <p className="text-xs leading-relaxed text-muted-foreground">
            Facility codes are validated against the uppercase pattern{' '}
            <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-[11px] text-foreground ring-1 ring-inset ring-border">
              ^[A-Z0-9-]+$
            </code>{' '}
            in the form and again on the server, and a duplicate code is refused with a conflict message.
          </p>
        </CardContent>
      </Card>
    </div>
  );
}
