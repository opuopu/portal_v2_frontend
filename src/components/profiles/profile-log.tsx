'use client';

import { useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { formatDateTime, type PageMeta } from '@/lib/ops/types';
import { logAction, type ProfileLogRow } from '@/lib/profiles';
import { EmptyCard, ErrorState, Skeleton } from '@/components/ui/feedback';
import { Pager } from '@/components/pager';

const LIMIT = 20;

/**
 * ADR 0048: who added, renamed, removed, moved or deleted a profile, and when. One team, or the whole page.
 * ADR 0148: the last 60 days in numbered pages; older rows are deleted by the server.
 */
export function ProfileLog({ teamId }: { teamId?: string }) {
  const [page, setPage] = useState(1);
  const log = useQuery({
    queryKey: ['profile-log', teamId ?? 'all', page],
    placeholderData: keepPreviousData,
    queryFn: () => {
      const q = new URLSearchParams({ limit: String(LIMIT), page: String(page) });
      if (teamId) q.set('teamId', teamId);
      return api.requestFull<ProfileLogRow[], PageMeta>(`/profiles/log?${q}`);
    },
  });
  const rows = log.data?.data ?? [];

  return (
    <section className="space-y-3" aria-label="Profile log">
      <div className="flex flex-wrap items-baseline gap-x-3">
        <h2>Profile log</h2>
        <p className="text-sm text-ink-2">Who added, renamed, moved, removed or deleted a profile in the last 60 days</p>
      </div>
      {log.isPending && (
        <div aria-label="Loading the log" className="space-y-2">
          {Array.from({ length: 3 }, (_, i) => (
            <Skeleton key={i} className="h-11 w-full" />
          ))}
        </div>
      )}
      {log.isError && !log.data && <ErrorState text="Could not load the log." onRetry={() => void log.refetch()} />}
      {log.isSuccess && rows.length === 0 && <EmptyCard text="No profile changes in the last 60 days." />}
      {rows.length > 0 && (
        <ul className={`divide-y divide-line rounded-xl bg-paper shadow-card ${log.isPlaceholderData ? 'opacity-60' : ''}`}>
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
      <Pager label="Pages of the profile log" meta={log.data?.meta} onPage={setPage} />
    </section>
  );
}
