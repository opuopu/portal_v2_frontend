'use client';

import { useQuery, type QueryClient } from '@tanstack/react-query';
import { ApiError, api } from '@/lib/api';

// T-302 (ADR 0060 §6, v4 wording 3.4): My tasks for an Ops member. The server sorts the rows (High priority first,
// then the nearest deadline) and writes the deadline and progress words; the screen shows them as they come.

export type TaskReminder = {
  id: string;
  type: string;
  name: string;
  ownerSide: 'SALES' | 'OPERATION';
  openedAt: string;
  ageMinutes: number;
  dueAt: string | null;
  minutesLeft: number | null;
  late: boolean;
};

export type MyTask = {
  projectId: string;
  projectName: string;
  client: string;
  /** Sent by GET /work/my-desk (T-323); shown after the client. */
  profileName?: string | null;
  /** T-323: the project's next meeting that is not cancelled; sent by GET /work/my-desk. */
  meetingAt?: string | null;
  orderId: string | null;
  orderNumber: string | null;
  stage: string | null;
  stageLabel: string | null;
  priority: 'LOW' | 'MEDIUM' | 'HIGH' | null;
  deadlineAt: string | null;
  lateMinutes: number | null;
  deadlineText: string | null;
  internalDeadlineAt: string | null;
  progress: number | null;
  progressText: string | null;
  helper: boolean;
  noLogToday: boolean;
  marks: string[];
  openTickets: number;
  reminders: TaskReminder[];
};

export type MyTasks = { count: number; tasks: MyTask[] };
export type SubmitQcReply = { orderId: string; stage: string; message?: string };

export const MY_TASKS_KEY = ['work', 'my-tasks'] as const;

/** T-323: an Operation member's My dashboard (GET /work/my-desk): their own counts, orders and open tickets. */
export type MyDeskTicket = TaskReminder & { projectId: string; orderId: string | null; orderNumber: string | null; client: string; projectName: string; canResolve: boolean };
export type DeskMeeting = { id: string; projectId: string | null; orderId: string | null; scheduledAt: string; link: string | null; client: string | null; projectName: string | null };
/** T-325: late, waitingOnUs (= openTickets) and waitingOnSales come from the server's one ticket scope and late rule. */
export type MyDesk = {
  counts: { openOrders: number; late?: number; dueSoon: number; openTickets: number; waitingOnUs?: number; waitingOnSales?: number; runningIssues: number };
  /** T-327: today's meetings (office day) on the member's own projects, soonest first. */
  meetingsToday?: DeskMeeting[];
  orders: MyTask[];
  tickets: MyDeskTicket[];
  waitingOnSalesTickets?: MyDeskTicket[];
};
/** Under MY_TASKS_KEY on purpose: everything that refreshes My tasks (a submit, a live stage, ticket or assignment event) refreshes the dashboard too. */
export const MY_DESK_KEY = ['work', 'my-tasks', 'desk'] as const;

export const TASKS_TEXT = {
  title: 'My tasks',
  empty: 'No orders assigned to you yet. Your Lead assigns new orders.',
  priority: 'Priority',
  internalDeadline: 'Internal deadline',
  reminders: 'Reminders',
  submit: 'Submit for QC',
  submitAsk: 'Add the delivery files and a note. They are posted to the thread, then your Lead checks the order.',
  submitNote: 'Delivery note',
  submitNotePlaceholder: 'What is delivered?',
  submitNoteShort: 'Write a short delivery note.',
  submitFilesBad: 'Only images and PDFs up to 25 MB can be attached.',
  deliveryError: "Couldn't post the delivery. Nothing was submitted. Try again.",
  deliveryPosted: 'Your delivery is posted in the thread. Only the submit is left.',
  submitted: 'Sent to your Lead for QC.',
  loadError: "Couldn't load your tasks. Try again.",
  submitError: "Couldn't submit for QC. Try again.",
  addLog: 'Add daily log',
  logPlaceholder: "A short note about today's work",
  logShort: "Write a short note about today's work.",
  logAdded: 'Daily log added.',
  logError: "Couldn't save the daily log. Try again.",
  openThread: 'Open thread',
  startWork: 'Start work',
  qcNotes: 'See QC notes',
} as const;

export const fetchMyTasks = () => api.request<MyTasks>('/work/my-tasks');
export const submitForQc = (orderId: string) => api.request<SubmitQcReply>(`/work/orders/${orderId}/submit-qc`, { method: 'POST' });

/** The server's 403: "My tasks is for the Operation team." */
const notOps = (e: unknown): boolean => e instanceof ApiError && e.status === 403;

/**
 * The list. A person outside the Operation team gets one 403 and is not asked again (a live event does not refetch
 * a query that is switched off), so the menu can ask the same query to know who sees the item.
 */
