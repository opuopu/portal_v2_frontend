'use client';

import { useEffect, useRef, useSyncExternalStore } from 'react';

// Unsent text per thread, kept in memory only (never storage), so opening another thread and coming back
// finds the half-written message still there. Also which sends are still on their way, so a box that was
// closed and opened again during a slow send cannot post the same thing twice.

const drafts = new Map<string, unknown>();

/** The kept draft of one thread, or undefined. */
export const recallDraft = <T>(key: string): T | undefined => drafts.get(key) as T | undefined;

/** Keeps a draft; null forgets it. */
export const keepDraft = <T>(key: string, value: T | null) => {
  if (value === null) drafts.delete(key);
  else drafts.set(key, value);
};

/** What is left in the box after `sent` went out: anything typed after the send started stays. */
export const leftAfterSend = (now: string, sent: string): string => {
  if (now === sent) return '';
  if (sent && now.startsWith(sent)) return now.slice(sent.length).replace(/^\s+/, '');
  return now;
};

const flying = new Set<string>();
const listeners = new Set<() => void>();
const subscribe = (fn: () => void) => {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
};

/** Marks a send as started (true) or finished (false). */
export const setInFlight = (key: string, on: boolean) => {
  if (on === flying.has(key)) return;
  if (on) flying.add(key);
  else flying.delete(key);
  listeners.forEach((fn) => fn());
};

export const isInFlight = (key: string) => flying.has(key);

/** True while a send under this key is on its way, across remounts. */
export const useInFlight = (key: string): boolean =>
  useSyncExternalStore(
    subscribe,
    () => flying.has(key),
    () => false,
  );

const sentListeners = new Map<string, Set<(event: unknown) => void>>();

/** Tells every open box of this thread that a send went through, even one opened again after the send started. */
export const announceSent = <E>(key: string, event: E) => {
  sentListeners.get(key)?.forEach((fn) => fn(event));
};

/** Runs `handler` when a send of this thread went through. */
export const useSent = <E>(key: string, handler: (event: E) => void) => {
  const latest = useRef(handler);
  useEffect(() => {
    latest.current = handler;
  });
  useEffect(() => {
    const fn = (event: unknown) => latest.current(event as E);
    const set = sentListeners.get(key) ?? new Set();
    set.add(fn);
    sentListeners.set(key, set);
    return () => {
      set.delete(fn);
      if (!set.size) sentListeners.delete(key);
    };
  }, [key]);
};
