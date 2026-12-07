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
  /** Not sent by GET /work/my-tasks today; shown after the client when the server adds it. */
  profileName?: string | null;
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

export const TASKS_TEXT = {
  title: 'My tasks',
  empty: 'No orders assigned to you yet. Your Lead assigns new orders.',
  priority: 'Priority',
  internalDeadline: 'Internal deadline',
  reminders: 'Reminders',
  submit: 'Submit for QC',
  submitAsk: 'Submit this order for QC? Your Lead will check it.',
  submitted: 'Sent to your Lead for QC.',
  loadError: "Couldn't load your tasks. Try again.",
  submitError: "Couldn't submit for QC. Try again.",
} as const;

export const fetchMyTasks = () => api.request<MyTasks>('/work/my-tasks');
export const submitForQc = (orderId: string) => api.request<SubmitQcReply>(`/work/orders/${orderId}/submit-qc`, { method: 'POST' });

/** The server's 403: "My tasks is for the Operation team." */
const notOps = (e: unknown): boolean => e instanceof ApiError && e.status === 403;

/**
 * The list. A person outside the Operation team gets one 403 and is not asked again (a live event does not refetch
 * a query that is switched off), so the menu can ask the same query to know who sees the item.
 */
export function useMyTasks() {
  return useQuery({
    queryKey: MY_TASKS_KEY,
    queryFn: fetchMyTasks,
    staleTime: 30_000,
    retry: false,
    enabled: (q) => !notOps(q.state.error),
  });
}

export function invalidateMyTasks(qc: QueryClient): void {
  void qc.invalidateQueries({ queryKey: MY_TASKS_KEY });
}

/** Submit for QC is for the order's assignee (never a helper) while the order is In progress. */
export const canSubmitForQc = (t: Pick<MyTask, 'helper' | 'stage' | 'orderId'>): boolean => !t.helper && t.stage === 'IN_PROGRESS' && !!t.orderId;

/** The server's own words when it refuses (not the assignee, already in QC, wrong stage); a plain line otherwise. */
export const submitError = (e: unknown): string => {
  if (e instanceof ApiError && [403, 404, 409].includes(e.status) && e.message) return e.message;
  return TASKS_TEXT.submitError;
};

/** The list could not be read: the server's words for someone outside the Operation team, a plain line otherwise. */
export const tasksLoadError = (e: unknown): string => (notOps(e) && (e as ApiError).message ? (e as ApiError).message : TASKS_TEXT.loadError);

const PRIORITY: Record<string, string> = { HIGH: 'High', MEDIUM: 'Medium', LOW: 'Low' };
export const priorityText = (p: string | null): string | null => (p ? (PRIORITY[p] ?? null) : null);

const DAY = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', timeZone: 'Asia/Dhaka' });
/** "10 Dec" in Asia/Dhaka, the same day the server's "Due 10 Dec" names. */
export const dayText = (iso: string | null): string | null => {
  if (!iso) return null;
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? null : DAY.format(d);
};
