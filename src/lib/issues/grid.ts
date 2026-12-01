import { deadlineLabel, formatMoney } from '@/lib/projects/types';

// The rules of the Issues grid, with no React and no network, so each can be tested alone.

export type ColKey =
  | 'orderNumber'
  | 'sbu'
  | 'profileName'
  | 'clientName'
  | 'category'
  | 'instructionUrl'
  | 'valueCents'
  | 'deadlineAt'
  | 'serviceLineId'
  | 'summary'
  | 'pmAction'
  | 'screenshotUrl'
  | 'documentUrl'
  | 'riskLevel'
  | 'status';

export type Column = {
  key: ColKey;
  label: string;
  width: number;
  kind: 'text' | 'risk' | 'serviceLine';
  /** Never edited by hand: it follows the project, or changes through its own control. */
  readOnly?: boolean;
  required?: boolean;
  /** The value is a web link: shown as a link when it is not being edited. */
  link?: boolean;
};

// Paste follows this order, left to right. Order ID is column 1 (ISS-01).
export const COLUMNS: readonly Column[] = [
  { key: 'orderNumber', label: 'Order ID', width: 150, kind: 'text', required: true },
  { key: 'sbu', label: 'SBU', width: 110, kind: 'text', readOnly: true },
  { key: 'profileName', label: 'Profile', width: 150, kind: 'text' },
  { key: 'clientName', label: 'Client', width: 150, kind: 'text', required: true },
  { key: 'category', label: 'Category', width: 130, kind: 'text' },
  { key: 'instructionUrl', label: 'Instruction sheet', width: 170, kind: 'text' },
  { key: 'valueCents', label: 'Value', width: 100, kind: 'text', readOnly: true },
  { key: 'deadlineAt', label: 'Deadline', width: 130, kind: 'text', readOnly: true },
  { key: 'serviceLineId', label: 'Service line', width: 150, kind: 'serviceLine' },
  { key: 'summary', label: 'Summary', width: 280, kind: 'text', required: true },
  { key: 'pmAction', label: 'PM action', width: 200, kind: 'text' },
  { key: 'screenshotUrl', label: 'Screenshot', width: 150, kind: 'text', link: true },
  { key: 'documentUrl', label: 'Document', width: 150, kind: 'text', link: true },
  { key: 'riskLevel', label: 'Risk', width: 110, kind: 'risk' },
  { key: 'status', label: 'Status', width: 110, kind: 'text', readOnly: true },
];

export const RISKS = [
  ['LOW', 'Low'],
  ['MEDIUM', 'Medium'],
  ['HIGH', 'High'],
  ['CRITICAL', 'Critical'],
] as const;

export const STATUS_LABEL: Record<string, string> = {
  OPEN: 'Open',
  WIP: 'WIP',
  RESOLVED: 'Resolved',
  CANCELLED: 'Cancelled',
  DISPUTE: 'Dispute',
};

export const MAX_PASTE_ROWS = 200;

/** A link that is safe to open from a cell: web addresses only. */
export const safeLink = (value: string): string | null => {
  try {
    const u = new URL(value.trim());
    return u.protocol === 'https:' || u.protocol === 'http:' ? u.href : null;
  } catch {
    return null;
  }
};

// ───────────────────────── Rows ─────────────────────────

export type Issue = {
  id: string;
  orderNumber: string;
  projectId: string | null;
  sbu: string | null;
  profileName: string | null;
  clientName: string;
  category: string | null;
  instructionUrl: string | null;
  valueCents: string | null;
  deadlineAt: string | null;
  summary: string;
  pmAction: string | null;
  screenshotUrl?: string | null;
  documentUrl?: string | null;
  status: string;
  riskLevel: string;
  serviceLineId: string;
  version: number;
  /** What the server says this person may do with the row. */
  canEdit?: boolean;
  canChangeStatus?: boolean;
};

export type Autofill = {
  projectId: string;
  sbu: string;
  profileName: string | null;
  clientName: string;
  category: string | null;
  instructionUrl: string | null;
  valueCents: string | null;
  deadlineAt: string | null;
  serviceLineId: string;
};

export type Values = Record<ColKey, string>;

