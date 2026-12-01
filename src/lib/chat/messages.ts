// Pure logic for the message list: merging what the server sends with what the browser holds.
// Message ids are ordered bigints sent as strings, so ordering never depends on clocks (CHAT-09).

export type Reaction = { emoji: string; count: number; userIds: string[] };
export type Attachment = { id: string; key: string; name: string; mimeType: string; size: number };

export type ReplyPreview = { id: string; sender: { id: string; fullName: string }; deleted: boolean; body: string | null };

export type Message = {
  id: string;
  conversationId: string;
  sender: { id: string; fullName: string; employeeId: string };
  type: 'TEXT' | 'FILE' | 'SYSTEM';
  body: string | null;
  replyToId: string | null;
  replyTo: ReplyPreview | null;
  mentionIds: string[];
  clientId: string;
  editedAt: string | null;
  /** A copy sent on from another chat. */
  forwarded?: boolean;
  deleted: boolean;
  deletedAt: string | null;
  deletedById: string | null;
  deletedByAdmin: boolean;
  reactions: Reaction[];
  pinned: boolean;
  attachments: Attachment[];
  createdAt: string;
};

export type AttachmentRef = { key: string; name: string; mimeType: string; size: number };

export type SendOptions = { replyToId?: string | null; mentionIds?: string[]; mentionAll?: boolean; attachments?: AttachmentRef[] };

/** A message the person has sent that the server has not confirmed yet. The text is never dropped. */
export type PendingMessage = { clientId: string; body: string; status: 'sending' | 'failed'; createdAt: string; options?: SendOptions };

export type MessagesState = {
  loaded: boolean;
  items: Message[];
  pending: PendingMessage[];
  hasMoreBefore: boolean;
  /** True when the view was opened on an older message (from a search) and newer ones are not loaded yet. */
  hasMoreAfter: boolean;
};

export const initialState: MessagesState = { loaded: false, items: [], pending: [], hasMoreBefore: false, hasMoreAfter: false };

export const compareIds = (a: string, b: string): number => (a.length !== b.length ? a.length - b.length : a < b ? -1 : a > b ? 1 : 0);

/** Adds or replaces messages by id, keeps them ordered, and drops pending copies the server has now confirmed. */
export const mergeMessages = (state: MessagesState, incoming: Message[]): MessagesState => {
  if (incoming.length === 0) return state;
  const byId = new Map(state.items.map((m) => [m.id, m]));
  for (const m of incoming) byId.set(m.id, m);
  const confirmed = new Set(incoming.map((m) => m.clientId));
  return {
    ...state,
    items: [...byId.values()].sort((a, b) => compareIds(a.id, b.id)),
    pending: state.pending.filter((p) => !confirmed.has(p.clientId)),
  };
};

export type Action =
  | { type: 'reset' }
  | { type: 'loaded'; messages: Message[]; hasMoreBefore: boolean; hasMoreAfter?: boolean }
  | { type: 'newer'; messages: Message[]; hasMoreAfter: boolean }
  | { type: 'updateExisting'; message: Message }
  | { type: 'older'; messages: Message[]; hasMoreBefore: boolean }
  | { type: 'merge'; messages: Message[] }
  | { type: 'addPending'; pending: PendingMessage }
  | { type: 'pendingFailed'; clientId: string }
  | { type: 'pendingSending'; clientId: string }
  | { type: 'discardPending'; clientId: string }
  | { type: 'reaction'; messageId: string; userId: string; emoji: string; active: boolean }
  | { type: 'pin'; messageId: string; pinned: boolean }
  | { type: 'hide'; ids: string[] };

export const reducer = (state: MessagesState, action: Action): MessagesState => {
  switch (action.type) {
    case 'reset':
      return initialState;
    case 'loaded':
      return { ...mergeMessages({ ...state, loaded: true }, action.messages), hasMoreBefore: action.hasMoreBefore, hasMoreAfter: action.hasMoreAfter ?? false };
    case 'newer':
      return { ...mergeMessages(state, action.messages), hasMoreAfter: action.hasMoreAfter };
    case 'updateExisting':
      return state.items.some((m) => m.id === action.message.id) ? mergeMessages(state, [action.message]) : state;
    case 'older':
      return { ...mergeMessages(state, action.messages), hasMoreBefore: action.hasMoreBefore };
    case 'merge':
      return mergeMessages(state, action.messages);
    case 'addPending':
      return state.pending.some((p) => p.clientId === action.pending.clientId) ? state : { ...state, pending: [...state.pending, action.pending] };
    case 'pendingFailed':
      return { ...state, pending: state.pending.map((p) => (p.clientId === action.clientId ? { ...p, status: 'failed' } : p)) };
    case 'pendingSending':
      return { ...state, pending: state.pending.map((p) => (p.clientId === action.clientId ? { ...p, status: 'sending' } : p)) };
    case 'discardPending':
      return { ...state, pending: state.pending.filter((p) => p.clientId !== action.clientId) };
    case 'reaction':
      return {
        ...state,
        items: state.items.map((m) => {
          if (m.id !== action.messageId) return m;
          const others = m.reactions.filter((r) => r.emoji !== action.emoji);
          const current = m.reactions.find((r) => r.emoji === action.emoji);
          const ids = new Set(current?.userIds ?? []);
          if (action.active) ids.add(action.userId);
          else ids.delete(action.userId);
          const next = ids.size > 0 ? [{ emoji: action.emoji, count: ids.size, userIds: [...ids] }] : [];
          // Keep the order reactions first appeared in.
          const merged = current ? m.reactions.map((r) => (r.emoji === action.emoji ? (next[0] ?? null) : r)).filter((r): r is Reaction => r !== null) : [...others, ...next];
          return { ...m, reactions: merged };
        }),
      };
    case 'pin':
      return { ...state, items: state.items.map((m) => (m.id === action.messageId ? { ...m, pinned: action.pinned } : m)) };
    case 'hide':
      return { ...state, items: state.items.filter((m) => !action.ids.includes(m.id)) };
  }
};

/** What the screen draws, oldest first: confirmed messages, then the ones still being sent. */
export type Row = { kind: 'message'; message: Message } | { kind: 'pending'; pending: PendingMessage };

export const rowsOf = (state: MessagesState): Row[] => [
  ...state.items.map((message): Row => ({ kind: 'message', message })),
  ...state.pending.map((pending): Row => ({ kind: 'pending', pending })),
];

export const newClientId = (): string => {
  const c = globalThis.crypto;
  const raw = c?.randomUUID ? c.randomUUID().replace(/-/g, '') : `${Date.now().toString(36)}${Math.random().toString(36).slice(2)}${Math.random().toString(36).slice(2)}`;
  return raw.slice(0, 32).padEnd(16, '0');
};

/** The first unread message in what is loaded, if the unread marker falls inside it. */
export const firstUnreadId = (items: Message[], lastReadId: string | null, myId: string): string | null => {
  if (lastReadId === null) return null;
  return items.find((m) => compareIds(m.id, lastReadId) > 0 && m.sender.id !== myId)?.id ?? null;
};

export const dayKey = (iso: string): string => new Date(iso).toDateString();
