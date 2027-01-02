import { ApiError } from '@/lib/api';
import { forViewer } from '@/lib/auth/wording';
import { TEXT } from '@/lib/shifts';

// T-303, T-304 (ADR 0060 §6, C8): the Ops desk for an Ops Lead, the backup standing in and Operation Managers.
// All text is from docs/03-design/v4-ui-wording.md (3.5 to 3.11, Friendly error messages).

export type Named = { id: string; name: string };
export type Stage = 'TODO' | 'IN_PROGRESS' | 'WAITING_ON_SALES' | 'QC' | 'QC_FAILED' | 'DELIVERY_REQUESTED' | 'DELIVERED' | 'REVISION' | 'DONE';
export type Priority = 'LOW' | 'MEDIUM' | 'HIGH';
export type Suggestion = { userId: string; name: string; label: string };
/** `self`: ADR 0074, the Manager above the team, listed first as "Me (Manager)" in their own Assign list only. */
export type DeskMember = { id: string; name: string; activeOrders: number; offToday: boolean; line: string; self?: boolean };

export type NewOrder = {
  orderId: string;
  projectId: string;
  orderNumber: string | null;
  client: string;
  projectName: string;
  profileName?: string | null;
  teamId: string | null;
  deadlineAt: string | null;
  internalDeadlineAt: string | null;
  priority: Priority | null;
  instructionUrl: string | null;
  risk: { code: string; label: string } | null;
  suggestion: Suggestion | null;
  /** T-313: the AI summary; only sent to the Lead and the backup. Missing = not for this person. */
  aiSummary?: { resultId: string; label: string; text: string | null; writing: boolean } | null;
};
export type Desk = {
  teams: string[];
  backupFor: { teamId: string; leadId: string; leadName: string; until: string }[];
  /** T-327: `late` is the Late rows of the Needs attention list; `waitingOnUs` is the one ticket count. */
  counts: { newOrders: number; qcWaiting: number; atRisk: number; late?: number; waitingOnUs?: number };
  newOrders: NewOrder[];
  members: { teamId: string; members: DeskMember[] }[];
};

export type AssignList = {
  orderId: string;
  orderNumber: string | null;
  teamId: string;
  teamName: string;
  assignee: Named | null;
  /** ADR 0155: every member, earliest first. Older servers send only `assignee`. */
  assignees?: Named[];
  priority: Priority | null;
  internalDeadlineAt: string | null;
  defaultInternalDeadlineAt: string | null;
  suggestion: Suggestion | null;
  /** ADR 0142: the caller as "Me (Manager)" when they are a Manager above one of the teams. */
  self?: DeskMember | null;
  /** ADR 0142: one group per project team the caller may use, main first. Older servers send only `members`. */
  groups?: TeamGroup<DeskMember>[];
  /** ADR 0157: the order's teams whose members another Manager or Lead chooses: shown as a header only. */
  otherTeams?: { teamId: string; teamName: string | null; main: boolean }[];
  members: DeskMember[];
};

/** ADR 0157: the one line under another Manager's team on the same order. */
export const OTHER_TEAM_NOTE = "Members are chosen by this team's manager or Lead";

/** ADR 0142: the members of one project team; `heading` reads "<Team> (main)" for the main team. */
export type TeamGroup<M> = { teamId: string; teamName: string | null; main: boolean; heading: string; members: M[] };
export type MemberSection<M> = { key: string; heading: string | null; members: M[] };

/**
 * The pick list in sections: "Me (Manager)" first (no heading), then one section per team. A heading shows only
 * when more than one team has people to pick, so a one-team project looks as before.
 */
export function teamSections<M extends { id: string }>(groups: TeamGroup<M>[] | undefined, flat: M[], self?: M | null): MemberSection<M>[] {
  if (!groups) return [{ key: 'all', heading: null, members: flat }];
  const filled = groups.filter((g) => g.members.length > 0);
  const many = filled.length > 1;
  return [...(self ? [{ key: 'self', heading: null, members: [self] }] : []), ...filled.map((g) => ({ key: g.teamId, heading: many ? g.heading : null, members: g.members }))];
}