export function useMyTasks(on = true) {
  return useQuery({
    queryKey: MY_TASKS_KEY,
    queryFn: fetchMyTasks,
    staleTime: 30_000,
    retry: false,
    enabled: (q) => on && !notOps(q.state.error),
  });
}

export const fetchMyDesk = () => api.request<MyDesk>('/work/my-desk');

/** T-323: the member's dashboard. Like the list, a person outside the Operation team gets one 403 and is not asked again. */
export function useMyDesk() {
  return useQuery({
    queryKey: MY_DESK_KEY,
    queryFn: fetchMyDesk,
    staleTime: 30_000,
    retry: false,
    enabled: (q) => !notOps(q.state.error),
  });
}

/** T-323: a Daily log from the order's card. T-325: it names the card's order, so that order is the one updated. */
export const postDailyLog = (projectId: string, body: string, progress: number, orderId?: string | null) =>
  api.request<unknown>(`/work/projects/${projectId}/items`, {
    method: 'POST',
    body: { kind: 'DAILY_LOG', body, progress, readyToShare: false, attachments: [], ...(orderId ? { orderId } : {}) },
  });

export type DeliveryFile = { key: string; name: string; contentType: string; size: number };
/**
 * The delivery files and note before Submit for QC, posted to the thread. T-325: a plain work update on the card's
 * order (Operation no longer sends the Delivery type; delivery to Sales goes through QC pass).
 */
export const postDelivery = (projectId: string, body: string, attachments: DeliveryFile[], orderId?: string | null) =>
  api.request<unknown>(`/work/projects/${projectId}/items`, {
    method: 'POST',
    body: { kind: 'WORK_UPDATE', updateType: 'UPDATE', body, readyToShare: false, attachments, ...(orderId ? { orderId } : {}) },
  });

/** The server's own words when it refuses the Delivery post (400, 403); a plain line otherwise. */
export const deliveryError = (e: unknown): string => (e instanceof ApiError && (e.status === 400 || e.status === 403) && e.message ? e.message : TASKS_TEXT.deliveryError);

/** A Daily log is for an order that is still being worked on. */
export const canAddDailyLog = (t: Pick<MyTask, 'stage' | 'orderId'>): boolean =>
  !!t.orderId && (t.stage === 'TODO' || t.stage === 'IN_PROGRESS' || t.stage === 'WAITING_ON_SALES' || t.stage === 'QC_FAILED' || t.stage === 'REVISION');

/** The server's own words when it refuses a Daily log (400, 403); a plain line otherwise. */
export const dailyLogError = (e: unknown): string => (e instanceof ApiError && (e.status === 400 || e.status === 403) && e.message ? e.message : TASKS_TEXT.logError);

export function invalidateMyTasks(qc: QueryClient): void {
  void qc.invalidateQueries({ queryKey: MY_TASKS_KEY });
}

/** Submit for QC is for the order's assignee (never a helper) while the order is In progress, QC failed or in Revision (T-325). */
export const canSubmitForQc = (t: Pick<MyTask, 'helper' | 'stage' | 'orderId'>): boolean =>
  !t.helper && (t.stage === 'IN_PROGRESS' || t.stage === 'QC_FAILED' || t.stage === 'REVISION') && !!t.orderId;

/** The server's own words when it refuses (not the assignee, already in QC, wrong stage); a plain line otherwise. */
export const submitError = (e: unknown): string => {
  if (e instanceof ApiError && [403, 404, 409].includes(e.status) && e.message) return e.message;
  return TASKS_TEXT.submitError;
};

/** The list could not be read: the server's words for someone outside the Operation team, a plain line otherwise. */
export const tasksLoadError = (e: unknown): string => (notOps(e) && (e as ApiError).message ? (e as ApiError).message : TASKS_TEXT.loadError);

const untilText = (dueAt: string | null, now: number): string | null => {
  if (!dueAt) return null;
  const ms = Date.parse(dueAt) - now;
  if (Number.isNaN(ms) || ms <= 0) return null;
  const hours = Math.floor(ms / 3_600_000);
  return hours >= 24 ? `${Math.floor(hours / 24)} d` : hours >= 1 ? `${hours} h` : `${Math.max(1, Math.round(ms / 60_000))} min`;
};

// The reminder that matters most comes first; one line and one timer per order.
const GUIDE_ORDER = ['CLIENT_ISSUE', 'CLIENT_UPDATE_DUE', 'CLIENT_WANTS_UPDATE', 'NO_DAILY_LOG', 'REQUEST_INFO', 'QC_WAITING', 'REQUEST_DELIVERY'];
/**
 * T-327: what the member should do next on an order, in one sentence with one timer. It comes from the order's open
 * reminders (the most pressing one), else from its stage. Null when there is nothing to say. `timed` tells the card
 * whether the sentence carries the timer, so a card never shows two.
 */
