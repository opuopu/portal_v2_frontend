// My Work v2 (ADR 0033): response shapes of /work and the small helpers the screen shares.

export type Side = 'OPERATION' | 'SALES';
export type ItemStatus = 'NEW' | 'ACKNOWLEDGED' | 'DONE';
/** T-289 / ADR 0060: Client issue and Meeting (Sales) and Daily log (Operation) joined the list. */
export type ItemKind = 'WORK_UPDATE' | 'CLIENT_MESSAGE' | 'CLIENT_WANTS_UPDATE' | 'ASK_FEEDBACK' | 'QUICK_UPDATE' | 'CLIENT_ISSUE' | 'MEETING' | 'DAILY_LOG' | 'REQUEST_DELIVERY';
/**
 * A Meeting item's card. T-308 / ADR 0061: time, link and who joins come from the meeting row, so a reschedule shows.
 * `people` are who joins by name; `joins` is the free text of a meeting sent before T-308.
 */
export type ItemMeeting = {
  id: string;
  scheduledAt: string | null;
  link: string | null;
  cancelled?: boolean;
  joinIds?: string[];
  people?: { id: string; fullName: string }[];
  joins?: string | null;
};
/** T-308: someone who can see the project, for the Meeting's Who joins picker. */
export type MeetingPerson = { id: string; fullName: string; side: Side };
/** ADR 0059: what a work update is; fixed once sent. */
export type UpdateType = 'UPDATE' | 'DRAFT' | 'DELIVERY';
export const UPDATE_TYPE_LABEL: Record<UpdateType, string> = { UPDATE: 'Update', DRAFT: 'Draft', DELIVERY: 'Delivery' };
export type Person = { id: string; fullName: string };
export type Attachment = { id: string; key: string; name: string; contentType: string; size: number };

export type ProjectHead = {
  id: string;
  orderNumber: string | null;
  clientName: string | null;
  profileName: string | null;
  status: string;
  dueAt: string | null;
  operationTeam: string | null;
  salesTeam: string | null;
  /** The project title from the KAM sheet (client, profile and amount). */
  name?: string | null;
  amountMissing?: boolean;
  /** ADR 0044: Total Project Value in cents, null when the sheet has none. */
  amountCents?: number | null;
  /** T-272: the current order's value in cents; null when it has none, left out when there is no current order. */
  orderValueCents?: number | null;
  noTeam?: boolean;
  operationTeamId?: string | null;
};

export type Item = {
  id: string;
  kind: ItemKind;
  fromSide: Side;
  body: string;
  readyToShare: boolean;
  /** ADR 0059: older items and every non-work-update read UPDATE. */
  updateType?: UpdateType;
  /** T-289: a Daily log's progress (0-100 in steps of 10); null on every other kind. */
  progress?: number | null;
  /** T-289: a Meeting's card; null on every other kind. */
  meeting?: ItemMeeting | null;
  status: ItemStatus | null;
  statusChangedAt: string | null;
  openedByReceiver: boolean;
  /** ADR 0060: the order it was written on. */
  orderId?: string | null;
  createdAt: string;
  createdBy: Person;
  owner: Person | null;
  attachments: Attachment[];
  /** ADR 0153: the message this one replies to; `body` null when that message was deleted or is held for QC. */
  replyTo?: { id: string; author: string; body: string | null } | null;
  /** The people its `<@id>` tokens name; `onOrder` false once they left the order. */
  mentions?: { id: string; name: string; onOrder: boolean }[];
  mine: boolean;
  canSetStatus: boolean;
  canTakeOver: boolean;
  canCancel: boolean;
  /** ADR 0079: set when its author edited it. */
  editedAt?: string | null;
  /** T-326: the author may edit a Daily log until `editUntil` (15 minutes after sending). */
  canEdit?: boolean;
  editUntil?: string | null;
  /**
   * T-338 / ADR 0072: an Ops member's Draft or Delivery held for QC. PENDING and FAILED reach only Operation (the
   * server leaves them out for Sales); qcNote is the QC fail note for the member.
   */
  qcState?: 'PENDING' | 'PASSED' | 'FAILED' | null;
  qcNote?: string | null;
  qcAt?: string | null;
  qcBy?: Person | null;
};

export type WorkEvent = {
  id: string;
  itemId: string | null;
  type:
    | 'POSTED'
    | 'STATUS_CHANGED'
    | 'TOOK_OVER'
    | 'CANCELLED'
    | 'KAM_STATUS'
    | 'ISSUE_RAISED'
    | 'ISSUE_STATUS'
    | 'MEETING_SCHEDULED'
    | 'MEETING_CHANGED'
    | 'MEETING_CANCELLED'
    | 'CLOSED'
    | 'REOPENED'
    | 'PROJECT_CREATED'
    | 'INSTRUCTION_SHEET'
    | 'ORDER_ADDED'
    | 'TURN_CLEARED'
    | 'TICKET_OPENED'
    | 'THREAD_LEFT'
    | 'STAGE_CHANGED'
    | 'QC_PASSED'
    | 'QC_SENT_BACK';
  meta: Record<string, unknown> | null;
  /** ADR 0060: the order it was written on. */
  orderId?: string | null;
  at: string;
  actor: (Person & { side: Side | null }) | null;
};

