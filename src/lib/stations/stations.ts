import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';

// ADR 0025, T-133: a sales team's stations. Leader and members are labels only.

export type Person = { id: string; fullName: string };
export type Station = {
  id: string;
  name: string;
  category: string;
  leader: Person | null;
  members: Person[];
  profiles: { id: string; name: string }[];
};
export type TeamProfile = { id: string; name: string; stationId: string | null };
export type Board = {
  teamId: string;
  canManage: boolean;
  stations: Station[];
  profiles: TeamProfile[];
  unassigned: { id: string; name: string }[];
  teamMembers: Person[];
};
export type Teams = {
  teams: { id: string; name: string; canManage: boolean }[];
  allTeams: { id: string; name: string }[];
  canSeeUnassigned: boolean;
};

export const useStationTeams = () =>
  useQuery({ queryKey: ['stations', 'teams'], queryFn: () => api.request<Teams>('/profile-stations/teams') });

export const useBoard = (teamId: string | undefined, q: string) =>
  useQuery({
    queryKey: ['stations', 'board', teamId, q],
    enabled: !!teamId,
    queryFn: () =>
      api.request<Board>(`/profile-stations?teamId=${teamId}${q ? `&q=${encodeURIComponent(q)}` : ''}`),
  });

/** Stations grouped by category, categories and stations in name order. */
export const groupByCategory = (stations: Station[]): { category: string; stations: Station[] }[] => {
  const map = new Map<string, Station[]>();
  for (const s of stations) map.set(s.category, [...(map.get(s.category) ?? []), s]);
  return [...map.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([category, list]) => ({ category, stations: [...list].sort((a, b) => a.name.localeCompare(b.name)) }));
};

/** The team's profiles split by station; key null holds those with no station. */
export const profilesByStation = (profiles: TeamProfile[]): Map<string | null, TeamProfile[]> => {
  const map = new Map<string | null, TeamProfile[]>();
  for (const p of profiles) map.set(p.stationId, [...(map.get(p.stationId) ?? []), p]);
  return map;
};