export type GridRow = {
  /** The issue id, or a temporary key for a row that is not saved yet. */
  key: string;
  id: string | null;
  version: number;
  projectId: string | null;
  values: Values;
  /** Hides the controls the server would refuse. A new row can be typed into. */
  canEdit: boolean;
  canChangeStatus: boolean;
  state: 'idle' | 'saving' | 'error';
  /** A short message about this row: a warning for an unknown Order ID, or why a save failed. */
  note: string;
};

const EMPTY: Values = {
  orderNumber: '', sbu: '', profileName: '', clientName: '', category: '', instructionUrl: '',
  valueCents: '', deadlineAt: '', serviceLineId: '', summary: '', pmAction: '', screenshotUrl: '', documentUrl: '', riskLevel: 'LOW', status: 'OPEN',
};

const showDeadline = (iso: string | null) => (iso ? deadlineLabel(iso).text : '');

export const blankRow = (key: string): GridRow => ({
  key, id: null, version: 0, projectId: null, values: { ...EMPTY }, canEdit: true, canChangeStatus: false, state: 'idle', note: '',
});

export const fromIssue = (i: Issue): GridRow => ({
  key: i.id,
  id: i.id,
  version: i.version,
  projectId: i.projectId,
  canEdit: i.canEdit ?? true,
  canChangeStatus: i.canChangeStatus ?? false,
  state: 'idle',
  note: '',
  values: {
    orderNumber: i.orderNumber,
    sbu: i.sbu ?? '',
    profileName: i.profileName ?? '',
    clientName: i.clientName,
    category: i.category ?? '',
    instructionUrl: i.instructionUrl ?? '',
    valueCents: i.valueCents === null ? '' : formatMoney(i.valueCents),
    deadlineAt: showDeadline(i.deadlineAt),
    serviceLineId: i.serviceLineId,
    summary: i.summary,
    pmAction: i.pmAction ?? '',
    screenshotUrl: i.screenshotUrl ?? '',
    documentUrl: i.documentUrl ?? '',
    riskLevel: i.riskLevel,
    status: STATUS_LABEL[i.status] ?? i.status,
  },
});

/** Whether a cell can be edited by hand. A viewer edits nothing; a linked row's service line follows its project. */
export const isEditable = (row: GridRow, col: Column, readOnlyGrid: boolean): boolean =>
  !readOnlyGrid && !col.readOnly && (row.id === null || row.canEdit) && !(col.key === 'serviceLineId' && row.projectId !== null);

/**
 * Applies the values that follow a project. The columns that always follow the project are replaced;
 * the ones the person may type are filled only when still empty, so typed values win (ISS-02).
 */
export const applyAutofill = (row: GridRow, auto: Autofill): GridRow => {
  const keep = (typed: string, fill: string | null) => (typed.trim() !== '' ? typed : (fill ?? ''));
  return {
    ...row,
    projectId: auto.projectId,
    note: '',
    values: {
      ...row.values,
      sbu: auto.sbu,
      valueCents: auto.valueCents === null ? '' : formatMoney(auto.valueCents),
      deadlineAt: showDeadline(auto.deadlineAt),
      serviceLineId: auto.serviceLineId,
      profileName: keep(row.values.profileName, auto.profileName),
      clientName: keep(row.values.clientName, auto.clientName),
      category: keep(row.values.category, auto.category),
      instructionUrl: keep(row.values.instructionUrl, auto.instructionUrl),
    },
  };
};

/** What a row with an Order ID that is not in the sheet still needs. */
export const UNKNOWN_ORDER_NOTE = 'This Order ID is not in the sheet. Enter the client and pick the service line.';

// ───────────────────────── Saving ─────────────────────────

const text = (v: string) => v.trim();
const given = (v: string) => (text(v) === '' ? {} : { v: text(v) });

export type CreateResult = { ok: true; body: Record<string, string> } | { ok: false; missing: string };

