'use client';

// T-322: the team summary for Leads, Managers and the Super Admin (GET /work/dashboard).
import { useQuery } from '@tanstack/react-query';
import { api as defaultApi, ApiError, type ApiClient } from '@/lib/api';
import { seesDashboard, seesMyDashboard, seesOpsDesk, seesSalesDesk, type Access } from '@/lib/auth/access';

export type DashboardSide = 'OPERATION' | 'SALES';
/** valueCents is whole cents; the server may send it as a number or as text. The totals are counted once per project, so they are never summed from the team rows here. */
export type DashboardCounts = { openProjects: number; openTickets?: number; runningIssues: number; manpower: number; unassigned: number; valueCents?: number | string | null };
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
  openTickets: number;
  escalations: number;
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
export type OversightTotals = Pick<OversightTeam, 'activeOrders' | 'late' | 'atRisk' | 'qcWaiting' | 'qcOver8h' | 'unassignedOver3h' | 'openTickets' | 'escalations'>;
export type Oversight = { totals: OversightTotals; teams: OversightTeam[]; escalations: Escalation[] };

/** The Manager's view is for someone above the teams (scope MANAGER) with at least one Operation team under them. */
export const isOpsManagerView = (d: TeamDashboard | undefined): d is TeamDashboard & { oversight: Oversight } => !!d && d.scope === 'MANAGER' && !!d.oversight && d.oversight.teams.length > 0;

/** The worst team first: late orders, then escalations, a missing Lead or backup, at risk, long waits, open tickets. */
export const worstFirst = (teams: OversightTeam[]): OversightTeam[] =>
  [...teams].sort(
    (a, b) =>
      b.late - a.late ||
      b.escalations - a.escalations ||
      Number(!!b.warning) - Number(!!a.warning) ||
      b.atRisk - a.atRisk ||
      b.unassignedOver3h + b.qcOver8h - (a.unassignedOver3h + a.qcOver8h) ||
      b.openTickets - a.openTickets ||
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
 * What the menu shows first: "Dashboard" for the Super Admin, "Sales desk" for a Sales lead or manager, nothing extra
 * for anyone else. Nobody on the Operation side (member, Deputy, backup, Lead, Manager) gets "Sales desk": they have
 * My dashboard, even when the server also gives them the team summary.
 */
export type HomeItem = 'dashboard' | 'sales' | 'mine' | null;
export const homeItem = (access: Access | undefined): HomeItem => {
  if (access?.systemRole === 'SUPER_ADMIN') return seesDashboard(access) ? 'dashboard' : null;
  if (seesMyDashboard(access)) return null;
  // T-324: Sales members and Leads have "My dashboard" at /dashboard.
  if (seesSalesDesk(access)) return 'mine';
  return seesDashboard(access) ? 'sales' : null;
};

/**
 * Where "/" sends a person: the company dashboard for the Super Admin; My dashboard (/ops-desk) for everyone on the
 * Operation side (member, Lead, the backup, Manager; T-323); the Sales desk for Sales leads and managers; My Work
 * for everyone else.
 */
export const landingPath = (access: Access | undefined): string => {
  if (access?.systemRole === 'SUPER_ADMIN') return seesDashboard(access) ? '/dashboard' : seesOpsDesk(access) ? '/ops-desk' : '/my-work';
  if (seesMyDashboard(access)) return '/ops-desk';
  // T-324: Sales members and Leads land on their My dashboard.
  return seesDashboard(access) || seesSalesDesk(access) ? '/dashboard' : '/my-work';
};

export type BoxKey = 'openProjects' | 'openTickets' | 'runningIssues' | 'unassigned' | 'manpower';

/**
 * The page each box opens, filtered to the team. A Sales team's Open tickets go to its open projects: the Ops desk
 * is for Operation teams, and a Sales lead cannot open it. Running issues: an issue carries its Operation team, so a
 * Sales team asks by the Sales team of the issue's project.
 */
export const boxHref = (team: Pick<DashboardTeam, 'teamId' | 'side'>, box: BoxKey, opsDesk = true, salesDesk = false): string => {
  const id = encodeURIComponent(team.teamId);
  // T-324: a Sales team's Open tickets are the Requests from Operation list of the Sales My dashboard, for someone who has one.
  if (salesDesk && team.side === 'SALES' && box === 'openTickets') return `/dashboard?team=${id}&box=requests`;
  // Someone who sees the dashboard but cannot open the Ops desk (an Operation Deputy) gets the team's open projects instead.
  if (!opsDesk && team.side === 'OPERATION' && (box === 'openTickets' || box === 'unassigned')) return `/projects?team=${id}&status=open`;
  if (box === 'openProjects') return `/projects?team=${id}`;
  if (box === 'openTickets') return team.side === 'OPERATION' ? `/ops-desk?team=${id}&tab=tickets` : `/projects?team=${id}&status=open`;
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
