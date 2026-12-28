'use client';

import { useInfiniteQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { formatDateTime } from '@/lib/ops/types';
import { logAction, type ProfileLogRow } from '@/lib/profiles';
import { EmptyCard } from '@/components/ui/feedback';
import { ListFooter } from '@/components/work/list-footer';

const LIMIT = 20;

/** ADR 0048: who added, renamed, removed, moved or deleted a profile, and when. One team, or the whole page. */
export function ProfileLog({ teamId }: { teamId?: string }) {
  const log = useInfiniteQuery({
    queryKey: ['profile-log', teamId ?? 'all'],
    initialPageParam: '',
    queryFn: ({ pageParam }) => {
      const q = new URLSearchParams({ limit: String(LIMIT) });
      if (teamId) q.set('teamId', teamId);
      if (pageParam) q.set('cursor', pageParam);
      return api.requestFull<ProfileLogRow[], { nextCursor: string | null }>(`/profiles/log?${q}`);
    },
    getNextPageParam: (last) => last.meta?.nextCursor ?? undefined,
  });
  const rows = log.data?.pages.flatMap((p) => p.data ?? []) ?? [];

  return (
    <section className="space-y-3" aria-label="Profile log">
      <div className="flex flex-wrap items-baseline gap-x-3">
        <h2>Profile log</h2>
        <p className="text-sm text-ink-2">Who added, renamed, moved, removed or deleted a profile</p>
      </div>
      {log.isError && rows.length === 0 && <p className="text-late-text">Could not load the log. Reload the page to try again.</p>}
      {log.isSuccess && rows.length === 0 && <EmptyCard text="No profile changes yet." />}
      {rows.length > 0 && (
        <ul className="divide-y divide-line rounded-xl bg-paper shadow-card">
          {rows.map((r) => (
            <li key={r.id} className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 px-4 py-3 text-sm">
              <span>
                <span className="font-medium">{r.name ?? 'A profile'}</span> {logAction(r)}
              </span>
              <span className="text-xs text-ink-2">
                {r.actorName ?? 'STA PORTAL'}, {formatDateTime(r.createdAt)}
              </span>
            </li>
          ))}
        </ul>
      )}
      <ListFooter hasMore={!!log.hasNextPage} loading={log.isFetchingNextPage || log.isPending} failed={log.isError && rows.length > 0} onMore={() => void log.fetchNextPage()} />
    </section>
  );
}
