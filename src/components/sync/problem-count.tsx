'use client';

import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import type { PageMeta, SyncIssue } from '@/lib/sync/types';

/** How many sheet rows are waiting. Nothing when none are. */
export function ProblemCountView({ count }: { count: number }) {
  if (count <= 0) return null;
  return (
    <span data-testid="problem-count" className="rounded-md border border-late-text px-2 py-0.5 text-[13px] text-late-text">
      {count} not imported
    </span>
  );
}

/** For people who may open the sheet problems; anyone else gets a 403 and sees nothing. */
export function ProblemCount() {
  const { data } = useQuery({
    queryKey: ['sync', 'problem-count'],
    queryFn: () => api.requestFull<SyncIssue[], PageMeta>('/sync-issues?limit=1&scope=main'),
    refetchInterval: 120_000,
    retry: false,
  });
  return <ProblemCountView count={data?.meta?.total ?? 0} />;
}
