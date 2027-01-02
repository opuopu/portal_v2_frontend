import { invalidateFlow } from '@/lib/flow/keys';
import type { QueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { WORK_STAGE_KEY, type ThreadTurn } from '@/lib/work/sales-desk';
import { invalidateTickets } from '@/lib/work/tickets';
import type { ProofFile } from '@/lib/work/proof';
import { COUNTS_KEY, type Side } from '@/lib/work/v2';

// T-326 / ADR 0068: the Ops thread header, the composer's quick replies with an action, and the My tickets list
// (GET /work/my-tickets). One set for Member, Lead and Manager; the server decides the scope.

export type OpsStage = 'TODO' | 'IN_PROGRESS' | 'WAITING_ON_SALES' | 'QC' | 'QC_FAILED' | 'DELIVERY_REQUESTED' | 'DELIVERED' | 'REVISION' | 'DONE';

/** DONE reads "Archived" (ADR 0068 §1). */
export const OPS_STAGE_LABEL: Record<OpsStage, string> = {
  TODO: 'To do',
  IN_PROGRESS: 'In progress',
  WAITING_ON_SALES: 'Waiting on Sales',
  QC: 'QC',
  QC_FAILED: 'QC failed',
  DELIVERY_REQUESTED: 'Delivery requested',
  DELIVERED: 'Delivered',
  REVISION: 'Revision',
  DONE: 'Archived',
};
export const stageLabel = (stage: string | null | undefined, fallback?: string | null): string => (stage && stage in OPS_STAGE_LABEL ? OPS_STAGE_LABEL[stage as OpsStage] : (fallback ?? ''));

/** The chip colour of a stage, from the design system chip tokens only. */
export const stageTone = (stage: string | null | undefined): 'neutral' | 'ack' | 'warn' | 'danger' | 'done' => {
  switch (stage) {
    case 'IN_PROGRESS':
    case 'QC':
      return 'ack';
    case 'WAITING_ON_SALES':
    case 'REVISION':
      return 'warn';
    case 'QC_FAILED':
      return 'danger';
    case 'DELIVERY_REQUESTED':
    case 'DELIVERED':
      return 'done';
    default:
      return 'neutral';
  }
};

// ───────── Quick replies ─────────

export type QuickAction = 'MESSAGE' | 'REQUEST_INFO' | 'DAILY_LOG' | 'SUBMIT_QC';
export type QuickPhrase = { index: number; text: string; action: QuickAction; stages: string[] | null };

/** GET /work/quick-phrases: the texts by side (the old answer) and, since T-325, each phrase's action and stages. */
export type PhraseList = Partial<Record<Side, string[]>> & { actions?: Partial<Record<Side, QuickPhrase[]>> };

/**
 * The quick replies of a side that fit the order's stage. A phrase with stages shows only on an order in one of
 * them (so not at all while the stage is unknown); an answer without actions reads as plain messages.
 */
export const phrasesFor = (list: PhraseList | undefined, side: Side | null, stage: string | null | undefined): QuickPhrase[] => {
  if (!list || !side) return [];
  const actions = list.actions?.[side];
  if (!actions) return (list[side] ?? []).map((text, index) => ({ index, text, action: 'MESSAGE' as const, stages: null }));
  return actions.filter((p) => !p.stages || (!!stage && p.stages.includes(stage)));
};

/**
 * Version 2 (ADR 0102): two quick replies a side, no more. The server keeps its full list, because a phrase's index is
 * its id. Sales: "Any update for the client?", "Client approved, please continue". Operation: "Working on it, update
 * soon", "Need more info from the client".
 */
const SHOWN_PHRASES: Record<Side, readonly number[]> = { SALES: [0, 3], OPERATION: [0, 3] };
export const shownPhrases = (phrases: QuickPhrase[], side: Side | null): QuickPhrase[] => (side ? phrases.filter((p) => SHOWN_PHRASES[side].includes(p.index)) : []);

// ───────── Header ─────────

/** "Late by 3 d", from the server's day count. */
export const lateByText = (days: number): string => `Late by ${Math.max(1, Math.round(days))} d`;

/** Days late from a deadline, rounded up; 0 when it has not passed. */
export const lateDaysOf = (deadline: string | null | undefined, now: number = Date.now()): number => {
  if (!deadline) return 0;
  const ms = now - new Date(deadline).getTime();
  return ms > 0 ? Math.max(1, Math.ceil(ms / 86_400_000)) : 0;
};

export const NOBODY_HOLDING = 'Sales: nobody holding — Sales Lead notified';

// ───────── My tickets ─────────

// T-333 / ADR 0070: one list of threads for Operation and Sales. ADR 0085: Projects (every thread of the scope, the
// default, like WhatsApp chats), Waiting on me (the badge number), Waiting on the other side and Archived. No Clear tab.

export const TICKET_FILTERS = ['PROJECTS', 'WAITING_ON_ME', 'WAITING_ON_THEM', 'ARCHIVED'] as const;
export type TicketFilter = (typeof TICKET_FILTERS)[number];
/** The tabs shown in the row; Archived opens from a small link instead. */
export const TICKET_TABS = ['PROJECTS', 'WAITING_ON_ME', 'WAITING_ON_THEM'] as const satisfies readonly TicketFilter[];
export type TicketScopeRole = 'MEMBER' | 'LEAD' | 'MANAGER';
export type TicketSide = 'OPERATION' | 'SALES';
export type TicketGroup = 'WAITING_ON_ME' | 'WAITING_ON_THEM' | 'ALL_CLEAR';

/** "Waiting on Sales" for Operation, "Waiting on Ops" for Sales. */
export const themText = (side: TicketSide | null | undefined): string => (side === 'SALES' ? 'Waiting on Ops' : 'Waiting on Sales');
export const filterLabel = (f: TicketFilter, side?: TicketSide | null): string =>
  f === 'PROJECTS' ? 'Projects' : f === 'WAITING_ON_ME' ? 'Waiting on me' : f === 'WAITING_ON_THEM' ? themText(side) : 'Archived';
/** The short words used when the filter row is narrow: "Projects", "On me", "On Sales" / "On Ops", "Archived". */
export const filterShortLabel = (f: TicketFilter, side?: TicketSide | null): string =>
  f === 'PROJECTS' ? 'Projects' : f === 'WAITING_ON_ME' ? 'On me' : f === 'WAITING_ON_THEM' ? (side === 'SALES' ? 'On Ops' : 'On Sales') : 'Archived';

/** T-333: a Lead's two views of the list (Mine is their default). T-339: an Ops Manager has them too (Team first). */
export type TicketScope = 'MINE' | 'TEAM';
/** Who gets the Mine | Team toggle: any Lead, and an Operation Manager. */
export const hasScopeToggle = (role: TicketScopeRole | null | undefined, side: TicketSide | null | undefined): boolean =>
  role === 'LEAD' || (role === 'MANAGER' && side !== 'SALES');
/** The scope a person starts on: a Manager on Team (the whole line), a Lead on Mine. */
export const defaultScope = (role: TicketScopeRole | null | undefined): TicketScope => (role === 'MANAGER' ? 'TEAM' : 'MINE');
/** The flags a scope sends: an Ops Lead's or Manager's Mine is mine=1; a Sales Lead's Team is team=1. Others send nothing. */
export const scopeFlags = (scope: TicketScope, role: TicketScopeRole | null | undefined, side: TicketSide | null | undefined): { mine: boolean; team: boolean } =>
  !hasScopeToggle(role, side) ? { mine: false, team: false } : side === 'SALES' ? { mine: false, team: scope === 'TEAM' } : { mine: scope === 'MINE', team: false };
export const scopeHint = (scope: TicketScope, side: TicketSide | null | undefined, role?: TicketScopeRole | null): string =>
  scope === 'TEAM'
    ? 'Team: every thread waiting on the team'
    : side === 'SALES'
      ? 'Mine: threads on the profiles you hold, plus profiles nobody holds'
      : role === 'MANAGER'
        ? 'Mine: threads on orders assigned to you'
        : 'Mine: threads on your orders, plus orders not assigned yet';

export const FILTER_COUNT: Record<TicketFilter, 'projects' | 'waitingOnMe' | 'waitingOnThem' | 'archived'> = {
  PROJECTS: 'projects',
  WAITING_ON_ME: 'waitingOnMe',
  WAITING_ON_THEM: 'waitingOnThem',
  ARCHIVED: 'archived',
};
export const filterEmpty = (f: TicketFilter, side?: TicketSide | null): string =>
  f === 'WAITING_ON_ME' ? 'Nothing is waiting on you.' : f === 'WAITING_ON_THEM' ? `Nothing is waiting on ${side === 'SALES' ? 'Ops' : 'Sales'}.` : f === 'PROJECTS' ? 'No projects here yet.' : 'Nothing is archived.';

export type TicketTurn = { side: TicketSide | null; since: string | null };

export type MyTicketRow = {
  id: string;
  type: 'CLIENT_ISSUE' | 'THREAD' | string;
  name: string;
  group: TicketGroup;
  bucket: 'WAITING_ON_US' | 'WAITING_ON_SALES' | null;
  waitingOn: Side | null;
  /** When the turn started, or the last activity of an all clear thread. */
  openedAt: string;
  ageMinutes: number;
  lastActivityAt: string | null;
  projectId: string;
  orderId: string | null;
  itemId: string | null;
  orderNumber: string | null;
  client: string | null;
  projectName: string | null;
  profileName: string | null;
  stage: string | null;
  stageLabel: string | null;
  progress: number | null;
  deadlineAt: string | null;
  late: boolean;
  assignee: { id: string; name: string } | null;
  /** ADR 0155: every member, earliest first. */
  assignees?: { id: string; name: string }[];
  team: { id: string; name: string | null } | null;
  lastMessage: { text: string; byId: string; byName: string; at: string; fromSide?: Side | null } | null;
  clientIssue: { ticketId: string; text: string; openedAt: string } | null;
  turn: TicketTurn | null;
  /** ADR 0085: the caller archived this thread. */
  archived?: boolean;
};

export type MyTicketList = {
  role: TicketScopeRole;
  side: TicketSide;
  filter: TicketFilter;
  counts: { projects?: number; waitingOnMe: number; waitingOnThem?: number; archived?: number };
  teams: { id: string; name: string }[];
  remindersToday: number;
  /** ADR 0079: the page of rows (30 by default); the counts above are for the whole list. */
  page?: number;
  total?: number;
  hasMore?: boolean;
  rows: MyTicketRow[];
};

/** `mine`: an Ops Lead's own threads. `team`: a Sales Lead's whole team (Mine is their default). `q`: client, project, profile. */
export type TicketQuery = { mine?: boolean; team?: boolean; q?: string; page?: number };

export const MY_TICKET_LIST_KEY = ['work', 'my-tickets'] as const;
export const myTicketListKey = (filter: TicketFilter, teamId: string | null, mine = false, o: Omit<TicketQuery, 'mine'> = {}) =>
  [...MY_TICKET_LIST_KEY, filter, teamId ?? 'all', ...(mine ? ['mine'] : []), ...(o.team ? ['team'] : []), ...(o.q ? [`q:${o.q}`] : [])] as const;
export const myTicketListPath = (filter: TicketFilter, teamId: string | null, mine = false, o: Omit<TicketQuery, 'mine'> = {}): string => {
  const sp = new URLSearchParams({ filter });
  if (teamId) sp.set('teamId', teamId);
  if (mine) sp.set('mine', '1');
  if (o.team) sp.set('team', '1');
  if (o.q) sp.set('q', o.q);
  if (o.page && o.page > 1) sp.set('page', String(o.page));
  return `/work/my-tickets?${sp.toString()}`;
};
/** The pages of the My tickets list as one list: counts, teams and reminders from the first, rows from all, each once. */
export const joinTicketPages = (pages: MyTicketList[]): MyTicketList | undefined => {
  const first = pages[0];
  if (!first || typeof first !== 'object' || !first.counts || !Array.isArray(first.rows)) return undefined;
  const seen = new Set<string>();
  const rows = pages.flatMap((p) => (Array.isArray(p?.rows) ? p.rows : [])).filter((r) => (seen.has(r.id) ? false : (seen.add(r.id), true)));
  const last = pages[pages.length - 1];
  return { ...first, rows, hasMore: !!last?.hasMore, total: first.total ?? rows.length };
};
export const fetchMyTicketList = (filter: TicketFilter, teamId: string | null, mine = false, o: Omit<TicketQuery, 'mine'> = {}) =>
  api.request<MyTicketList>(myTicketListPath(filter, teamId, mine, o));

/** ADR 0085: hide (PUT) or bring back (DELETE) one thread for the caller only. */
export const setThreadArchived = (projectId: string, archived: boolean) =>
  api.request<{ archived: boolean }>(`/work/projects/${encodeURIComponent(projectId)}/archive`, { method: archived ? 'PUT' : 'DELETE' });

/** T-329: where a ticket opens: its own message in the thread, or the thread when it has none. */
export const ticketHref = (r: Pick<MyTicketRow, 'projectId' | 'itemId'>): string => `/my-work?project=${encodeURIComponent(r.projectId)}${r.itemId ? `&item=${encodeURIComponent(r.itemId)}` : ''}`;

/** A ticket turns red after this long open. */
export const AGE_RED_MINUTES = 12 * 60;

/** "25 min", "3 h", "2 d": how long the ticket has been open, from when it opened. */
export const ageText = (openedAt: string, now: number = Date.now()): string => {
  const m = Math.max(0, Math.floor((now - new Date(openedAt).getTime()) / 60_000));
  if (m < 60) return `${m} min`;
  if (m < 1440) return `${Math.floor(m / 60)} h`;
  return `${Math.floor(m / 1440)} d`;
};
/** T-333: the list's short age: "31m", "2h", "3d". */
export const shortAge = (from: string, now: number = Date.now()): string => {
  const m = Math.max(0, Math.floor((now - new Date(from).getTime()) / 60_000));
  if (m < 60) return `${m}m`;
  if (m < 1440) return `${Math.floor(m / 60)}h`;
  return `${Math.floor(m / 1440)}d`;
};
export const ageIsRed = (openedAt: string, now: number = Date.now()): boolean => now - new Date(openedAt).getTime() >= AGE_RED_MINUTES * 60_000;

/** "<client> | <profile>", leaving out what is missing. */
export const ticketRowTitle = (r: Pick<MyTicketRow, 'client' | 'profileName' | 'projectName'>): string =>
  [r.client ?? r.projectName, r.profileName].filter(Boolean).join(' | ') || 'Project';

/** The row's second line: an open Client issue first, then the latest message ("You: " when it is mine). */
export const rowPreview = (r: Pick<MyTicketRow, 'clientIssue' | 'lastMessage' | 'name'>, meId?: string | null): { issue: boolean; text: string } => {
  if (r.clientIssue) return { issue: true, text: r.clientIssue.text };
  const l = r.lastMessage;
  if (!l) return { issue: false, text: r.name };
  return { issue: false, text: `${meId && l.byId === meId ? 'You: ' : ''}${l.text}` };
};

/** A list heading group: one per tab (ADR 0085). */
export type RowGroup = TicketFilter;
/** T-339: one group per tab, in the server's order. An empty tab has no group. Projects and Archived keep every row. */
export const groupRows = (rows: MyTicketRow[], filter: TicketFilter = 'WAITING_ON_ME'): { group: RowGroup; rows: MyTicketRow[] }[] => {
  const shown = filter === 'PROJECTS' || filter === 'ARCHIVED' ? rows : rows.filter((r) => (r.group ?? 'WAITING_ON_ME') === filter);
  return shown.length ? [{ group: filter, rows: shown }] : [];
};

/** "WAITING ON ME · 2", "PROJECTS · 14". */
export const groupHeading = (g: RowGroup, n: number, side?: TicketSide | null): string =>
  `${filterLabel(g, side)} · ${n}`;

/** The quiet line at the end of the list, only when something is due (T-380). */
export const remindersText = (n: number, side: TicketSide | null | undefined): string =>
  side === 'SALES'
    ? `${n} client update${n === 1 ? '' : 's'} due today.`
    : `${n} reminder${n === 1 ? '' : 's'} due today.`;

// ───────── Turn (ADR 0070) ─────────

/** T-339 / ADR 0073: the receiver's Acknowledged and Done, Clear for either side, Sent to client for Sales. */
export type TurnAction = 'ACKNOWLEDGED' | 'DONE' | 'CLEAR' | 'SENT_TO_CLIENT';
/** ADR 0103: Sent to client takes the proof screenshot (uploaded first with purpose SENT_PROOF); the others take none. */
export const postTurn = (projectId: string, action: TurnAction, proof?: ProofFile) =>
  api.request<{ turn: ThreadTurn }>(`/work/projects/${projectId}/turn`, { method: 'POST', body: proof ? { action, proof } : { action } });

/** After a turn action, a Resolve or a Reopen: the header, the list, the badge and the ticket cards ask again. */
export function invalidateTurn(qc: QueryClient): void {
  void qc.invalidateQueries({ queryKey: WORK_STAGE_KEY });
  void qc.invalidateQueries({ queryKey: MY_TICKET_LIST_KEY });
  void qc.invalidateQueries({ queryKey: COUNTS_KEY });
  invalidateFlow(qc);
  invalidateTickets(qc);
}
