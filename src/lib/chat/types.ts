// The shapes the chat API returns. Ids that the database stores as numbers arrive as strings.

// Chat holds groups and project groups only (ADR 0030); old one-to-one chats are never returned.
export type ConversationType = 'GROUP' | 'PROJECT';

export type ChatRole = 'OWNER' | 'ADMIN' | 'MEMBER';

export type ConversationMemberView = {
  userId: string;
  role: ChatRole;
  fullName: string;
  employeeId: string;
  /** The designation name, or null (T-142 follow-up). */
  designation?: string | null;
  /** The profile photo's file key, or null (none, or the person is blocked or deleted). */
  avatarKey?: string | null;
  lastReadMessageId?: string | null;
  /** Added by a person rather than by the project sync; only these can be removed from a project group (ADR 0032). */
  addedByHand?: boolean;
};

export type LastMessage = {
  id: string;
  senderId: string;
  type: 'TEXT' | 'FILE' | 'SYSTEM';
  body: string | null;
  deleted: boolean;
  createdAt: string;
};

export type Conversation = {
  id: string;
  type: ConversationType;
  name: string | null;
  projectId: string | null;
  isArchived: boolean;
  lastMessageAt: string | null;
  createdAt: string;
  myRole: ChatRole;
  unreadCount: number;
  mutedUntil: string | null;
  hidden: boolean;
  /** When the caller pinned this chat to the top of their list, or null. */
  pinnedAt?: string | null;
  /** The group description (up to 512 characters), or null. */
  description?: string | null;
  /** The group photo's file key, or null. */
  avatarKey?: string | null;
  /** Project groups: the linked project's Operation team name (null when none). Other chats: null or absent. */
  project?: { teamName: string | null } | null;
  lastReadMessageId: string | null;
  members: ConversationMemberView[];
  lastMessage: LastMessage | null;
};

/** A colleague found by name, for the "from one person" search filter. */
export type PersonHit = { id: string; fullName: string; employeeId: string };

export type MuteDuration = '8h' | '1w' | 'always' | 'off';
