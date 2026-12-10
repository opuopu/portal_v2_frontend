'use client';

// Team and profile filters (ADR 0034): the selection, its remembered copy in localStorage and the query string.
import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { useSession } from '@/lib/auth/session';
import type { ProfileOption, Side, TeamOption, WorkMe } from '@/lib/work/v2';

export type FilterPage = 'mywork' | 'meetings' | 'issues';
type Picked = { teamIds: string[]; profileIds: string[] };

const teamKeyOf = (userId: string, page: FilterPage) => `mywork.teamFilter.${userId}.${page}`;
const profileKeyOf = (userId: string) => `mywork.profileFilter.${userId}`;

function readIds(key: string): string[] {
  try {
    const v: unknown = JSON.parse(window.localStorage.getItem(key) ?? '[]');
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}
function writeIds(key: string, ids: string[]) {
  try {
    window.localStorage.setItem(key, JSON.stringify(ids));
  } catch {
    // Storage is unavailable: the selection just is not remembered.
  }
}

/**
 * The filters of one page. `ready` turns true only once /work/me has loaded and the remembered selection is restored,
 * so the first filtered request already carries it. IDs that are no longer in /work/me are dropped (none left means All).
 */
export function useWorkFilters(page: FilterPage, initialTeamIds?: string[], initialProfileIds?: string[]) {
  const { user } = useSession();
  const userId = user?.id ?? 'anon';
  const me = useQuery({ queryKey: ['work', 'me'], queryFn: () => api.request<WorkMe>('/work/me'), retry: false });
  const settled = !me.isPending;
  const teams: TeamOption[] = useMemo(() => me.data?.teams ?? [], [me.data]);
  const allProfiles: ProfileOption[] = useMemo(() => me.data?.profiles ?? [], [me.data]);
  const sides: Side[] = me.data?.sides ?? [];
  const profilesOn = sides.includes('SALES') && allProfiles.length > 0;

  const [picked, setPicked] = useState<Picked | null>(null);
  const initialKey = (initialTeamIds ?? []).join(',');
  const initialProfileKey = (initialProfileIds ?? []).join(',');
  const restored = useMemo<Picked | null>(
    // T-322: a link from the dashboard starts on its team; the remembered selection is left as it was until the person changes it.
    // T-334: a link from the Live profiles board (?profile=) starts on that profile the same way.
    () =>
      settled
        ? {
            teamIds: initialKey ? initialKey.split(',') : readIds(teamKeyOf(userId, page)),
            profileIds: initialProfileKey ? initialProfileKey.split(',') : readIds(profileKeyOf(userId)),
          }
        : null,
    [settled, userId, page, initialKey, initialProfileKey],
  );
  const base = picked ?? restored;
  const ready = base !== null;

  const teamIds = useMemo(() => (base?.teamIds ?? []).filter((id) => teams.some((t) => t.id === id)), [base, teams]);
  // A Sales manager sees only the profiles of the selected teams (all of them with All teams).
  const profiles = useMemo(
    () => (!profilesOn ? [] : teams.length > 0 && teamIds.length > 0 ? allProfiles.filter((p) => teamIds.includes(p.teamId)) : allProfiles),
    [profilesOn, teams, teamIds, allProfiles],
  );
  const profileIds = useMemo(() => (base?.profileIds ?? []).filter((id) => profiles.some((p) => p.id === id)), [base, profiles]);

  const setTeamIds = (ids: string[]) => {
    writeIds(teamKeyOf(userId, page), ids);
    setPicked({ teamIds: ids, profileIds: base?.profileIds ?? [] });
  };
  const setProfileIds = (ids: string[]) => {
    writeIds(profileKeyOf(userId), ids);
    setPicked({ teamIds: base?.teamIds ?? [], profileIds: ids });
  };

  const teamKey = teamIds.join(',');
  const profileKey = profileIds.join(',');
  const apply = (sp: URLSearchParams, withProfiles = true) => {
    if (teamKey) sp.set('teamIds', teamKey);
    if (withProfiles && profileKey) sp.set('profileIds', profileKey);
    return sp;
  };
  /** More than one team in view, so rows carry a team label. */
  const multiTeam = teams.length > 1 && (teamIds.length === 0 || teamIds.length > 1);

  return { me, ready, teams, profiles, profilesOn, teamIds, profileIds, teamKey, profileKey, setTeamIds, setProfileIds, apply, multiTeam };
}
