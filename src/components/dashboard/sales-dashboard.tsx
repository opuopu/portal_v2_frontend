'use client';

import { seesDashboard, seesSalesDesk, useAccess } from '@/lib/auth/access';
import { Dashboard } from './dashboard';
import { SalesLeadDashboard } from './sales-lead-dashboard';
import { SalesMemberDashboard } from './sales-member-dashboard';
import { TeamSummarySkeleton } from './team-summary';

// T-324, T-330 (ADR 0069): My dashboard for Sales is a thin switch by role. A Lead or Sales Manager (canSeeDashboard,
// which brings the team summary) gets sales-lead-dashboard.tsx, a member sales-member-dashboard.tsx. The shared rows
// and boxes live in sales-desk-rows.tsx.

export type { SalesBoxKey } from './sales-desk-rows';

export function SalesDashboardScreen({
  withSummary = false,
  team = null,
  box = null,
}: {
  /** A Lead also has the team summary (canSeeDashboard). */
  withSummary?: boolean;
  /** `?team=`: one of the Lead's teams. */
  team?: string | null;
  /** `?box=`: the list to open first. */
  box?: string | null;
}) {
  return withSummary ? <SalesLeadDashboard team={team} box={box} /> : <SalesMemberDashboard box={box} />;
}

/**
 * /dashboard, by role: the company Dashboard for the Super Admin (and for anyone with no Sales desk), My dashboard
 * for Sales members and Leads. The access answer decides; each page's own route checks again.
 */
export function DashboardHome({ team, box }: { team?: string | null; box?: string | null }) {
  const access = useAccess();
  if (access.isPending) {
    return (
      <section className="mx-auto max-w-6xl space-y-5">
        <TeamSummarySkeleton />
      </section>
    );
  }
  const a = access.data;
  if (!a || a.systemRole === 'SUPER_ADMIN' || !seesSalesDesk(a)) return <Dashboard />;
  return <SalesDashboardScreen withSummary={seesDashboard(a)} team={team} box={box} />;
}
