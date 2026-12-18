'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useSyncExternalStore } from 'react';
import { api, ApiError } from '@/lib/api';
import { useAccess, type Access } from '@/lib/auth/access';
import { forViewer } from '@/lib/auth/wording';

// T-283 (ADR 0060 §5): Start shift page and the shift card. All text is from docs/03-design/v4-ui-wording.md.

export type ShiftTime = { id: string; name: string; startTime: string; endTime: string; isActive: boolean; isCurrent: boolean };
export type ShiftHold = { id: string; profileId: string; profileName: string; isTemporary: boolean; startedAt: string; openRequests: number };
export type ShiftSession = { id: string; shiftId: string; shiftName: string; startedAt: string; plannedEndAt: string; holds: ShiftHold[]; openRequests: number;
  /** T-312: the AI handover note queued by Start shift / Take over; null or missing when AI is off or paused. */
  handoverNote?: { resultId: string; status: 'PENDING' | 'OK' | 'FAILED' | 'CAPPED' | 'REFUSED'; label: string } | null;
};
export type ProfileHolder = { userId: string; name: string; since: string; isMe: boolean; isTemporary: boolean };
export type StartProfile = { id: string; name: string; teamId: string | null; openProjects: number; openRequests: number; meetings: number; firstMeetingAt: string | null; holder: ProfileHolder | null };
export type StartData = {
  shifts: ShiftTime[];
  currentShiftId: string | null;
  limited: boolean;
  profiles: StartProfile[];
  handover: { openRequests: number; meetings: number; firstMeetingAt: string | null; text: string };
  session: ShiftSession | null;
};

export const SHIFT_KEY = ['shift'] as const;
export const SHIFT_START_KEY = ['shift', 'start'] as const;

// ───────────── Text ─────────────

export const TEXT = {
  noConnection: 'Could not save. Check your connection and try again.',
  loadFailed: 'Could not load this page. Reload to try again.',
  tooMany: 'Too many tries. Wait a minute and try again.',
  notAllowed: 'You cannot do this. Ask your Lead.',
  viewOnly: 'You have view-only access.',
  unexpected: 'Something went wrong. Try again. If it keeps happening, tell your Lead.',
  nothingTicked: 'Tick at least one profile.',
  autoEnded: 'Your shift ended. Your profiles were released.',
  noShiftList: 'No profiles taken. Start your shift to see your projects.',
  nothingOpenList: 'No open projects on your profiles.',
} as const;

// Sentences the server sends that are already in the wording page. Anything else is replaced by a plain line.
const KNOWN: RegExp[] = [
  /^.+ just took .+\. Pick another, or take over\.$/,
  /^.+ is held by .+ since .+\. Pick another, or take over\.$/,
  /^Your Lead has not given you .+\. Ask your Lead\.$/,
  /^.+ is free now\. Tick it to take it\.$/,
  /^Tick at least one profile\.$/,
  /^Pick a shift\.$/,
  /^You have view-only access\.$/,
  /^You are already on shift\. End it first, or add profiles to it\.$/,
  /^You are not on shift\. Start a shift first\.$/,
  /^You do not hold this profile\.$/,
  /^Something changed\. Reload and try again\.$/,
  /^You already hold .+\.$/,
  /^Profile not found\. Reload and try again\.$/,
];

/** The message shown for a refused shift action. Never technical text. */
export function shiftError(e: unknown): string {
  if (!(e instanceof ApiError)) return TEXT.noConnection;
  if (e.status === 429) return TEXT.tooMany;
  if (KNOWN.some((r) => r.test(e.message))) return forViewer(e.message);
  if (e.status === 403) return forViewer(TEXT.notAllowed);
  return forViewer(TEXT.unexpected);
}

