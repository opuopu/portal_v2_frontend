import type { ProofFile } from '@/lib/work/proof';
import type { QueryClient } from '@tanstack/react-query';
import { ApiError, api } from '@/lib/api';
import type { WorkEvent } from '@/lib/work/v2';

// T-301 (ADR 0060 §6, v4 wording 3.2 and 3.3): tickets on the thread. The owner is worked out by the server on
// every read; the time left counts down in the browser from `dueAt`.

export type TicketOwnerVia = 'HOLDER' | 'SALES_LEAD' | 'ASSIGNEE' | 'OPS_LEAD';

export type Ticket = {
  id: string;
  projectId: string;
  projectName: string;
  orderId: string | null;
  itemId: string | null;
  type: string;
  name: string;
  ownerSide: 'SALES' | 'OPERATION';
  status: string;
  openedAt: string;
  ageMinutes: number;
  dueAt: string | null;
  minutesLeft: number | null;
  late: boolean;
  closedAt: string | null;
  owner: { userId: string | null; name: string | null; via: TicketOwnerVia } | null;
  ownerLine: string | null;
};

export type ProjectTickets = { tickets: Ticket[] };
export type MyTickets = { tickets: Ticket[]; counts: { mine: number; team: number } };

export const TICKETS_KEY = ['tickets'] as const;
export const MY_TICKETS_KEY = ['tickets', 'mine'] as const;
export const projectTicketsKey = (projectId: string) => ['tickets', 'project', projectId] as const;

export const fetchProjectTickets = (projectId: string) => api.request<ProjectTickets>(`/tickets/projects/${projectId}`);
export const fetchMyTickets = () => api.request<MyTickets>('/tickets/mine');
export const resolveTicket = (id: string) => api.request<Ticket>(`/tickets/${id}/resolve`, { method: 'POST' });

/** Every ticket query: the open project's cards and the Home / My Work counts. */
export function invalidateTickets(qc: QueryClient): void {
  void qc.invalidateQueries({ queryKey: TICKETS_KEY });
}

/** "12 min", "3 h", "2 h 48 min": the same words the server writes in the log lines. */
export const durationText = (minutes: number): string => {
  const m = Math.max(0, Math.round(minutes));
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  const rest = m % 60;
  return rest ? `${h} h ${rest} min` : `${h} h`;
};

const MINUTE = 60_000;
const minutesBetween = (from: number, to: number) => Math.max(0, Math.floor((to - from) / MINUTE));

export type TicketTiming = { openedAt: string; dueAt: string | null; closedAt?: string | null; /** When the reminder fired, if it has. */ remindedAt?: string | null };

/**
 * The card's state line. Open: "Open · 12 min · 2 h 48 min left". After the reminder time (it fired, or `dueAt`
 * has passed) it is late and red: "Open · 3 h 20 min · late by 20 min". Closed: "Closed · 25 min".
 */
export const ticketState = (t: TicketTiming, now: number): { text: string; late: boolean; closed: boolean } => {
  const opened = Date.parse(t.openedAt);
  if (t.closedAt) return { text: `Closed · ${durationText(minutesBetween(opened, Date.parse(t.closedAt)))}`, late: false, closed: true };
  const age = durationText(minutesBetween(opened, now));
  const due = t.dueAt ? Date.parse(t.dueAt) : null;
  const lateSince = t.remindedAt ? Date.parse(t.remindedAt) : due !== null && now >= due ? due : null;
  if (lateSince !== null) return { text: `Open · ${age} · late by ${durationText(minutesBetween(lateSince, now))}`, late: true, closed: false };
  // Round the time left up, so "1 min left" holds until the reminder time itself.
  if (due !== null) return { text: `Open · ${age} · ${durationText(Math.ceil((due - now) / MINUTE))} left`, late: false, closed: false };
  return { text: `Open · ${age}`, late: false, closed: false };
};

