'use client';

import { createContext, useContext } from 'react';
import type { ChatRole } from '@/lib/chat/types';
import type { Message } from '@/lib/chat/messages';

export const REACTIONS = [
  { key: 'thumbs_up', glyph: '👍', label: 'Thumbs up' },
  { key: 'heart', glyph: '❤️', label: 'Heart' },
  { key: 'laugh', glyph: '😂', label: 'Laugh' },
  { key: 'surprised', glyph: '😮', label: 'Surprised' },
  { key: 'sad', glyph: '😢', label: 'Sad' },
  { key: 'check', glyph: '✅', label: 'Done' },
] as const;

export const glyphOf = (key: string): string => REACTIONS.find((r) => r.key === key)?.glyph ?? key;

export type Person = { userId: string; fullName: string; avatarKey?: string | null };

/** What a message needs from the open conversation to offer its actions. */
export type MessageContext = {
  myId: string;
  myRole: ChatRole;
  members: Person[];
  /** Where each other member has read up to, by user id. */
  readers: Record<string, string>;
  /** In a group, the newest message of mine that someone has seen ("Seen by" shows under it). */
  lastSeenOwnId: string | null;
  react: (id: string, emoji: string, active: boolean) => void;
  edit: (id: string, body: string, mentionIds: string[]) => Promise<boolean>;
  remove: (id: string) => Promise<boolean>;
  /** "Delete for me" for one or several messages. */
  hide: (ids: string[]) => Promise<boolean>;
  /** Select messages mode: the ids picked so far, or null when not selecting. */
  selected: Set<string> | null;
  startSelect: (id: string) => void;
  toggleSelect: (id: string) => void;
  pin: (id: string, pinned: boolean) => Promise<boolean>;
  reply: (m: Message) => void;
  jumpTo: (id: string) => void;
  /** The project this group belongs to, or null in other chats. */
  projectId: string | null;
  /** The messages of this chat that the person has starred (private to them). */
  starred: Set<string>;
  toggleStar: (id: string, on: boolean) => void;
  /** Opens the raise-issue form; the text fills the note. */
  raiseIssue: (text?: string) => void;
  /** Opens the new-update form filled from a message (project groups); nothing is created until it is sent. */
  sendAsUpdate: (text: string) => void;
  /** The message the Up arrow asked to edit; its editor opens, and is cleared when it closes. */
  editRequest: string | null;
  clearEditRequest: () => void;
};

const noop = () => undefined;
const none = async () => false;

export const MessageCtx = createContext<MessageContext>({
  myId: '',
  myRole: 'MEMBER',
  members: [],
  readers: {},
  lastSeenOwnId: null,
  react: noop,
  edit: none,
  remove: none,
  hide: none,
  selected: null,
  startSelect: noop,
  toggleSelect: noop,
  pin: none,
  reply: noop,
  jumpTo: noop,
  starred: new Set<string>(),
  toggleStar: noop,
  projectId: null,
  raiseIssue: noop,
  sendAsUpdate: noop,
  editRequest: null,
  clearEditRequest: noop,
});
export const useMessageContext = () => useContext(MessageCtx);

/** Group Owners and Admins may delete anyone's message and pin. */
export const isManager = (ctx: Pick<MessageContext, 'myRole'>) => ctx.myRole === 'OWNER' || ctx.myRole === 'ADMIN';
