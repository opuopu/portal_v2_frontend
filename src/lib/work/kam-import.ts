// ADR 0058: Import from KAM, Sync from KAM and Sync status now. Response shapes and the card wording.

export type KamMissing = 'Amount' | 'Instruction Sheet';

/** One card: a Client User ID + Profile group of the current month's KAM tab. */
export type KamImportRow = {
  clientUserId: string;
  profileName: string;
  profileId: string | null;
  profileKnown: boolean;
  totalValueCents: string | null;
  instructionUrl: string | null;
  deliveredBy: string | null;
  teamId: string | null;
  teamName: string | null;
  sheetRows: number[];
  rowCount: number;
  missing: KamMissing[];
  existing: { id: string; name: string } | null;
  /** T-270: Order Numbers of this group the project does not have yet. */
  newOrders?: KamNewOrder[];
  name: string;
};
export type KamNewOrder = { orderNumber: string; missing: KamMissing[] };
/** Reply of POST /work/kam-import/order; `message` is the toast text. */
export type KamAddOrder = { project: { id: string; name: string }; added: { id: string; orderNumber: string }[]; message: string };

/** `notHeld`: the person does not hold the profile of this client; `notHeldText` is the sentence to show. */
export type KamImportSearch = { rows: KamImportRow[]; notHeld?: boolean; notHeldText?: string | null };
export type KamImportCreate = { created: boolean; project: { id: string; name: string } };
export type KamFillResult = { filled: string[]; message: string };
export type SyncStatusNowResult = { changed: number; syncedAt: string };

export const KAM_TEXT = {
  menu: 'Import from KAM',
  searchLabel: 'Client User ID',
  searchPlaceholder: "Type the client's user ID",
  searchButton: 'Search KAM',
  noMatch: "No row in this month's KAM sheet has this Client User ID.",
  create: 'Create project',
  exists: 'Already in portal',
  openProject: 'Open project',
  newOrder: 'New order',
  addOrder: 'Add order to project',
  addOrderFailed: "Couldn't add the order. Try again.",
  profileMissing: 'This profile is not set up in the portal yet. Ask an admin to add it.',
  projectButton: 'Sync from KAM',
  statusButton: 'Update order statuses',
} as const;

export const blockedText = (missing: KamMissing[]) => `Fill these in the KAM sheet first, then try again: ${missing.join(', ')}.`;
export const severalRowsText = (n: number) => `${n} rows in the sheet; showing the latest`;
export const sheetRowsText = (rows: number[]) => `Sheet ${rows.length === 1 ? 'row' : 'rows'} ${rows.join(', ')} (info only)`;
export const createdText = (name: string) => `Project created: ${name}`;
export const statusDoneText = (changed: number) => `Status synced. ${changed} ${changed === 1 ? 'project' : 'projects'} changed.`;

/** The Delivered By note when no team will be set; null when the text maps to a team. */
export const teamNote = (r: Pick<KamImportRow, 'deliveredBy' | 'teamId'>): string | null => {
  if (r.teamId) return null;
  const text = r.deliveredBy?.trim();
  if (!text) return 'Delivered By: empty. The project will be created without an Operation team.';
  return `Delivered By: "${text}" is not linked to a team. The project will be created without an Operation team.`;
};

/** "$250", or "$250.50" when there are cents. */
export const kamMoney = (cents: string | null): string => {
  if (cents === null || cents === '') return '—';
  const n = Number(cents) / 100;
  return `$${n.toLocaleString('en-US', { minimumFractionDigits: Number.isInteger(n) ? 0 : 2, maximumFractionDigits: 2 })}`;
};

/** "10:42", 24-hour Dhaka time, as the ADR's status label and the 429 message use. */
export const dhakaTime = (iso: string): string =>
  new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: 'Asia/Dhaka' }).format(new Date(iso));

export const statusLabel = (iso: string | null | undefined) => (iso ? `Status last synced: ${dhakaTime(iso)}` : 'Status last synced: never');
