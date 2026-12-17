'use client';

// T-322: the team summary for Leads, Managers and the Super Admin (GET /work/dashboard).
import { useQuery } from '@tanstack/react-query';
import { api as defaultApi, ApiError, type ApiClient } from '@/lib/api';
import { seesMyDashboard, seesOpsDesk, seesSalesDesk, type Access } from '@/lib/auth/access';

export type DashboardSide = 'OPERATION' | 'SALES';
/** valueCents is whole cents; the server may send it as a number or as text. The totals are counted once per project, so they are never summed from the team rows here. */
export type DashboardCounts = { openProjects: number; runningIssues: number; manpower: number; unassigned: number; valueCents?: number | string | null };
export type DashboardTeam = DashboardCounts & { teamId: string; teamName: string; side: DashboardSide; parentName?: string | null };
export type TeamDashboard = { scope: 'ALL' | 'MANAGER' | 'LEAD'; teams: DashboardTeam[]; totals: DashboardCounts; /** T-327: sent when the answer holds an Operation team. */ oversight?: Oversight };

// T-327 / ADR 0068 §8: the Operation Manager's view of the same teams. Every figure is counted by the server with the
// rule of the list it stands for, so a Manager's row, the Lead's boxes and the lists agree.
export type Person = { id: string; name: string };
export type OversightWeek = { delivered: number; onTimePct: number | null; revisions: number; avgDelayHours: number | null };
export type OversightTeam = {
  teamId: string;
  teamName: string;
  parentName?: string | null;
  leader: Person | null;
  leaderAway: boolean;
  backup: Person | null;
  backupOff: boolean;
  /** One sentence when the Lead or the backup is missing or away; null when both are in place. */
  warning: string | null;
  activeOrders: number;
  late: number;
  atRisk: number;
  qcWaiting: number;
  qcOver8h: number;
  unassignedOver3h: number;
  escalations: number;
  /** ADR 0094: open project threads whose turn is on Operation (or with an open Client issue), and on Sales. */
  waitingOnOps: number;
  waitingOnSales: number;
  people: number;
  peopleIn: number;
  week: OversightWeek;
  lastWeek: OversightWeek;
};
export type Escalation = {
  id: string;
  projectId: string;
  orderId: string | null;
  orderNumber: string | null;
  client: string;
  projectName: string;
  teamId: string | null;
  teamName: string | null;
  openedAt: string;
  ageMinutes: number;
  openedBy: string | null;
  canAnswer: boolean;
};
export type OversightTotals = Pick<OversightTeam, 'activeOrders' | 'late' | 'atRisk' | 'qcWaiting' | 'qcOver8h' | 'unassignedOver3h' | 'escalations' | 'waitingOnOps' | 'waitingOnSales'>;
export type Oversight = { totals: OversightTotals; teams: OversightTeam[]; escalations: Escalation[] };

/** The Manager's view is for someone above the teams (scope MANAGER) with at least one Operation team under them. */
export const isOpsManagerView = (d: TeamDashboard | undefined): d is TeamDashboard & { oversight: Oversight } => !!d && d.scope === 'MANAGER' && !!d.oversight && d.oversight.teams.length > 0;

/** The worst team first: late orders, then escalations, a missing Lead or backup, at risk, long waits. */
export const worstFirst = (teams: OversightTeam[]): OversightTeam[] =>
  [...teams].sort(
    (a, b) =>
      b.late - a.late ||
      b.escalations - a.escalations ||
      Number(!!b.warning) - Number(!!a.warning) ||
      b.atRisk - a.atRisk ||
      b.unassignedOver3h + b.qcOver8h - (a.unassignedOver3h + a.qcOver8h) ||
      a.teamName.localeCompare(b.teamName),
  );

/** "92%", or a dash when nothing with a deadline was delivered. */
export const onTimeText = (w: OversightWeek): string => (w.onTimePct === null ? '–' : `${w.onTimePct}%`);
/** "5 h" or "2.5 d" late on average; "None" when nothing was late. */
export const delayText = (w: OversightWeek): string => {
  if (w.avgDelayHours === null) return 'None';
  return w.avgDelayHours >= 48 ? `${Math.round((w.avgDelayHours / 24) * 10) / 10} d` : `${w.avgDelayHours} h`;
};

export const DASHBOARD_KEY = ['work', 'dashboard'] as const;

const isDashboard = (d: unknown): d is TeamDashboard => {
  const v = d as Partial<TeamDashboard> | null;
  return !!v && Array.isArray(v.teams) && v.teams.every((t) => !!t && typeof t === 'object' && typeof t.teamId === 'string') && !!v.totals && typeof v.totals === 'object';
};

/**
 * The summary, for the pages that show it. Whether a person has one at all is the `canSeeDashboard` flag of the
 * access answer (the same server check); the menu and the landing page read that flag and never ask this route.
 */
export function useTeamDashboard({ client = defaultApi, enabled = true }: { client?: ApiClient; enabled?: boolean } = {}) {
  return useQuery({
    queryKey: DASHBOARD_KEY,
    queryFn: async () => {
      const data = await client.request<unknown>('/work/dashboard');
      if (!isDashboard(data)) throw new Error('Unexpected dashboard answer');
      return data;
    },
    retry: false,
    refetchOnWindowFocus: false,
    enabled,
  });
}

export const isDashboardForbidden = (e: unknown): boolean => e instanceof ApiError && e.status === 403;

/**
 * What the menu shows first besides My dashboard (/ops-desk): only the Sales "My dashboard" at /dashboard, for Sales
 * members and Leads. ADR 0093: there is no company Dashboard and no "Sales desk" item any more.
 */
export type HomeItem = 'mine' | 'company' | null;
export const homeItem = (access: Access | undefined): HomeItem => {
  // ADR 0098: the company dashboard, for the Super Admin only.
  if (access?.systemRole === 'SUPER_ADMIN') return 'company';
  if (seesMyDashboard(access)) return null;
  return seesSalesDesk(access) ? 'mine' : null;
};

/**
 * Where "/" sends a person (ADR 0093): the company dashboard for the Super Admin (ADR 0098); My dashboard at /ops-desk for everyone on the
 * Operation side; the Sales My dashboard (/dashboard) for Sales members and Leads; My Work for everyone else.
 */
export const landingPath = (access: Access | undefined): string => {
  if (access?.systemRole === 'SUPER_ADMIN') return '/dashboard';
  if (seesMyDashboard(access)) return '/ops-desk';
  return seesSalesDesk(access) ? '/dashboard' : '/my-work';
};

export type BoxKey = 'openProjects' | 'runningIssues' | 'unassigned' | 'manpower';

/**
 * The page each box opens, filtered to the team. Running issues: an issue carries its Operation team, so a Sales
 * team asks by the Sales team of the issue's project. ADR 0091: there is no Open tickets box.
 */
export const boxHref = (team: Pick<DashboardTeam, 'teamId' | 'side'>, box: BoxKey, opsDesk = true): string => {
  const id = encodeURIComponent(team.teamId);
  // Someone who sees the dashboard but cannot open the Ops desk (an Operation Deputy) gets the team's open projects instead.
  if (!opsDesk && team.side === 'OPERATION' && box === 'unassigned') return `/projects?team=${id}&status=open`;
  if (box === 'openProjects') return `/projects?team=${id}`;
  if (box === 'runningIssues') return team.side === 'OPERATION' ? `/issues?teamId=${id}` : `/issues?salesTeamId=${id}`;
  if (box === 'manpower') return `/team?unit=${id}`;
  return team.side === 'OPERATION' ? `/ops-desk?team=${id}&tab=new` : `/projects?scope=noteam&team=${id}`;
};

/** The line under the page title: what the person is looking at. */
export const scopeLine = (d: TeamDashboard): string => {
  if (d.scope === 'ALL') return 'All teams';
  if (d.scope === 'MANAGER') {
    const parents = [...new Set(d.teams.map((t) => t.parentName).filter((p): p is string => !!p))];
    return parents.length > 0 && parents.length <= 2 ? `Teams under ${parents.join(' and ')}` : 'Your teams';
  }
  return d.teams.map((t) => t.teamName).join(', ') || 'Your team';
};