/** The body of POST /issues for a new row, or what is still missing before it can be saved. */
export const createBody = (row: GridRow): CreateResult => {
  const v = row.values;
  if (text(v.orderNumber) === '' || text(v.summary) === '') return { ok: false, missing: '' };
  if (row.projectId === null && (text(v.clientName) === '' || text(v.serviceLineId) === '')) {
    return { ok: false, missing: UNKNOWN_ORDER_NOTE };
  }
  const body: Record<string, string> = { orderNumber: text(v.orderNumber), summary: text(v.summary), riskLevel: v.riskLevel };
  for (const key of ['clientName', 'profileName', 'category', 'instructionUrl', 'pmAction', 'screenshotUrl', 'documentUrl'] as const) {
    const g = given(v[key]);
    if (g.v) body[key] = g.v;
  }
  if (row.projectId === null) body.serviceLineId = v.serviceLineId;
  return { ok: true, body };
};

/** The body of PATCH /issues/{id} for one cell. An empty required cell is refused before it is sent. */
export const patchBody = (
  col: Column,
  value: string,
  version: number,
): { ok: true; body: Record<string, string | number> } | { ok: false; reason: string } => {
  const v = text(value);
  if (col.required && v === '') return { ok: false, reason: `${col.label} cannot be empty.` };
  return { ok: true, body: { version, [col.key]: v } };
};

// ───────────────────────── Moving ─────────────────────────

export type Pos = { row: number; col: number };

const clamp = (n: number, max: number) => Math.max(0, Math.min(max, n));

/** Where a movement key takes the focus. Enter moves down; Tab moves right and wraps to the next row. */
export const move = (pos: Pos, key: string, shift: boolean, rows: number, cols: number): Pos => {
  switch (key) {
    case 'ArrowUp':
      return { ...pos, row: clamp(pos.row - 1, rows - 1) };
    case 'ArrowDown':
    case 'Enter':
      return { ...pos, row: clamp(pos.row + 1, rows - 1) };
    case 'ArrowLeft':
      return { ...pos, col: clamp(pos.col - 1, cols - 1) };
    case 'ArrowRight':
      return { ...pos, col: clamp(pos.col + 1, cols - 1) };
    case 'Tab': {
      if (!shift) return pos.col < cols - 1 ? { ...pos, col: pos.col + 1 } : { row: clamp(pos.row + 1, rows - 1), col: 0 };
      return pos.col > 0 ? { ...pos, col: pos.col - 1 } : { row: clamp(pos.row - 1, rows - 1), col: cols - 1 };
    }
    case 'Home':
      return { ...pos, col: 0 };
    case 'End':
      return { ...pos, col: cols - 1 };
    default:
      return pos;
  }
};

/** Tab at the very first or last cell hands the focus back to the page, so the grid is never a trap. */
export const leavesGrid = (pos: Pos, key: string, shift: boolean, rows: number, cols: number): boolean =>
  key === 'Tab' && ((!shift && pos.row === rows - 1 && pos.col === cols - 1) || (shift && pos.row === 0 && pos.col === 0));

// ───────────────────────── Paste ─────────────────────────

/** Reads text copied from Excel or Google Sheets: tabs between cells, new lines between rows, quotes around cells with tabs or new lines. */
export const parsePaste = (input: string): string[][] => {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  const text = input.replace(/\r\n?/g, '\n');
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"' && cell === '') quoted = true;
    else if (c === '\t') {
      row.push(cell);
      cell = '';
    } else if (c === '\n') {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else cell += c;
  }
  if (cell !== '' || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }
  return rows;
};

export type PasteCell = { rowOffset: number; col: ColKey; value: string };

/**
 * Turns pasted text into cell values starting at a column. Cells past the last column are dropped, and
 * a read-only column is skipped. More than the row limit is refused as a whole.
 */
export const pasteCells = (matrix: string[][], startCol: number): { cells: PasteCell[]; tooMany: boolean } => {
  if (matrix.length > MAX_PASTE_ROWS) return { cells: [], tooMany: true };
  const cells: PasteCell[] = [];
  matrix.forEach((line, rowOffset) =>
    line.forEach((value, i) => {
      const col = COLUMNS[startCol + i];
      if (col && !col.readOnly) cells.push({ rowOffset, col: col.key, value });
    }),
  );
  return { cells, tooMany: false };
};

// ───────────────────────── Sort, filters and saved views ─────────────────────────

