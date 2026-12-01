'use client';

import { useState } from 'react';
import type { ProfileOption, TeamOption } from '@/lib/work/v2';

// The quick filters of the project sidebar (ADR 0044) and the chips that show every active filter.

export type QuickFilter = 'unread' | 'missingAmount' | 'noTeam' | 'muted';
export const QUICK_ORDER: QuickFilter[] = ['unread', 'missingAmount', 'noTeam', 'muted'];
export const QUICK_LABEL: Record<QuickFilter, string> = { unread: 'Unread', missingAmount: 'Missing amount', noTeam: 'No team assigned', muted: 'Muted' };

const keyOf = (userId: string) => `mywork.quickFilters.${userId}`;

export function readQuick(userId: string | undefined): QuickFilter[] {
  if (!userId) return [];
  try {
    const v: unknown = JSON.parse(window.localStorage.getItem(keyOf(userId)) ?? '[]');
    return Array.isArray(v) ? QUICK_ORDER.filter((q) => v.includes(q)) : [];
  } catch {
    return [];
  }
}

export function writeQuick(userId: string | undefined, list: QuickFilter[]) {
  if (!userId) return;
  try {
    window.localStorage.setItem(keyOf(userId), JSON.stringify(list));
  } catch {
    // Storage is unavailable: the selection just is not remembered.
  }
}

/** The ticked quick filters, remembered per user. State follows the user during render, not in an effect. */
export function useQuickFilters(userId: string | undefined) {
  const [state, setState] = useState<{ userId: string | undefined; list: QuickFilter[] }>(() => ({ userId, list: readQuick(userId) }));
  let cur = state;
  if (state.userId !== userId) {
    cur = { userId, list: readQuick(userId) };
    setState(cur);
  }
  const set = (list: QuickFilter[]) => {
    const next = QUICK_ORDER.filter((q) => list.includes(q));
    writeQuick(userId, next);
    setState({ userId, list: next });
  };
  return {
    list: cur.list,
    has: (q: QuickFilter) => cur.list.includes(q),
    toggle: (q: QuickFilter) => set(cur.list.includes(q) ? cur.list.filter((x) => x !== q) : [...cur.list, q]),
    remove: (q: QuickFilter) => set(cur.list.filter((x) => x !== q)),
    clear: () => set([]),
  };
}

export type OpenSort = 'latest' | 'team';
export const SORT_LABEL: Record<OpenSort, string> = { latest: 'Latest activity first', team: 'Group by team' };
const sortKey = (userId: string) => `mywork.openSort.${userId}`;

/** How the waiting projects of the Open tab are ordered: remembered per user. */
export function useOpenSort(userId: string | undefined) {
  const read = (): OpenSort => {
    if (!userId) return 'latest';
    try {
      return window.localStorage.getItem(sortKey(userId)) === 'team' ? 'team' : 'latest';
    } catch {
      return 'latest';
    }
  };
  const [state, setState] = useState<{ userId: string | undefined; sort: OpenSort }>(() => ({ userId, sort: read() }));
  let cur = state;
  if (state.userId !== userId) {
    cur = { userId, sort: read() };
    setState(cur);
  }
  const set = (sort: OpenSort) => {
    if (userId) {
      try {
        window.localStorage.setItem(sortKey(userId), sort);
      } catch {
        // Storage is unavailable: the choice just is not remembered.
      }
    }
    setState({ userId, sort });
  };
  return [cur.sort, set] as const;
}

export type FilterChip = { key: string; label: string; remove: () => void };

/** One chip per active filter, in the order: quick filters, teams, profiles. */
export function buildChips(args: {
  quick: QuickFilter[];
  onQuick: (q: QuickFilter) => void;
  teams: TeamOption[];
  teamIds: string[];
  onTeams: (ids: string[]) => void;
  profiles: ProfileOption[];
  profileIds: string[];
  onProfiles: (ids: string[]) => void;
}): FilterChip[] {
  return [
    ...args.quick.map((q) => ({ key: `q-${q}`, label: QUICK_LABEL[q], remove: () => args.onQuick(q) })),
    ...args.teams
      .filter((t) => args.teamIds.includes(t.id))
      .map((t) => ({ key: `t-${t.id}`, label: t.name, remove: () => args.onTeams(args.teamIds.filter((x) => x !== t.id)) })),
    ...args.profiles
      .filter((p) => args.profileIds.includes(p.id))
      .map((p) => ({ key: `p-${p.id}`, label: p.name, remove: () => args.onProfiles(args.profileIds.filter((x) => x !== p.id)) })),
  ];
}
