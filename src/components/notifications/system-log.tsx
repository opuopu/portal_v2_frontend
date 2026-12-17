'use client';

import { useInfiniteQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { CircleCheck } from 'lucide-react';
import { SyncTitle } from '@/components/sync/sync-tabs';
import { niceWhen } from '@/lib/when';
import { EmptyCard, ErrorState } from '@/components/ui/feedback';
import { ListFooter } from '@/components/work/list-footer';
import type { AppNotification } from '@/lib/realtime/notifications';

// ADR 0047 (T-218): technical notices (job failed, sheet sync failed) for Super Admins only. They never show in
// Activity, the bell or the counts.

type Payload = Record<string, unknown>;
const str = (p: Payload, k: string) => (typeof p[k] === 'string' ? (p[k] as string) : '');

/** One plain line for a technical notice. */
export function systemLine(n: Pick<AppNotification, 'type' | 'payload'>): string {
  const p = (n.payload && typeof n.payload === 'object' ? n.payload : {}) as Payload;
  if (n.type === 'JOB_FAILED') return `Job "${str(p, 'jobName') || 'unknown'}" failed ${typeof p.failures === 'number' ? `${p.failures} times in a row` : 'again'}`;
  if (n.type === 'SYNC_ERROR') return `KAM sheet sync failed: ${str(p, 'message') || 'unknown error'}`;
  return n.type.replace(/_/g, ' ').toLowerCase();
}

export function SystemLog() {
  const list = useInfiniteQuery({
    queryKey: ['notifications', 'system'],
    initialPageParam: '',
    queryFn: ({ pageParam }) =>
      api.requestFull<AppNotification[], { nextCursor: string | null }>(`/notifications/system?limit=20${pageParam ? `&cursor=${encodeURIComponent(pageParam)}` : ''}`),
    getNextPageParam: (last) => last.meta?.nextCursor ?? undefined,
    retry: false,
  });
  const rows = list.data?.pages.flatMap((p) => p.data) ?? [];
  const forbidden = (list.error as { status?: number } | null)?.status === 403;
  return (
    <section className="w-full space-y-4">
      <SyncTitle title="System log" subtitle="Failed background jobs and failed sheet syncs. Only Super Admins see them." />
      {forbidden && <p className="text-sm text-ink-2">Only a Super Admin can see the system log.</p>}
      {list.isError && !forbidden && <ErrorState text="Could not load the system log." onRetry={() => void list.refetch()} />}
      {list.isSuccess && rows.length === 0 && <EmptyCard icon={CircleCheck} text="No system alerts." />}
      {rows.length > 0 && (
        <ul className="divide-y divide-line rounded-xl bg-paper shadow-card">
          {rows.map((n) => (
            <li key={n.id} className="flex items-start justify-between gap-4 px-4 py-3">
              <span className="min-w-0 text-sm text-ink">{systemLine(n)}</span>
              <time className="shrink-0 text-xs text-ink-3" dateTime={n.createdAt}>
                {niceWhen(n.createdAt)}
              </time>
            </li>
          ))}
        </ul>
      )}
      <ListFooter hasMore={!!list.hasNextPage} loading={list.isFetchingNextPage} failed={list.isFetchNextPageError} onMore={() => void list.fetchNextPage()} />
    </section>
  );
}
