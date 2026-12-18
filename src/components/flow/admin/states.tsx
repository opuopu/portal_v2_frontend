'use client';

import { Skeleton, ErrorState } from '@/components/ui/feedback';

/** The loading look of a page: a title, a wide card and a table. */
export function PageLoading() {
  return (
    <div aria-busy="true" role="status" aria-label="Loading" className="space-y-4">
      <Skeleton className="h-8 w-56" />
      <Skeleton className="h-40 w-full" />
      <Skeleton className="h-56 w-full" />
    </div>
  );
}

export function PageError({ text, onRetry }: { text: string; onRetry: () => void }) {
  return <ErrorState text={text} onRetry={onRetry} />;
}
