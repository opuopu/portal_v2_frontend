// Version 2 API contract (ADR 0102). The backend answers these shapes inside the usual { success, message, data, meta } envelope.
// Dates are ISO strings; a "date" is YYYY-MM-DD.

export type Step = 'RECEIVED' | 'TEAM' | 'MEMBER' | 'CHECKLIST' | 'WORK' | 'QC' | 'SEND' | 'DELIVERED';
/** The seven counts of the flow card. One open order is in exactly one; delivered is this month's. */
export type FlowCounts = { needsTeam: number; needsMember: number; readyToStart: number; inProgress: number; inQc: number; readyToSend: number; delivered: number };
export type StatusKey = keyof FlowCounts | 'cancelled';
export type FlowRole = 'SUPER_ADMIN' | 'VIEWER' | 'OPS_MANAGER' | 'OPS_LEADER' | 'OPS_MEMBER' | 'SALES_LEADER' | 'SALES_MEMBER' | 'BDT' | 'NONE';
export type Person = { id: string; name: string };
export type Unit = { id: string; name: string };
/** GET /flow/team-choices: `line` and `manager` only for another Manager's service line; `selected`: the order has this team now; `removable` false: the caller may not drop it. */
export type TeamChoice = Unit & { line?: string; manager?: string; leader: string | null; selected: boolean; removable: boolean };

/** One order in any list. */
export type OrderRow = {
  orderId: string;
  projectId: string;
  orderNumber: string | null;
  /** ADR 0104: added by BDT. Its Operation side is BDT, and it has no team, checklist, QC, issues or meetings. Sales gets no Order ID for it. */
  bdt?: boolean;
  client: string;
  profile: string;
  service: string;
  /** "Order 2 of 3"; null when the project has one order. */
  phase: string | null;
  serviceLine: Unit | null;
  team: Unit | null;
  /** Every team of the order, the main one first. */
  teams?: Unit[];
  /** The first member, or null. */
  assignee: Person | null;
  /** ADR 0155: every member, earliest first. Older answers send only `assignee`. */
  assignees?: Person[];
  dueAt: string | null;
  /** The day the order came in, YYYY-MM-DD. */
  orderDate?: string | null;
  overdue: boolean;
  step: Step;
  status: StatusKey;
  /** Ready to send, and Sales already marked it as sent to the client. */
  sent?: boolean;
  /** Short words under the handoff bars: "Checklist", "43% done". */
  stepLabel: string;
  progress: { done: number; total: number } | null;
  openIssue: boolean;
  /** Who has the order now, and what they do next. */
  withPerson: Person | null;
  nextStep: string;
  /** ADR 0109: the Super Admin may delete the whole thread: it has no team. */
  canDelete?: boolean;
};

/** GET /flow/orders?tab=&status=&serviceLineId=&teamId=&assigneeId=&q=&page=&limit= ; data: OrderRow[], meta: { page, limit, total, totalPage, tabs } */
/** `cancelled`: only for an earlier month of the Month filter (ADR 0154). */
export type OrdersTab = 'open' | 'overdue' | 'soon' | 'issues' | 'delivered' | 'cancelled' | 'all';
export type MessagesTab = 'all' | 'archived';
/** GET /work/messages: one conversation, with its last message. */
export type ConversationRow = {
  projectId: string;
  clientName: string;
  name: string;
  orderNumber: string;
  profile?: string | null;
  /** ADR 0106: a client may have a thread with each of several teams. Null for people of one team; 'Needs a team' without one. */
  team?: string | null;
  /** ADR 0104: an order BDT added. */
  bdt?: boolean;
  unread: number;
  /** Unread messages that @mention me. */
  unreadMentions?: number;
  /** Null while nobody has written on the project. */
  last: { text: string; byName: string; mine: boolean; side: 'OPERATION' | 'SALES'; at: string } | null;
};
/** ADR 0156: a chat the person pinned, as the list shows it. */
export type PinnedRow = ConversationRow & { pinnedAt: string };
/** `unread` counts messages over every project; `archivedUnread` those of them in archived ones. */
export type MessagesMeta = { page: number; limit: number; total: number; totalPage: number; unread: number; archived: number; archivedUnread: number; /** Unread @mentions of me. */ unreadMentions?: number; /** Running BDT orders the person sees, and their unread messages. */ bdt?: number; bdtUnread?: number };
export type OrdersMeta = { page: number; limit: number; total: number; totalPage: number; tabs: Partial<Record<OrdersTab, number>> };

