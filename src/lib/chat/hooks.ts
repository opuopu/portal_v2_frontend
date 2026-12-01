'use client';

import { useCallback } from 'react';
import { useRouter } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { useChatEvents, type ChatEvent } from '@/lib/realtime/chat-events';
import { forgetConversation } from './forget';
import { sortConversations } from './format';
import type { Conversation, MuteDuration, PersonHit } from './types';

export const conversationsKey = (archived: boolean) => ['chat', 'conversations', archived ? 'archived' : 'active'] as const;

/** My conversations, newest activity first. Archived groups load only when asked for. */
export const useConversations = (archived = false) =>
  useQuery({
    queryKey: conversationsKey(archived),
    queryFn: async () => {
      const { data } = await api.requestFull<Conversation[]>(`/conversations?archived=${archived}&limit=100`);
      return sortConversations(data);
    },
  });

/**
 * Keeps the cached list in step with what the server pushes: a new message moves its chat to the
 * top and raises the unread number (unless that chat is open); anything structural reloads the list.
 * A group the person is no longer in leaves this tab at once (T-151): the open chat closes to the
 * empty state with no message, and its cache, draft, search results and notifications go.
 */
export function useLiveConversations(myId: string, openId: string | null) {
  const qc = useQueryClient();
  const router = useRouter();
  const handler = useCallback(
    (e: ChatEvent) => {
      if (e.type === 'conversation' && e.action === 'removed' && typeof e.conversationId === 'string') {
        if (e.conversationId === openId) router.push('/chat');
        forgetConversation(qc, e.conversationId);
      }
      if (e.type === 'conversation' || e.type === 'reconnected') {
        void qc.invalidateQueries({ queryKey: ['chat', 'conversations'] });
        return;
      }
      if (e.type === 'read' && e.userId === myId && typeof e.conversationId === 'string') {
        qc.setQueryData<Conversation[]>(conversationsKey(false), (list) =>
          list?.map((c) => (c.id === e.conversationId ? { ...c, unreadCount: 0 } : c)),
        );
        return;
      }
      if (e.type !== 'message' || e.action !== 'new') return;
      const m = e.message as { id: string; senderId?: string; sender?: { id: string }; type: 'TEXT' | 'FILE' | 'SYSTEM'; body: string | null; deleted: boolean; createdAt: string };
      const cid = e.conversationId as string;
      const senderId = m.sender?.id ?? m.senderId ?? '';
      let known = false;
      qc.setQueryData<Conversation[]>(conversationsKey(false), (list) => {
        if (!list) return list;
        known = list.some((c) => c.id === cid);
        return sortConversations(
          list.map((c) =>
            c.id === cid
              ? {
                  ...c,
                  lastMessageAt: m.createdAt,
                  lastMessage: { id: m.id, senderId, type: m.type, body: m.body, deleted: m.deleted, createdAt: m.createdAt },
                  unreadCount: senderId === myId || cid === openId ? c.unreadCount : c.unreadCount + 1,
                }
              : c,
          ),
        );
      });
      // A chat that was archived (or is brand new) is not in the cache: reload to show it.
      if (!known) void qc.invalidateQueries({ queryKey: ['chat', 'conversations'] });
    },
    [qc, myId, openId, router],
  );
  useChatEvents(handler);
}

/** Pins a chat to the top of the caller's own list (up to 3), or removes the pin. */
export const usePin = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { id: string; pinned: boolean }) => api.request<Conversation>(`/conversations/${v.id}/pin`, { method: v.pinned ? 'PUT' : 'DELETE' }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['chat', 'conversations'] }),
  });
};

/** Shows a read chat as unread again in the caller's own list. */
export const useMarkUnread = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.request<{ conversationId: string; unreadCount: number }>(`/conversations/${id}/unread`, { method: 'POST', body: {} }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['chat', 'conversations'] });
      void qc.invalidateQueries({ queryKey: ['chat', 'unread'] });
    },
  });
};

export const useMute = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { id: string; duration: MuteDuration }) => api.request<Conversation>(`/conversations/${v.id}/mute`, { method: 'PUT', body: { duration: v.duration } }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['chat', 'conversations'] });
      void qc.invalidateQueries({ queryKey: ['chat', 'unread'] });
    },
  });
};

/** The caller's own profile photo key (null when none). */
export const useMyPhoto = () =>
  useQuery({
    queryKey: ['chat', 'my-photo'],
    queryFn: async () => (await api.request<{ avatarKey: string | null }>('/users/me/photo')).avatarKey,
  });

/** Sets (a key from uploadPhoto) or removes (null) the caller's own photo; chats refetch to show it. */
export const useSetMyPhoto = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (key: string | null) =>
      key === null
        ? api.request<{ avatarKey: string | null }>('/users/me/photo', { method: 'DELETE' })
        : api.request<{ avatarKey: string | null }>('/users/me/photo', { method: 'PUT', body: { key } }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['chat'] }),
  });
};

/** Colleagues found by name or employee ID, for the "from one person" search filter. */
export const usePeopleSearch = (q: string) =>
  useQuery({
    queryKey: ['chat', 'people', q],
    enabled: q.trim().length >= 2,
    queryFn: async () => (await api.request<{ people: PersonHit[] }>(`/chat/search?type=people&q=${encodeURIComponent(q.trim())}`)).people,
  });
