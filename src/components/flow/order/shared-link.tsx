'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { Skeleton } from '@/components/ui/feedback';
import { api, ApiError } from '@/lib/api';
import { orderPath } from '@/lib/flow/old-links';
import { SEARCH_TEXT } from '@/lib/work/search-groups';

// ADR 0153: /o/<orderId> finds the order's thread and opens its order page. Someone who may not open it gets the same
// "not found" as a thread link they may not open.

export function SharedOrderLink({ orderId }: { orderId: string }) {
  const router = useRouter();
  const q = useQuery({
    queryKey: ['flow', 'order-link', orderId],
    queryFn: () => api.request<{ projectId: string; orderId: string }>(`/flow/orders/${encodeURIComponent(orderId)}/link`),
    retry: (n, e) => !(e instanceof ApiError && (e.status === 403 || e.status === 404)) && n < 2,
  });
  useEffect(() => {
    if (q.data) router.replace(orderPath(q.data.projectId, { order: q.data.orderId }));
  }, [q.data, router]);

  if (q.isError) {
    const gone = q.error instanceof ApiError && (q.error.status === 403 || q.error.status === 404);
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-3 bg-surface p-6 text-center text-sm text-ink-2">
        <p>{gone ? SEARCH_TEXT.notFound : 'This order could not be loaded.'}</p>
        {!gone && (
          <button type="button" onClick={() => void q.refetch()} className="rounded-full border border-line bg-paper px-4 py-2">
            Try again
          </button>
        )}
      </div>
    );
  }
  return (
    <div aria-busy="true" aria-label="Opening the order" className="flex flex-col gap-3 p-5">
      <Skeleton className="h-8 w-64" />
      <Skeleton className="h-6 w-full" />
      <Skeleton className="h-72 w-full" />
    </div>
  );
}
