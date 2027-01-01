import type { PageMeta } from '@/lib/update-sheet/types';

export type { PageMeta };

export type SyncStatus = {
  registered: boolean;
  month?: string;
  lastSyncAt: string | null;
  stale: boolean;
  /** Only Super Admin and the Sales Head get these two. */
  tabName?: string;
  lastError?: string | null;
  /** ADR 0058: may press "Sync status now", and when the shared 5-minute slot frees up. */
  canSyncStatus?: boolean;
  nextAllowedAt?: string | null;
  /** ADR 0117: the Google account the KAM sheet must be shared with (Viewer). Only for whoever registers the tab. */
  serviceAccountEmail?: string | null;
  /** ADR 0151: only for whoever registers the tab. `problem`: why the last write failed, e.g. no Editor access. */
  fillDeliveredBy?: { on: boolean; problem: string | null };
};

export type SheetSource = {
  id: string;
  month: string;
  spreadsheetId: string;
  tabName: string;
  isCurrent: boolean;
  lastSyncAt: string | null;
  lastError: string | null;
};

export type Alias = { id: string; text: string; createdAt: string; team: { id: string; name: string } };

export const REASONS = [
  ['DUPLICATE_ORDER_NUMBER', 'Repeated order number'],
  ['UNKNOWN_TEAM', 'Team name not mapped'],
  ['UNKNOWN_EMPLOYEE', 'Employee ID not found'],
  ['MISSING_REQUIRED_VALUE', 'A required cell is empty'],
  ['BAD_VALUE', 'A value cannot be read'],
  ['MISSING_INSTRUCTION_SHEET', 'Instruction sheet missing'],
  ['BAD_AMOUNT', 'Delivered amount problem'],
] as const;

/** The three problems the Sheet problems tab shows first (ADR 0020). Everything else sits under Other. */
export const MAIN_REASONS = ['UNKNOWN_TEAM', 'MISSING_INSTRUCTION_SHEET', 'BAD_AMOUNT'] as const;

export const reasonLabel = (v: string) => REASONS.find(([k]) => k === v)?.[1] ?? v;

/** What the person should do about each reason, in plain words. */
export const reasonHelp: Record<string, string> = {
  DUPLICATE_ORDER_NUMBER: 'The first row with this order number is imported. Remove or fix the repeats in the sheet.',
  UNKNOWN_TEAM: 'Map this Delivered By text to a team below. The next sync imports every row that uses it.',
  UNKNOWN_EMPLOYEE: 'Fix the employee ID in the sheet, or invite the person first.',
  MISSING_REQUIRED_VALUE: 'Fill in the empty cell in the sheet.',
  BAD_VALUE: 'Correct the value in the sheet, for example the date, amount or status.',
  MISSING_INSTRUCTION_SHEET: 'Add the instruction sheet link in the sheet. The order is already imported.',
  BAD_AMOUNT: 'Fix the Delivered Amount in the sheet. The order is already imported without an amount.',
};

export type SyncIssue = {
  id: string;
  sheetRow: number;
  orderNumber: string | null;
  reason: string;
  detail: string | null;
  firstSeenAt: string;
  resolvedAt: string | null;
  /** The sales person in the row's E.ID cell. `fullName` is null when the ID is not in the portal. */
  owner?: { employeeId: string; fullName: string | null } | null;
};

export type Unmapped = { text: string; rowCount: number };

/** "2026-11-01T00:00:00.000Z" to "November 2026". The month is stored as a date at UTC midnight. */
export const monthLabel = (iso: string): string =>
  new Date(iso).toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });
