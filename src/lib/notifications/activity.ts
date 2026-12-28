import type { AppNotification } from '@/lib/realtime/notifications';
import { describeNotification } from '@/lib/realtime/notifications';

// ADR 0043: the Activity page's pure helpers: filters, day groups and the "<who> <what>" line.

// ADR 0047: 20 a page in Activity, the latest 10 in the bell.
export { ACTIVITY_PAGE, BELL_LIMIT } from './live';

export type ActivityFilter = 'all' | 'unread' | 'urgent' | 'updates' | 'meetings' | 'issues';
export const ACTIVITY_FILTERS: { value: ActivityFilter; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'unread', label: 'Unread' },
  // T-327: urgent notices apart from normal updates; the menu badge counts the unread ones of these only.
  { value: 'urgent', label: 'Urgent' },
  { value: 'updates', label: 'Updates' },
  { value: 'meetings', label: 'Meetings' },
  { value: 'issues', label: 'Issues' },
];

export type ActivityKind = 'message' | 'quick' | 'status' | 'waiting' | 'meeting' | 'issue' | 'project' | 'mention' | 'other';

export function activityKind(type: string): ActivityKind {
  if (type === 'WORK_ITEM_NEW') return 'message';
  if (type === 'WORK_QUICK_UPDATE') return 'quick';
  if (type === 'WORK_STATUS_CHANGED') return 'status';
  if (type === 'WORK_WAITING' || type === 'UPDATE_WAITING' || type.startsWith('DEADLINE_')) return 'waiting';
  if (type === 'UPDATE_SHEET_CREATED') return 'message';
  if (type.startsWith('MEETING_')) return 'meeting';
  if (type.startsWith('ISSUE_') || type === 'ISSUES_OPEN') return 'issue';
  if (type.startsWith('PROJECT_') || type === 'MAINTENANCE_PROJECT_CREATED') return 'project';
  if (type === 'CHAT_MENTION') return 'mention';
  return 'other';
}

const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();

/** "Today", "Yesterday", or a date such as "Mon, 24 Nov" (with the year when it is not this year). */
export function dayLabel(iso: string, now: Date = new Date()): string {
  const d = new Date(iso);
  const days = Math.round((startOfDay(now) - startOfDay(d)) / 86_400_000);
  if (days === 0) return 'Today';
  if (days === 1) return 'Yesterday';
  return d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', ...(d.getFullYear() !== now.getFullYear() ? { year: 'numeric' } : {}) });
}

/** Rows grouped by day in the order given (newest first). */
export function groupByDay<T extends { createdAt: string }>(rows: T[], now: Date = new Date()): { label: string; rows: T[] }[] {
  const out: { label: string; rows: T[] }[] = [];
  for (const r of rows) {
    const label = dayLabel(r.createdAt, now);
    const last = out[out.length - 1];
    if (last && last.label === label) last.rows.push(r);
    else out.push({ label, rows: [r] });
  }
  return out;
}

type Payload = Record<string, unknown>;
const str = (p: Payload, k: string): string => (typeof p[k] === 'string' ? (p[k] as string) : '');

const POST_WHAT: Record<string, string> = {
  CLIENT_MESSAGE: 'sent a client message',
  CLIENT_WANTS_UPDATE: 'says the client wants an update',
  WORK_UPDATE: 'posted a work update',
  ASK_FEEDBACK: 'asked for feedback',
};
/** ADR 0059: a Draft or Delivery names itself. */
const TYPE_WHAT: Record<string, string> = { DRAFT: 'posted a draft', DELIVERY: 'posted a delivery' };
const STATUS_WORD: Record<string, string> = { ACKNOWLEDGED: 'Acknowledged', DONE: 'Done', RESOLVED: 'resolved', WIP: 'in progress' };

/** ADR 0047 (T-218): who did it when no person did; automatic events still read "<who> <what>". */
export const SYSTEM_WHO = 'STA PORTAL';
export const SHEET_WHO = 'KAM sheet';

const lower = (v: string) => v.replace(/_/g, ' ').toLowerCase();