export type GroupRow = { id: string; name: string; lead: Person | null; open: number; inProgress: number; issues: number; overdue: number; inQc: number; delivered: number };
export type MemberRow = { id: string; name: string; isLead: boolean; signIn: 'ACTIVE' | 'INVITED' | 'BLOCKED'; open: number; inProgress: number; issues: number; overdue: number; inQc: number; delivered: number };
export type AssignTeamCard = OrderRow & { salesPerson: string | null; sheetStatus: string; remarks: string | null; projectTypeId: string | null } & {
  /** The KAM sheet's Delivered By text; null when empty. */
  deliveredBy: string | null;
  /** The team of the client's latest other order. */
  earlierTeam: Unit | null;
  /** Why it needs a team, e.g. "Delivered By is empty". */
  why: string;
  /** The order's row in the KAM sheet. */
  sheetRow: number | null;
};
/**
 * GET /flow/orders/:orderId/sheet-team: Delivered By read again from the KAM sheet (`source` 'lastSync' when the sheet
 * could not be read). `match`: empty, one of the caller's teams (`team`), another Manager's team (`team`, `manager`),
 * or text that is no portal team (`closest` when exactly one team clearly matches).
 */
export type SheetTeam = {
  source: 'sheet' | 'lastSync';
  text: string | null;
  sheetRow: number | null;
  match: 'empty' | 'own' | 'other' | 'unknown';
  team: Unit | null;
  manager: string | null;
  closest: Unit | null;
};
export type AssignMemberCard = OrderRow & { salesPerson: string | null; sheetStatus: string; remarks: string | null; members: (Person & { inProgress: number })[]; otherTeams?: { teamId: string; teamName: string }[] };

/** GET /flow/overview: Super Admin, Viewer, Operation roles. A part the role does not have is an empty list. */
export type Overview = {
  role: FlowRole;
  /** Service lines or team names the caller works in; empty for the whole company. */
  scope: string[];
  counts: FlowCounts;
  overdue: number;
  dueSoon: number;
  openIssues: number;
  /** Open orders, soonest due first, at most 10. In-progress orders included. */
  whoHasWork: OrderRow[];
  openTotal: number;
  serviceLines: GroupRow[];
  teams: GroupRow[];
  members: MemberRow[];
  assignTeam: AssignTeamCard[];
  assignMember: AssignMemberCard[];
  /** The caller's own work (member). */
  issuesToResolve: IssueLine[];
  nextSteps: NextStep[];
  myOrders: OrderRow[];
  /** Operations Manager only: the teams they also head as Lead and those teams' Lead numbers; null otherwise. */
  lead?: { teams: { id: string; name: string }[]; needsMember: number; inQc: number } | null;
  /** Super Admin only (ADR 0147): open orders last synced from an older KAM tab, at most 50 rows; null otherwise. */
  notInTab?: { total: number; rows: NotInTabRow[] } | null;
};
/** `lastMonth` is the month of the tab the order was last synced from, as YYYY-MM. */
export type NotInTabRow = { orderId: string; projectId: string; client: string; orderNumber: string | null; team: string | null; lastMonth: string | null };
export type IssueLine = { issueId: string; projectId: string; title: string; client: string; orderNumber: string; at: string };
export type NextStep = { orderId: string; projectId: string; client: string; orderNumber: string | null; text: string; urgent: boolean };

export type SalesOverview = {
  role: 'SALES_MEMBER' | 'SALES_LEADER';
  shift: { name: string; endsAt: string } | null;
  profilesHeld: number;
  openIssues: number;
  waitingForMe: number;
  readyToSend: number;
  meetingsToday: number;
  readyToSendList: OrderRow[];
  waitingList: (OrderRow & { since: string; preview: string })[];
  myOrders: OrderRow[];
  /** Sales Leader only. */
  members: { id: string; name: string; onShift: string | null; profiles: number; waiting: number; readyToSend: number; openIssues: number }[];
  freeProfiles: { id: string; name: string; waiting: number }[];
};