/** ADR 0155: the Assign pop-up's team cards: one per team with people to pick, "Me (Manager)" left out (own row). */
export function assignCards(data: Pick<AssignList, 'groups' | 'members' | 'teamId' | 'teamName' | 'otherTeams'> | undefined): { key: string; name: string; members: DeskMember[]; locked?: boolean }[] {
  if (!data) return [];
  if (!data.groups) {
    const members = data.members.filter((m) => !m.self);
    return members.length ? [{ key: data.teamId || 'all', name: data.teamName, members }] : [];
  }
  const own = data.groups.map((g) => ({ key: g.teamId, name: g.teamName ?? g.heading, members: g.members.filter((m) => !m.self) })).filter((c) => c.members.length > 0);
  // ADR 0157: another Manager's team on the same order: a header card, no checkboxes.
  return [...own, ...(data.otherTeams ?? []).map((t) => ({ key: t.teamId, name: t.teamName ?? 'Team', members: [], locked: true }))];
}

export type BoardCard = {
  orderId: string;
  projectId: string;
  orderNumber: string | null;
  client: string;
  projectName: string;
  stage: Stage;
  assignee: Named | null;
  assignees?: Named[];
  progress: number | null;
  minutesSinceLastLog: number | null;
  priority: Priority | null;
  deadlineAt: string | null;
};
export type Board = { teams: string[]; columns: { stage: Stage; label: string; cards: BoardCard[] }[] };

export type AttentionOrder = {
  orderId: string;
  projectId: string;
  teamId?: string | null;
  orderNumber: string | null;
  client: string;
  projectName: string;
  stage: Stage;
  assignee: Named | null;
  assignees?: Named[];
  deadlineAt: string | null;
  reasons: { code: string; label: string }[];
  /** ADR 0098: how long nobody has been assigned, or QC has waited: "5 h", "4 d". */
  unassignedText?: string | null;
  qcWaitText?: string | null;
};
export type Attention = { teams: string[]; orders: AttentionOrder[] };

export type QcOrder = {
  orderId: string;
  projectId: string;
  teamId?: string | null;
  orderNumber: string | null;
  client: string;
  projectName: string;
  assignee: Named | null;
  assignees?: Named[];
  deadlineAt: string | null;
  submittedAt: string | null;
};
export type QcList = { teams: string[]; checklist: { key: string; label: string }[]; orders: QcOrder[] };

export type Helpers = { projectId: string; teamId: string; helpers: { userId: string; name: string }[]; groups?: TeamGroup<Named>[]; members: Named[] };

/** Everything the desk shows is under this key, so one invalidate refetches the cards, lists and tabs. */
export const OPS_DESK_KEY = ['ops-desk'] as const;
export const DESK_KEY = ['ops-desk', 'desk'] as const;
export const BOARD_KEY = ['ops-desk', 'board'] as const;
export const ATTENTION_KEY = ['ops-desk', 'needs-attention'] as const;
export const QC_KEY = ['ops-desk', 'qc'] as const;
export const assignListKey = (orderId: string) => ['ops', 'assign-list', orderId] as const;
export const helpersKey = (projectId: string) => ['ops-desk', 'helpers', projectId] as const;
/** The menu's question "may this person open the Ops desk?". Not under OPS_DESK_KEY, so live events do not re-ask it. */

// ADR 0068: the board's columns, the same list as the server's BOARD_STAGES.
export const BOARD_STAGES = ['TODO', 'IN_PROGRESS', 'WAITING_ON_SALES', 'QC', 'QC_FAILED', 'DELIVERY_REQUESTED', 'REVISION'] as const;
export const STAGE_LABEL: Record<Stage, string> = {
  TODO: 'To do',
  IN_PROGRESS: 'In progress',
  WAITING_ON_SALES: 'Waiting on Sales',
  QC: 'QC',
  QC_FAILED: 'QC failed',
  DELIVERY_REQUESTED: 'Delivery requested',
  DELIVERED: 'Delivered',
  REVISION: 'Revision',
  DONE: 'Done',
};
export const PRIORITIES: [Priority, string][] = [
  ['LOW', 'Low'],
  ['MEDIUM', 'Medium'],
  ['HIGH', 'High'],
];
export const QC_ITEMS = [
  { key: 'matchesInstructionSheet', label: 'Matches instruction sheet' },
  { key: 'meetingActionItemsDone', label: 'Meeting action items done' },
  { key: 'filesAttached', label: 'Files attached' },
] as const;

