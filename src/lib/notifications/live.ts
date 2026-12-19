import type { QueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { mergeSince } from '@/lib/work/paging';
import type { AppNotification } from '@/lib/realtime/notifications';

// ADR 0047: loaded notification lists are changed in place. A live notification goes on top of every loaded
// list it belongs to; read and mute marks change the loaded rows; nothing fetches a whole list again.

export const LIST_KEY = ['notifications', 'list'] as const;
export const UNREAD_KEY = ['notifications', 'unread-count'] as const;

/** Activity asks for 20 a page; the bell for the latest 10. */
export const ACTIVITY_PAGE = 20;
export const BELL_LIMIT = 10;

export type ListPage = { data: AppNotification[]; meta: { nextCursor: string | null } | null };
type Infinite = { pages: ListPage[]; pageParams: unknown[] };

const UPDATES = new Set([
  'WORK_ITEM_NEW',
  'WORK_QUICK_UPDATE',
  'WORK_STATUS_CHANGED',
  'WORK_WAITING',
  'MAINTENANCE_PROJECT_CREATED',
  'PROJECT_ASSIGNED',
  'PROJECT_TEAM_CHANGED',
  'PROJECT_BULK_ASSIGNED',
  'UPDATE_SHEET_CREATED',
  'UPDATE_WAITING',
]);

/** T-327: the urgent notices (late, waiting on the person, escalated). The server keeps the same list (URGENT_TYPES). */
export const URGENT_TYPES = new Set([
  'TICKET_REMINDER',
  'TICKET_ESCALATED',
  'DEADLINE_24H',
  'DEADLINE_2H',
  'WORK_WAITING',
  'UPDATE_WAITING',
  'ISSUE_RAISED',
  'QC_WAITING',
  'QC_SENT_BACK',
  'NOBODY_HOLDING',
  'MEETING_REMINDER',
  'COMPLAINT_CREATED',
]);
export const isUrgentNotice = (n: Pick<AppNotification, 'type'>): boolean => URGENT_TYPES.has(n.type);
/** T-327: the Activity badge in the menu: unread urgent notices only. */
export const URGENT_KEY = ['notifications', 'urgent-count'] as const;

/** Whether a row belongs in a list with this filter (the server applies the same rule). */
export function inFilter(filter: string, n: Pick<AppNotification, 'type' | 'readAt'>): boolean {
  switch (filter) {
    case 'unread':
      return n.readAt === null;
    case 'urgent':
      return URGENT_TYPES.has(n.type);
    case 'updates':
      return UPDATES.has(n.type);
    case 'meetings':
      return n.type.startsWith('MEETING_');
    case 'issues':
      return n.type.startsWith('ISSUE_') || n.type === 'ISSUES_OPEN';
    default:
      return true;
  }
}

/** The list keys: ['notifications','list', limit] for the bell and short lists, ['notifications','list','activity', filter] for Activity. */
export const bellKey = (limit: number) => [...LIST_KEY, limit] as const;
export const activityKey = (filter: string) => [...LIST_KEY, 'activity', filter] as const;

const describeKey = (key: readonly unknown[]): { path: string; filter: string; cap: number | null } | null => {
  if (typeof key[2] === 'number') return { path: `/notifications?limit=${key[2]}`, filter: 'all', cap: key[2] };
  if (key[2] === 'activity' && typeof key[3] === 'string') return { path: `/notifications?limit=${ACTIVITY_PAGE}&filter=${key[3]}`, filter: key[3], cap: null };
  return null;
};

const isInfinite = (v: unknown): v is Infinite => !!v && typeof v === 'object' && Array.isArray((v as Infinite).pages);

/** ADR 0047 (T-218): technical notices live on the Super Admin System log, never in these lists or the count. */
export const SYSTEM_TYPES = new Set(['JOB_FAILED', 'SYNC_ERROR']);
export const isSystemNotice = (n: Pick<AppNotification, 'type'>): boolean => SYSTEM_TYPES.has(n.type);

/** A live notification on top of every loaded list it fits; a short list (the bell) keeps its length. */
export function insertLive(qc: QueryClient, n: AppNotification): void {
  for (const [key, value] of qc.getQueriesData<Infinite>({ queryKey: LIST_KEY })) {
    const d = describeKey(key);
    if (!d || !isInfinite(value) || isSystemNotice(n) || !inFilter(d.filter, n)) continue;
    // ADR 0051: the same event (live, or already fetched with its row id) is never shown twice.
    if (value.pages.some((p) => p.data.some((r) => r.id === n.id || (!!n.eventId && r.eventId === n.eventId)))) continue;
    const [first, ...rest] = value.pages.length ? value.pages : [{ data: [], meta: null }];
    const top = [n, ...first.data];
    qc.setQueryData<Infinite>(key, { ...value, pages: [{ ...first, data: d.cap ? top.slice(0, d.cap) : top }, ...rest] });
  }
}

/** Changes loaded rows in place (read marks, mute flags). */
export function patchRows(qc: QueryClient, fn: (r: AppNotification) => AppNotification): void {
  qc.setQueriesData<Infinite>({ queryKey: LIST_KEY }, (old) =>
    isInfinite(old) ? { ...old, pages: old.pages.map((p) => ({ ...p, data: p.data.map(fn) })) } : old,
  );
}

/** One row read: in place, and the count goes down by one. */
export function markReadLocally(qc: QueryClient, id: string, wasUnread: boolean): void {
  const at = new Date().toISOString();
  patchRows(qc, (r) => (r.id === id && r.readAt === null ? { ...r, readAt: at } : r));
  if (wasUnread) qc.setQueryData<number>(UNREAD_KEY, (c) => Math.max(0, (c ?? 0) - 1));
}

/** Everything read: in place, count to zero. */
export function markAllReadLocally(qc: QueryClient): void {
  const at = new Date().toISOString();
  patchRows(qc, (r) => (r.readAt === null ? { ...r, readAt: at } : r));
  qc.setQueryData<number>(UNREAD_KEY, 0);
}

/** After a reconnect: each loaded list fetches its first page once and the new rows go on top (no full reload). */
export async function catchUpLists(qc: QueryClient): Promise<void> {
  const lists = qc.getQueriesData<Infinite>({ queryKey: LIST_KEY });
  await Promise.all(
    lists.map(async ([key, value]) => {
      const d = describeKey(key);
      if (!d || !isInfinite(value)) return;
      try {
        const fresh = (await api.requestFull<AppNotification[], { nextCursor: string | null }>(d.path)).data;
        const known = new Set(value.pages.flatMap((p) => p.data.map((r) => r.id)));
        // ADR 0051: a row already shown live (keyed by eventId) is not added again with its row id.
        const knownEvents = new Set(value.pages.flatMap((p) => p.data.map((r) => r.eventId).filter((x): x is string => !!x)));
        const added = fresh.filter((r) => !known.has(r.id) && !(r.eventId && knownEvents.has(r.eventId)));
        if (added.length === 0) return;
        const merged = mergeSince(value.pages.map((p) => p.data), added, []);
        const pages = merged.map((data, i) => ({ ...(value.pages[i] ?? { meta: null }), data: i === 0 && d.cap ? data.slice(0, d.cap) : data }));
        qc.setQueryData<Infinite>(key, { ...value, pages });
      } catch {
        // The next live event or opening the list again catches up.
      }
    }),
  );
}
