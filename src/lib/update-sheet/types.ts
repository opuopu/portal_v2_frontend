export type Person = { id: string; fullName: string } | null;

export const UPDATE_TO = [
  ['ORDER_PAGE_UPDATE', 'Order page update'],
  ['INBOX_PAGE_UPDATE', 'Inbox page update'],
  ['DELIVERY', 'Delivery'],
  ['INBOX_AND_ORDER_PAGE_UPDATE', 'Inbox and order page update'],
  ['UPWORK_INBOX', 'Upwork inbox'],
  ['REVIEW_RESPONSE', 'Review response'],
] as const;

export type UpdateTo = (typeof UPDATE_TO)[number][0];
export const updateToLabel = (v: string) => UPDATE_TO.find(([k]) => k === v)?.[1] ?? v;

export type Entry = {
  id: string;
  clientName: string;
  orderNumber: string;
  message: string;
  attachments: string | null;
  opsComment: string | null;
  salesComment: string | null;
  updateTo: UpdateTo;
  reference: string | null;
  profile: { id: string; name: string };
  createdBy: Person;
  editedAt: string | null;
  tlCheckedBy: Person;
  tlCheckedAt: string | null;
  doneBy: Person;
  sentAt: string | null;
  createdAt: string;
  waitingOn?: 'OPERATION' | 'SALES' | 'DONE';
  raisedBySide?: 'OPERATION' | 'SALES';
  cancelledAt?: string | null;
};

export type Activity = {
  id: string;
  type: string;
  content: string | null;
  meta: { reference?: string } | null;
  createdAt: string;
  actor: Person;
};

export type PageMeta = { page: number; limit: number; total: number; totalPage: number };

export const ACTIVITY_LABEL: Record<string, string> = {
  COMMENT: 'commented',
  ENTRY_CREATED: 'created the entry',
  ENTRY_UPDATED: 'edited the entry',
  TL_CHECKED: 'checked it as team lead',
  TL_UNCHECKED: 'removed the team lead check',
  MARKED_AS_SENT: 'marked it as sent',
  SALES_NOTE_ADDED: 'added a sales note',
  OP_COMMENT_ADDED: 'added an ops comment',
  ANSWERED: 'sent the update',
  NEEDS_CHANGE: 'asked for a change',
  CANCELLED: 'cancelled it',
  SENT_UNDONE: 'undid mark sent',
  // ADR 0031
  REOPENED: 'reopened it',
  MEETING_SCHEDULED: 'scheduled a meeting',
  MEETING_CHANGED: 'moved the meeting',
  MEETING_CANCELLED: 'cancelled the meeting',
};

export const formatDateTime = (iso: string) =>
  new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });

export function entryStatus(e: Pick<Entry, 'sentAt' | 'salesComment'>): 'Sent' | 'Concern' | 'Not sent' {
  if (e.sentAt) return 'Sent';
  return e.salesComment ? 'Concern' : 'Not sent';
}
