import type { Conversation } from './types';

/** The name on the list: the group's name. */
export const conversationTitle = (c: Pick<Conversation, 'name'>): string => c.name ?? 'Group';

/** The photo on the list and in the header: the group's. */
export const conversationPhoto = (c: Pick<Conversation, 'avatarKey'>): string | null => c.avatarKey ?? null;

export const isMuted =(c: Pick<Conversation, 'mutedUntil'>, now: Date = new Date()): boolean =>
  c.mutedUntil !== null && new Date(c.mutedUntil).getTime() > now.getTime();

/** The one-line preview under the name. */
export const previewOf = (c: Conversation, myId: string): string => {
  const m = c.lastMessage;
  if (!m) return 'No messages yet';
  if (m.deleted) return 'This message was deleted';
  const text = m.type === 'FILE' && !m.body ? 'Sent a file' : (m.body ?? '');
  if (m.type === 'SYSTEM') return text;
  if (m.senderId === myId) return `You: ${text}`;
  const first = c.members.find((x) => x.userId === m.senderId)?.fullName.split(' ')[0] ?? 'Someone';
  return `${first}: ${text}`;
};

const pad = (n: number) => String(n).padStart(2, '0');

/** Today: the time. This week: the weekday. Older: the date. */
export const formatListTime = (iso: string | null, now: Date = new Date()): string => {
  if (!iso) return '';
  const d = new Date(iso);
  if (d.toDateString() === now.toDateString()) return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  const days = (now.getTime() - d.getTime()) / 86_400_000;
  if (days < 6) return d.toLocaleDateString('en-GB', { weekday: 'short' });
  return d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short' });
};

/** WhatsApp's wording: "last seen today at 14:05", "last seen yesterday at 09:10", "last seen 12/11/2026". */
export const lastSeenText = (iso: string, now: Date = new Date()): string => {
  const d = new Date(iso);
  const time = `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  if (d.toDateString() === now.toDateString()) return `last seen today at ${time}`;
  const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
  if (d.toDateString() === yesterday.toDateString()) return `last seen yesterday at ${time}`;
  return `last seen ${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}`;
};

export const initialsOf =(name: string): string =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? '')
    .join('') || '?';

const activityTime = (c: Conversation) => new Date(c.lastMessageAt ?? c.createdAt).getTime();

const pinTime = (c: Conversation) => (c.pinnedAt && !c.isArchived ? new Date(c.pinnedAt).getTime() : null);

/** Pinned chats first (the earliest pin on top), then newest activity first. Archived chats ignore pins. */
export const sortConversations = (list: Conversation[]): Conversation[] =>
  [...list].sort((a, b) => {
    const pa = pinTime(a);
    const pb = pinTime(b);
    if (pa !== null && pb !== null) return pa - pb;
    if (pa !== null) return -1;
    if (pb !== null) return 1;
    return activityTime(b) - activityTime(a);
  });
