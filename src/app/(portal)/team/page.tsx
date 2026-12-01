'use client';

import Link from 'next/link';
import { MyTeam } from '@/components/team/my-team';
import { OrgChart } from '@/components/team/org-chart';
import { AddUnit } from '@/components/team/unit-actions';
import { ApiError } from '@/lib/api';
import { useTeamView } from '@/lib/org/org';

export default function TeamPage() {
  const { data, isLoading, isError, error } = useTeamView();
  const me = data?.me;
  const noAccess = isError && error instanceof ApiError && error.status === 403;
  const kinds = data ? (['SALES', 'OPERATION', 'BDT'] as const).filter((k) => !data.units.some((u) => u.departmentKind === k)) : [];
  if (noAccess) {
    return (
      <section className="space-y-4">
        <h1>Team</h1>
        <p className="text-muted-foreground">The Team page is for Team Leaders, Managers, Heads and admins. Ask your leader if you need to see your team.</p>
      </section>
    );
  }
  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <div className="flex flex-wrap items-baseline gap-x-5 gap-y-1">
          <h1>Team</h1>
          {me?.canListUsers && (
            <Link className="text-[14px] text-ink-2 underline underline-offset-4" href="/users">
              People and access
            </Link>
          )}
          {me?.canEditDesignations && (
            <Link className="text-[14px] text-ink-2 underline underline-offset-4" href="/team/designations">
              Designations
            </Link>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {me?.canCreateDepartment && kinds.length > 0 && <AddUnit type="DEPARTMENT" kinds={[...kinds]} />}
        </div>
      </div>
      {isLoading && <p className="text-muted-foreground">Loading…</p>}
      {isError && <p className="text-late-text">Could not load the team. Reload the page to try again.</p>}
      {data && data.units.length === 0 && (
        <p className="text-muted-foreground">No departments yet. A Super Admin creates the first department.</p>
      )}
      {data && data.units.length > 0 && <OrgChart units={data.units} me={data.me} superAdmins={data.superAdmins} />}
      {data && <MyTeam data={data} />}
    </section>
  );
}
