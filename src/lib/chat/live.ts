'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { useChatEvents, type ChatEvent } from '@/lib/realtime/chat-events';
import { compareIds } from './messages';

// While someone types, a signal goes out every 2.5 seconds and each one shows them for 3.5 seconds, so the line
// stays steady while they type and clears within about 3 seconds of their last key (or when their message arrives).
export const TYPING_SHOWN_MS = 3500;
export const TYPING_SEND_EVERY_MS = 2500;
export const PRESENCE_EVERY_MS = 30_000;

type Person = { userId: string; fullName: string };

/**
 * Who is typing in this conversation right now. A person counts as typing for 3.5 seconds after
 * their last typing event, or until their message arrives. Nothing is stored.
 */
export function useTyping(conversationId: string, myId: string, members: Person[]): string[] {
  const [until, setUntil] = useState<Record<string, number>>({});

  const onEvent = useCallback(
    (e: ChatEvent) => {
      if (e.conversationId !== conversationId) return;
      if (e.type === 'typing' && typeof e.userId === 'string' && e.userId !== myId) {
        setUntil((u) => ({ ...u, [e.userId as string]: Date.now() + TYPING_SHOWN_MS }));
      } else if (e.type === 'message' && e.action === 'new') {
        const sender = (e.message as { sender?: { id?: string } } | undefined)?.sender?.id;
        if (sender) setUntil((u) => (sender in u ? Object.fromEntries(Object.entries(u).filter(([k]) => k !== sender)) : u));
      }
    },
    [conversationId, myId],
  );
  useChatEvents(onEvent);

  // Drop each entry when it runs out.
  useEffect(() => {
    const next = Math.min(...Object.values(until));
    if (!Number.isFinite(next)) return;
    const t = setTimeout(() => setUntil((u) => Object.fromEntries(Object.entries(u).filter(([, v]) => v > Date.now()))), Math.max(0, next - Date.now()) + 5);
    return () => clearTimeout(t);
  }, [until]);

  return Object.keys(until)
    .map((id) => members.find((m) => m.userId === id)?.fullName.split(' ')[0])
    .filter((n): n is string => Boolean(n));
}

export const typingText = (names: string[]): string => {
  if (names.length === 0) return '';
  if (names.length === 1) return `${names[0]} is typing…`;
  if (names.length === 2) return `${names[0]} and ${names[1]} are typing…`;
  return `${names.length} people are typing…`;
};

/** Tells the others that I am typing, at most once every 2.5 seconds. Failures are ignored. */
export function useTypingSender(conversationId: string): () => void {
  const last = useRef(0);
  return useCallback(() => {
    const now = Date.now();
    if (now - last.current < TYPING_SEND_EVERY_MS) return;
    last.current = now;
    void api.request(`/conversations/${conversationId}/typing`, { method: 'POST', body: {} }).catch(() => undefined);
  }, [conversationId]);
}

export type Presence = { online: Set<string>; lastSeen: Record<string, string> };

/**
 * Which members are online, and when the others were last seen (T-144; the server leaves out
 * anyone who hides it). Refreshed every 30 seconds while the tab is visible, and shortly after a
 * member's tab closes (the short wait lets the realtime server drop the closed connection first).
 */
export function usePresence(conversationId: string): Presence {
  const q = useQuery({
    queryKey: ['chat', 'presence', conversationId],
    queryFn: async () => {
      const r = await api.request<{ online?: string[]; lastSeen?: Record<string, string> }>(`/conversations/${conversationId}/presence`);
      return { online: r?.online ?? [], lastSeen: r?.lastSeen ?? {} };
    },
    refetchInterval: PRESENCE_EVERY_MS,
    refetchIntervalInBackground: false,
  });
  const { refetch } = q;
  const onEvent = useCallback(
    (e: ChatEvent) => {
      if (e.type !== 'presence') return;
      setTimeout(() => void refetch(), PRESENCE_AFTER_CLOSE_MS);
    },
    [refetch],
  );
  useChatEvents(onEvent);
  return { online: new Set(q.data?.online ?? []), lastSeen: q.data?.lastSeen ?? {} };
}

export const PRESENCE_AFTER_CLOSE_MS = 2000;
export const SEEN_EVERY_MS = 60_000;

/**
 * Tells the server the person is around while the realtime connection is up (once a minute, the
 * server writes at most that often) and once more when the tab closes, so "last seen" is right.
 */
export function useSeenHeartbeat(connected: boolean): void {
  useEffect(() => {
    if (!connected) return;
    const beat = () => void api.request('/chat/seen', { method: 'POST', body: {} }).catch(() => undefined);
    beat();
    const t = setInterval(beat, SEEN_EVERY_MS);
    const closing = () => void api.request('/chat/seen', { method: 'POST', body: { closing: true }, keepalive: true }).catch(() => undefined);
    window.addEventListener('pagehide', closing);
    return () => {
      clearInterval(t);
      window.removeEventListener('pagehide', closing);
    };
  }, [connected]);
}

/** Where each member has read up to: the server's value, moved forward by live read events. */
export function useReadCursors(conversationId: string, members: { userId: string; lastReadMessageId?: string | null }[]): Record<string, string> {
  const [live, setLive] = useState<Record<string, string>>({});
  const onEvent = useCallback(
    (e: ChatEvent) => {
      if (e.type === 'read' && e.conversationId === conversationId && typeof e.userId === 'string' && typeof e.lastReadMessageId === 'string') {
        const id = e.lastReadMessageId;
        setLive((l) => (l[e.userId as string] && compareIds(l[e.userId as string], id) >= 0 ? l : { ...l, [e.userId as string]: id }));
      }
    },
    [conversationId],
  );
  useChatEvents(onEvent);

  const out: Record<string, string> = {};
  for (const m of members) if (m.lastReadMessageId) out[m.userId] = m.lastReadMessageId;
  for (const [id, v] of Object.entries(live)) if (!out[id] || compareIds(v, out[id]) > 0) out[id] = v;
  return out;
}

/** Who has seen a message: every other member whose read position is at or past it. */
export const seenBy = (messageId: string, readers: Record<string, string>, myId: string): string[] =>
  Object.entries(readers)
    .filter(([id, at]) => id !== myId && compareIds(at, messageId) >= 0)
    .map(([id]) => id);