export type ProjectView = {
  project: ProjectHead;
  mySide: Side | null;
  /** ADR 0121: a Super Admin on neither team; the composer offers both sides' kinds. */
  adminActs?: boolean;
  readOnly: boolean;
  /** ADR 0085: this person archived the thread for themselves. `archived` is the read-only lock. */
  archivedForMe?: boolean;
  /** ADR 0096: the caller kept this thread after the project changed team, so Leave thread shows. */
  canLeave?: boolean;
  /** ADR 0097 §12: the project team's Lead sees who kept the thread from the old team and may remove them. */
  canRemoveFollowers?: boolean;
  followers?: { userId: string; name: string }[];
  /** ADR 0078: read-only because the project was delivered more than 14 days ago. */
  archived?: boolean;
  lockAt?: string | null;
  issueOpen: boolean;
  nextMeeting: { id: string; scheduledAt: string } | null;
  lastEventId: string;
  syncedAt: string;
  canChangeTeam?: boolean;
  /** ADR 0058: may press "Sync from KAM" (fill empty fields from the sheet). */
  canKamFill?: boolean;
  /** ADR 0090: may move this delivered project to Maintenance. */
  canMarkMaintenance?: boolean;
  /** T-280: the held-by line; null when the project has no Sales profile with a team. */
  holding?: {
    profileId: string;
    profileName: string;
    holder: { id: string; name: string } | null;
    youHold: boolean;
    canTakeOver: boolean;
    canTakeProfile: boolean;
  } | null;
  /** ADR 0038: in the Open tab, and whether this person may close it. */
  open?: boolean;
  canClose?: boolean;
  items: Item[];
  events: WorkEvent[];
  /** ADR 0041: the loaded window is a page of the history; older items (and, after a jump, newer ones) are fetched. */
  hasOlder?: boolean;
  olderCursor?: string | null;
  hasNewer?: boolean;
  newerCursor?: string | null;
};

/** ADR 0045: one waiting item of a queue row. */
export type WaitingItem = { id: string; kind: ItemKind; fromSide: Side; body: string; status: ItemStatus | null; createdAt: string; createdBy: Person };

/** ADR 0045: a project with items waiting on my side, one row per project. `id` is the project id. */
export type QueueRow = {
  id: string;
  project: ProjectHead;
  waitingCount: number;
  newCount: number;
  late: boolean;
  oldestWaiting: WaitingItem;
  latestWaiting: WaitingItem;
  canClose?: boolean;
};

/** ADR 0041: full totals per My Work tab. */
export const TAB_COUNTS_KEY = ['work', 'tab-counts'] as const;
/** ADR 0056: `open` is every open project of the person's teams; there is no waiting split. */
export type TabCounts = { open: number; wip: number; maintenance: number; delivered: number };

export type ListRow = ProjectHead & {
  lastLine: { text: string; byId: string; byName: string; at: string } | null;
  newCount: number;
  late: boolean;
  unread: boolean;
};

/** ADR 0056: a row of the Open tab: every open project, latest activity first, with Close when allowed. */
export type OpenProjectRow = ListRow & { activityAt: string | null; canClose: boolean };

/** T-325: `actions` carries each phrase's action and the stages it fits (lib/work/ops-thread.ts). */
export type Phrases = Record<Side, string[]> & {
  actions?: Partial<Record<Side, { index: number; text: string; action: 'MESSAGE' | 'REQUEST_INFO' | 'DAILY_LOG' | 'SUBMIT_QC'; stages: string[] | null }[]>>;
};
export type PostInput = {
  kind: Exclude<ItemKind, 'QUICK_UPDATE' | 'REQUEST_DELIVERY'>;
  body?: string;
  readyToShare?: boolean;
  updateType?: UpdateType;
  /** Daily log only. */
  progress?: number;
  /** Meeting only. */
  meeting?: { scheduledAt: string; link?: string; joinIds?: string[] };
  attachments?: { key: string; name: string; contentType: string; size: number }[];
  /** T-325: the order the post is about; left out, the project's current order. */
  orderId?: string;
  /** ADR 0153: the message of this thread this one replies to. */
  replyToId?: string;
};

