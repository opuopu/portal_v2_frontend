'use client';

import { Suspense } from 'react';
import { useParams, useSearchParams } from 'next/navigation';
import { ThreadScreen } from '@/components/work/thread-screen';

function Thread() {
  const { id } = useParams<{ id: string }>();
  const params = useSearchParams();
  return <ThreadScreen key={id} projectId={id} item={params?.get('item') ?? null} from={params?.get('from') ?? null} />;
}

/** A project's thread opened from a My dashboard tab; Back returns to that tab. */
export default function ThreadPage() {
  return (
    <Suspense fallback={<p className="p-6 text-muted-foreground">Loading…</p>}>
      <Thread />
    </Suspense>
  );
}
