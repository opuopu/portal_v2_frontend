'use client';

import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Suspense } from 'react';
import { PageHeader } from '@/components/ui/page';
import { UsersList } from '@/components/users/users-list';
import { useOrgTree } from '@/lib/org/org';

function UsersContent() {
  const { data, isLoading, isError } = useOrgTree();
  const initialQuery = useSearchParams().get('q') ?? '';
  return (
    <>
      {isLoading && <p className="text-sm text-ink-2">Loading…</p>}
      {isError && <p className="text-sm text-late-text">Could not load this page. Reload to try again.</p>}
      {data &&
        (data.me.canListUsers ? (
          <UsersList me={data.me} units={data.units} initialQuery={initialQuery} />
        ) : (
          <p className="rounded-xl bg-paper shadow-card px-4 py-6 text-center text-sm text-ink-2">Only Heads and Deputies can see the people list.</p>
        ))}
    </>
  );
}

export default function UsersPage() {
  return (
    <section className="flex flex-col gap-5">
      <PageHeader
        title="People and access"
        subtitle="Search people, then block, delete, restore or set tool permissions from the row menu."
        actions={
          <Link className="text-[13px] font-medium text-brand underline-offset-4 hover:underline" href="/team">
            Back to Team
          </Link>
        }
      />
      <Suspense fallback={<p className="text-sm text-ink-2">Loading…</p>}>
        <UsersContent />
      </Suspense>
    </section>
  );
}
