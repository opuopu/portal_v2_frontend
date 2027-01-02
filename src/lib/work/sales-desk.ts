import { threadHref } from '@/lib/work/thread-link';
import type { QueryClient } from '@tanstack/react-query';
import { ApiError, api } from '@/lib/api';
import { assigneeNames } from '@/lib/assignees';

// T-306 (v4 wording 3.14), T-324: the Sales "My dashboard" boxes and lists (GET /work/sales-desk) and the Project
// panel's Work stage line (GET /work/projects/{id}/work-stage). Both are read-only; live events refetch them.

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

export type DeskCardKey = 'requestsFromOps' | 'readyToDeliver' | 'clientIssues' | 'meetingsToday' | 'clientUpdatesDue';

export type SalesDesk = {
  lead: boolean;
  heldProfileIds: string[];
  counts: Record<DeskCardKey, number>;
  requestsFromOps: DeskTicket[];
  clientUpdatesDue: DeskTicket[];
  meetingsToday: DeskMeeting[];
  readyToDeliver: DeskTicket[];
  /** Client issues Sales raised that Operation has not resolved yet. */
  clientIssues: DeskTicket[];
};

export type WorkStage = {
  orderId: string;
  orderNumber: string | null;
  stage: string;
  stageLabel: string;
  progress: number | null;
  deadlineAt: string | null;
  internalDeadlineAt?: string | null;
  assignee: { id: string; name: string } | null;
  /** ADR 0155: every member, earliest first. */
  assignees?: { id: string; name: string }[];
  line?: string | null;
  /** T-326: late is derived by the server (ADR 0068 §2); the Lead of the order's team. */
  late?: boolean;
  lateDays?: number;
  lead?: { id: string; name: string } | null;
};
export type ProjectWorkStage = {
  projectId: string;
  workStage: WorkStage | null;
  openTickets: number;
  /** T-325: the two buckets of the open order, inside the caller's ticket scope. */
  waitingOnUs?: number;
  waitingOnSales?: number;
  orderId?: string | null;
  /** T-326: the message of the first ticket in each bucket (null: none, or a system ticket with no message). */
  firstTicketItem?: { waitingOnUs: string | null; waitingOnSales: string | null };
  canQc?: boolean;
  canSubmitQc?: boolean;
  /** T-333 / ADR 0070: whose turn the thread is, and what the caller may do about it. */
  turn?: ThreadTurn | null;
};

export type TurnSide = 'OPERATION' | 'SALES';

/** T-333 / ADR 0070: one turn per thread. `line` is the server's finished header line. */
export type ThreadTurn = {
  side: TurnSide | null;
  since: string | null;
  ageMinutes: number | null;
  preview: string | null;
  latestItemId: string | null;
  cleared: { how: 'REPLY' | 'ACKNOWLEDGED' | 'DONE' | 'CLEARED' | 'SENT_TO_CLIENT'; byName: string; at: string } | null;
  clientIssue: { ticketId: string; itemId: string | null; text: string; openedAt: string; ageMinutes: number } | null;
  line: string;
  /** The caller is the receiver: Acknowledged and Done show (T-339 / ADR 0073). */
  canAct: boolean;
  /** 2026-12-14: the answers already pressed on the latest message (they only log a line; the ticket stays open). */
  marked?: ('ACKNOWLEDGED' | 'DONE' | 'SENT_TO_CLIENT')[];
  /** Clear shows: either side, on a waiting thread or one marked Acknowledged, Done or Sent to client. */
  canClear: boolean;
  /** A Sales receiver: Sent to client shows too. */
  canSendToClient: boolean;
  canResolveIssue: boolean;
  /** Sales, a Client issue closed less than 48 h ago. */
  reopenable: { ticketId: string; closedAt: string } | null;
};

export const SALES_DESK_KEY = ['work', 'sales-desk'] as const;
export const WORK_STAGE_KEY = ['work', 'work-stage'] as const;
export const workStageKey = (projectId: string) => ['work', 'work-stage', projectId] as const;

/** `teamId` narrows a Lead's answer to one team they lead; the server refuses any other. */
export const salesDeskKey = (teamId?: string | null) => [...SALES_DESK_KEY, teamId ?? 'all'] as const;
export const fetchSalesDesk = (teamId?: string | null) => api.request<SalesDesk>(`/work/sales-desk${teamId ? `?teamId=${encodeURIComponent(teamId)}` : ''}`);
export const fetchWorkStage = (projectId: string) => api.request<ProjectWorkStage>(`/work/projects/${projectId}/work-stage`);

/** The Home cards and every open Work stage line refetch. */
export function invalidateSalesDesk(qc: QueryClient): void {
  void qc.invalidateQueries({ queryKey: SALES_DESK_KEY });
  void qc.invalidateQueries({ queryKey: WORK_STAGE_KEY });
}

/** "In progress · 60% · Rahim" or "To do · not assigned yet". The server's own line wins when it sends one. */
export const workStageLine = (s: WorkStage): string => {
  if (s.line) return s.line;
  const names = assigneeNames(s);
  if (!names) return `${s.stageLabel} · not assigned yet`;
  return [s.stageLabel, typeof s.progress === 'number' ? `${Math.round(s.progress)}%` : null, names].filter(Boolean).join(' · ');
};

/** The desk is for Sales: a 403 means this person has no cards, which is not an error to show. */
export const isNotSales = (e: unknown): boolean => e instanceof ApiError && e.status === 403;

/** Where a row opens: the project's own thread page, on the item when the row names one; Back returns to My dashboard. */
export const deskRowHref = (projectId: string, itemId?: string | null): string => threadHref(projectId, { item: itemId, from: '/dashboard' });

const MINUTE = 60_000;
/** "8 h", "2 h 15 min", "3 d": the time words of a row timer. */
const spanText = (ms: number): string => {
  const m = Math.max(1, Math.ceil(ms / MINUTE));
  if (m >= 48 * 60) return `${Math.floor(m / (24 * 60))} d`;
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  const rest = m % 60;
  return rest ? `${h} h ${rest} min` : `${h} h`;
};
const DUE_WORD: Record<string, string> = { CLIENT_UPDATE_DUE: 'Update', REQUEST_INFO: 'Reply', REQUEST_DELIVERY: 'Delivery' };

/**
 * T-330: the one timer on a Sales dashboard row. With a due time: "Update due in 8 h", then red "Update overdue by
 * 2 h". Without one: "Open 3 h".
 */
export const deskTimer = (t: { type: string; openedAt: string; dueAt: string | null }, now: number): { text: string; late: boolean } => {
  const word = DUE_WORD[t.type];
  if (t.dueAt) {
    const left = Date.parse(t.dueAt) - now;
    if (left > 0) return { text: `${word ? `${word} due` : 'Due'} in ${spanText(left)}`, late: false };
    return { text: `${word ? `${word} overdue` : 'Overdue'} by ${spanText(-left)}`, late: true };
  }
  return { text: `Open ${spanText(now - Date.parse(t.openedAt))}`, late: false };
};
