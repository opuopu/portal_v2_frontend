import type { QueryClient } from '@tanstack/react-query';
import { ApiError, api } from '@/lib/api';

// T-306 (v4 wording 3.14): the Sales desk Home cards (GET /work/sales-desk) and the Project panel's Work stage
// line (GET /work/projects/{id}/work-stage). Both are read-only; live events refetch them.

/** A ticket row of a Home card list. */
export type DeskTicket = {
  id: string;
  type: string;
  name: string;
  openedAt: string;
  ageMinutes: number;
  dueAt: string | null;
  minutesLeft: number | null;
  late: boolean;
  projectId: string;
  orderId: string | null;
  orderNumber: string | null;
  client: string | null;
  projectName: string | null;
  profileName: string | null;
  itemId?: string | null;
};

export type DeskMeeting = {
  id: string;
  projectId: string;
  orderId: string | null;
  scheduledAt: string;
  note: string | null;
  link: string | null;
  client: string | null;
  projectName: string | null;
  profileName: string | null;
};

export type DeskCardKey = 'requestsFromOps' | 'clientUpdatesDue' | 'meetingsToday' | 'readyToDeliver';

export type SalesDesk = {
  lead: boolean;
  heldProfileIds: string[];
  counts: Record<DeskCardKey, number>;
  requestsFromOps: DeskTicket[];
  clientUpdatesDue: DeskTicket[];
  meetingsToday: DeskMeeting[];
  readyToDeliver: DeskTicket[];
};

/** The four cards, in the order of the wording doc. */
export const DESK_CARDS: { key: DeskCardKey; label: string }[] = [
  { key: 'requestsFromOps', label: 'Requests from Ops' },
  { key: 'clientUpdatesDue', label: 'Client updates due' },
  { key: 'meetingsToday', label: 'Meetings today' },
  { key: 'readyToDeliver', label: 'Ready to deliver' },
];

export type WorkStage = {
  orderId: string;
  orderNumber: string | null;
  stage: string;
  stageLabel: string;
  progress: number | null;
  deadlineAt: string | null;
  internalDeadlineAt?: string | null;
  assignee: { id: string; name: string } | null;
  line?: string | null;
};
export type ProjectWorkStage = { projectId: string; workStage: WorkStage | null; openTickets: number };

export const SALES_DESK_KEY = ['work', 'sales-desk'] as const;
export const WORK_STAGE_KEY = ['work', 'work-stage'] as const;
export const workStageKey = (projectId: string) => ['work', 'work-stage', projectId] as const;

export const fetchSalesDesk = () => api.request<SalesDesk>('/work/sales-desk');
export const fetchWorkStage = (projectId: string) => api.request<ProjectWorkStage>(`/work/projects/${projectId}/work-stage`);

/** The Home cards and every open Work stage line refetch. */
export function invalidateSalesDesk(qc: QueryClient): void {
  void qc.invalidateQueries({ queryKey: SALES_DESK_KEY });
  void qc.invalidateQueries({ queryKey: WORK_STAGE_KEY });
}

/** "In progress · 60% · Rahim" or "To do · not assigned yet". The server's own line wins when it sends one. */
export const workStageLine = (s: WorkStage): string => {
  if (s.line) return s.line;
  if (!s.assignee) return `${s.stageLabel} · not assigned yet`;
  return [s.stageLabel, typeof s.progress === 'number' ? `${Math.round(s.progress)}%` : null, s.assignee.name].filter(Boolean).join(' · ');
};

/** The desk is for Sales: a 403 means this person has no cards, which is not an error to show. */
export const isNotSales = (e: unknown): boolean => e instanceof ApiError && e.status === 403;

/** Where a row opens: the project, on the item when the row names one. */
export const deskRowHref = (projectId: string, itemId?: string | null): string =>
  `/my-work?project=${encodeURIComponent(projectId)}${itemId ? `&item=${encodeURIComponent(itemId)}` : ''}`;
