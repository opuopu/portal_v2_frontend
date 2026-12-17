import type { PageMeta } from '@/lib/update-sheet/types';

export type { PageMeta };

export const STATUSES = [
  ['NRA', 'NRA'],
  ['WIP', 'WIP'],
  ['REVISION', 'Revision'],
  ['ISSUES', 'Issues'],
  ['DELIVERED', 'Delivered'],
  ['CANCELLED', 'Cancelled'],
  // ADR 0088: Sales' My Work "Show Maintenance" list moved here as a status pill.
  ['MAINTENANCE', 'Maintenance'],
] as const;

export type ProjectStatus = (typeof STATUSES)[number][0];
/** T-322: what the status pills can ask for: every status, one status, or `open` (not Delivered, not Cancelled). */
export type StatusFilter = ProjectStatus | '' | 'open';
const CLOSED: readonly string[] = ['DELIVERED', 'CANCELLED'];
/** The filter a link asks for (?status=), or null when it names none. */
export const statusFilterOf = (v: string | undefined | null): StatusFilter | null =>
  v === 'open' ? 'open' : STATUSES.some(([k]) => k === v) ? (v as ProjectStatus) : null;
/** How many projects the Open pill holds: every status but Delivered and Cancelled. */
export const openCount = (counts: Partial<Record<string, number>>): number =>
  Object.entries(counts).reduce((n, [k, v]) => (CLOSED.includes(k) ? n : n + (v ?? 0)), 0);

/** The tabs on the Projects list: All, NRA, WIP, Revision, Delivered, Cancelled and Maintenance. */
export const TAB_STATUSES = STATUSES.filter(([k]) => k !== 'ISSUES');
export const statusLabel = (v: string) => STATUSES.find(([k]) => k === v)?.[1] ?? v;

export type SafePerson = {
  id: string;
  name: string;
  employeeId: string;
  designation: string | null;
  teamName: string | null;
  departmentName: string | null;
};

export type Project = {
  id: string;
  orderNumber: string;
  orderDate: string;
  profileName: string;
  clientUserId: string;
  orderLink: string | null;
  instructionUrl: string | null;
  category: string | null;
  status: ProjectStatus;
  /** Cents, as text (the API sends big numbers as strings). */
  valueCents: string | null;
  deadlineAt: string | null;
  lastSyncedAt: string;
  notInSheetAt: string | null;
  team: { id: string; name: string };
  serviceLine: { id: string; name: string };
  /** Null when the sheet's E. ID is not a portal user. */
  salesPerson: SafePerson | null;
  assignees: SafePerson[];
  assignedToMe: boolean;
  openIssues: number;
};

export type StatusCounts = Record<ProjectStatus, number>;

export type SyncStatus = { registered: boolean; lastSyncAt: string | null; stale: boolean };

export const formatMoney = (cents: string | null): string =>
  cents === null ? '—' : `$${(Number(cents) / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

const HOUR = 3_600_000;

/** "in 5 h", "in 2 d", "late by 3 h". Pure, so a test can fix the clock. */
export const deadlineLabel = (iso: string | null, now: Date = new Date()): { text: string; late: boolean } => {
  if (!iso) return { text: 'No deadline', late: false };
  const diff = new Date(iso).getTime() - now.getTime();
  const abs = Math.abs(diff);
  const text = abs < HOUR ? `${Math.max(1, Math.round(abs / 60_000))} min` : abs < 48 * HOUR ? `${Math.round(abs / HOUR)} h` : `${Math.round(abs / (24 * HOUR))} d`;
  return diff < 0 ? { text: `Late by ${text}`, late: true } : { text: `In ${text}`, late: false };
};

/** A finished project is never late: no label for Delivered, a dash for Cancelled (audit 3.1). */
export const projectDeadline = (p: { deadlineAt: string | null; status: ProjectStatus }, now: Date = new Date()): { text: string; late: boolean } =>
  p.status === 'DELIVERED' ? { text: 'Delivered', late: false } : p.status === 'CANCELLED' ? { text: '—', late: false } : deadlineLabel(p.deadlineAt, now);

export const isWebUrl = (u: string) => /^https?:\/\//i.test(u);