export const DESK_TEXT = {
  // T-323: the desk is "My dashboard" for Operation people; the Super Admin's menu still calls it the Ops desk.
  title: 'My dashboard',
  adminTitle: 'Ops desk',
  noNewOrders: 'No new orders.',
  deadlineHint: 'Starts at one day before the KAM deadline.',
  pickPerson: 'Pick a person first.',
  askPlaceholder: 'What do you need from Sales?',
  askEmpty: 'Write what you need from Sales.',
  asked: 'Sent to Sales.',
  emptyColumn: 'Nothing here.',
  notAssigned: 'Not assigned',
  noLog: 'No log yet',
  reassignNote: 'Open tickets move with the order.',
  escalated: 'Sent to the Sales Lead.',
  escalatedToManager: 'Escalated to the Operation Manager.',
  noAttention: 'Nothing needs attention.',
  tickAll: 'Tick every item, or send it back.',
  passed: 'Passed. Sales has been asked to deliver.',
  noQc: 'Nothing waiting for QC.',
  notesLabel: 'What needs fixing',
  notesEmpty: 'Write what needs fixing.',
  helperLine: 'They can see and post in this project.',
  gone: 'This is no longer here. Reload and try again.',
} as const;

// Sentences the server sends that are plain enough to show as they are.
const KNOWN: RegExp[] = [
  /^Use QC pass to request delivery\.$/,
  /^Delivered comes only from the KAM sheet\.$/,
  /^This order is closed\.$/,
  /^This card was moved meanwhile\. Reload and try again\.$/,
  /^Already in .{1,30}\.$/,
  /^.{1,80} already has this order\. Use Reassign to change it\.$/,
  /^Pick a person first\.$/,
  /^Pick someone from this (order|project)'s team\.$/,
  /^Pick someone from a team you lead on this project\.$/,
  /^Only the Ops Lead of this (order|project)'s team can .{1,40}\.$/,
  /^Only an Ops Lead can see .{1,30}\.$/,
  /^This order is already in QC\.$/,
  /^This order changed\. Reload and check it again\.$/,
  /^Tick every item, or send it back\.$/,
  /^Write what needs fixing\.$/,
  /^Write what you need from Sales\.$/,
  /^Already sent to the Sales Lead\. Try again in .{1,20}\.$/,
  /^This profile's Sales team has no Lead yet\.$/,
  /^This order is already escalated\.$/,
  /^This team's service line has no Operation Manager yet\.$/,
  /^Already a helper on this project\.$/,
  /^You cannot do this\. Ask your Lead\.$/,
  /^You have view-only access\.$/,
];

/** The message for a refused action on the desk: the server's own words when they are plain, never technical text. */
export function deskError(e: unknown): string {
  if (!(e instanceof ApiError)) return TEXT.noConnection;
  if (KNOWN.some((r) => r.test(e.message))) return forViewer(e.message);
  if (e.status === 429) return TEXT.tooMany;
  if (e.status === 403) return forViewer(TEXT.notAllowed);
  if (e.status === 404) return DESK_TEXT.gone;
  return forViewer(TEXT.unexpected);
}

export const isForbidden = (e: unknown): boolean => e instanceof ApiError && e.status === 403;

/** "<client> · #<order>" for a row heading. */
export const orderTitle = (o: { client: string; orderNumber: string | null }): string => (o.orderNumber ? `${o.client} · #${o.orderNumber.replace(/^#/, '')}` : o.client);

const dayFormat = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', timeZone: 'Asia/Dhaka' });
/** "10 Dec", office time. */
export const shortDay = (iso: string | null | undefined): string => {
  if (!iso) return '';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : dayFormat.format(d);
};

/** "5 h", "40 min" or "2 d". */
export const ageText = (minutes: number): string => (minutes < 60 ? `${Math.max(1, Math.round(minutes))} min` : minutes < 48 * 60 ? `${Math.floor(minutes / 60)} h` : `${Math.floor(minutes / 1440)} d`);
export const lastLogText = (minutes: number | null | undefined): string => (minutes === null || minutes === undefined ? DESK_TEXT.noLog : `Last log ${ageText(minutes)} ago`);

/** An ISO time as the value of a date input (YYYY-MM-DD, office time), and back to the end of that office day. */
export const toDayInput = (iso: string | null | undefined): string => {
  if (!iso) return '';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dhaka', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
};
/** The last day a task of the order may have: its due day, or '' (any day) with no due date or one already past. */
export const lastTaskDay = (dueAt: string | null, now: Date = new Date()): string => {
  const due = toDayInput(dueAt);
  return due && due >= toDayInput(now.toISOString()) ? due : '';
};
export const fromDayInput = (day: string): string | null => (/^\d{4}-\d{2}-\d{2}$/.test(day) ? new Date(`${day}T23:59:00+06:00`).toISOString() : null);
