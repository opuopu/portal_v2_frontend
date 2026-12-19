'use client';

import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { ErrorState, Skeleton } from '@/components/ui/feedback';
import { RowMenu, type MenuItem } from '@/components/ui/menu';
import { api, ApiError } from '@/lib/api';
import { useAccess, type Access } from '@/lib/auth/access';
import { isLeadViewer } from '@/lib/auth/wording';
import { cn } from '@/lib/utils';
import {
  clock,
  LIVE_TEXT,
  liveError,
  maySeeLiveProfiles,
  nobodyHoldingText,
  plural,
  SHIFT_LIVE_KEY,
  TEXT,
  useAllowList,
  useLeadActions,
  useLiveProfiles,
  useNobodyHolding,
  useShiftActions,
  type LiveMember,
  type LiveRow,
  type LiveTeam,
} from '@/lib/shifts';

// T-284 (ADR 0060 §4-§5) and T-324 (ADR 0067): the parts of the Profiles page that the member page (my-profiles.tsx)
// and the Lead page (lead-profiles.tsx) share: the data hook, the dialogs, one profile chip, and the "Nobody holding"
// lines on the Lead's Home. All text is from docs/03-design/v4-ui-wording.md (2.4, 2.8, 2.9).

export type Target = Pick<LiveRow, 'profileId' | 'name' | 'teamId'> & { holder?: LiveRow['holder'] };

export const ErrorLine = ({ text }: { text: string | null }) =>
  text ? (
    <p role="alert" className="mt-3 text-sm text-chip-danger-ink">
      {text}
    </p>
  ) : null;

/** Members of the profile's team who are on shift now, without the person who already holds it. */
export const onShiftMembers = (teams: LiveTeam[], target: Target): LiveMember[] => {
  const seen = new Set<string>();
  return teams
    .filter((t) => !target.teamId || t.teamId === target.teamId)
    .flatMap((t) => t.members)
    .filter((m) => m.onShift && m.userId !== target.holder?.userId && !seen.has(m.userId) && !!seen.add(m.userId));
};

/** Release. A Lead releases someone else's profile; `own` is the holder letting go of their own. */
export function ReleaseDialog({ row, own = false, onClose }: { row: LiveRow; own?: boolean; onClose: () => void }) {
  const { release } = useLeadActions();
  const mine = useShiftActions().release;
  const action = own ? mine : release;
  const [error, setError] = useState<string | null>(null);
  // 2026-12-14: a Lead releasing their own profile is the Lead; tickets nobody takes stay with them.
  const lead = isLeadViewer(useAccess().data);
  return (
    <Dialog title={`Release ${row.name}?`} onClose={onClose}>
      <p className="text-sm text-ink">
        {own
          ? lead
            ? 'You will stop holding it. Open tickets move to the next holder, or stay with you as the Lead.'
            : 'You will stop holding it. Open tickets move to the next holder or your Lead.'
          : `${row.holder?.name ?? 'The holder'} will stop holding it. Open tickets come to you until someone takes it.`}
      </p>
      <ErrorLine text={error} />
      <div className="mt-5 flex justify-end gap-2">
        <Button type="button" variant="outline" onClick={onClose}>
          Cancel
        </Button>
        <Button
          type="button"
          disabled={action.isPending}
          onClick={() => {
            setError(null);
            action.mutate(row.profileId, { onSuccess: onClose, onError: (e) => setError(liveError(e)) });
          }}
        >
          Release
        </Button>
      </div>
    </Dialog>
  );
}