export type SortKey = 'createdAt' | 'orderNumber' | 'clientName' | 'valueCents' | 'deadlineAt' | 'riskLevel' | 'status';
export type Dir = 'asc' | 'desc';
export type Sort = { key: SortKey; dir: Dir };

/** Oldest first, so a new row typed at the bottom continues the sheet. */
export const DEFAULT_SORT: Sort = { key: 'createdAt', dir: 'asc' };

/** The columns the server can sort by. */
export const SORT_KEY: Partial<Record<ColKey, SortKey>> = {
  orderNumber: 'orderNumber',
  clientName: 'clientName',
  valueCents: 'valueCents',
  deadlineAt: 'deadlineAt',
  riskLevel: 'riskLevel',
  status: 'status',
};

/** Click once for ascending, again for descending, a third time to go back to the default order. */
export const nextSort = (current: Sort, key: SortKey): Sort =>
  current.key !== key ? { key, dir: 'asc' } : current.dir === 'asc' ? { key, dir: 'desc' } : DEFAULT_SORT;

export type Filters = { status: string; riskLevel: string; serviceLineId: string; search: string };
export const NO_FILTERS: Filters = { status: '', riskLevel: '', serviceLineId: '', search: '' };
export const isFiltered = (f: Filters) => Object.values(f).some((v) => v.trim() !== '');

const filterParams = (f: Filters, skip: (keyof Filters)[] = []): URLSearchParams => {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(f) as [keyof Filters, string][]) if (v.trim() && !skip.includes(k)) q.set(k, v.trim());
  return q;
};

/** The query of the grid list. The sheet loads up to 1,000 rows at once. */
export const listQuery = (f: Filters, sort: Sort, projectId?: string): string => {
  const q = filterParams(f);
  q.set('limit', '1000');
  q.set('sort', sort.key);
  q.set('dir', sort.dir);
  if (projectId) q.set('projectId', projectId);
  return q.toString();
};

/** The summary bar ignores the status filter, so it always shows the whole picture. */
export const summaryQuery = (f: Filters, projectId?: string): string => {
  const q = filterParams(f, ['status']);
  if (projectId) q.set('projectId', projectId);
  return q.toString();
};

export type Summary = { total: number; active: number; valueAtRiskCents: string };

export type ViewDef = { filters: Filters; sort: Sort };

const SORT_KEYS = Object.values(SORT_KEY).concat('createdAt');

/** A saved view comes back from the server as free JSON; keep only what is known and fall back to the defaults. */
export const readViewDef = (raw: unknown): ViewDef => {
  const o = (raw && typeof raw === 'object' ? raw : {}) as { filters?: Record<string, unknown>; sort?: { key?: unknown; dir?: unknown } };
  const text = (v: unknown) => (typeof v === 'string' ? v : '');
  const filters: Filters = {
    status: text(o.filters?.status),
    riskLevel: text(o.filters?.riskLevel),
    serviceLineId: text(o.filters?.serviceLineId),
    search: text(o.filters?.search),
  };
  const key = SORT_KEYS.includes(o.sort?.key as SortKey) ? (o.sort!.key as SortKey) : DEFAULT_SORT.key;
  const dir: Dir = o.sort?.dir === 'desc' ? 'desc' : 'asc';
  return { filters, sort: { key, dir } };
};

export type Activity = {
  id: string;
  type: string;
  note: string | null;
  meta: { from?: string; to?: string; automatic?: boolean } | null;
  createdAt: string;
  actor: { id: string; name: string };
};

/** One line of the history: who did what, with the note. */
export const activityText = (a: Activity): string => {
  const who = a.actor.name;
  const label = (v?: string) => (v ? (STATUS_LABEL[v] ?? v) : '');
  switch (a.type) {
    case 'STATUS_CHANGE':
      return `${who} changed the status from ${label(a.meta?.from)} to ${label(a.meta?.to)}${a.note ? `: ${a.note}` : ''}`;
    case 'COMMENT':
      return `${who} commented: ${a.note ?? ''}`;
    case 'ISSUE_CREATED':
      return `${who} raised the issue`;
    default:
      return a.meta?.automatic ? 'Linked to its project automatically' : `${who} edited the issue`;
  }
};
