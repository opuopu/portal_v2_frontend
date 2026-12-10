'use client';

import Link from 'next/link';
import { InviteForm } from '@/components/team/invite-form';
import { PageHeader } from '@/components/ui/page';
import { useOrgTree } from '@/lib/org/org';

export default function InvitePage() {
  const { data, isLoading, isError } = useOrgTree();
  return (
    <section className="space-y-4">
      <p className="text-[13px]">
        <Link className="text-ink-2 underline underline-offset-4 hover:text-ink" href="/team">
          Back to Team
        </Link>
      </p>
      <PageHeader title="Invite a person" subtitle="The invite link works for 48 hours." />
      {isLoading && <p className="text-[14px] text-ink-2">Loading…</p>}
      {isError && <p className="text-late-text">Could not load the teams. Reload the page to try again.</p>}
      {data &&
        (data.me.canInvite ? (
          <InviteForm units={data.units} />
        ) : (
          <p className="text-[14px] text-ink-2">Only Heads and Deputies can invite people.</p>
        ))}
    </section>
  );
}