/** Give to… and Temporary access: pick one member who is on shift, then confirm. */
export function MemberDialog({ mode, target, teams, onClose }: { mode: 'give' | 'temporary'; target: Target; teams: LiveTeam[]; onClose: () => void }) {
  const { give, temporary } = useLeadActions();
  const action = mode === 'give' ? give : temporary;
  const members = onShiftMembers(teams, target);
  const [userId, setUserId] = useState('');
  const [error, setError] = useState<string | null>(null);
  const picked = members.find((m) => m.userId === userId) ?? null;
  const title = mode === 'give' ? `Give ${target.name} to` : `Temporary access to ${target.name}`;
  return (
    <Dialog title={title} onClose={onClose}>
      {members.length === 0 ? (
        <p className="text-sm text-ink-2">{LIVE_TEXT.nobodyOnShift}</p>
      ) : (
        <ul className="max-h-[50dvh] divide-y divide-line overflow-y-auto rounded-lg border border-line">
          {members.map((m) => (
            <li key={m.userId}>
              <label className={cn('flex cursor-pointer items-center gap-3 px-3 py-2.5 text-sm text-ink', m.userId === userId && 'bg-brand-soft')}>
                <input
                  type="radio"
                  name="live-member"
                  className="accent-brand"
                  checked={m.userId === userId}
                  onChange={() => {
                    setError(null);
                    setUserId(m.userId);
                  }}
                />
                <span className="min-w-0 break-words">{m.name}</span>
              </label>
            </li>
          ))}
        </ul>
      )}
      {mode === 'temporary' && picked && <p className="mt-3 text-sm text-ink">{picked.name} can hold this profile until the end of this shift.</p>}
      <ErrorLine text={error} />
      <div className="mt-5 flex justify-end gap-2">
        <Button type="button" variant="outline" onClick={onClose}>
          Cancel
        </Button>
        <Button
          type="button"
          disabled={!picked || action.isPending}
          onClick={() => {
            if (!picked) return;
            setError(null);
            action.mutate({ profileId: target.profileId, userId: picked.userId }, { onSuccess: onClose, onError: (e) => setError(liveError(e)) });
          }}
        >
          {mode === 'give' ? 'Give' : 'Give access'}
        </Button>
      </div>
    </Dialog>
  );
}

/** The profiles one member may take. Each tick is saved at once; nothing ticked means all team profiles. */
export function AllowListDialog({ member, profiles, onClose }: { member: LiveMember; profiles: LiveRow[]; onClose: () => void }) {
  const list = useAllowList(member.userId);
  const { allow } = useLeadActions();
  const [error, setError] = useState<string | null>(null);
  const ticked = new Set((list.data?.profiles ?? []).map((p) => p.profileId));
  return (
    <Dialog title={`Profiles for ${member.name}`} onClose={onClose}>
      <p className="text-sm text-ink-2">{LIVE_TEXT.allowHint}</p>
      {list.isPending ? (
        <Skeleton className="mt-3 h-24 w-full" />
      ) : list.isError ? (
        <div className="mt-3">
          <ErrorState text={TEXT.loadFailed} onRetry={() => void list.refetch()} />
        </div>
      ) : profiles.length === 0 ? (
        <p className="mt-3 text-sm text-ink-2">{LIVE_TEXT.noProfiles}</p>
      ) : (
        <ul className="mt-3 max-h-[50dvh] divide-y divide-line overflow-y-auto rounded-lg border border-line">
          {profiles.map((p) => (
            <li key={p.profileId}>
              <label className="flex cursor-pointer items-center gap-3 px-3 py-2.5 text-sm text-ink">
                <input
                  type="checkbox"
                  className="h-4 w-4 shrink-0 accent-brand"
                  checked={ticked.has(p.profileId)}
                  disabled={allow.isPending}
                  onChange={(e) => {
                    setError(null);
                    allow.mutate({ userId: member.userId, profileId: p.profileId, on: e.target.checked }, { onError: (err) => setError(liveError(err)) });
                  }}
                />
                <span className="min-w-0 break-words">{p.name}</span>
              </label>
            </li>
          ))}
        </ul>
      )}
      <ErrorLine text={error} />
      <div className="mt-5 flex justify-end">
        <Button type="button" variant="outline" onClick={onClose}>
          Done
        </Button>
      </div>
    </Dialog>
  );
}

// ───────────── The Profiles board (T-324, ADR 0067) ─────────────

/** What the viewer may do with one profile now. The server works it out and checks again on every action. */
export type BoardCan = { take: boolean; release: boolean; give: boolean; temporary: boolean };
/**
 * T-332: everyone on the board gets `waiting` (threads waiting on Sales, reminders left out), `oldestWaitAt`,
 * `freeSince` (when the last hold ended) and `notified` (the 30-minute notice went out for this free spell);
 * `updatesDue` comes only to the Lead of the profile's team.
 */
export type BoardRow = LiveRow & { can?: BoardCan; waiting?: number; oldestWaitAt?: string | null; freeSince?: string | null; notified?: boolean; updatesDue?: number };
/** `rostered` (profiles on the allow list) and `workedToday` come only to the Lead of the team (T-332). */
export type BoardMember = LiveMember & { position?: string; shift?: { name: string; startedAt: string; plannedEndAt: string } | null; rostered?: number; workedToday?: boolean };
export type BoardTeam = { teamId: string; name?: string; leads?: boolean; members: BoardMember[] };
export type BoardData = { viewer?: { userId: string; canHold: boolean; onShift: boolean }; teams: BoardTeam[]; profiles: BoardRow[] };

