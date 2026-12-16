'use client';

import { use } from 'react';
import { TeamStructure } from '@/components/team/team-structure';
import { TeamTabs } from '@/components/team/team-tabs';
import { AddUnit } from '@/components/team/unit-actions';
import { PageHeader } from '@/components/ui/page';
import { ApiError } from '@/lib/api';
import { useTeamView } from '@/lib/org/org';

const ADMIN_SUBTITLE = 'Departments, sub-departments and teams, and who leads them.';
const SUBTITLE = 'Departments, service lines and teams, and who leads them.';

export default function TeamPage({ searchParams }: { searchParams?: Promise<{ unit?: string }> }) {
  // T-322: the dashboard's Manpower figure links here with ?unit=<team id>.
  const unit = searchParams ? use(searchParams).unit : undefined;
  const { data, isLoading, isError, error } = useTeamView();
  const me = data?.me;
  const noAccess = isError && error instanceof ApiError && error.status === 403;
  const kinds = data ? (['SALES', 'OPERATION', 'BDT'] as const).filter((k) => !data.units.some((u) => u.departmentKind === k)) : [];
  if (noAccess) {
    return (
      <section className="space-y-4">
        <PageHeader title="Team" />
        <p className="text-[14px] text-ink-2">The Team page is for Team Leaders, Managers, Heads and admins. Ask your leader if you need to see your team.</p>
      </section>
    );
  }
  return (
    <section className="space-y-4">
      <PageHeader title="Team" subtitle={me?.canCreateDepartment ? ADMIN_SUBTITLE : SUBTITLE} actions={me?.canCreateDepartment && kinds.length > 0 ? <AddUnit type="DEPARTMENT" kinds={[...kinds]} /> : undefined} />
      <TeamTabs me={me} current="structure" />
      {isLoading && <p className="text-[14px] text-ink-2">Loading…</p>}
      {isError && <p className="text-late-text">Could not load the team. Reload the page to try again.</p>}
      {data && data.units.length === 0 && <p className="text-[14px] text-ink-2">No departments yet. A Super Admin creates the first department.</p>}
      {data && data.units.length > 0 && <TeamStructure data={data} initialUnit={unit} />}
    </section>
  );
}