const clockFormat = new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit', hour12: true, timeZone: 'Asia/Dhaka' });
/** "6:02 PM", office time (Asia/Dhaka). */
export const clock = (iso: string): string => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : clockFormat.format(d).replace(/ /g, ' ');
};
/** "18:00" becomes "6:00 PM". */
export const wallClock = (hhmm: string): string => {
  const [h, m] = hhmm.split(':').map(Number);
  if (!Number.isFinite(h) || !Number.isFinite(m)) return hhmm;
  return `${h % 12 === 0 ? 12 : h % 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
};
export const shiftHint = (s: Pick<ShiftTime, 'startTime' | 'endTime'>): string => `${wallClock(s.startTime)} to ${wallClock(s.endTime)}`;
export const plural = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;
export const cardHeading = (s: ShiftSession | null): string => (s ? `On shift · ${s.shiftName} · since ${clock(s.startedAt)}` : 'Not on shift');
/** `lead`: the person ending the shift leads the team, so tickets nobody takes stay with them, not "your Lead". */
export const endShiftText = (openRequests: number, lead = false): string =>
  openRequests > 0
    ? `${plural(openRequests, 'open ticket')} will move to the next holder${lead ? ', or stay with you as the Lead' : ' or your Lead'}`
    : 'Your profiles will be released.';
export const heldText = (h: ProfileHolder): string => `Held by ${h.name} since ${clock(h.since)}`;

// ───────────── Who sees Start shift ─────────────

/** Only a direct member of an active Sales team (any position), never Super Admin or a Viewer: the server's flag. */
export const mayHoldProfiles = (a: Access | undefined): boolean => a?.capabilities?.canHoldProfiles === true;

/** Head of a Sales team, a Sales Manager above one, or Super Admin: the server's flag. */
export const maySeeLiveProfiles = (a: Access | undefined): boolean => a?.capabilities?.canSeeLiveProfiles === true;

/** Start shift data, loaded only for people who may hold profiles. Refetched on window focus and after each action. */
export function useShiftGate() {
  const access = useAccess();
  const maybe = mayHoldProfiles(access.data);
  const start = useQuery({
    queryKey: SHIFT_START_KEY,
    queryFn: () => api.request<StartData>('/shifts/session/start'),
    enabled: maybe,
    staleTime: 0,
    refetchOnWindowFocus: true,
    retry: (count, e) => !(e instanceof ApiError) && count < 1,
  });
  const eligible = maybe && !!start.data && Array.isArray(start.data.profiles);
  const refused = !access.isLoading && (!maybe || (start.error instanceof ApiError && start.error.status === 403));
  return { eligible, refused, loading: access.isLoading || (maybe && start.isPending), data: eligible ? (start.data as StartData) : null, refetch: start.refetch };
}

/** Reads what the shell already loaded, without a request of its own. 'off' = a Sales member who is not on shift. */
export function useShiftStatus(): 'off' | 'on' | null {
  const { data } = useQuery<StartData>({ queryKey: SHIFT_START_KEY, queryFn: () => api.request<StartData>('/shifts/session/start'), enabled: false });
  if (!data || !Array.isArray(data.profiles)) return null;
  return data.session ? 'on' : 'off';
}

/** The landing rule: after login a Sales member with no open shift goes to My shift once. */
export const shouldLandOnStartShift = (x: { eligible: boolean; onShift: boolean; path: string; asked: boolean }): boolean =>
  x.eligible && !x.onShift && !x.asked && !x.path.startsWith('/my-shift') && !x.path.startsWith('/start-shift');

// ───────────── Notice (toast) ─────────────

let notice: { id: number; text: string } | null = null;
const noticeListeners = new Set<() => void>();
export const showShiftNotice = (text: string | null): void => {
  notice = text ? { id: (notice?.id ?? 0) + 1, text } : null;
  noticeListeners.forEach((l) => l());
};
const subscribeNotice = (l: () => void) => {
  noticeListeners.add(l);
  return () => void noticeListeners.delete(l);
};
export const useShiftNotice = () => useSyncExternalStore(subscribeNotice, () => notice, () => null);

// Set while the person ends the shift, so the auto-release notice is not shown for it.
let endingByMe = false;
export const endedByMe = (): boolean => endingByMe;
export const clearEndedByMe = (): void => {
  endingByMe = false;
};

// ───────────── Actions ─────────────

export function useShiftActions() {
  const qc = useQueryClient();
  // Every action reloads the card, the checklist and the lists at once; holder.changed (T-282) updates other screens.
  const reload = () => {
    void qc.invalidateQueries({ queryKey: SHIFT_KEY });
    void qc.invalidateQueries({ queryKey: ['work'] });
  };
  const start = useMutation({
    mutationFn: (input: { shiftId: string; profileIds: string[] }) => api.request<ShiftSession>('/shifts/session', { method: 'POST', body: input }),
    onSettled: reload,
  });
  const add = useMutation({
    mutationFn: (profileId: string) => api.request<ShiftSession>('/shifts/session/holds', { method: 'POST', body: { profileId } }),
    onSettled: reload,
  });
  const release = useMutation({
    mutationFn: (profileId: string) => api.request<ShiftSession | null>(`/shifts/session/holds/${encodeURIComponent(profileId)}`, { method: 'DELETE' }),
    onSettled: reload,
  });
  const takeOver = useMutation({
    // Changeover: off shift, `shiftId` opens the shift together with the take over.
    mutationFn: (input: string | { profileId: string; shiftId: string }) => {
      const { profileId, shiftId } = typeof input === 'string' ? { profileId: input, shiftId: undefined } : input;
      return api.request<ShiftSession>(`/shifts/holds/${encodeURIComponent(profileId)}/take-over`, { method: 'POST', ...(shiftId ? { body: { shiftId } } : {}) });
    },
    onSettled: reload,
  });
  const end = useMutation({
    mutationFn: () => {
      endingByMe = true;
      return api.request<{ ended: boolean }>('/shifts/session/end', { method: 'POST' });
    },
    onError: () => {
      endingByMe = false;
    },
    onSettled: reload,
  });
  return { start, add, release, takeOver, end };
}

// ───────────── Live profiles (T-284, ADR 0060 §4-§5) ─────────────

export type LiveHolder = { userId: string; name: string; isTemporary: boolean };
/** One row of the Live profiles table. Station fields are filled only when the portal has stations for the team. */
export type LiveRow = {
  profileId: string;
  name: string;
  teamId: string | null;
  holder: LiveHolder | null;
  since: string | null;
  openProjects: number;
  openRequests: number;
  openTickets: number;
  stationId?: string | null;
  stationName?: string | null;
};
export type LiveMember = { userId: string; name: string; onShift: boolean };
export type LiveTeam = { teamId: string; members: LiveMember[] };
export type LiveData = { teams: LiveTeam[]; profiles: LiveRow[] };
export type NobodyProfile = { profileId: string; name: string; teamId: string | null; openProjects: number };
export type AllowList = { userId: string; limited: boolean; profiles: { profileId: string; name: string; teamId: string | null }[] };

export const SHIFT_LIVE_KEY = ['shift', 'live'] as const;
export const SHIFT_NOBODY_KEY = ['shift', 'nobody-holding'] as const;
export const shiftAllowsKey = (userId: string) => ['shift', 'allows', userId] as const;

export const LIVE_TEXT = {
  title: 'Live profiles',
  nobody: 'Nobody',
  noProfiles: 'Your team has no profiles yet. The Super Admin adds them on the Team page.',
  allStations: 'All stations',
  nobodyOnShift: 'Nobody is on shift.',
  allowHint: 'Nothing ticked means all team profiles.',
} as const;
export const nobodyHoldingText = (profile: string): string => `Nobody holding: ${profile}`;

// Plain sentences the server sends for the Lead actions (wording page, friendly errors).
const LIVE_KNOWN: RegExp[] = [
  /^Nobody holds this profile now\.$/,
  /^.+ already holds .+\.$/,
  /^.+ is not on shift\. They need to start a shift first\.$/,
  /^.+ is not allowed .+\. Use Temporary access or change their profiles\.$/,
];
/** The message shown for a refused Lead action. Never technical text. */
export function liveError(e: unknown): string {
  if (e instanceof ApiError && e.status !== 429 && LIVE_KNOWN.some((r) => r.test(e.message))) return e.message;
  return shiftError(e);
}

/** Live profiles data, loaded only for people the access payload marks with `canSeeLiveProfiles`. */
export function useLiveProfiles() {
  const access = useAccess();
  const ask = maySeeLiveProfiles(access.data);
  const live = useQuery({
    queryKey: SHIFT_LIVE_KEY,
    queryFn: () => api.request<LiveData>('/shifts/live'),
    // Starting or ending a shift without a profile sends no event, so the board also looks again by itself.
    refetchInterval: 30_000,
    enabled: ask,
    staleTime: 0,
    refetchOnWindowFocus: true,
    retry: (count, e) => !(e instanceof ApiError) && count < 1,
  });
  const allowed = ask && !!live.data && Array.isArray(live.data.profiles);
  const refused = !access.isLoading && (!ask || (live.error instanceof ApiError && (live.error.status === 403 || live.error.status === 404)));
  return { allowed, refused, loading: access.isLoading || (ask && live.isPending), failed: !allowed && !refused && live.isError, data: allowed ? (live.data as LiveData) : null, refetch: live.refetch };
}

/** Profiles with open projects and no holder, for the Lead's Home. Loaded only for people who see Live profiles. */
export function useNobodyHolding(): NobodyProfile[] {
  const allowed = maySeeLiveProfiles(useAccess().data);
  const q = useQuery({
    queryKey: SHIFT_NOBODY_KEY,
    queryFn: () => api.request<{ profiles: NobodyProfile[] }>('/shifts/nobody-holding'),
    enabled: allowed,
    staleTime: 0,
    refetchOnWindowFocus: true,
    retry: false,
  });
  return allowed && Array.isArray(q.data?.profiles) ? q.data.profiles : [];
}

export function useAllowList(userId: string | null) {
  return useQuery({
    queryKey: shiftAllowsKey(userId ?? ''),
    queryFn: () => api.request<AllowList>(`/shifts/allows/${encodeURIComponent(userId ?? '')}`),
    enabled: !!userId,
    staleTime: 0,
    retry: false,
  });
}

/** Release, Give to, Temporary access and the allow list. Each action reloads; holder.changed (T-282) updates other screens. */
export function useLeadActions() {
  const qc = useQueryClient();
  const reload = () => {
    void qc.invalidateQueries({ queryKey: SHIFT_KEY });
    void qc.invalidateQueries({ queryKey: ['work'] });
  };
  const hold = (profileId: string, action: 'release' | 'give' | 'temporary') => `/shifts/holds/${encodeURIComponent(profileId)}/${action}`;
  const release = useMutation({
    mutationFn: (profileId: string) => api.request<LiveRow>(hold(profileId, 'release'), { method: 'POST' }),
    onSettled: reload,
  });
  const give = useMutation({
    mutationFn: (x: { profileId: string; userId: string }) => api.request<LiveRow>(hold(x.profileId, 'give'), { method: 'POST', body: { userId: x.userId } }),
    onSettled: reload,
  });
  const temporary = useMutation({
    mutationFn: (x: { profileId: string; userId: string }) => api.request<LiveRow>(hold(x.profileId, 'temporary'), { method: 'POST', body: { userId: x.userId } }),
    onSettled: reload,
  });
  const allow = useMutation({
    mutationFn: (x: { userId: string; profileId: string; on: boolean }) =>
      x.on
        ? api.request<AllowList>(`/shifts/allows/${encodeURIComponent(x.userId)}`, { method: 'POST', body: { profileId: x.profileId } })
        : api.request<AllowList>(`/shifts/allows/${encodeURIComponent(x.userId)}/${encodeURIComponent(x.profileId)}`, { method: 'DELETE' }),
    onSuccess: (list, x) => {
      if (list && Array.isArray(list.profiles)) qc.setQueryData(shiftAllowsKey(x.userId), list);
    },
    onSettled: (_d, _e, x) => void qc.invalidateQueries({ queryKey: shiftAllowsKey(x.userId) }),
  });
  return { release, give, temporary, allow };
}