const NO_ACTIONS: BoardCan = { take: false, release: false, give: false, temporary: false };
export const BOARD_TEXT = {
  title: 'Live profiles',
  search: 'Search a person or profile',
  offShift: 'You are not on shift. Start your shift to take a profile.',
  noHolds: 'Holds no profile now.',
  allHeld: 'Every profile is held.',
  noMatch: 'Nothing matches. Clear the search or the station filter.',
} as const;

/** Every Sales team member, Lead and Sales Manager, and the Super Admin: the server's flag (the older Lead flag counts too). */
export const maySeeProfilesBoard = (a: Access | undefined): boolean =>
  a?.capabilities?.canSeeProfilesBoard === true || maySeeLiveProfiles(a);

/** The board data, asked only for people the access payload lets in. Kept under the Live profiles key, so every hold change reloads it. */
export function useProfilesBoard() {
  const access = useAccess();
  const ask = maySeeProfilesBoard(access.data);
  const live = useQuery({
    queryKey: SHIFT_LIVE_KEY,
    queryFn: () => api.request<BoardData>('/shifts/live'),
    // Starting or ending a shift without a profile sends no event, so the board also looks again by itself.
    refetchInterval: 30_000,
    enabled: ask,
    staleTime: 0,
    refetchOnWindowFocus: true,
    retry: (count, e) => !(e instanceof ApiError) && count < 1,
  });
  const allowed = ask && !!live.data && Array.isArray(live.data.profiles) && Array.isArray(live.data.teams);
  const refused = !access.isLoading && (!ask || (live.error instanceof ApiError && (live.error.status === 403 || live.error.status === 404)));
  return { refused, loading: access.isLoading || (ask && live.isPending), data: allowed ? (live.data as BoardData) : null, refetch: live.refetch };
}

export type Person = { member: BoardMember; teamIds: Set<string>; teamNames: string[]; canAllow: boolean };

/** Everyone on the board once, with all their teams. A holder who is no longer on a team list still gets a card. */
export const boardPeople = (data: BoardData): Person[] => {
  const people = new Map<string, Person>();
  for (const t of data.teams) {
    for (const m of t.members) {
      const had = people.get(m.userId);
      if (had) {
        had.teamIds.add(t.teamId);
        if (t.name && !had.teamNames.includes(t.name)) had.teamNames.push(t.name);
        had.canAllow = had.canAllow || t.leads === true;
        if (m.position === 'HEAD') had.member = { ...had.member, position: 'HEAD' };
      } else {
        people.set(m.userId, { member: m, teamIds: new Set([t.teamId]), teamNames: t.name ? [t.name] : [], canAllow: t.leads === true });
      }
    }
  }
  for (const p of data.profiles) {
    if (p.holder && !people.has(p.holder.userId)) {
      people.set(p.holder.userId, { member: { userId: p.holder.userId, name: p.holder.name, onShift: true }, teamIds: new Set(), teamNames: [], canAllow: false });
    }
  }
  return [...people.values()];
};

export const shiftLine = (m: BoardMember): string => (m.shift ? `${m.shift.name} · ${clock(m.shift.startedAt)} to ${clock(m.shift.plannedEndAt)}` : 'On shift');
export const teamLine = (p: Person): string => [p.teamNames.join(', '), p.member.position === 'HEAD' ? 'Lead' : ''].filter(Boolean).join(' · ');

export type Open =
  | { kind: 'release' | 'give' | 'temporary' | 'take'; row: BoardRow }
  | { kind: 'allow'; member: BoardMember }
  | null;

/** Take over asks first: the other person loses the profile. */
export function TakeOverDialog({ row, onClose }: { row: BoardRow; onClose: () => void }) {
  const { takeOver } = useShiftActions();
  const [error, setError] = useState<string | null>(null);
  return (
    <Dialog title={`Take over ${row.name}?`} onClose={onClose}>
      <p className="text-sm text-ink">
        {row.holder?.name ?? 'Someone'} holds it{row.since ? ` since ${clock(row.since)}` : ''}. Their open tickets on it move to you.
      </p>
      <ErrorLine text={error} />
      <div className="mt-5 flex justify-end gap-2">
        <Button type="button" variant="outline" onClick={onClose}>
          Cancel
        </Button>
        <Button
          type="button"
          disabled={takeOver.isPending}
          onClick={() => {
            setError(null);
            takeOver.mutate(row.profileId, { onSuccess: onClose, onError: (e) => setError(liveError(e)) });
          }}
        >
          Take over
        </Button>
      </div>
    </Dialog>
  );
}

