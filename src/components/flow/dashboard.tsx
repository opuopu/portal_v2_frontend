'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { Skeleton } from '@/components/ui/feedback';
import { homePath, useFlowRole } from '@/lib/flow/role';
import { AdminDashboard } from './admin-dashboard';
import { OpsLeaderDashboard, OpsManagerDashboard, OpsMemberDashboard } from './ops-screens';
import { EmptyState } from './parts';
import { SalesDashboard } from './sales-screens';

/** /dashboard: one address, one screen per role. BDT has no dashboard and goes to Profiles. */
export function DashboardScreen() {
  const { role, loading } = useFlowRole();
  const router = useRouter();
  useEffect(() => {
    if (role === 'BDT') router.replace(homePath(role));
  }, [role, router]);

  if (loading || role === 'BDT') {
    return (
      <div aria-busy="true" className="space-y-4">
        <Skeleton className="h-8 w-56" />
        <Skeleton className="h-44 w-full" />
        <Skeleton className="h-64 w-full" />
      </div>
    );
  }
  switch (role) {
    case 'SUPER_ADMIN':
    case 'VIEWER':
      return <AdminDashboard />;
    case 'OPS_MANAGER':
      return <OpsManagerDashboard />;
    case 'OPS_LEADER':
      return <OpsLeaderDashboard />;
    case 'OPS_MEMBER':
      return <OpsMemberDashboard />;
    case 'SALES_LEADER':
    case 'SALES_MEMBER':
      return <SalesDashboard />;
    default:
      return <EmptyState page title="You are not in a team yet" text="Ask the Super Admin to add you to a team." />;
  }
}