export const SIDE_NAME: Record<Side, string> = { OPERATION: 'Operation', SALES: 'Sales' };
export const otherSide = (s: Side): Side => (s === 'OPERATION' ? 'SALES' : 'OPERATION');
export const STATUS_LABEL: Record<ItemStatus, string> = { NEW: 'New', ACKNOWLEDGED: 'Acknowledged', DONE: 'Done' };
export const KIND_LABEL: Record<ItemKind, string> = {
  WORK_UPDATE: 'Work update',
  CLIENT_MESSAGE: 'Client message',
  CLIENT_WANTS_UPDATE: 'Client wants update',
  ASK_FEEDBACK: 'Request info',
  QUICK_UPDATE: 'Quick update',
  CLIENT_ISSUE: 'Client issue',
  MEETING: 'Meeting',
  DAILY_LOG: 'Daily log',
  // ADR 0062: posted by QC pass only, never picked.
  REQUEST_DELIVERY: 'Request delivery',
};
export const KAM_LABEL: Record<string, string> = {
  WIP: 'WIP',
  NRA: 'NRA',
  REVISION: 'Revision',
  ISSUES: 'Issues',
  MAINTENANCE: 'Maintenance',
  DELIVERED: 'Delivered',
  CANCELLED: 'Cancelled',
};
/** T-320: the chip colour of a KAM status, so WIP, Delivered and problems read apart at a glance. */
export const KAM_TONE: Record<string, 'ack' | 'done' | 'warn' | 'danger' | 'neutral'> = {
  WIP: 'ack',
  NRA: 'warn',
  REVISION: 'warn',
  ISSUES: 'danger',
  MAINTENANCE: 'neutral',
  DELIVERED: 'done',
  CANCELLED: 'neutral',
};
const REASON: Record<string, string> = {
  LONG_NO_UPDATE: 'Long time no update',
  CLIENT_MAY_CANCEL: 'Client may cancel',
  CLIENT_UNHAPPY: 'Client is unhappy',
  DEADLINE_AT_RISK: 'Deadline at risk',
  CUSTOM: 'Custom',
};

/** 2027-01-02 client rule: one word of any length is enough (the server checks it too); was 3 characters and 2 words. */
export const MIN_TEXT = 1;
export const MIN_WORDS = 1;
export const wordCount = (text: string) => text.trim().split(/\s+/).filter(Boolean).length;
export const POLL_MS = 60_000;
export const UNDO_MS = 5_000;

export const firstName = (p: Person | null | undefined): string => (p?.fullName ?? '').trim().split(/\s+/)[0] || 'Someone';

export const initials = (name: string | null | undefined): string => {
  const parts = (name ?? '').trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  return (parts.length === 1 ? parts[0].slice(0, 2) : parts[0][0] + parts[1][0]).toUpperCase();
};

