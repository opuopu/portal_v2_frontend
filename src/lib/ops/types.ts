import type { PageMeta } from '@/lib/update-sheet/types';
import { niceWhen } from '@/lib/when';

export type { PageMeta };
/** A person as the server's safeUser sends one. */
export type Person = { id: string; name: string; employeeId: string } | null;

/** Only http and https links become clickable. Anything else is shown as plain text. */
export const isWebUrl = (u: string) => /^https?:\/\//i.test(u);

export const formatDateTime = (iso: string) => niceWhen(iso);

export const PRIORITIES = [
  ['LOW', 'Low'],
  ['MEDIUM', 'Medium'],
  ['HIGH', 'High'],
] as const;
export const STATUSES = [
  ['OPEN', 'Open'],
  ['IN_PROGRESS', 'In progress'],
  ['RESOLVED', 'Resolved'],
  ['REJECTED', 'Rejected'],
] as const;
export const priorityLabel = (v: string) => PRIORITIES.find(([k]) => k === v)?.[1] ?? v;
export const statusLabel = (v: string) => STATUSES.find(([k]) => k === v)?.[1] ?? v;

export type Complaint = {
  id: string;
  uniqueId: string;
  subject: string;
  message: string;
  priority: string;
  status: string;
  supportingDocs: string[];
  creator: Person;
  resolvedBy: Person;
  resolvedAt: string | null;
  createdAt: string;
};

/** Announcements are hidden everywhere (client, 2026-12-16). The page and the API stay; set this to true to show them again. */
export const SHOW_ANNOUNCEMENTS: boolean = false;

export type Announcement = {
  id: string;
  title: string;
  body: string;
  createdAt: string;
  updatedAt: string;
  author: Person;
};

export type AuditRow = {
  id: string;
  entity: string;
  entityId: string;
  action: string;
  changes: unknown;
  meta: unknown;
  createdAt: string;
  actor: Person;
};
export const AUDIT_ENTITIES = [
  'USER', 'ORG_UNIT', 'MEMBERSHIP', 'DESIGNATION', 'TOOL_PERMISSION', 'PROFILE', 'PROJECT', 'SHEET_SOURCE',
  'TEAM_ALIAS', 'PROJECT_ASSIGNEE', 'UPDATE_SHEET', 'ISSUE', 'QUEUE', 'COMPLAINT',
] as const;