export const reminderGuide = (t: Pick<MyTask, 'reminders' | 'stage' | 'noLogToday'>, now: number = Date.now()): { text: string; /** The sentence already names the time left. */ timed: boolean } | null => {
  const say = (text: string, timed = false) => ({ text, timed });
  const top = [...t.reminders].sort((a, b) => {
    const rank = (x: TaskReminder) => (GUIDE_ORDER.indexOf(x.type) + 1 || GUIDE_ORDER.length + 1);
    return rank(a) - rank(b);
  })[0];
  const left = top ? untilText(top.dueAt, now) : null;
  switch (top?.type) {
    case 'CLIENT_ISSUE':
      return say(`A client issue is open. Answer it in the thread${left ? ` within ${left}` : ' now'}.`, !!left);
    case 'CLIENT_UPDATE_DUE':
      return say(`Sales sends the client update ${left ? `in ${left}` : 'soon'}. Add today's log so it is accurate.`, !!left);
    case 'CLIENT_WANTS_UPDATE':
      return say(`The client wants an update. Add a daily log${left ? ` within ${left}` : ' now'}.`, !!left);
    case 'NO_DAILY_LOG':
      return say(`No daily log yet. Add today's log${left ? ` within ${left}, before it goes to your Lead` : ' now'}.`, !!left);
    case 'REQUEST_INFO':
      return say('Waiting on Sales for info. You can keep working on what you have.');
    case 'QC_WAITING':
      return say('With your Lead for QC. Nothing to do until it is checked.');
    case 'REQUEST_DELIVERY':
      return say('QC passed. Sales has been asked to deliver.');
    default:
      break;
  }
  if (top) return say(`${top.name}${left ? ` · ${left} left` : ''}. Open the thread to answer it.`, !!left);
  if (t.stage === 'QC_FAILED') return say('QC failed. Read the QC notes, fix it and submit again.');
  if (t.stage === 'REVISION') return say('The client asked for a revision. Add a daily log, then submit for QC.');
  if (t.stage === 'TODO') return say('Not started yet. Start work to move it to In progress.');
  if (t.noLogToday) return say("No log today. Add today's log before you finish.");
  return null;
};

const PRIORITY: Record<string, string> = { HIGH: 'High', MEDIUM: 'Medium', LOW: 'Low' };
export const priorityText = (p: string | null): string | null => (p ? (PRIORITY[p] ?? null) : null);

const DAY = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', timeZone: 'Asia/Dhaka' });
/** "10 Dec" in Asia/Dhaka, the same day the server's "Due 10 Dec" names. */
export const dayText = (iso: string | null): string | null => {
  if (!iso) return null;
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? null : DAY.format(d);
};

const DHAKA_DAY = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dhaka', year: 'numeric', month: '2-digit', day: '2-digit' });
const sameOfficeDay = (a: Date, b: Date): boolean => DHAKA_DAY.format(a) === DHAKA_DAY.format(b);

/** T-323: the deadline chip of a row: "Late" once the deadline has passed, "Due today" on its office day, nothing otherwise. */
export const deadlineChip = (t: Pick<MyTask, 'deadlineAt' | 'lateMinutes'>, now: number = Date.now()): { label: string; tone: 'danger' | 'warn' } | null => {
  if (t.lateMinutes !== null && t.lateMinutes > 0) return { label: 'Late', tone: 'danger' };
  if (!t.deadlineAt) return null;
  const d = new Date(t.deadlineAt);
  if (Number.isNaN(d.getTime())) return null;
  return sameOfficeDay(d, new Date(now)) ? { label: 'Due today', tone: 'warn' } : null;
};

/** "3 d left" or "5 h left" for a deadline that has not passed; null when there is none or it is late. */
export const timeLeftText = (deadlineAt: string | null, now: number = Date.now()): string | null => {
  if (!deadlineAt) return null;
  const ms = Date.parse(deadlineAt) - now;
  if (Number.isNaN(ms) || ms <= 0) return null;
  const hours = Math.floor(ms / 3_600_000);
  return hours >= 24 ? `${Math.floor(hours / 24)} d left` : hours >= 1 ? `${hours} h left` : 'under 1 h left';
};

const CLOCK = new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit', hour12: true, timeZone: 'Asia/Dhaka' });
/** "Meeting 10 PM" today, "Meeting 12 Dec, 10 PM" on another day (office time). Null with no meeting. */
export const meetingText = (iso: string | null | undefined, now: number = Date.now()): string | null => {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  const time = CLOCK.format(d).replace(':00', '').replace(/\s+/g, ' ');
  return sameOfficeDay(d, new Date(now)) ? `Meeting ${time}` : `Meeting ${DAY.format(d)}, ${time}`;
};
