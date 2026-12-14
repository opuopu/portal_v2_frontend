'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { ErrorState, Skeleton } from '@/components/ui/feedback';
import { PageHeader } from '@/components/ui/page';
import { ApiError } from '@/lib/api';
import { cn } from '@/lib/utils';
import { fetchSalesBoard, salesBoardKey } from '@/lib/work/sales-board';
import { isNotSales } from '@/lib/work/sales-desk';
import { SalesBoardView } from './sales-board';
import { LOAD_FAILED, ring } from './sales-desk-rows';

// T-348 / ADR 0087 (was T-324, T-330, T-332): My dashboard of a Sales Lead (and a Sales Manager). The one Sales design
// (sales-board.tsx): the six cards over the teams they lead, then one row per team member; a row opens that member's
// projects, and the last row is the projects on profiles nobody holds (the cover view, with a link to Profiles).
// `?team=` narrows everything to one of the Lead's teams (the server refuses others). The Lead's own work is in My Work.

export function SalesLeadDashboard({
  team: firstTeam = null,
  box = null,
}: {
  /** `?team=`: one of the Lead's teams. */
  team?: string | null;
  /** `?box=`: the list to open first. */
  box?: string | null;
}) {
  const router = useRouter();
  const [team, setTeam] = useState<string | null>(firstTeam);
  const q = useQuery({
    queryKey: salesBoardKey(team),
    queryFn: () => fetchSalesBoard(team),
    staleTime: 30_000,
    placeholderData: keepPreviousData,
    retry: (count, e) => !(e instanceof ApiError) && count < 1,
  });
  const refused = q.isError && isNotSales(q.error);
  // A team this person does not lead (an old link): back to their own answer (state adjusted during render, not in an effect).
  if (refused && team) setTeam(null);
  // Not Sales at all: My Work.
  useEffect(() => {
    if (refused && !team) router.replace('/my-work');
  }, [refused, team, router]);
  const data = q.data;
  const teams = data?.teams ?? [];

  return (
    <div className="flex w-full flex-col gap-6" data-desk-scope="team">
      <PageHeader title="My dashboard" subtitle="Your team at a glance. Your own work is in My Work." />
      {refused ? (
        <p className="text-sm text-ink-2">Going to My Work…</p>
      ) : q.isError && !data ? (
        <ErrorState text={LOAD_FAILED} onRetry={() => void q.refetch()} />
      ) : !data ? (
        <div className="grid grid-cols-2 gap-4 md:grid-cols-3 xl:grid-cols-6" role="status" aria-label="Loading…" aria-busy="true">
          {Array.from({ length: 6 }, (_, i) => (
            <Skeleton key={i} className="h-[120px] rounded-2xl" />
          ))}
        </div>
      ) : (
        <>
          {teams.length > 1 && (
            <nav aria-label="Teams" className="flex flex-wrap gap-2">
              {[{ teamId: null as string | null, name: 'All my teams' }, ...teams].map((t) => {
                const on = team === t.teamId;
                return (
                  <button
                    key={t.teamId ?? 'all'}
                    type="button"
                    aria-pressed={on}
                    onClick={() => setTeam(t.teamId)}
                    className={cn('h-8 rounded-full px-3.5 text-[13px] font-medium', on ? 'bg-ink text-paper' : 'bg-paper text-ink-2 shadow-card hover:text-ink', ring)}
                  >
                    {t.name}
                  </button>
                );
              })}
            </nav>
          )}
          {/* Keyed by team so a new team starts on its member table. */}
          <SalesBoardView key={team ?? 'all'} data={data} firstBox={box} />
        </>
      )}
    </div>
  );
}
