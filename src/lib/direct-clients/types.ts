export type DcStatus = 'UNASSIGNED' | 'ACTIVE' | 'ARCHIVED';
export type DcReachability = 'UNKNOWN' | 'WAITING' | 'DELIVERED' | 'VERIFIED' | 'UNREACHABLE';
export type DcSendStatus = 'QUEUED' | 'SENT' | 'DELIVERED' | 'READ' | 'FAILED';
export type DcRoleTag = 'SUPER_ADMIN' | 'OPS_MANAGER' | 'TEAM_LEADER' | 'OPS_MEMBER' | 'SALES_LEADER' | 'SALES_MEMBER';

// Computed status badges for the Clients table, in this order of priority (first that applies is `badge`)
export type DcBadge = 'ARCHIVED' | 'OPTED_OUT' | 'NOT_REACHABLE' | 'UNASSIGNED' | 'NEEDS_OPS_MANAGER' | 'NEEDS_TEAM' | 'WINDOW_CLOSED' | 'ACTIVE';

export type Ref = { id: string; name: string } | null;

export type DcClientRow = {
  id: string;
  name: string | null;            // null when the viewer may not see names
  whatsappNumber: string | null;  // E.164; null when hidden
  maskedNumber: string | null;    // "+1 415 •••• 2201"; null when hidden
  clientLabel: string;            // name, or "Client" when hidden
  projectName: string | null;     // null only for an UNASSIGNED client from an unknown number
  opsManager: Ref; team: Ref; salesTeam: Ref;
  status: DcStatus; badge: DcBadge; reachability: DcReachability; optedOut: boolean;
  lastMessageAt: string | null;
  windowClosesAt: string | null;  // lastClientMessageAt + 24 h
};

export type DcClientDetail = DcClientRow & {
  countryCode: string | null;
  createdBy: Ref & { team?: string | null };
  createdAt: string;
  can: { editFields: boolean; archive: boolean; people: boolean; chat: boolean };
};

export type DcPerson = { id: string; name: string; badge: 'Ops Manager' | 'Team Leader' | 'Member' | 'Helper' | 'Sales Leader' | 'Sales member'; checked: boolean; fixed: boolean; team?: string };

export type DcPeoplePanel = {
  opsManager: { value: Ref; options?: Ref[]; editable: boolean; lockedBy?: string };
  team:       { value: Ref; options?: Ref[]; editable: boolean; lockedBy?: string; disabledReason?: string };
  opsPeople:  { items: DcPerson[]; editable: boolean; canAddOtherTeam: boolean };
  salesTeam:  { value: Ref; options?: Ref[]; editable: boolean; lockedBy?: string };
  salesPeople:{ items: DcPerson[]; editable: boolean };
  memberCount: number;
};

export type DcMessage = {
  id: string;
  direction: 'IN' | 'OUT';
  kind: 'TEXT' | 'FILE' | 'TEMPLATE' | 'AUTO_REPLY' | 'SYSTEM';
  body: string | null;
  author: string;                 // IN: clientLabel; OUT: "Raju · Code Crafters"; automation: "Auto reply"
  mine: boolean;
  replyTo: { id: string; author: string; body: string | null } | null;
  attachments: { id: string; fileName: string; mimeType: string; size: number; state: 'READY' | 'PENDING' | 'FAILED'; url: string | null; removed?: boolean }[];
  sendStatus: DcSendStatus | null;
  failReason: string | null;
  templateName: string | null;
  edited: boolean;                // client edited it
  clientDeleted: boolean;         // client deleted it; body is null
  createdAt: string;
};

export type DcChatItem = {
  clientId: string; title: string /* client name, or project name when hidden */; subtitle: string /* project, or "Direct client · Team" */;
  lastMessage: { body: string | null; mine: boolean; author: string /* "Client" or client name, "Sumon (Operation)", "Auto reply" */; at: string } | null;
  unread: number; waiting: boolean; archived: boolean;
};

export type DcChatHeader = {
  clientId: string; title: string; subline: string /* "Website redesign · Code Crafters · Opu" */;
  windowClosesAt: string | null; windowOpen: boolean;
  reachability: DcReachability; optedOut: boolean; archived: boolean;
  memberCount: number; canOpenPanel: boolean; canSend: boolean; readOnlyReason: string | null;
};

export type WaTemplate = { id: string; name: string; language: string; category: string; body: string; variables: string[] };
