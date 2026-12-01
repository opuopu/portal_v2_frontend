import { useEffect, useRef } from 'react';
import { api } from '@/lib/api';

// ADR 0041: cursor pages for the My Work lists, Issues and Meetings.

export type PageMeta = { limit: number; nextCursor: string | null; at?: string; changedIds?: string[] };
export type Page<T> = { rows: T[]; nextCursor: string | null; at: string | null };

/** `path` already has its query string (or none); adds `cursor` / `since`. */
export const withParam = (path: string, key: string, value: string | null | undefined): string => {
  if (!value) return path;
  return `${path}${path.includes('?') ? '&' : '?'}${key}=${encodeURIComponent(value)}`;
};

export const fetchPage = async <T>(path: string, cursor: string | null): Promise<Page<T>> => {
  const { data, meta } = await api.requestFull<T[], PageMeta>(withParam(path, 'cursor', cursor));
  return { rows: data, nextCursor: meta?.nextCursor ?? null, at: meta?.at ?? null };
};

export const fetchSince = async <T>(path: string, since: string): Promise<{ rows: T[]; changedIds: string[]; at: string | null }> => {
  const { data, meta } = await api.requestFull<T[], PageMeta>(withParam(path, 'since', since));
  return { rows: data, changedIds: meta?.changedIds ?? [], at: meta?.at ?? null };
};

/**
 * Puts rows that changed at the top: every copy of a fresh or changed row is dropped from the loaded pages (so a
 * row that left the view disappears in place), then the fresh rows go first on page one. The rows below keep their
 * order, so the scroll position does not move.
 */
export const mergeSince = <T extends { id: string }>(pages: T[][], fresh: T[], changedIds: string[]): T[][] => {
  const gone = new Set([...changedIds, ...fresh.map((r) => r.id)]);
  const kept = pages.map((rows) => rows.filter((r) => !gone.has(r.id)));
  if (kept.length === 0) return [fresh];
  return [[...fresh, ...kept[0]], ...kept.slice(1)];
};

/** The Open tab is two lists in one scroll: waiting items, then open projects with nothing waiting. */
export type OpenSource = 'queue' | 'open';
export type OpenParam = { source: OpenSource; cursor: string | null };
export const FIRST_OPEN_PARAM: OpenParam = { source: 'queue', cursor: null };

/** After a page of the Open tab: the next page of the same list, the first page of open projects, or the end. */
export const nextOpenParam = (last: { source: OpenSource; nextCursor: string | null }): OpenParam | undefined => {
  if (last.nextCursor) return { source: last.source, cursor: last.nextCursor };
  if (last.source === 'queue') return { source: 'open', cursor: null };
  return undefined;
};

/** Calls `onVisible` when the returned element scrolls near view (200px early). */
export function useSentinel(onVisible: () => void, enabled: boolean) {
  const ref = useRef<HTMLDivElement | null>(null);
  const cb = useRef(onVisible);
  useEffect(() => {
    cb.current = onVisible;
  });
  useEffect(() => {
    const el = ref.current;
    if (!el || !enabled) return;
    if (typeof IntersectionObserver === 'undefined') {
      // No observer (old browser, tests): load the next page at once.
      cb.current();
      return;
    }
    const io = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) cb.current();
    }, { rootMargin: '200px 0px' });
    io.observe(el);
    return () => io.disconnect();
  }, [enabled]);
  return ref;
}

// Own actions outside the list (close, change team, refresh a project) ask the open lists to merge their changes.
const LIST_SYNC = 'work-lists-sync';
export const requestListSync = () => {
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(LIST_SYNC));
};
export const onListSync = (fn: () => void): (() => void) => {
  window.addEventListener(LIST_SYNC, fn);
  return () => window.removeEventListener(LIST_SYNC, fn);
};
