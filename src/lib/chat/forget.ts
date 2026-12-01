'use client';

import type { QueryClient } from '@tanstack/react-query';
import { writeDraft } from './draft';
import type { Conversation } from './types';

// A person removed from a group loses it at once in every open tab (T-151, ADR 0030): the list
// entry, everything cached about it, search results, the draft, and notifications on screen.

const shown = new Map<string, Set<Notification>>();

/** Remembers a desktop notification shown by this tab, so it can be closed if the chat goes away. */
export const trackNotification = (tag: string, n: Notification) => {
  const set = shown.get(tag) ?? new Set<Notification>();
  set.add(n);
  shown.set(tag, set);
  n.addEventListener?.('close', () => set.delete(n));
};

/** Closes this tab's desktop notifications and the service worker's push notifications for a chat. */
export const closeChatNotifications = (tag: string) => {
  shown.get(tag)?.forEach((n) => n.close());
  shown.delete(tag);
  try {
    if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
    void navigator.serviceWorker
      .getRegistration()
      .then((reg) => reg?.getNotifications({ tag }))
      .then((list) => list?.forEach((n) => n.close()))
      .catch(() => undefined);
  } catch {
    // Nothing on screen can be reached; nothing to close.
  }
};

/** Drops a conversation from this tab. Nothing about it is kept or shown afterwards. */
export const forgetConversation = (qc: QueryClient, id: string) => {
  for (const archived of ['active', 'archived']) {
    qc.setQueryData<Conversation[]>(['chat', 'conversations', archived], (list) => list?.filter((c) => c.id !== id));
  }
  qc.removeQueries({ predicate: (q) => q.queryKey.includes(id) });
  qc.removeQueries({ queryKey: ['chat', 'search'] });
  void qc.invalidateQueries({ queryKey: ['chat', 'starred'] });
  void qc.invalidateQueries({ queryKey: ['chat', 'unread'] });
  writeDraft(id, '');
  closeChatNotifications(id);
};