/** "<who> <what>" for every notification type. `who` is never empty: automatic events name the portal or the KAM sheet. */
export function activityLine(n: Pick<AppNotification, 'type' | 'payload'>): { who: string; what: string } {
  const p = (n.payload && typeof n.payload === 'object' ? n.payload : {}) as Payload;
  const actor = str(p, 'actorName');
  const status = str(p, 'status') || str(p, 'to');
  const pick = (): [string, string] | null => {
    switch (n.type) {
      case 'WORK_ITEM_NEW':
        return [actor, TYPE_WHAT[str(p, 'updateType')] ?? POST_WHAT[str(p, 'kind')] ?? 'posted an update'];
      case 'MAINTENANCE_PROJECT_CREATED':
        return [actor, 'created a maintenance project'];
      case 'WORK_QUICK_UPDATE':
        return [actor, 'sent a quick update'];
      case 'WORK_STATUS_CHANGED':
        return [actor, `marked your update ${STATUS_WORD[status] ?? (status || 'changed')}`];
      case 'WORK_WAITING':
        return [SYSTEM_WHO, 'flagged an update nobody has picked up'];
      case 'ISSUE_RAISED':
        return [actor, 'raised an issue'];
      case 'ISSUE_STATUS_CHANGED':
        return [actor, `moved an issue to ${STATUS_WORD[status] ?? (lower(status) || 'a new status')}`];
      case 'ISSUE_LINKED':
        return [SHEET_WHO, `linked issue ${str(p, 'orderNumber') || ''} to its project`.replace('  ', ' ')];
      case 'MEETING_SCHEDULED':
        return [actor, 'scheduled a meeting'];
      case 'MEETING_CHANGED':
        return [actor, 'rescheduled a meeting'];
      case 'MEETING_CANCELLED':
        return [actor, 'cancelled a meeting'];
      case 'MEETING_REMINDER':
        return [SYSTEM_WHO, `reminds you: meeting in ${typeof p.minutes === 'number' ? p.minutes : 30} minutes`];
      case 'PROJECT_TEAM_CHANGED':
        return [actor || SHEET_WHO, 'assigned a new project to your team'];
      case 'PROJECT_BULK_ASSIGNED':
        return [SHEET_WHO, `assigned ${typeof p.count === 'number' ? p.count : 'several'} new projects to your team`];
      case 'PROJECT_ASSIGNED':
        return [actor || 'Your lead', 'assigned you to a project'];
      case 'DEADLINE_24H':
        return [SYSTEM_WHO, 'says the deadline is in 24 hours'];
      case 'DEADLINE_2H':
        return [SYSTEM_WHO, 'says the deadline is in 2 hours'];
      case 'UPDATE_SHEET_CREATED':
        return [str(p, 'createdBy') || 'Someone', `added an update for ${str(p, 'clientName') || 'a client'}`];
      case 'UPDATE_WAITING':
        return [SYSTEM_WHO, `says ${str(p, 'clientName') || 'an update'} is waiting on you`];
      case 'CHAT_MENTION':
        return [str(p, 'senderName') || 'Someone', 'mentioned you'];
      case 'COMPLAINT_CREATED':
        return [SYSTEM_WHO, `has a new complaint ${str(p, 'uniqueId')}${str(p, 'priority') ? ` (${lower(str(p, 'priority'))} priority)` : ''}`];
      case 'COMPLAINT_STATUS_CHANGED':
        return [SYSTEM_WHO, `says your complaint ${str(p, 'uniqueId')} is now ${lower(status)}`];
      default:
        return null;
    }
  };
  const got = pick();
  if (!got || !got[0]) return { who: SYSTEM_WHO, what: describeNotification(n) };
  return { who: got[0], what: got[1] };
}

/** The short preview under the line: the post's first 100 characters (ADR 0043), a mention, the quick phrase, or the order. */
export function activityPreview(n: Pick<AppNotification, 'type' | 'payload'>): string {
  const p = (n.payload && typeof n.payload === 'object' ? n.payload : {}) as Payload;
  if (str(p, 'preview')) return str(p, 'preview');
  if (n.type === 'WORK_QUICK_UPDATE') return /^[^:]+:\s(.+?) · /.exec(str(p, 'text'))?.[1] ?? '';
  if (n.type === 'WORK_WAITING') return /^Waiting ([^·]+?) ·/.exec(str(p, 'text'))?.[1]?.trim() ?? '';
  if (n.type.startsWith('MEETING_') && str(p, 'scheduledAt')) return new Date(str(p, 'scheduledAt')).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
  if (n.type === 'ISSUE_RAISED') return lower(str(p, 'reason'));
  if (n.type === 'ISSUE_STATUS_CHANGED' && str(p, 'from')) return `${lower(str(p, 'from'))} → ${lower(str(p, 'to'))}`;
  return '';
}

/** "client | profile | $ —" is a project with no amount: the last part says nothing. */
export const withoutBlankAmount = (name: string): string => name.replace(/\s*\|\s*\$ —$/, '');

export const projectNameOf = (n: Pick<AppNotification, 'payload'>): string => {
  const p = (n.payload && typeof n.payload === 'object' ? n.payload : {}) as Payload;
  return withoutBlankAmount(str(p, 'projectName') || str(p, 'name') || str(p, 'teamName') || str(p, 'profileName'));
};
