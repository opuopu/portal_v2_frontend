'use client';

import { useRouter } from 'next/navigation';
import { useEffect } from 'react';
import { EmptyState, ErrorState } from '@/components/ui/feedback';
import { PageHeader } from '@/components/ui/page';
import type { ApiClient } from '@/lib/api';
import { isDashboardForbidden, scopeLine, useTeamDashboard } from '@/lib/work/dashboard';
import { seesOpsDesk, useAccess } from '@/lib/auth/access';
import { OpsDeskLinks, TeamSummary, TeamSummarySkeleton } from './team-summary';

/**
 * T-322: /dashboard. For the Super Admin it is the company dashboard, team by team in one table per side;
 * for Sales leads and managers it is the Sales desk with a card per team. Someone with no dashboard goes to My Work.
 */
export function Dashboard({ client }: { client?: ApiClient } = {}) {
  const q = useTeamDashboard({ client });
  const access = useAccess();
  const router = useRouter();
  const forbidden = q.isError && isDashboardForbidden(q.error);
  useEffect(() => {
    if (forbidden) router.replace('/my-work');
  }, [forbidden, router]);

  const data = q.data;
  const company = data?.scope === 'ALL';
  // Until the answer is in, the title is the neutral one; an Operation lead opening this page keeps it too.
  const title = !data || company || data.teams.some((t) => t.side !== 'SALES') ? 'Dashboard' : 'Sales desk';
  return (
    <section className="w-full max-w-6xl space-y-5">
      <PageHeader title={title} subtitle={data ? (company ? 'The whole company, team by team.' : scopeLine(data)) : 'Your teams at a glance.'} />
      {forbidden ? (
        <p className="text-sm text-ink-2">Going to My Work…</p>
      ) : q.isError ? (
        <ErrorState text="The dashboard could not be loaded." onRetry={() => void q.refetch()} />
      ) : !data ? (
        <TeamSummarySkeleton />
      ) : data.teams.length === 0 ? (
        <div className="rounded-xl bg-paper shadow-card">
          <EmptyState text="No teams to show yet." />
        </div>
      ) : (
        <OpsDeskLinks.Provider value={access.data ? seesOpsDesk(access.data) : true}>
          <TeamSummary data={data} layout={company ? 'table' : 'cards'} />
        </OpsDeskLinks.Provider>
      )}
    </section>
  );
}