const TICKET_NAME: Record<string, string> = {
  REQUEST_INFO: 'Request info',
  CLIENT_ISSUE: 'Client issue',
  CLIENT_WANTS_UPDATE: 'Client wants update',
  REQUEST_DELIVERY: 'Request delivery',
  NEW_ORDER_NOT_ASSIGNED: 'New order not assigned',
  QC_WAITING: 'QC waiting',
  NO_DAILY_LOG: 'No daily log',
  CLIENT_UPDATE_DUE: 'Client update due',
};
export const ticketName = (type: string): string => TICKET_NAME[type] ?? 'Ticket';

const TICKET_EVENTS = ['TICKET_OPENED', 'TICKET_CLOSED', 'TICKET_REMINDER', 'TICKET_ESCALATED', 'TICKET_MOVED'];
export const isTicketEvent = (e: Pick<WorkEvent, 'type'>): boolean => TICKET_EVENTS.includes(e.type as string);

const str = (v: unknown): string => (typeof v === 'string' ? v : '');
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const ROLE: Record<string, string> = { SALES_LEAD: 'Sales Lead', OPS_LEAD: 'Ops Lead', OPERATION_MANAGER: 'Operation Manager', SALES_MANAGER: 'Sales Manager' };

/**
 * The grey ticket lines (v4 wording 3.3). The server stores the finished line in `meta.line`; an event without it
 * is put together from its other fields. Null for an event that is not a ticket line.
 */
export const ticketLogLine = (e: Pick<WorkEvent, 'type' | 'meta' | 'actor'>): string | null => {
  if (!isTicketEvent(e)) return null;
  const m = e.meta ?? {};
  const line = str(m.line);
  if (line) return line;
  const type = e.type as string;
  const to = str(m.toName) || str(m.ownerName) || ROLE[str(m.toRole)] || str(m.toRole);
  if (type === 'TICKET_REMINDER' || type === 'TICKET_ESCALATED') {
    const hours = num(m.hours);
    const after = hours !== null ? `${hours} h` : num(m.afterMinutes) !== null ? durationText(num(m.afterMinutes) as number) : '';
    const head = type === 'TICKET_REMINDER' ? `Reminder sent to ${to || 'the owner'}` : `Escalated to ${to || 'the lead'}`;
    return after ? `${head} · ${after}` : head;
  }
  if (type === 'TICKET_CLOSED') {
    const by = str(m.by) || e.actor?.fullName || 'Someone';
    const after = num(m.afterMinutes);
    return after !== null ? `Ticket closed by ${by} · ${durationText(after)}` : `Ticket closed by ${by}`;
  }
  if (type === 'TICKET_OPENED') return `${ticketName(str(m.type))} ticket opened for ${to || 'the owner'}`;
  return to ? `Ticket moved to ${to}` : null;
};

/** What the bubble's card needs from the item's own events when the ticket is not in the open list any more. */
export const ticketFromEvents = (
  events: WorkEvent[],
): {
  openedAt: string | null;
  closedAt: string | null;
  remindedAt: string | null;
  closedMinutes: number | null;
  /** T-326: closed by the owner's reply, not by Resolve. */ answered: boolean;
} => {
  const at = (type: string) => events.find((e) => (e.type as string) === type)?.at ?? null;
  const closed = [...events].reverse().find((e) => (e.type as string) === 'TICKET_CLOSED');
  const answered = !!closed && (!!str(closed.meta?.replyItemId) || str(closed.meta?.how).toUpperCase().includes('REPL'));
  return { openedAt: at('TICKET_OPENED'), closedAt: closed?.at ?? null, remindedAt: at('TICKET_REMINDER'), closedMinutes: num(closed?.meta?.afterMinutes), answered };
};

/** A message a person can act on; the server's own words for "not the owner" and "already closed". */
export const resolveError = (e: unknown): string => {
  if (e instanceof ApiError && (e.status === 403 || e.status === 409) && e.message) return e.message;
  return "Couldn't resolve the ticket. Try again.";
};

// ───────── T-333 / ADR 0070: whose turn ─────────

/** POST /tickets/:id/reopen: Sales reopens a Client issue closed less than 48 h ago, with a reason (3-500 chars). */
export const reopenTicket = (id: string, reason: string) => api.request<Ticket>(`/tickets/${id}/reopen`, { method: 'POST', body: { reason } });

