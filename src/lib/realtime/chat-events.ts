'use client';

import { createContext, useContext, useEffect } from 'react';
import type { PopCard } from '@/lib/notifications/popup';

// One realtime connection serves the whole app (NotificationsProvider). Chat screens listen to
// the events it receives through this small bus instead of opening their own connection.

export type ChatEvent = { type: string; [key: string]: unknown };
type Listener = (event: ChatEvent) => void;

export type EventBus = { subscribe: (fn: Listener) => () => void; emit: (event: ChatEvent) => void };

export const createEventBus = (): EventBus => {
  const listeners = new Set<Listener>();
  return {
    subscribe: (fn) => {
      listeners.add(fn);
      return () => void listeners.delete(fn);
    },
    emit: (event) => listeners.forEach((fn) => fn(event)),
  };
};

export type ConnectionState = 'connected' | 'connecting' | 'disconnected';

export type RealtimeContextValue = {
  bus: EventBus;
  connection: ConnectionState;
  chatUnread: number;
  /** A short in-app notice that links to `href` (the notifications page by default). */
  toast?: (text: string, href?: string) => void;
  /** The on-screen notification card. */
  notify?: (card: Omit<PopCard, 'key'>) => void;
  /** The pop sound, when the person's sound setting allows it and none played in the last two seconds. */
  popSound?: () => void;
  /** "Show message text in pop-ups". */
  showText?: boolean;
};

export const RealtimeContext = createContext<RealtimeContextValue>({ bus: createEventBus(), connection: 'connecting', chatUnread: 0 });

export const useConnectionState = () => useContext(RealtimeContext).connection;
/** Unread chat messages in conversations that are not muted. Zero outside the provider. */
export const useChatUnread = () => useContext(RealtimeContext).chatUnread;

/** Calls `handler` for every chat event while the component is mounted. Pass a stable function. */
export function useChatEvents(handler: Listener): void {
  const { bus } = useContext(RealtimeContext);
  useEffect(() => bus.subscribe(handler), [bus, handler]);
}

export const isChatEvent = (data: unknown): data is ChatEvent =>
  typeof data === 'object' && data !== null && typeof (data as { type?: unknown }).type === 'string';
