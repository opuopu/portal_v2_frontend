import { matchSorter } from 'match-sorter';
import { projectName, type ProjectHead } from '@/lib/work/v2';

// ADR 0039: search suggestions. The last five searched or opened projects live in this browser, per user.

export type RecentProject = { id: string; name: string };
export const RECENT_MAX = 5;
const keyOf = (userId: string) => `portal:my-work:recent:${userId}`;

export function readRecent(userId: string | undefined): RecentProject[] {
  if (!userId) return [];
  try {
    const raw = JSON.parse(window.localStorage.getItem(keyOf(userId)) ?? '[]') as unknown;
    if (!Array.isArray(raw)) return [];
    return raw
      .filter((r): r is RecentProject => !!r && typeof r.id === 'string' && typeof r.name === 'string')
      .slice(0, RECENT_MAX);
  } catch {
    return [];
  }
}

/** Puts the project first, drops a repeat and keeps five. Returns the new list. */
export function recordRecent(userId: string | undefined, p: RecentProject): RecentProject[] {
  const next = [p, ...readRecent(userId).filter((r) => r.id !== p.id)].slice(0, RECENT_MAX);
  if (userId) {
    try {
      window.localStorage.setItem(keyOf(userId), JSON.stringify(next));
    } catch {
      // Storage blocked or full: the list just is not remembered.
    }
  }
  return next;
}

/** Name, client, profile, order number and team, including partial words; best match first. */
export function rankProjects<T extends ProjectHead>(projects: T[], query: string): T[] {
  const q = query.trim();
  if (!q) return projects;
  return matchSorter(projects, q, {
    keys: [
      (p) => projectName(p),
      (p) => p.clientName ?? '',
      (p) => p.profileName ?? '',
      (p) => p.orderNumber ?? '',
      (p) => [p.operationTeam ?? '', p.salesTeam ?? ''],
    ],
  });
}
