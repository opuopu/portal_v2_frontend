'use client';

import { useQuery, type QueryClient } from '@tanstack/react-query';
import { ApiError, api } from '@/lib/api';
import { MY_TASKS_KEY, dayText } from '@/lib/work/my-tasks';

// T-335: the "My projects" section of the Operation dashboards (GET /work/my-projects). The server works out the
// scope from the caller: a Member's own, a Lead's team, a Manager's line teams. Every count is the length of its list.

export type ProjectsRole = 'MEMBER' | 'LEAD' | 'MANAGER';
export type ProjectsTab = 'running' | 'maintenance' | 'delivered';
export type Person = { id: string; name: string };

type Base = { projectId: string; client: string; profileName: string | null; projectName: string; teamId: string | null };
export type RunningRow = Base & {
  orderId: string;
  assignee: Person | null;
  /** The caller is the order's assignee. */
  mine: boolean;
  stage: string;
  stageLabel: string;
  priority: 'LOW' | 'MEDIUM' | 'HIGH';
  dueAt: string | null;
  late: boolean;
  lateMinutes: number | null;
  progress: number | null;
  noLogToday: boolean;
  helper: boolean;
};
export type MaintenanceRow = Base & {
  assignees: Person[];
  unassigned: boolean;
  lastWorkAt: string | null;
  /** The open order a Daily log is written on; null for a project Sales added by hand. */
  orderId: string | null;
  progress: number | null;
  canAssign: boolean;
};
export type DeliveredRow = Base & { orderId: string; assignee: Person | null; mine: boolean; deliveredAt: string };

export type ProjectCounts = { running: number; late: number; maintenance: number; delivered: number };
export type MyProjects = {
  role: ProjectsRole;
  deliveredDays: number;
  counts: ProjectCounts;
  teams: ({ teamId: string; teamName: string } & ProjectCounts)[];
  running: RunningRow[];
  maintenance: MaintenanceRow[];
  delivered: DeliveredRow[];
};

/** Under MY_TASKS_KEY on purpose: a daily log, a submit and every live stage or assignment event refresh it too. */
export const myProjectsKey = (teamId?: string | null) => [...MY_TASKS_KEY, 'projects', teamId ?? 'all'] as const;
export const invalidateMyProjects = (qc: QueryClient): void => void qc.invalidateQueries({ queryKey: [...MY_TASKS_KEY, 'projects'] });

const refused = (e: unknown): boolean => e instanceof ApiError && e.status === 403;

export function useMyProjects(teamId?: string | null, on = true) {
  return useQuery({
    queryKey: myProjectsKey(teamId),
    queryFn: () => api.request<MyProjects>(`/work/my-projects${teamId ? `?teamId=${encodeURIComponent(teamId)}` : ''}`),
    staleTime: 30_000,
    retry: false,
    enabled: (q) => on && !refused(q.state.error),
  });
}

export const PROJECTS_TEXT = {
  title: 'My projects',
  loadError: "Couldn't load the projects. Try again.",
  addLog: 'Add log',
  startWork: 'Start work',
  submit: 'Submit for QC',
  /** T-338: opens the thread, where a Draft or Delivery goes to QC. */
  sendQc: 'Send to QC',
  qcNotes: 'See QC notes',
  assign: 'Assign',
  change: 'Change',
  unassigned: 'Unassigned',
  noLog: 'No log today',
  everyone: 'Everyone',
} as const;

export const projectsLoadError = (e: unknown): string => (refused(e) && (e as ApiError).message ? (e as ApiError).message : PROJECTS_TEXT.loadError);

/** T-338 / ADR 0072: Start work moves an order from To do to In progress (the way in while Daily log is off). */
export const startWork = (orderId: string) => api.request<{ orderId: string; stage: string; message: string }>(`/work/orders/${orderId}/start`, { method: 'POST' });

/** Submit for QC shows only once the order is nearly done. */
export const SUBMIT_FROM_PROGRESS = 90;
export const canSubmitRow = (r: Pick<RunningRow, 'mine' | 'stage' | 'progress'>): boolean =>
  r.mine && (r.stage === 'IN_PROGRESS' || r.stage === 'QC_FAILED' || r.stage === 'REVISION') && (r.progress ?? 0) >= SUBMIT_FROM_PROGRESS;

/** "client · profile": the one title of a row. */
export const rowTitle = (r: Pick<Base, 'client' | 'profileName' | 'projectName'>): { client: string; profile: string | null } => ({
  client: r.client || r.projectName,
  profile: r.profileName || null,
});

/** "Late 2d", or "Late 5h" inside the first day. */
export const lateText = (minutes: number | null): string => {
  const m = Math.max(1, minutes ?? 1);
  return m >= 1440 ? `Late ${Math.floor(m / 1440)}d` : `Late ${Math.max(1, Math.floor(m / 60))}h`;
};

/** "Due 7 Dec" (office day), or null with no deadline. */
export const dueText = (iso: string | null): string | null => {
  const day = dayText(iso);
  return day ? `Due ${day}` : null;
};

/** "Last work 3d ago", "Last work today", or "No work yet". */
export const lastWorkText = (iso: string | null, now: number = Date.now()): string => {
  const at = iso ? Date.parse(iso) : NaN;
  if (Number.isNaN(at)) return 'No work yet';
  const days = Math.floor(Math.max(0, now - at) / 86_400_000);
  return days === 0 ? 'Last work today' : `Last work ${days}d ago`;
};

export const deliveredText = (iso: string): string => `Delivered ${dayText(iso) ?? ''}`.trim();

/** The people on a list's rows, by name: the Lead's Person filter. */
export const peopleOf = (d: Pick<MyProjects, 'running' | 'maintenance' | 'delivered'>): Person[] => {
  const seen = new Map<string, Person>();
  for (const r of [...d.running, ...d.delivered]) if (r.assignee) seen.set(r.assignee.id, r.assignee);
  for (const r of d.maintenance) for (const p of r.assignees) seen.set(p.id, p);
  return [...seen.values()].sort((a, b) => a.name.localeCompare(b.name));
};

/** The rows of one person. Unassigned Maintenance projects stay, so the Lead can still hand them out. */
export const forPerson = <T extends Pick<MyProjects, 'running' | 'maintenance' | 'delivered'>>(d: T, personId: string | null): Pick<MyProjects, 'running' | 'maintenance' | 'delivered'> =>
  personId
    ? {
        running: d.running.filter((r) => r.assignee?.id === personId),
        maintenance: d.maintenance.filter((r) => r.unassigned || r.assignees.some((p) => p.id === personId)),
        delivered: d.delivered.filter((r) => r.assignee?.id === personId),
      }
    : d;