export const REOPEN_MIN = 3;
export const REOPEN_MAX = 500;

/**
 * The grey lines left in the thread body (ADR 0070 §9, ADR 0073): "✓ Acknowledged by X", "✓ Done by X", "✓ Ticket
 * closed by X" (ADR 0085), "Sent by X at 3:40 PM" and a Client issue's "Resolved by X" (old threads keep "Noted by X").
 * Every other ticket line, status move and take-over is hidden (the Full log keeps them).
 */
export type ReplyHow = 'ACKNOWLEDGED' | 'DONE' | 'SENT_TO_CLIENT';
const REPLY_HOWS: readonly string[] = ['ACKNOWLEDGED', 'DONE', 'SENT_TO_CLIENT'];

/** ADR 0103: the file Sales added with the latest Sent to client on this message; null when there is none. */
export const sentProofOf = (events: Pick<WorkEvent, 'type' | 'meta'>[]): ProofFile | null => {
  for (const e of [...events].reverse()) {
    const p = e.meta?.proof as Partial<ProofFile> | undefined;
    if (e.type === 'TURN_CLEARED' && e.meta?.how === 'SENT_TO_CLIENT' && p?.key && p.name && p.contentType) return { key: p.key, name: p.name, contentType: p.contentType, size: p.size ?? 0, ...(p.removed ? { removed: true } : {}) };
  }
  return null;
};

/**
 * The other side's answer on one message, for the coloured chip on the bubble: the furthest one (Sent to client, then
 * Done, then Acknowledged), because the chip is the only trace in the conversation (T-380); null when there is none.
 */
export const replyOf = (events: Pick<WorkEvent, 'type' | 'meta' | 'actor' | 'at'>[]): { how: ReplyHow; by: string; at: string } | null => {
  let best: { how: ReplyHow; by: string; at: string } | null = null;
  for (const e of events) {
    const how = str(e.meta?.how);
    if (e.type !== 'TURN_CLEARED' || !REPLY_HOWS.includes(how)) continue;
    if (!best || REPLY_HOWS.indexOf(how) >= REPLY_HOWS.indexOf(best.how)) best = { how: how as ReplyHow, by: str(e.meta?.by) || e.actor?.fullName || 'Someone', at: e.at };
  }
  return best;
};

/** True for the grey line the reply chip already shows. */
export const isReplyEvent = (e: Pick<WorkEvent, 'type' | 'meta'>): boolean => e.type === 'TURN_CLEARED' && REPLY_HOWS.includes(str(e.meta?.how));

export const threadLine = (e: Pick<WorkEvent, 'type' | 'meta' | 'actor'>): string | null => {
  const m = e.meta ?? {};
  const by = str(m.by) || e.actor?.fullName || 'Someone';
  const type = e.type as string;
  if (type === 'TURN_CLEARED') {
    const line = str(m.line);
    if (line) return line;
    const how = str(m.how);
    if (how === 'SENT_TO_CLIENT') return `Sent by ${by}`;
    // T-339 / ADR 0073: Acknowledged, Done and Clear; an old Noted reads as before.
    if (how === 'ACKNOWLEDGED') return `✓ Acknowledged by ${by}`;
    if (how === 'DONE') return `✓ Done by ${by}`;
    if (how === 'CLEARED') return `✓ Ticket closed by ${by}`;
    return `Noted by ${by}`;
  }
  // 2026-12-14: a thread that waited on nobody opens a ticket with the next message.
  if (type === 'TICKET_OPENED' && str(m.type) === 'THREAD') return str(m.line) || 'Ticket opened';
  if (type === 'TICKET_CLOSED' && str(m.type) === 'CLIENT_ISSUE' && str(m.how).toUpperCase() === 'RESOLVE') return str(m.line) || `Resolved by ${by}`;
  // T-338 / ADR 0072: QC pass on a message held for QC writes "QC passed by X" on that message.
  if (type === 'QC_PASSED') return str(m.line) || `QC passed by ${by}`;
  return null;
};