/** One profile: name, one line of facts, the one main action and the rest behind ⋯. Only actions the viewer may use are drawn. */
export function ProfileChip({ row, busy, onTake, onOpen }: { row: BoardRow; busy: boolean; onTake: (row: BoardRow) => void; onOpen: (o: Open) => void }) {
  const can = row.can ?? NO_ACTIONS;
  const giveFirst = !can.take && !row.holder && can.give;
  const items: MenuItem[] = [];
  if (can.give && !giveFirst) items.push({ label: 'Give to…', onSelect: () => onOpen({ kind: 'give', row }) });
  if (can.temporary) items.push({ label: 'Temporary access', onSelect: () => onOpen({ kind: 'temporary', row }) });
  if (can.release && row.holder) items.push({ label: 'Release', danger: true, onSelect: () => onOpen({ kind: 'release', row }) });
  const waiting = !row.holder && row.openProjects > 0;
  const facts = row.holder
    ? [row.since ? `since ${clock(row.since)}` : '', row.holder.isTemporary ? 'Temporary' : '', row.openTickets > 0 ? plural(row.openTickets, 'open ticket') : ''].filter(Boolean)
    : [row.openProjects > 0 ? plural(row.openProjects, 'open project') : 'No open projects', row.openTickets > 0 ? plural(row.openTickets, 'open ticket') : ''].filter(Boolean);
  return (
    <li className={cn('flex min-h-11 items-center gap-1 rounded-lg border py-1 pr-1 pl-3', waiting ? 'border-transparent bg-chip-danger-bg' : 'border-line bg-surface')}>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-medium text-ink" title={row.name}>
          {row.name}
        </span>
        {facts.length > 0 && <span className={cn('block truncate text-xs', waiting ? 'text-chip-danger-ink' : 'text-ink-2')}>{facts.join(' · ')}</span>}
      </span>
      {can.take && (
        <Button type="button" size="sm" variant={row.holder ? 'outline' : 'default'} disabled={busy} aria-label={`${row.holder ? 'Take over' : 'Take'} ${row.name}`} onClick={() => onTake(row)}>
          {row.holder ? 'Take over' : 'Take'}
        </Button>
      )}
      {giveFirst && (
        <Button type="button" size="sm" variant="outline" aria-label={`Give ${row.name} to…`} onClick={() => onOpen({ kind: 'give', row })}>
          Give to…
        </Button>
      )}
      {items.length > 0 && <RowMenu label={`More for ${row.name}`} items={items} />}
    </li>
  );
}

export const SectionTitle = ({ id, text, count }: { id: string; text: string; count: number }) => (
  <h2 id={id} className="flex items-baseline gap-2 px-1 text-base font-semibold text-ink">
    {text}
    <span className="text-sm font-normal text-ink-2 tabular-nums">{count}</span>
  </h2>
);

/** Red lines on the Lead's Home: one per profile with open projects and nobody holding it. Nothing for anyone else. */
export function NobodyHoldingLines() {
  const profiles = useNobodyHolding();
  const live = useLiveProfiles();
  const [giving, setGiving] = useState<Target | null>(null);
  if (profiles.length === 0) return null;
  return (
    <div role="status" aria-label="Nobody holding" className="max-h-28 shrink-0 overflow-y-auto border-b border-line bg-chip-danger-bg">
      <ul>
        {profiles.map((p) => (
          <li key={p.profileId} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 px-4 py-1.5">
            <span className="min-w-0 text-sm font-medium break-words text-chip-danger-ink">{nobodyHoldingText(p.name)}</span>
            <Button type="button" variant="outline" size="sm" aria-label={`Give ${p.name} to…`} onClick={() => setGiving(p)}>
              Give to…
            </Button>
          </li>
        ))}
      </ul>
      {giving && (
        <MemberDialog
          mode="give"
          target={giving}
          teams={live.data?.teams ?? []}
          onClose={() => setGiving(null)}
        />
      )}
    </div>
  );
}
