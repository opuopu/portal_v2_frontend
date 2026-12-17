'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { seesDashboard, seesSalesDesk, useAccess } from '@/lib/auth/access';
import { AdminDashboardScreen } from './admin-dashboard';
import { landingPath } from '@/lib/work/dashboard';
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
  member = null,
}: {
  /** A Lead also has the team summary (canSeeDashboard). */
  withSummary?: boolean;
  /** `?team=`: one of the Lead's teams. */
  team?: string | null;
  /** `?box=`: the list this page shows. */
  box?: string | null;
  /** `?member=`: one person's projects (a Lead). */
  member?: string | null;
}) {
  return withSummary ? <SalesLeadDashboard key={team ?? 'all'} team={team} box={box} member={member} /> : <SalesMemberDashboard box={box} />;
}

/**
 * /dashboard is the Sales My dashboard only (ADR 0093). There is no company Dashboard any more: the Super Admin and
 * everyone else are sent to their own home (My dashboard at /ops-desk, or My Work). Each page's route checks again.
 */
export function DashboardHome({ team, box, member }: { team?: string | null; box?: string | null; member?: string | null }) {
  const access = useAccess();
  const router = useRouter();
  const a = access.data;
  const sales = !!a && a.systemRole !== 'SUPER_ADMIN' && seesSalesDesk(a);
  const admin = a?.systemRole === 'SUPER_ADMIN';
  useEffect(() => {
    if (!access.isPending && !sales && !admin) router.replace(landingPath(a));
  }, [access.isPending, sales, admin, a, router]);
  if (admin) return <AdminDashboardScreen />;
  if (access.isPending || !sales) {
    return (
      <section className="w-full space-y-5">
        <TeamSummarySkeleton />
      </section>
    );
  }
  return <SalesDashboardScreen withSummary={seesDashboard(a)} team={team} box={box} member={member} />;
}
