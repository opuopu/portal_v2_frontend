'use client';

import { useCallback } from 'react';
import { useInfiniteQuery, useQuery, useQueryClient, type InfiniteData, type QueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { useChatEvents, type ChatEvent } from '@/lib/realtime/chat-events';
import type { DcChatHeader, DcChatItem, DcMessage, DcRoleTag, DcSendStatus, WaTemplate } from './types';

export type DcMe = {
  roles: DcRoleTag[];
  access: { useChats: boolean; manageClients: boolean; automation: boolean };
  nav: { chats: boolean; clients: boolean; automation: boolean; access: boolean; settings: boolean; topLevelTab: boolean };
  unread: number;
};
export type DcFilter = 'all' | 'unread' | 'waiting';
export type ChatsQuery = { filter: DcFilter; search: string; archived: boolean };
export type DcLimits = { textMax: number; files: { mime: string; maxBytes: number; kind: string }[] };
export type DcUpload = { key: string; fileName: string; mimeType: string; size: number };
export type Page<T> = { items: T[]; nextCursor: string | null; /** The unread filter's first page: how many chats it shows. */ total?: number };

export const CHATS_HREF = '/direct-clients/chats';
export const chatHref = (clientId: string) => `${CHATS_HREF}?client=${encodeURIComponent(clientId)}`;

export const dcKeys = {
  all: ['dc'] as const,
  me: ['dc', 'me'] as const,
  chats: ['dc', 'chats'] as const,
  list: (q: ChatsQuery) => ['dc', 'chats', q] as const,
  header: (id: string) => ['dc', 'chat', id] as const,
  messages: (id: string) => ['dc', 'messages', id] as const,
};

const base = (id: string) => `/direct-clients/${encodeURIComponent(id)}`;

export const useDcMe = () => useQuery({ queryKey: dcKeys.me, queryFn: () => api.request<DcMe>('/direct-clients/me'), retry: false, staleTime: 60_000 });

export const setDcUnread = (qc: QueryClient, count: number) => qc.setQueryData<DcMe>(dcKeys.me, (me) => (me ? { ...me, unread: count } : me));

/** Keeps the menu badge live. Mounted once, by the menu. */
export function useDcUnreadLive(): void {
  const qc = useQueryClient();
  const onEvent = useCallback(
    (e: ChatEvent) => {
      if (e.type === 'dc.unread' && typeof e.count === 'number') setDcUnread(qc, e.count);
      else if (e.type === 'reconnected') void qc.invalidateQueries({ queryKey: dcKeys.me });
    },
    [qc],
  );
  useChatEvents(onEvent);
}

export const useDcChats = (q: ChatsQuery) =>
  useInfiniteQuery({
    queryKey: dcKeys.list(q),
    queryFn: ({ pageParam }) => {
      const p = new URLSearchParams({ limit: '30', filter: q.filter, archived: String(q.archived) });
      if (q.search) p.set('search', q.search);
      if (pageParam) p.set('cursor', pageParam);
      return api.request<Page<DcChatItem>>(`/direct-clients/chats?${p}`);
    },
    initialPageParam: '',
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    refetchOnMount: 'always',
  });

export const useDcHeader = (id: string) => useQuery({ queryKey: dcKeys.header(id), queryFn: () => api.request<DcChatHeader>(`${base(id)}/chat`), retry: false, refetchOnMount: 'always' });

/** pages[0] holds the newest messages; each later page is older. */
export const useDcMessages = (id: string) =>
  useInfiniteQuery({
    queryKey: dcKeys.messages(id),
    queryFn: ({ pageParam }) => api.request<Page<DcMessage>>(`${base(id)}/messages?limit=50${pageParam ? `&before=${encodeURIComponent(pageParam)}` : ''}`),
    initialPageParam: '',
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    refetchOnMount: 'always',
  });

export const useDcLimits = () => useQuery({ queryKey: ['dc', 'limits'], queryFn: () => api.request<DcLimits>('/direct-clients/limits'), staleTime: 3_600_000 });
export const useDcTemplates = (enabled: boolean) => useQuery({ queryKey: ['dc', 'templates'], queryFn: () => api.request<WaTemplate[]>('/direct-clients/templates'), enabled, staleTime: 300_000 });

export const sendMessage = (id: string, body: { clientKey: string; body?: string; replyToId?: string; attachments?: DcUpload[] }) =>
  api.request<DcMessage>(`${base(id)}/messages`, { method: 'POST', body });
export const sendTemplate = (id: string, body: { clientKey: string; templateId: string; variables: Record<string, string> }) =>
  api.request<DcMessage>(`${base(id)}/messages/template`, { method: 'POST', body });
export const retryMessage = (messageId: string) => api.request<DcMessage>(`/direct-clients/messages/${encodeURIComponent(messageId)}/retry`, { method: 'POST' });
export const markRead = (id: string, messageId: string) => api.request<{ unread: number }>(`${base(id)}/read`, { method: 'POST', body: { messageId } });

/** Why a file cannot go to WhatsApp, said before any upload. Null when it is fine. */
export function refusalFor(file: { name: string; size: number; type: string }, limits: DcLimits): string | null {
  if (file.size === 0) return `${file.name} is empty.`;
  const rule = limits.files.find((f) => f.mime === file.type);
  if (!rule) return `${file.name}: WhatsApp does not accept this file type.`;
  if (file.size > rule.maxBytes) return `${file.name} is too large. The limit is ${Math.round((rule.maxBytes / (1024 * 1024)) * 10) / 10} MB.`;
  return null;
}

export async function uploadDcFile(id: string, file: File): Promise<DcUpload> {
  const meta = { fileName: file.name, mimeType: file.type, size: file.size };
  const ticket = await api.request<{ key: string; uploadUrl: string; headers: Record<string, string> }>(`${base(id)}/attachments/presign`, { method: 'POST', body: meta });
  const res = await fetch(ticket.uploadUrl, { method: 'PUT', headers: ticket.headers, body: file });
  if (!res.ok) throw new Error('The upload did not finish. Try again.');
  return { key: ticket.key, ...meta };
}

type Messages = InfiniteData<Page<DcMessage>, string>;
type Chats = InfiniteData<Page<DcChatItem>, string>;

/** Adds a message, or replaces the one with the same id. */
export function upsertMessage(qc: QueryClient, clientId: string, message: DcMessage): void {
  qc.setQueryData<Messages>(dcKeys.messages(clientId), (data) => {
    if (!data) return data;
    const known = data.pages.some((p) => p.items.some((m) => m.id === message.id));
    return {
      ...data,
      pages: data.pages.map((p, i) => ({
        ...p,
        items: known ? p.items.map((m) => (m.id === message.id ? message : m)) : i === 0 ? [...p.items, message] : p.items,
      })),
    };
  });
}

function patchStatus(qc: QueryClient, clientId: string, messageId: string, sendStatus: DcSendStatus, failReason: string | null): void {
  qc.setQueryData<Messages>(dcKeys.messages(clientId), (data) =>
    data && { ...data, pages: data.pages.map((p) => ({ ...p, items: p.items.map((m) => (m.id === messageId ? { ...m, sendStatus, failReason } : m)) })) },
  );
}

const editChats = (qc: QueryClient, edit: (items: DcChatItem[], page: number) => DcChatItem[]) =>
  qc.setQueriesData<Chats>({ queryKey: dcKeys.chats }, (data) => data && { ...data, pages: data.pages.map((p, i) => ({ ...p, items: edit(p.items, i) })) });

export const clearChatUnread = (qc: QueryClient, clientId: string) => editChats(qc, (items) => items.map((c) => (c.clientId === clientId ? { ...c, unread: 0 } : c)));

/** A new or changed message moves its chat to the top of the plain lists; filtered lists are read again. */
function placeChat(qc: QueryClient, chat: DcChatItem): void {
  for (const query of qc.getQueryCache().findAll({ queryKey: dcKeys.chats })) {
    const q = query.queryKey[2] as ChatsQuery;
    if (q.filter !== 'all' || q.search) {
      void qc.invalidateQueries({ queryKey: query.queryKey, exact: true });
      continue;
    }
    qc.setQueryData<Chats>(query.queryKey, (data) => {
      if (!data) return data;
      const here = q.archived === chat.archived;
      return {
        ...data,
        pages: data.pages.map((p, i) => {
          const rest = p.items.filter((c) => c.clientId !== chat.clientId);
          return { ...p, items: i === 0 && here ? [chat, ...rest] : rest };
        }),
      };
    });
  }
}

/** The dc.* events of the personal channel, written into what is on screen. */
export function useDcLive(openId: string | null, onRemoved: () => void): void {
  const qc = useQueryClient();
  const onEvent = useCallback(
    (e: ChatEvent) => {
      if (e.type === 'reconnected') return void qc.invalidateQueries({ queryKey: dcKeys.all });
      const clientId = typeof e.clientId === 'string' ? e.clientId : '';
      if (!clientId) return;
      if (e.type === 'dc.message') {
        const message = e.message as DcMessage;
        upsertMessage(qc, clientId, message);
        placeChat(qc, e.chat as DcChatItem);
        // A message from the client opens the reply window again.
        if (message.direction === 'IN') void qc.invalidateQueries({ queryKey: dcKeys.header(clientId) });
      } else if (e.type === 'dc.status') {
        patchStatus(qc, clientId, String(e.messageId), e.sendStatus as DcSendStatus, (e.failReason as string | null) ?? null);
      } else if (e.type === 'dc.client') {
        // Header, people or routing changed. Names and files may be different for me now.
        void qc.invalidateQueries({ queryKey: dcKeys.header(clientId) });
        void qc.invalidateQueries({ queryKey: dcKeys.messages(clientId) });
        void qc.invalidateQueries({ queryKey: dcKeys.chats });
      } else if (e.type === 'dc.removed') {
        editChats(qc, (items) => items.filter((c) => c.clientId !== clientId));
        qc.removeQueries({ queryKey: dcKeys.messages(clientId) });
        qc.removeQueries({ queryKey: dcKeys.header(clientId) });
        if (clientId === openId) onRemoved();
      }
    },
    [qc, openId, onRemoved],
  );
  useChatEvents(onEvent);
}
