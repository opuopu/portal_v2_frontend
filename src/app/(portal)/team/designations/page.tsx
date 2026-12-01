'use client';

import Link from 'next/link';
import { DesignationsAdmin } from '@/components/team/designations-admin';
import { useOrgTree } from '@/lib/org/org';

export default function DesignationsPage() {
  const { data, isLoading } = useOrgTree();
  return (
    <section className="space-y-6">
      <p className="text-[13px]">
        <Link className="underline underline-offset-4" href="/team">
          Back to Team
        </Link>
      </p>
      <h1>Designations</h1>
      {isLoading && <p className="text-muted-foreground">Loading…</p>}
      {data &&
        (data.me.canEditDesignations ? (
          <DesignationsAdmin />
        ) : (
          <p className="text-muted-foreground">Only a Super Admin can edit designations.</p>
        ))}
    </section>
  );
}
