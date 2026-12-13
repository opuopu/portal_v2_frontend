import { useEffect, useState } from 'react';
import type { Item, ProjectView, WorkEvent } from '@/lib/work/v2';

// ADR 0041: the open project holds a window of its history. Pages, "changes since" and the project's own
// answers are merged into that window here, so an item or event never appears twice and the order is kept.

export type HistoryPage = Pick<ProjectView, 'items' | 'events'> & {
  hasOlder: boolean;
  olderCursor: string | null;
  hasNewer: boolean;
  newerCursor: string | null;
};

export type Changes = Omit<ProjectView, 'items' | 'events'> & {
  items: Item[];
  events: WorkEvent[];
  removedItemIds: string[];
  hasMore: boolean;
};

/** Event ids are 64-bit numbers sent as text: shorter is smaller, then compare the digits. */
export const cmpEventId = (a: string, b: string): number => a.length - b.length || (a < b ? -1 : a > b ? 1 : 0);

const byTime = (a: Item, b: Item) => (a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

/** `next` wins on a repeated id; the result is in time order. */
export const mergeItems = (cur: Item[], next: Item[]): Item[] => {
  const map = new Map(cur.map((i) => [i.id, i]));
  for (const i of next) map.set(i.id, i);
  return [...map.values()].sort(byTime);
};

export const mergeEvents = (cur: WorkEvent[], next: WorkEvent[]): WorkEvent[] => {
  const map = new Map(cur.map((e) => [e.id, e]));
  for (const e of next) map.set(e.id, e);
  return [...map.values()].sort((a, b) => cmpEventId(a.id, b.id));
};

const newerId = (a: string, b: string) => (cmpEventId(a, b) >= 0 ? a : b);

/** An older or newer page next to the loaded window. Only that side's flags change. */
export const mergePage = (view: ProjectView, page: HistoryPage, dir: 'older' | 'newer'): ProjectView => ({
  ...view,
  items: mergeItems(view.items, page.items),
  events: mergeEvents(view.events, page.events),
  ...(dir === 'older'
    ? { hasOlder: page.hasOlder, olderCursor: page.olderCursor }
    : { hasNewer: page.hasNewer, newerCursor: page.newerCursor }),
});

/** A jump (`around`): the window is replaced by the page, the header stays. */
export const replaceWindow = (view: ProjectView, page: HistoryPage): ProjectView => ({
  ...view,
  items: page.items,
  events: page.events,
  hasOlder: page.hasOlder,
  olderCursor: page.olderCursor,
  hasNewer: page.hasNewer,
  newerCursor: page.newerCursor,
});

/**
 * `changes` into the window: touched items are replaced or added, cancelled ones removed. While the window is a
 * jump with newer items not loaded, new items are not added (they come with "Load newer"), so there is no gap.
 */
export const mergeChanges = (view: ProjectView, ch: Changes): ProjectView => {
  const gone = new Set(ch.removedItemIds);
  const known = new Set(view.items.map((i) => i.id));
  const fresh = view.hasNewer ? ch.items.filter((i) => known.has(i.id)) : ch.items;
  const items = mergeItems(view.items.filter((i) => !gone.has(i.id)), fresh);
  const ids = new Set(items.map((i) => i.id));
  const events = mergeEvents(
    view.events.filter((e) => !e.itemId || !gone.has(e.itemId)),
    ch.events.filter((e) => !e.itemId || ids.has(e.itemId)),
  );
  const { items: _i, events: _e, removedItemIds: _r, hasMore: _h, ...header } = ch;
  void _i; void _e; void _r; void _h;
  return { ...view, ...header, lastEventId: newerId(view.lastEventId, ch.lastEventId), items, events };
};

/** ADR 0054: the reply to the caller's own post - only what the post wrote, no project header. */
/** T-338: `held` is true when the post went to the Lead for QC first; `message` then says so. */
export type PostReply = { itemId: string; reopened: boolean; items: Item[]; events: WorkEvent[]; held?: boolean; message?: string };

/**
 * A post reply into the window (ADR 0054). Items and events are merged like `changes`; the header and
 * `lastEventId` stay, so the next `changes` returns these events again (the merge drops the repeats) and an
 * event written by someone else in between is never skipped. A window that is a jump away is left alone:
 * the caller loads the latest page instead.
 */
export const mergePosted = (view: ProjectView, r: Pick<PostReply, 'items' | 'events'>): ProjectView => {
  if (view.hasNewer) return view;
  const items = mergeItems(view.items, r.items);
  const ids = new Set(items.map((i) => i.id));
  return { ...view, items, events: mergeEvents(view.events, r.events.filter((e) => !e.itemId || ids.has(e.itemId))) };
};

/** How many items in `ch` are not in the window yet (for "n new updates"). At least 1 when anything changed. */
export const newItemCount = (view: ProjectView, ch: Pick<Changes, 'items' | 'events'>): number => {
  const known = new Set(view.items.map((i) => i.id));
  const n = ch.items.filter((i) => !known.has(i.id)).length;
  return n > 0 ? n : ch.items.length + ch.events.length > 0 ? 1 : 0;
};

/**
 * The project's own answer to an action (the latest page of its history plus the header) into the window.
 * A window that is a jump away from the newest items is reset to the answer; otherwise nothing loaded is lost.
 */
export const mergeOwn = (cur: ProjectView | undefined, next: ProjectView, removedIds: string[] = []): ProjectView => {
  if (!cur || cur.hasNewer) return next;
  const loadedOlder = cur.items.length > 0 && next.items.length > 0 && cur.items[0].createdAt < next.items[0].createdAt;
  // A deleted message (ADR 0079) leaves the loaded history too, not only the fresh page.
  const gone = new Set(removedIds);
  return {
    ...next,
    items: mergeItems(cur.items, next.items).filter((i) => !gone.has(i.id)),
    events: mergeEvents(cur.events, next.events),
    hasOlder: loadedOlder ? cur.hasOlder : next.hasOlder,
    olderCursor: loadedOlder ? (cur.olderCursor ?? null) : (next.olderCursor ?? null),
    hasNewer: false,
    newerCursor: null,
  };
};

/** The value after it has stayed the same for `ms` (search waits 300 ms after the last key). */
export function useDebounced<T>(value: T, ms = 300): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}
