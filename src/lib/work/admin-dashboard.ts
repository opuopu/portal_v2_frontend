'use client';

// ADR 0098: the Super Admin's dashboard (GET /work/admin-dashboard). Every number is the size of the list it opens.
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import type { SideFilterState } from './side-filters';

export type AdminCounts = {
  running: number;
  delivered: number;
  late: number;
  atRisk: number;
  openIssues: number;
  waitingOnOps: number;
  waitingOnSales: number;
  qcWaiting: number;
  needsSomeone: number;
};
export type AdminRow = AdminCounts & { teamId: string; teamName: string; parentId: string | null; parentName: string | null };
export type AdminDashboard = { month: string | null; lastSyncAt: string | null; totals: AdminCounts; operation: AdminRow[]; sales: AdminRow[]; noOperationTeam: number; noSalesTeam: number };

const LIST: Record<keyof AdminCounts, [path: string, params: Record<string, string>]> = {
  running: ['/projects', { status: 'open' }],
  delivered: ['/projects', { status: 'DELIVERED' }],
  late: ['/projects', { due: 'late' }],
  atRisk: ['/projects', { due: 'soon' }],
  waitingOnOps: ['/projects', { waiting: 'ops' }],
  waitingOnSales: ['/projects', { waiting: 'sales' }],
  openIssues: ['/issues', {}],
  qcWaiting: ['/ops-desk', { tab: 'qc' }],
  needsSomeone: ['/live-profiles', {}],
};

/** The list behind a number, with the same teams picked. Live profiles has no Operation side. */
export function adminHref(key: keyof AdminCounts, teams: { ops?: string[]; sales?: string[] }, extra: Record<string, string> = {}): string {
  const [path, params] = LIST[key];
  const sp = new URLSearchParams({ ...params, ...extra });
  if (teams.ops?.length && key !== 'needsSomeone') sp.set('ops', teams.ops.join(','));
  if (teams.sales?.length) sp.set('sales', teams.sales.join(','));
  const q = sp.toString().replace(/%2C/g, ',');
  return q ? `${path}?${q}` : path;
}

/** The teams that need a look first: late work, then everything waiting. */
export const worstFirst = (a: AdminRow, b: AdminRow): number =>
  b.late - a.late || b.waitingOnOps + b.waitingOnSales + b.qcWaiting + b.openIssues - (a.waitingOnOps + a.waitingOnSales + a.qcWaiting + a.openIssues) || a.teamName.localeCompare(b.teamName);

export const useAdminDashboard = (f: SideFilterState) =>
  useQuery({
    queryKey: ['work', 'admin-dashboard', f.key],
    queryFn: () => {
      const q = f.apply(new URLSearchParams()).toString();
      return api.request<AdminDashboard>(`/work/admin-dashboard${q ? `?${q}` : ''}`);
    },
    placeholderData: keepPreviousData,
    refetchInterval: 60_000,
    retry: false,
  });
