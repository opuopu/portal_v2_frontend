'use client';

import { DesignationsAdmin } from '@/components/team/designations-admin';
import { TeamTabs } from '@/components/team/team-tabs';
import { PageHeader } from '@/components/ui/page';
import { useOrgTree } from '@/lib/org/org';

export default function DesignationsPage() {
  const { data, isLoading } = useOrgTree();
  return (
    <section className="flex flex-col gap-5">
      <PageHeader title="Team" subtitle="The job titles people can be given." />
      <TeamTabs me={data?.me} current="designations" />
      <h2 className="sr-only">Designations</h2>
      {isLoading && <p className="text-sm text-ink-2">Loading…</p>}
      {data &&
        (data.me.canEditDesignations ? (
          <DesignationsAdmin />
        ) : (
          <p className="text-sm text-ink-2">Only a Super Admin can edit designations.</p>
        ))}
    </section>
  );
}