export type RailStep = { step: Step; label: string; by: string | null; state: 'done' | 'now' | 'todo' };
/** GET /flow/projects/:projectId?orderId= : the order page's header, for anyone who may open the project. */
export type OrderPage = OrderRow & {
  /** The amount of a BDT order; no other order has it here. */
  valueCents?: string | null;
  salesPerson: string | null;
  team: Unit | null;
  rail: RailStep[];
  yourTurn: boolean;
  openIssues: { issueId: string; title: string }[];
  startedAt: string | null;
  siblings: { orderId: string; orderNumber: string | null; label: string; status: StatusKey }[];
  details: { service: string; sheetStatus: string; instructionUrl: string | null; orderLink: string | null; lastSyncedAt: string | null };
  can: { assignTeam: boolean; assignMember: boolean; escalateToManager: boolean; confirmChecklist: boolean; editTasks: boolean; checkQc: boolean; addFiles: boolean; editBdt?: boolean };
};

export type TaskDraft = { part: string; task: string; dueDate: string | null };
export type OrderTask = TaskDraft & { id: string; doneAt: string | null; doneBy: string | null };
/** GET /flow/orders/:orderId/checklist. Before it is confirmed `tasks` is empty: the member writes the tasks (ADR 0108). */
export type Checklist = { confirmedAt: string | null; confirmedBy: string | null; projectType: Unit | null; tasks: OrderTask[]; canConfirm: boolean; canEdit: boolean };
/** POST /flow/orders/:orderId/checklist/confirm { tasks: TaskDraft[] } ; POST …/tasks TaskDraft ; DELETE …/tasks/:taskId ; POST …/tasks/:taskId/done { done: boolean }. Each answers Checklist. */

/** GET /flow/orders/:orderId/files ; PUT …/files { label, url } or { label, key, name, contentType, size } ; DELETE …/files/:id. Each answers OrderFiles. */
export type OrderFileRow = { label: string; file: { id: string; url: string | null; key: string | null; name: string | null; addedBy: string; addedAt: string } | null };
export type OrderFiles = { files: OrderFileRow[]; missing: number; canAdd: boolean };

/** GET /flow/project-types ; Super Admin: POST, PATCH /:id, DELETE /:id (switches it off). */
export type ProjectType = { id: string; name: string; matchWords: string[]; tasks: { part: string; task: string }[]; requiredFiles: string[]; isCommon: boolean };
/** GET /flow/restricted-words (any active user) ; PUT { words: string[] } (Super Admin). */
export type RestrictedWords = { words: string[] };

/** POST /flow/orders/:orderId/team { teamId, projectTypeId? } : Operations Manager of the service line or Super Admin. GET /flow/team-choices?orderId= answers Unit[]. Giving a member: POST /work/orders/:id/assign (as today). */

/** GET /shifts/profile-search?q= (at least 5 letters, at most 5 answers). Only profiles the caller may take. */
export type ProfileHit = { id: string; name: string; state: 'FREE' | 'MINE' | 'TAKEN' };

/** POST /work/bdt/orders, and PUT /work/bdt/orders/:orderId to edit one (BDT and Super Admin). */
export type BdtOrderInput = { profileId: string; clientName: string; orderId?: string; amount: number; /** YYYY-MM-DD */ deliveryDate?: string; documentUrl?: string };
/** GET /work/bdt/orders/:orderId: the values of the Edit order form. */
export type BdtOrderEdit = { orderId: string; projectId: string; profile: Unit | null; clientName: string; orderNumber: string | null; amount: number; deliveryDate: string | null; documentUrl: string | null };
/** GET /work/bdt/log (Super Admin): what stays of a BDT order after it is removed, 30 days after delivery. */
/** `orderId` is the order the line is about; it is gone, and `projectId` null, when the state is REMOVED or DELETED. */
export type BdtLogRow = { id: string; orderId: string; projectId: string | null; orderNumber: string | null; client: string | null; profile: string | null; addedBy: string | null; addedAt: string; state: 'WIP' | 'DELIVERED' | 'REMOVED' | 'DELETED' };
