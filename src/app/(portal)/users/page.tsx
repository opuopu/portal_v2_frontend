'use client';

import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Suspense } from 'react';
import { UsersList } from '@/components/users/users-list';
import { useOrgTree } from '@/lib/org/org';

function UsersContent() {
  const { data, isLoading, isError } = useOrgTree();
  const initialQuery = useSearchParams().get('q') ?? '';
  return (
    <>
      {isLoading && <p className="text-muted-foreground">Loading…</p>}
      {isError && <p className="text-late-text">Could not load this page. Reload to try again.</p>}
      {data &&
        (data.me.canListUsers ? (
          <UsersList me={data.me} units={data.units} initialQuery={initialQuery} />
        ) : (
          <p className="text-muted-foreground">Only Heads and Deputies can see the people list.</p>
        ))}
    </>
  );
}

export default function UsersPage() {
  return (
    <section className="space-y-6">
      <p className="text-[13px]">
        <Link className="underline underline-offset-4" href="/team">
          Back to Team
        </Link>
      </p>
      <h1>People and access</h1>
      <Suspense fallback={<p className="text-muted-foreground">Loading…</p>}>
        <UsersContent />
      </Suspense>
    </section>
  );
}
