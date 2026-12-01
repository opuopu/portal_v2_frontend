'use client';

import Link from 'next/link';
import { InviteForm } from '@/components/team/invite-form';
import { useOrgTree } from '@/lib/org/org';

export default function InvitePage() {
  const { data, isLoading, isError } = useOrgTree();
  return (
    <section className="space-y-6">
      <p className="text-[13px]">
        <Link className="underline underline-offset-4" href="/team">
          Back to Team
        </Link>
      </p>
      <h1>Invite a person</h1>
      {isLoading && <p className="text-muted-foreground">Loading…</p>}
      {isError && <p className="text-late-text">Could not load the teams. Reload the page to try again.</p>}
      {data &&
        (data.me.canInvite ? (
          <InviteForm units={data.units} />
        ) : (
          <p className="text-muted-foreground">Only Heads and Deputies can invite people.</p>
        ))}
    </section>
  );
}