const ZONE = 'Asia/Dhaka';
const fmt = (opts: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('en-US', { timeZone: ZONE, ...opts });
export const clock = (iso: string) => fmt({ hour: 'numeric', minute: '2-digit' }).format(new Date(iso));
export const dayKey = (iso: string) => fmt({ year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(iso));
export const dayLabel = (iso: string, now = Date.now()) => {
  const k = dayKey(iso);
  if (k === dayKey(new Date(now).toISOString())) return 'Today';
  if (k === dayKey(new Date(now - 86_400_000).toISOString())) return 'Yesterday';
  return fmt({ weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' }).format(new Date(iso));
};
export const dateTime = (iso: string) => fmt({ weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }).format(new Date(iso));
export const shortDate = (iso: string | null) => (iso ? fmt({ month: 'short', day: 'numeric' }).format(new Date(iso)) : '');

/** "3d", "5h", "12m" or "now". */
export const waited = (iso: string, now: number = Date.now()): string => {
  const m = Math.max(0, Math.floor((now - new Date(iso).getTime()) / 60_000));
  if (m < 1) return 'now';
  if (m < 60) return `${m}m`;
  if (m < 1440) return `${Math.floor(m / 60)}h`;
  return `${Math.floor(m / 1440)}d`;
};

export const syncedAgo = (iso: string, now: number = Date.now()): string => {
  const w = waited(iso, now);
  return w === 'now' ? 'Synced just now' : `Synced ${w} ago`;
};

export const toastFor = (status: ItemStatus, copied: boolean) => (copied ? 'Copied' : `Marked ${STATUS_LABEL[status]}`);

const metaStr = (e: WorkEvent, key: string): string => {
  const v = e.meta?.[key];
  return typeof v === 'string' ? v : '';
};
const who = (e: WorkEvent) => (e.actor ? `${firstName(e.actor)}${e.actor.side ? ` (${SIDE_NAME[e.actor.side]})` : ''}` : 'Someone');

/** The grey log line under an item for a status move or a take-over. Null for events that are not log lines. */
export const logLine = (e: WorkEvent): string | null => {
  if (e.type === 'TOOK_OVER') {
    const from = metaStr(e, 'fromName');
    return `${who(e)} took over${from ? ` from ${from.split(/\s+/)[0]}` : ''} · ${clock(e.at)}`;
  }
  if (e.type !== 'STATUS_CHANGED') return null;
  const to = metaStr(e, 'to') as ItemStatus;
  if (e.meta?.undo) return `${who(e)} undid the last change · now ${STATUS_LABEL[to] ?? to} · ${clock(e.at)}`;
  if (e.meta?.auto) return `${who(e)} posted, so this was closed as Done · ${clock(e.at)}`;
  if (e.meta?.copied) return `${who(e)} copied it for the client and marked it Done · ${clock(e.at)}`;
  return `${who(e)} marked it ${STATUS_LABEL[to] ?? to} · ${clock(e.at)}`;
};

const dayMonthFmt = new Intl.DateTimeFormat('en-GB', { timeZone: ZONE, day: 'numeric', month: 'short' });
/** "3 Dec". */
export const dayMonth = (iso: string | null): string => (iso ? dayMonthFmt.format(new Date(iso)) : '');

/** "$250" or "$1,250.50". */
export const money = (cents: number): string => {
  const whole = cents % 100 === 0;
  return `$${(cents / 100).toLocaleString('en-US', { minimumFractionDigits: whole ? 0 : 2, maximumFractionDigits: whole ? 0 : 2 })}`;
};

/**
 * v4 UI wording §1.1: the centered line of an ORDER_ADDED event, "New order #<id> · started <3 Dec> · due
 * <10 Dec> · $<value>". The event holds the order as it was added.
 */
export const orderAddedText = (e: WorkEvent): string => {
  const raw = e.meta?.valueCents;
  const cents = typeof raw === 'number' ? raw : typeof raw === 'string' && raw.trim() !== '' ? Number(raw) : NaN;
  const start = metaStr(e, 'startDate');
  const due = metaStr(e, 'deadlineAt');
  return [
    `New order #${metaStr(e, 'orderNumber') || '–'}`,
    start ? `started ${dayMonth(start)}` : null,
    due ? `due ${dayMonth(due)}` : 'no due date',
    Number.isFinite(cents) ? money(cents) : null,
  ]
    .filter(Boolean)
    .join(' · ');
};

export type NoteTone = 'general' | 'issue' | 'meeting' | 'resolved';
/** The centred note for an event that belongs to no item. Null for ones that are not notes. */
export const noteFor = (e: WorkEvent): { text: string; tone: NoteTone } | null => {
  const name = e.actor ? firstName(e.actor) : 'Someone';
  switch (e.type) {
    case 'KAM_STATUS': {
      const to = metaStr(e, 'to');
      // ADR 0090: moved by a person in the portal, not by the sheet.
      if (e.meta?.manual === true) return { text: `${name} moved the project to ${KAM_LABEL[to] ?? to} · ${clock(e.at)}`, tone: 'general' };
      return { text: `Status changed to ${KAM_LABEL[to] ?? to} (KAM sheet)`, tone: 'general' };
    }
    // ADR 0060: the order line, at the point the order was added.
    case 'ORDER_ADDED':
      return { text: orderAddedText(e), tone: 'general' };
    case 'ISSUE_RAISED': {
      const reason = metaStr(e, 'reason');
      const label = reason === 'CUSTOM' ? metaStr(e, 'remarks') || 'Custom' : (REASON[reason] ?? 'Issue');
      return { text: `${name} raised an issue: ${label} · ${clock(e.at)}`, tone: 'issue' };
    }
    case 'ISSUE_STATUS': {
      const to = metaStr(e, 'to');
      const text = `${name} moved the issue to ${to.charAt(0) + to.slice(1).toLowerCase()} · ${clock(e.at)}`;
      return { text, tone: to === 'RESOLVED' ? 'resolved' : 'issue' };
    }
    case 'MEETING_SCHEDULED': {
      const at = metaStr(e, 'scheduledAt');
      return { text: `${name} scheduled a meeting${at ? ` · ${dateTime(at)}` : ''}`, tone: 'meeting' };
    }
    case 'MEETING_CHANGED': {
      const at = metaStr(e, 'scheduledAt');
      return { text: `${name} rescheduled the meeting${at ? ` · ${dateTime(at)}` : ''}`, tone: 'meeting' };
    }
    case 'MEETING_CANCELLED':
      return { text: `${name} cancelled the meeting`, tone: 'meeting' };
    // ADR 0040
    case 'PROJECT_CREATED':
      return { text: `${name} (Sales) created this maintenance project · ${clock(e.at)}`, tone: 'general' };
    // ADR 0038
    case 'CLOSED': {
      const side = e.actor?.side === 'SALES' ? 'Sales' : e.actor?.side === 'OPERATION' ? 'Operation' : null;
      return { text: `${name}${side ? ` (${side})` : ''} closed it · ${clock(e.at)}`, tone: 'general' };
    }
    // 2026-12-14: the ticket's open and close are centred lines in the thread, like closed it / Reopened.
    case 'TURN_CLEARED': {
      if (metaStr(e, 'how') !== 'CLEARED') return null;
      const side = e.actor?.side === 'SALES' ? 'Sales' : e.actor?.side === 'OPERATION' ? 'Operation' : null;
      return { text: `${name}${side ? ` (${side})` : ''} closed the ticket · ${clock(e.at)}`, tone: 'resolved' };
    }
    case 'TICKET_OPENED': {
      if (metaStr(e, 'type') !== 'THREAD') return null;
      return { text: `${metaStr(e, 'line') || 'Ticket opened'} · ${clock(e.at)}`, tone: 'general' };
    }
    // ADR 0096: someone who kept the thread after a team change left it.
    case 'THREAD_LEFT':
      return { text: `${metaStr(e, 'line') || `${name} left the thread`} · ${clock(e.at)}`, tone: 'general' };
    case 'REOPENED': {
      const by = metaStr(e, 'byName') ? metaStr(e, 'byName').split(/\s+/)[0] : name;
      return { text: `Reopened by ${by}'s message · ${clock(e.at)}`, tone: 'general' };
    }
    // T-338 / ADR 0072: the grey "Submitted for QC" line both sides see while a message is held for QC; the other
    // stage moves stay in the Full log only.
    case 'STAGE_CHANGED': {
      const line = metaStr(e, 'line');
      return metaStr(e, 'to') === 'QC' && line.startsWith('Submitted for QC') ? { text: `${line} · ${clock(e.at)}`, tone: 'general' } : null;
    }
    // A QC pass with no held message (Submit for QC before T-338) keeps its line in the thread too.
    case 'QC_PASSED':
      return { text: `${metaStr(e, 'line') || 'QC passed'} · ${clock(e.at)}`, tone: 'resolved' };
    default:
      return null;
  }
};

/** 2026-12-14: "Ticket opened" and "closed the ticket" sit in the thread as centred notes, not under a message. */
export const isTicketNote = (e: Pick<WorkEvent, 'type' | 'meta'>): boolean =>
  (e.type === 'TURN_CLEARED' && e.meta?.how === 'CLEARED') || (e.type === 'TICKET_OPENED' && e.meta?.type === 'THREAD');

/**
 * T-380: the few centred lines that stay between the messages: the ticket was closed, an issue was raised, a new
 * order came in. Every other line (status, meetings, QC, opened, left, reopened) is in the Full log only.
 */
export const isChatNote = (e: Pick<WorkEvent, 'type' | 'meta'>): boolean =>
  e.type === 'ISSUE_RAISED' || e.type === 'ORDER_ADDED' || (e.type === 'TURN_CLEARED' && e.meta?.how === 'CLEARED');

/** ADR 0058: the Portal Bot line for a new project's Instruction Sheet. */
/** ADR 0158: the Portal Bot line of an order the KAM sheet gives no Instruction Sheet yet. */
export const NO_SHEET_LINE = 'Instruction sheet not found. Sales, please add it in the KAM sheet.';
export const portalBotText = (url: string, label = 'Instruction Sheet') => `Portal Bot · ${label}: ${url}`;

/** "IN_PROGRESS" as "In progress", for a value the log has no own words for. */
const plainWords = (v: string): string => (v ? v.charAt(0) + v.slice(1).toLowerCase().replace(/_/g, ' ') : '');
const withoutClock = (s: string): string => s.replace(/ · \d{1,2}:\d{2} [AP]M$/, '');

const HOLD_END: Record<string, (name: string) => string> = {
  TAKEN_OVER: (n) => `${n} took the profile over`,
  END_SHIFT: (n) => `${n} ended the shift, so the profile is free`,
  AUTO_SHIFT_END: () => 'The shift ended by itself, so the profile is free',
};

/** T-380: the Full log is the one place that keeps every event, so each one has words here, never an empty row. */
const otherLogText = (e: WorkEvent): string => {
  const line = withoutClock(metaStr(e, 'line'));
  if (line) return line;
  const name = e.actor ? firstName(e.actor) : 'Someone';
  switch (e.type as string) {
    case 'HOLD_STARTED':
      return `${name} took the profile`;
    case 'HOLD_ENDED':
      return HOLD_END[metaStr(e, 'reason')]?.(name) ?? (e.actor ? `${name} released the profile` : 'The profile was released');
    case 'TEAM_ASSIGNED':
      return metaStr(e, 'teamName') ? `Team set to ${metaStr(e, 'teamName')}` : 'The Operation team was set';
    case 'TEAM_CHANGED':
      return 'The Operation team was changed';
    case 'ASSIGNED':
      return e.actor ? `${name} assigned the order` : 'The order was assigned';
    case 'HELPER_ADDED':
      return e.actor ? `${name} added a helper` : 'A helper was added';
    case 'HELPER_REMOVED':
      return e.actor ? `${name} removed a helper` : 'A helper was removed';
    case 'AMOUNT_ADDED':
      // Sync from KAM writes this line without a person.
      return `The amount was ${metaStr(e, 'from') ? 'changed' : 'added'} from the KAM sheet`;
    case 'ORDER_DATE_CHANGED':
      return 'An order date was changed';
    case 'STAGE_CHANGED': {
      const to = plainWords(metaStr(e, 'to'));
      return e.actor ? `${name} moved the order to ${to}` : `The order moved to ${to}`;
    }
    case 'QC_SENT_BACK':
      return `${name} sent it back from QC${metaStr(e, 'notes') ? `: ${metaStr(e, 'notes')}` : ''}`;
    case 'CLIENT_UPDATED':
      return `${name} updated the client`;
    default:
      return plainWords(e.type as string);
  }
};

const FULL_LOG_WHAT: Record<string, string> = { POSTED: 'posted', CANCELLED: 'cancelled' };
/** One Full log row: what the person did, in plain words. */
export const fullLogText = (e: WorkEvent, item: Item | undefined): string => {
  if (e.type === 'INSTRUCTION_SHEET' && !metaStr(e, 'url')) return `Portal Bot · ${NO_SHEET_LINE}`;
  if (e.type === 'INSTRUCTION_SHEET') return portalBotText(metaStr(e, 'url'), metaStr(e, 'label') || undefined);
  const note = noteFor(e);
  if (note) return withoutClock(note.text);
  const kind = item ? KIND_LABEL[item.kind].toLowerCase() : 'an item';
  // T-326: a Daily log edited by its author inside the 15 minute window.
  if (e.type === 'POSTED' && e.meta?.edited === true) return `${who(e)} edited a ${kind}`;
  if (e.type === 'POSTED') return `${who(e)} ${FULL_LOG_WHAT.POSTED} a ${kind}`;
  if (e.type === 'CANCELLED') return `${who(e)} ${FULL_LOG_WHAT.CANCELLED} a ${kind}`;
  const own = logLine(e);
  return own ? withoutClock(own) : otherLogText(e);
};

export const quote = (item: Item | undefined): string => {
  if (!item) return '';
  const t = item.body.split('\n')[0].trim();
  if (!t) return item.attachments.length ? 'Files' : '';
  return t.length > 60 ? `${t.slice(0, 60)}…` : t;
};

export type TimelineEntry =
  | { kind: 'date'; key: string; label: string }
  | { kind: 'note'; key: string; text: string; tone: NoteTone }
  /** ADR 0058: a Portal Bot bubble with the Instruction Sheet link (event INSTRUCTION_SHEET, no actor). */
  | { kind: 'bot'; key: string; url: string; label?: string; at: string }
  | { kind: 'item'; key: string; item: Item; first: boolean };

/** The Portal Bot gives a link once in a thread: a later order with the same Instruction Sheet does not repeat it. */
export const withoutRepeatedSheets = (events: WorkEvent[]): WorkEvent[] => {
  const seen = new Set<string>();
  const again = new Set<string>();
  // ADR 0158: a "not found" line goes once its order (or, without an order, the thread) has a link line.
  const linked = new Set<string>();
  const sheetOrder = (e: WorkEvent) => e.orderId ?? metaStr(e, 'orderId') ?? '';
  for (const e of events) if (e.type === 'INSTRUCTION_SHEET' && metaStr(e, 'url')?.trim()) linked.add(sheetOrder(e));
  for (const e of events) if (e.type === 'INSTRUCTION_SHEET' && !metaStr(e, 'url')?.trim() && (linked.has(sheetOrder(e)) || (!sheetOrder(e) && linked.size > 0))) again.add(e.id);
  for (const e of [...events].sort((a, b) => new Date(a.at).getTime() - new Date(b.at).getTime())) {
    const url = e.type === 'INSTRUCTION_SHEET' ? metaStr(e, 'url')?.trim() : null;
    if (!url) continue;
    if (seen.has(url)) again.add(e.id);
    seen.add(url);
  }
  return again.size ? events.filter((e) => !again.has(e.id)) : events;
};

/** Items and notes in time order, with a date separator per day. Items of one person in a row stack as a run. */
export const buildTimeline = (view: ProjectView, now = Date.now()): TimelineEntry[] => {
  type Row = { at: string; note?: { key: string; text: string; tone: NoteTone }; bot?: { key: string; url: string; label?: string }; item?: Item };
  const rows: Row[] = [];
  for (const i of view.items) rows.push({ at: i.createdAt, item: i });
  for (const e of withoutRepeatedSheets(view.events)) {
    // The ticket's open and close lines are centred notes even though they name the message they belong to.
    if (e.itemId !== null && !isTicketNote(e)) continue;
    if (e.type === 'INSTRUCTION_SHEET') {
      const url = metaStr(e, 'url');
      if (url) rows.push({ at: e.at, bot: { key: `e${e.id}`, url, label: metaStr(e, 'label') || undefined } });
      // ADR 0158: the order came without an Instruction Sheet.
      else rows.push({ at: e.at, note: { key: `e${e.id}`, text: NO_SHEET_LINE, tone: 'general' } });
      continue;
    }
    const n = isChatNote(e) ? noteFor(e) : null;
    if (n) rows.push({ at: e.at, note: { key: `e${e.id}`, text: n.text, tone: n.tone } });
  }
  // Same moment: the note first, so "Reopened by …" comes before the message that reopened it.
  rows.sort((a, b) => new Date(a.at).getTime() - new Date(b.at).getTime() || (a.item ? 1 : 0) - (b.item ? 1 : 0));
  const out: TimelineEntry[] = [];
  let day = '';
  let prev: string | null = null;
  for (const r of rows) {
    const k = dayKey(r.at);
    if (k !== day) {
      day = k;
      prev = null;
      out.push({ kind: 'date', key: `d${k}`, label: dayLabel(r.at, now) });
    }
    if (r.bot) {
      prev = null;
      out.push({ kind: 'bot', ...r.bot, at: r.at });
    } else if (r.note) {
      prev = null;
      out.push({ kind: 'note', ...r.note });
    } else if (r.item) {
      const item = r.item;
      out.push({ kind: 'item', key: item.id, item, first: prev !== item.createdBy.id });
      prev = item.createdBy.id;
    }
  }
  return out;
};

// ───────── Issues and meetings (T-162) ─────────

export type IssueStatus = 'OPEN' | 'WIP' | 'RESOLVED' | 'CANCELLED' | 'DISPUTE';
export type IssueReason = 'LONG_NO_UPDATE' | 'CLIENT_MAY_CANCEL' | 'CLIENT_UNHAPPY' | 'DEADLINE_AT_RISK' | 'CUSTOM';
export type ProjectRef = {
  id: string;
  orderNumber: string | null;
  clientName: string | null;
  profileName: string | null;
  operationTeam?: string | null;
  salesTeam?: string | null;
  name?: string | null;
  amountMissing?: boolean;
  noTeam?: boolean;
};
/** ADR 0080: a file on an issue; `proof` marks the ones given when it was resolved. */
export type IssueFile = { key: string; name: string; contentType: string; size: number; proof: boolean };
export type IssueRow = {
  id: string;
  reason: IssueReason;
  reasonLabel: string;
  summary: string | null;
  status: IssueStatus;
  version: number;
  createdAt: string;
  raisedBy: Person;
  resolvedBy: Person | null;
  resolvedAt: string | null;
  resolvedNote?: string | null;
  /** Every status change, the oldest first. */
  statusChanges?: { to: IssueStatus | null; by: Person | null; at: string }[];
  project: ProjectRef | null;
  canChangeStatus: boolean;
  /** Statuses this person may pick; the raiser of an Open issue gets only Cancelled. */
  statusChoices: IssueStatus[];
  files?: IssueFile[];
  /** T-413: raised without a project in the portal; it goes to the service line's managers. */
  offPortal?: boolean;
  serviceLine?: { id: string; name: string } | null;
  clientName?: string | null;
  team?: IssueTeam | null;
  members?: Person[];
  canAssignTeam?: boolean;
  /** Teams of every service line this person manages; the issue's own line first. */
  teamChoices?: (IssueTeam & { serviceLine?: { id: string; name: string } })[];
  canAssignMembers?: boolean;
  memberChoices?: Person[];
};
export type IssueTeam = { id: string; name: string; leadName: string | null };
/** GET /issues/raise-options: the service lines an issue without a project can go to. */
export type RaiseOptions = { serviceLines: { id: string; name: string; managers: Person[] }[] };
export type IssueList = { counts: { open: number; resolved: number }; items: IssueRow[] };
export type MeetingRow = {
  id: string;
  scheduledAt: string;
  note: string | null;
  /** T-308 / ADR 0061: the meeting link and who joins. */
  link?: string | null;
  joins?: Person[];
  scheduledBy: Person;
  project: ProjectRef | null;
  canChange: boolean;
  /** T-355 / ADR 0092: the recording link, and whether this person (Sales side or Super Admin) may set it. */
  recordingLink?: string | null;
  canSetRecordingLink?: boolean;
};
export type MeetingList = { counts: { upcoming: number; past: number }; items: MeetingRow[] };
export type TeamOption = { id: string; name: string; side: Side; waiting: number };
export type ProfileOption = { id: string; name: string; teamId: string; waiting: number };
export type WorkMe = { sides: Side[]; readOnly: boolean; isManager?: boolean; teams: TeamOption[]; profiles: ProfileOption[] };

/** The small grey team label: the person's own side's team, or both for a Viewer or Super Admin. */
export const teamLabel = (side: Side | null, operationTeam: string | null | undefined, salesTeam: string | null | undefined): string => {
  if (side === 'OPERATION') return operationTeam ?? '';
  if (side === 'SALES') return salesTeam ?? '';
  return [operationTeam, salesTeam].filter(Boolean).join(' · ');
};
/** T-325: myTickets (= waitingOnUs) and waitingOnSales are the one ticket count; null for someone outside Operation. */
/** T-330: the Sales side of the one count (the Sales My dashboard boxes); null for someone outside Sales. */
export type SalesCounts = { requestsFromOps: number; clientUpdatesDue: number; readyToDeliver: number; clientIssues: number };
export type WorkCounts = {
  myWork: number;
  meetings: number;
  issues: number;
  /** ADR 0102: the menu pills. Open issues, and the meetings of today. */
  openIssues?: number;
  meetingsToday?: number;
  /** All unread messages, the number above the list in Messages. */
  unreadMessages?: number;
  /** ADR 0125: WIP BDT updates for the profiles this person holds (the BDT updates menu badge). */
  bdtToSend?: number;
  myTickets?: number | null;
  waitingOnUs?: number | null;
  waitingOnSales?: number | null;
  sales?: SalesCounts | null;
};

export const COUNTS_KEY = ['work', 'counts'] as const;
export const ISSUE_REASONS: { value: IssueReason; label: string }[] = [
  { value: 'LONG_NO_UPDATE', label: REASON.LONG_NO_UPDATE },
  { value: 'CLIENT_MAY_CANCEL', label: REASON.CLIENT_MAY_CANCEL },
  { value: 'CLIENT_UNHAPPY', label: REASON.CLIENT_UNHAPPY },
  { value: 'DEADLINE_AT_RISK', label: REASON.DEADLINE_AT_RISK },
  { value: 'CUSTOM', label: REASON.CUSTOM },
];
export const ISSUE_STATUS_LABEL: Record<IssueStatus, string> = { OPEN: 'Open', WIP: 'WIP', RESOLVED: 'Resolved', CANCELLED: 'Cancelled', DISPUTE: 'Dispute' };
export const ISSUE_STATUSES: IssueStatus[] = ['OPEN', 'WIP', 'RESOLVED', 'CANCELLED', 'DISPUTE'];

/** "Yesterday, 7:30 PM". */
export const dayAndClock = (iso: string, now = Date.now()) => `${dayLabel(iso, now)}, ${clock(iso)}`;

const ymd = (d: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: ZONE, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
/** Today's date in Dhaka as YYYY-MM-DD. */
export const dhakaToday = (now = Date.now()) => ymd(new Date(now));

/** A date and a time typed as Dhaka local time, as an ISO instant. Dhaka has no daylight saving (UTC+6). */
export const dhakaToIso = (date: string, time: string) => new Date(`${date}T${time}:00+06:00`).toISOString();

/** This moment in Dhaka as YYYY-MM-DDTHH:mm. */
export const dhakaNow = (now = Date.now()) => new Date(now + 6 * 3_600_000).toISOString().slice(0, 16);

/** Whole Dhaka calendar days from today to the instant (negative for the past). */
export const daysAway = (iso: string, now = Date.now()): number => {
  const day = (d: Date) => {
    const [y, m, dd] = ymd(d).split('-').map(Number);
    return Date.UTC(y, m - 1, dd);
  };
  return Math.round((day(new Date(iso)) - day(new Date(now))) / 86_400_000);
};
export const whenChip = (iso: string, now = Date.now()): string => {
  const n = daysAway(iso, now);
  if (n === 0) return 'Today';
  if (n === 1) return 'Tomorrow';
  return n > 1 ? `In ${n} days` : 'Past';
};
export const calendarParts = (iso: string) => ({
  month: fmt({ month: 'short' }).format(new Date(iso)).toUpperCase(),
  day: fmt({ day: 'numeric' }).format(new Date(iso)),
  weekday: fmt({ weekday: 'short' }).format(new Date(iso)),
});
export const projectLine = (p: ProjectRef | null) => [p?.profileName, p?.clientName].filter(Boolean).join(' · ');

/** The title shown for a project everywhere: the KAM name, then the older fallbacks. */
export const projectName = (p: { name?: string | null; clientName?: string | null; orderNumber?: string | null } | null | undefined, fallback = 'Project'): string =>
  p?.name || p?.clientName || fallback;

// ───────── KAM sheet sync (T-171) ─────────
export type SyncResult = { ok: boolean; created: number; filled: number; rowsRead: number; errors: number; message: string; project?: ProjectView | null };
export type SyncStatus = { lastSuccessAt: string | null; failingSince?: string | null };
export type SyncRun = {
  id: string;
  startedAt: string;
  finishedAt: string | null;
  trigger: string;
  ok: boolean;
  rowsRead: number;
  created: number;
  filled: number;
  errors: number;
  message: string | null;
  /** ADR 0118: what the run imported; null on a run with no import part. */
  details?: SyncRunDetails | null;
  user: { id: string; fullName: string } | null;
};
export type SyncRunChange = { field: 'Order status' | 'Deadline' | 'Amount' | 'Instruction Sheet'; from: string | null; to: string | null };
export type SyncRunItem = {
  kind: 'created' | 'joined' | 'updated' | 'skipped';
  /** ADR 0120: for an updated order, each field old → new. */
  changes?: SyncRunChange[];
  client: string;
  profile: string | null;
  orderNumber: string | null;
  team: string | null;
  projectId: string | null;
  reason: string | null;
};
export type SyncRunDetails = { created: number; joined: number; updated?: number; skipped: number; items: SyncRunItem[]; importError?: string | null };
/** "2 new threads, 1 order joined, 4 orders updated, 3 skipped"; only the parts that are not zero. */
export const syncRunSummary = (d: Pick<SyncRunDetails, 'created' | 'joined' | 'skipped' | 'updated'>): string => {
  const n = (k: number, one: string, many: string) => `${k} ${k === 1 ? one : many}`;
  const parts = [
    d.created ? n(d.created, 'new thread', 'new threads') : '',
    d.joined ? n(d.joined, 'order joined', 'orders joined') : '',
    d.updated ? n(d.updated, 'order updated', 'orders updated') : '',
    d.skipped ? `${d.skipped} skipped` : '',
  ].filter(Boolean);
  return parts.length ? parts.join(', ') : 'Nothing new';
};
export type TeamChoice = { id: string; name: string; serviceLineId?: string | null };
export const SYNC_STATUS_KEY = ['work', 'sync-status'] as const;
export const AMOUNT_HINT = 'Add Total Project Value in the KAM sheet, then press Sync from KAM.';
export const syncedLabel = (iso: string | null | undefined, now = Date.now()): string => {
  if (!iso) return '';
  return now - new Date(iso).getTime() < 60_000 ? 'Synced just now' : `Synced ${clock(iso)}`;
};
