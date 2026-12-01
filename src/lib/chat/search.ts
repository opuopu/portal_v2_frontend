'use client';

import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import type { PersonHit } from './types';

export const MIN_QUERY = 2;
export const DEBOUNCE_MS = 250;

export type SnippetPart = { text: string; match: boolean };
export type GroupHit = { id: string; name: string; type: string; isArchived: boolean; lastMessageAt: string | null };
export type MessageHit = {
  messageId: string;
  conversationId: string;
  conversationName: string | null;
  conversationType: string;
  isArchived: boolean;
  sender: { id: string; fullName: string };
  createdAt: string;
  hasFile: boolean;
  snippet: SnippetPart[];
};
export type SearchResult = { groups: GroupHit[]; people: PersonHit[]; messages: MessageHit[]; hasMoreMessages: boolean };

export type SearchFilters = {
  inId?: string;
  fromId?: string;
  hasFile?: boolean;
  mentionsMe?: boolean;
  after?: string;
  before?: string;
};

/** The value, but only after it has stopped changing for a moment, so a search runs per pause and not per keystroke. */
export function useDebounced<T>(value: T, ms = DEBOUNCE_MS): T {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setSettled(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return settled;
}

export const searchUrl = (q: string, type: 'all' | 'groups' | 'people' | 'messages', f: SearchFilters = {}, limit = 20): string => {
  const p = new URLSearchParams({ q: q.trim(), type, limit: String(limit) });
  if (f.inId) p.set('in', f.inId);
  if (f.fromId) p.set('from', f.fromId);
  if (f.hasFile) p.set('hasFile', 'true');
  if (f.mentionsMe) p.set('mentionsMe', 'true');
  if (f.after) p.set('after', f.after);
  if (f.before) p.set('before', f.before);
  return `/chat/search?${p.toString()}`;
};

/** Search results for text that has already been debounced. Nothing runs under two letters. */
export const useChatSearch = (q: string, type: 'all' | 'groups' | 'people' | 'messages', filters: SearchFilters = {}, limit = 20) =>
  useQuery({
    queryKey: ['chat', 'search', type, q.trim(), filters, limit],
    enabled: q.trim().length >= MIN_QUERY,
    queryFn: () => api.request<SearchResult>(searchUrl(q, type, filters, limit)),
    staleTime: 10_000,
  });
