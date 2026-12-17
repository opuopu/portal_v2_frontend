'use client';

import Link from 'next/link';
import { useState, type ReactNode } from 'react';
import { AlertTriangle, CircleCheck, Clock, UserCheck, Users } from 'lucide-react';
import { STAT_TINT, StatBoxes, type StatBox } from '@/components/dashboard/team-summary';
import { Button } from '@/components/ui/button';
import { SearchInput } from '@/components/ui/controls';
import { avatarTint, initialsOf } from '@/components/ui/display';
import { RowMenu, type MenuItem } from '@/components/ui/menu';
import { useNow } from '@/components/work/ticket-card';
import { clock, liveError, LIVE_TEXT, plural, useShiftActions } from '@/lib/shifts';
import { cn } from '@/lib/utils';
import {
  AllowListDialog,
  BOARD_TEXT,
  boardPeople,
  MemberDialog,
  ReleaseDialog,
  shiftLine,
  TakeOverDialog,
  teamLine,
  type BoardCan,
  type BoardData,
  type BoardRow,
  type Open,
  type Person,
} from './profiles-board';

// T-330, T-332 / ADR 0069 §2, ADR 0071 (client page spec, 2026-12-10): the Live profiles board, the same for a Sales
// member and a Sales Lead. Four summary cards that scroll to their sections, then "Needs someone" (free profiles
// with replies waiting, oldest wait first; hidden when there are none), "Held now", and a bottom row with "Free, all
// clear" and, for a Lead only, People. A member sees every team profile with its holder and the waiting numbers,
// never a thread. Every action follows the `can` flags the server sends: Take and Take over for someone the roster
// allows, Release, and for a Lead Give to…, Temporary access and Allowed profiles.
//
// Colours are the design system tokens by meaning: brand for Take, the danger chip only for a free profile with
// replies waiting, the warn chip for replies waiting and for rostered, not started, the neutral chip for All clear.

export const COVER_TEXT = {
  cover: 'Needs someone',
  coverHint: 'Free profiles where Ops is waiting for a reply',
  held: 'Held now',
  nobodyHolds: 'Nobody holds a profile now.',
  free: 'Free, all clear',
  freeHint: 'Nothing waiting',
  clear: 'All clear',
  notified: 'Sales Lead notified',
  people: 'People',
  peopleHint: 'Leader view',
  notStarted: 'Rostered · not started',
  off: 'Off today',
} as const;

const NO_ACTIONS: BoardCan = { take: false, release: false, give: false, temporary: false };
const MINUTE = 60_000;

const span = (ms: number): string => {
  const m = Math.max(0, Math.floor(ms / MINUTE));
  if (m < 60) return `${Math.max(1, m)} min`;
  if (m >= 48 * 60) return `${Math.floor(m / (24 * 60))} d`;
  return `${Math.floor(m / 60)} h`;
};

/** "Free for 42 min", "Free for 5 h"; a profile never held has no time to count from. */
export const freeFor = (freeSince: string | null | undefined, now: number): string => (freeSince ? `Free for ${span(now - Date.parse(freeSince))}` : 'Free');

const waitingOf = (p: BoardRow): number => p.waiting ?? 0;
const waitAge = (p: BoardRow, now: number): number => (p.oldestWaitAt ? Math.max(0, now - Date.parse(p.oldestWaitAt)) : 0);

/** A free profile: "2 replies waiting · oldest 15 h". Null when nothing waits. */
export const repliesLine = (p: BoardRow, now: number): string | null => {
  const n = waitingOf(p);
  if (n === 0) return null;
  return p.oldestWaitAt ? `${plural(n, 'reply', 'replies')} waiting · oldest ${span(waitAge(p, now))}` : `${plural(n, 'reply', 'replies')} waiting`;
};
/** A held profile's pill: "2 waiting · 15 h". Null when all is clear. */
export const waitPill = (p: BoardRow, now: number): string | null => {
  const n = waitingOf(p);
  if (n === 0) return null;
  return p.oldestWaitAt ? `${n} waiting · ${span(waitAge(p, now))}` : `${n} waiting`;
};

/** A free profile with a reply waiting on Sales: it needs someone. */
export const needsSomeone = (p: BoardRow): boolean => !p.holder && waitingOf(p) > 0;

/** Where a holder's card goes: My Work, on that profile. */
export const profileWorkHref = (profileId: string): string => `/my-work?profile=${encodeURIComponent(profileId)}`;

const ring = 'focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-accent-bar/35';
const card = 'rounded-2xl bg-paper shadow-card';
/** Every button on the board is at least 40 px high (ADR 0071). */
const tall = 'h-10 px-4 text-sm';
const pill = 'inline-flex h-6 shrink-0 items-center gap-1 rounded-full px-2.5 text-xs font-medium whitespace-nowrap';

const Initials = ({ name, className }: { name: string; className?: string }) => (
  <span aria-hidden className={cn('inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full font-display text-xs font-semibold', avatarTint(name), className)}>
    {initialsOf(name)}
  </span>
);

/** A group inside the one Profiles card: a small heading with its count, then rows that all read the same way. */
function Group({ id, section, title, hint, count, tone, children }: { id: string; section: string; title: string; hint?: string; count: number; tone?: 'danger'; children: ReactNode }) {
  return (
    <section id={id} data-section={section} aria-labelledby={`${id}-title`} className="scroll-mt-6 border-t border-line first:border-t-0">
      <div className={cn('flex flex-wrap items-baseline gap-x-2 px-4 pt-3 pb-1.5', tone === 'danger' && 'bg-sun')}>
        <h2 id={`${id}-title`} className={cn('text-base font-semibold text-ink')}>
          {title}
        </h2>
        <span className={cn('text-xs tabular-nums', tone === 'danger' ? 'text-sun-ink' : 'text-ink-3')}>{count}</span>
        {hint && <span className={cn('text-xs', tone === 'danger' ? 'text-sun-ink' : 'text-ink-3')}>{hint}</span>}
      </div>
      {children}
    </section>
  );
}

/** One profile row: the profile and its state on the left, the holder in the middle, the actions on the right. */
function ProfileRow({
  attr,
  label,
  name,
  nameNode,
  tone,
  status,
  holder,
  actions,
}: {
  attr: Record<string, string>;
  label: string;
  name: string;
  nameNode?: ReactNode;
  tone: 'danger' | 'held' | 'free';
  status: ReactNode;
  holder?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <li {...attr} aria-label={label} className={cn('relative grid items-center gap-x-4 gap-y-2 px-4 py-3 sm:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)_auto]', tone === 'danger' ? 'mx-2 mb-2 rounded-lg bg-paper' : 'hover:bg-surface')}>
      <div className="flex min-w-0 items-center gap-3">
        <span
          aria-hidden
          className={cn(
            'inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-[12px] font-display text-sm font-semibold',
            avatarTint(name),
          )}
        >
          {initialsOf(name)}
        </span>
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold text-ink">{nameNode ?? name}</p>
          <div className="mt-0.5 flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-xs text-ink-2">{status}</div>
        </div>
      </div>
      <div className="min-w-0">{holder ?? <span className="text-sm text-ink-3">Nobody holds it</span>}</div>
      <div className="relative z-10 flex shrink-0 items-center justify-end gap-2">{actions}</div>
    </li>
  );
}

const PAGE_ROWS = 20;

/** The board for both roles. The People panel and the Lead tools show only to someone who leads a team on it. */
export function ProfilesCover({ data, filter, foldFree = false }: { data: BoardData; /** ADR 0098: the Super Admin's Sales team filter. */ filter?: ReactNode; /** For the Super Admin, who sees every team: fold "Free, all clear" and the people who are off, and count the teams instead of naming them. */ foldFree?: boolean }) {
  // Each list shows 20 rows and grows on request, so hundreds of profiles never make one endless page.
  const [rows, setRows] = useState({ cover: PAGE_ROWS, held: PAGE_ROWS, free: PAGE_ROWS });
  const [freeOpen, setFreeOpen] = useState(false);
  const [offOpen, setOffOpen] = useState(false);
  const [open, setOpen] = useState<Open>(null);
  const [station, setStation] = useState('');
  const [query, setQuery] = useState('');
  const [error, setError] = useState<string | null>(null);
  const { takeOver } = useShiftActions();
  const now = useNow();
  const me = data.viewer?.userId ?? null;
  const lead = data.teams.some((t) => t.leads === true);

  // The filter exists only when the rows carry stations.
  const stations = Array.from(new Map(data.profiles.filter((p) => p.stationId && p.stationName).map((p) => [p.stationId as string, p.stationName as string])).entries());
  const q = query.trim().toLowerCase();
  const hit = (text: string) => !q || text.toLowerCase().includes(q);
  const inStation = (p: BoardRow) => !station || p.stationId === station;

  const people = boardPeople(data).sort((a, b) => Number(b.member.userId === me) - Number(a.member.userId === me) || a.member.name.localeCompare(b.member.name));
  const personOf = new Map(people.map((p) => [p.member.userId, p]));
  const holdsOf = (userId: string) => data.profiles.filter((p) => p.holder?.userId === userId);
  const working = people.filter((p) => p.member.onShift || holdsOf(p.member.userId).length > 0);
  const away = people.filter((p) => !working.includes(p));
  const isRostered = (p: Person) => (p.member.rostered ?? 0) > 0 && !p.member.workedToday;
  const notStarted = away.filter(isRostered);
  const heldAll = data.profiles.filter((p) => p.holder);
  const freeAll = data.profiles.filter((p) => !p.holder);
  const coverAll = freeAll.filter(needsSomeone);
  const clearAll = freeAll.filter((p) => !needsSomeone(p));
  const heldWaiting = heldAll.filter((p) => waitingOf(p) > 0).length;

  // The longest wait first, in both lists. A profile stays when its name matches, or (held) when its holder's name does.
  const byWait = (a: BoardRow, b: BoardRow) => waitAge(b, now) - waitAge(a, now) || waitingOf(b) - waitingOf(a) || a.name.localeCompare(b.name);
  const cover = coverAll.filter((p) => inStation(p) && hit(p.name)).sort(byWait);
  const held = heldAll.filter((p) => inStation(p) && (hit(p.name) || hit(p.holder?.name ?? ''))).sort(byWait);
  const free = clearAll.filter((p) => inStation(p) && hit(p.name));
  // A person stays when they match, or when one of their profiles does.
  const onShiftShown = !lead
    ? []
    : working
        .map((p) => {
          const holds = holdsOf(p.member.userId).filter(inStation);
          const byName = hit(p.member.name);
          return { person: p, byName, holds: byName ? holds : holds.filter((h) => hit(h.name)) };
        })
        .filter((c) => (c.byName && (!station || c.holds.length > 0)) || (!c.byName && c.holds.length > 0));
  const awayShown = station || !lead ? [] : away.filter((p) => hit(p.member.name));
  const offShown = awayShown.filter((p) => !isRostered(p));
  const foldOff = foldFree && !offOpen && !q && offShown.length > 0;
  const filtering = !!q || !!station;
  const nothing = filtering && cover.length === 0 && held.length === 0 && free.length === 0 && onShiftShown.length === 0 && awayShown.length === 0;

  // The line under the title: the viewer's own shift when they are on one, then the team.
  const mine = me ? personOf.get(me)?.member : undefined;
  const teamNames = foldFree && data.teams.length > 3 ? `${data.teams.length} Sales teams` : data.teams.map((t) => t.name).filter(Boolean).join(', ');
  const subtitle = [mine?.shift ? `${mine.shift.name} shift` : '', mine?.shift ? `${clock(mine.shift.startedAt)} – ${clock(mine.shift.plannedEndAt)}` : '', teamNames].filter(Boolean).join(' · ');

  const take = (row: BoardRow) => {
    setError(null);
    if (row.holder) return setOpen({ kind: 'take', row });
    takeOver.mutate(row.profileId, { onError: (e) => setError(liveError(e)) });
  };
  const allowFor = open?.kind === 'allow' ? people.find((p) => p.member.userId === open.member.userId) : undefined;
  const allowMenu = (person: Person) =>
    person.canAllow ? <RowMenu label={`More for ${person.member.name}`} items={[{ label: 'Allowed profiles', onSelect: () => setOpen({ kind: 'allow', member: person.member }) }]} /> : null;

  const boxes: StatBox[] = [
    { key: 'cover', label: COVER_TEXT.cover, value: coverAll.length, icon: AlertTriangle, tint: STAT_TINT.danger, tone: 'danger', hint: coverAll.length === 1 ? 'Free profile with replies waiting' : 'Free profiles with replies waiting', href: coverAll.length > 0 ? '#board-cover' : '#board-held' },
    { key: 'held', label: COVER_TEXT.held, value: heldAll.length, icon: UserCheck, tint: STAT_TINT.done, hint: `${heldWaiting} with replies waiting`, href: '#board-held' },
    { key: 'free', label: COVER_TEXT.free, value: clearAll.length, icon: CircleCheck, tint: STAT_TINT.neutral, hint: COVER_TEXT.freeHint, href: '#board-free' },
    lead
      ? { key: 'people', label: 'People on shift', value: working.length, display: `${working.length} / ${working.length + notStarted.length}`, icon: Users, tint: STAT_TINT.ack, tone: notStarted.length > 0 ? 'warn' : undefined, hint: notStarted.length > 0 ? `${notStarted.length} rostered, not started` : 'Everyone rostered has started', href: '#board-people' }
      : { key: 'people', label: 'People on shift', value: working.length, icon: Users, tint: STAT_TINT.ack, hint: 'On your team now', href: '#board-held' },
  ];

  const holderCell = (row: BoardRow) => {
    const holder = row.holder ? personOf.get(row.holder.userId)?.member : undefined;
    const due = row.updatesDue ?? 0;
    const times = [row.since ? `since ${clock(row.since)}` : '', holder?.shift ? `ends ${clock(holder.shift.plannedEndAt)}` : '', row.holder?.isTemporary ? 'Temporary' : '', due > 0 ? `${due} ${due === 1 ? 'update' : 'updates'} due` : ''].filter(Boolean).join(' · ');
    return (
      <div className="flex min-w-0 items-center gap-2.5">
        <Initials name={row.holder?.name ?? ''} />
        <div className="min-w-0">
          <p className="truncate text-sm font-medium text-ink">{row.holder?.name}</p>
          {times && <p className="truncate text-xs text-ink-2">{times}</p>}
        </div>
      </div>
    );
  };

  const personRow = (person: Person, state: 'on' | 'not-started' | 'off', holds: BoardRow[] = []) => {
    const m = person.member;
    const sub = [teamLine(person), state === 'on' && m.onShift ? shiftLine(m) : '', state === 'off' && m.workedToday ? 'Shift ended' : ''].filter(Boolean).join(' · ');
    return (
      <li key={m.userId} aria-label={m.name} data-person={state} className="flex items-start gap-3 px-4 py-3">
        <span className="relative mt-0.5 shrink-0">
          <Initials name={m.name} />
          <span aria-hidden className={cn('absolute -right-0.5 -bottom-0.5 h-2.5 w-2.5 rounded-full ring-2 ring-paper', state === 'on' ? 'bg-brand' : state === 'not-started' ? 'bg-mine' : 'bg-ink-3')} />
        </span>
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-2 text-sm font-medium text-ink">
            <span className="min-w-0 truncate">{m.name}</span>
            {m.userId === me && <span className={cn(pill, 'h-5 bg-surface px-2 text-xs text-ink-2')}>You</span>}
          </span>
          {sub && <span className="block truncate text-xs text-ink-2">{sub}</span>}
          {holds.length > 0 && (
            <span aria-label={`Profiles ${m.name} holds`} className="mt-1 flex flex-wrap gap-1">
              {holds.map((h) => (
                <span key={h.profileId} className={cn(pill, 'h-5 bg-chip-done-bg px-2 text-xs text-chip-done-ink')}>
                  {h.name}
                </span>
              ))}
            </span>
          )}
        </span>
        <span className={cn('shrink-0 pt-0.5 text-right text-xs', state === 'not-started' ? 'font-semibold text-chip-warn-ink' : 'text-ink-2')}>
          {state === 'on' ? `On shift · ${holds.length === 0 ? 'no profile' : plural(holds.length, 'profile')}` : state === 'not-started' ? COVER_TEXT.notStarted : COVER_TEXT.off}
        </span>
        {allowMenu(person)}
      </li>
    );
  };

  const showCover = cover.length > 0;
  const showHeld = held.length > 0 || !filtering;
  const showFree = free.length > 0 || !filtering;

  return (
    <div className="flex w-full min-w-0 flex-col gap-5">
      <header className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
        <div className="min-w-0">
          <h1 className="text-[30px] leading-tight font-semibold text-ink">{BOARD_TEXT.title}</h1>
          {subtitle && (
            <p data-board-subtitle className="mt-1 text-base text-ink-2">
              {subtitle}
            </p>
          )}
        </div>
        <div className="flex min-w-0 flex-col gap-2 sm:flex-row sm:items-center">
          {filter}
          {stations.length > 0 && (
            <div role="group" aria-label="Station" className="flex max-w-full flex-wrap gap-1 rounded-[14px] bg-subtle p-1">
              {[['', LIVE_TEXT.allStations] as [string, string], ...stations].map(([id, name]) => (
                <button
                  key={id || 'all'}
                  type="button"
                  aria-pressed={station === id}
                  onClick={() => setStation(id)}
                  className={cn('h-9 rounded-[10px] px-3 text-sm font-semibold whitespace-nowrap', station === id ? 'bg-paper text-link shadow-sm' : 'text-ink-2 hover:text-ink', ring)}
                >
                  {name}
                </button>
              ))}
            </div>
          )}
          <div className="w-full min-w-0 sm:w-72">
            <SearchInput aria-label={BOARD_TEXT.search} placeholder="Search profile or person" value={query} onChange={(e) => setQuery(e.target.value)} onClear={() => setQuery('')} />
          </div>
        </div>
      </header>

      <StatBoxes boxes={boxes} />

      {data.viewer?.canHold && !data.viewer.onShift && (
        <div className={cn(card, 'flex flex-wrap items-center gap-3 px-4 py-3')}>
          <span aria-hidden className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-mine-tint text-mine">
            <Clock className="h-4 w-4" strokeWidth={1.75} />
          </span>
          <p className="min-w-0 flex-1 basis-56 text-sm text-ink">{BOARD_TEXT.offShift}</p>
          <Button asChild size="sm">
            <Link href="/start-shift">Start shift</Link>
          </Button>
        </div>
      )}
      {error && (
        <p role="alert" className="rounded-xl bg-paper shadow-card px-4 py-3 text-sm text-chip-danger-ink">
          {error}
        </p>
      )}

      {nothing ? (
        <p className={cn(card, 'px-4 py-8 text-center text-sm text-ink-2')}>{BOARD_TEXT.noMatch}</p>
      ) : (
        <div className={cn('grid items-start gap-5', lead && 'xl:grid-cols-[minmax(0,1fr)_360px]')}>
          <div className={cn(card, 'min-w-0 overflow-hidden')}>
            <div className="hidden grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)_auto] gap-x-4 border-b border-line px-4 py-2 text-xs font-medium text-ink-2 sm:grid">
              <span>Profile</span>
              <span>Held by</span>
              <span className="text-right">Action</span>
            </div>

            {showCover && (
              <Group id="board-cover" section="cover" title={COVER_TEXT.cover} hint={COVER_TEXT.coverHint} count={cover.length} tone="danger">
                <ul aria-label={COVER_TEXT.cover} className="bg-sun pb-0.5">
                  {cover.slice(0, rows.cover).map((row) => {
                    const can = row.can ?? NO_ACTIONS;
                    const items: MenuItem[] = can.temporary ? [{ label: 'Temporary access', onSelect: () => setOpen({ kind: 'temporary', row }) }] : [];
                    return (
                      <ProfileRow
                        key={row.profileId}
                        attr={{ 'data-cover': row.profileId }}
                        label={`${row.name}, needs someone`}
                        name={row.name}
                        tone="danger"
                        status={
                          <>
                            <span>{freeFor(row.freeSince, now)}</span>
                            <span data-wait className="font-semibold text-chip-danger-ink">
                              {repliesLine(row, now)}
                            </span>
                            {row.notified && <span data-notified>{COVER_TEXT.notified}</span>}
                            {row.stationName && <span>{row.stationName}</span>}
                          </>
                        }
                        actions={
                          <>
                            {can.give && (
                              <Button type="button" variant="outline" className={tall} aria-label={`Give ${row.name} to…`} onClick={() => setOpen({ kind: 'give', row })}>
                                Give to…
                              </Button>
                            )}
                            {can.take && (
                              <Button type="button" className={tall} disabled={takeOver.isPending} aria-label={`Take ${row.name}`} onClick={() => take(row)}>
                                Take
                              </Button>
                            )}
                            {items.length > 0 && <RowMenu label={`More for ${row.name}`} items={items} />}
                          </>
                        }
                      />
                    );
                  })}
                {cover.length > rows.cover && (
                    <li className="flex items-center justify-between gap-3 px-4 py-3 text-sm text-ink">
                      <span>
                        {rows.cover} of {cover.length} profiles
                      </span>
                      <Button type="button" variant="outline" size="sm" aria-label="Show more profiles that need someone" onClick={() => setRows((r) => ({ ...r, cover: r.cover + PAGE_ROWS }))}>
                        Show more
                      </Button>
                    </li>
                  )}
                </ul>
              </Group>
            )}

            {showHeld && (
              <Group id="board-held" section="held" title={COVER_TEXT.held} hint={held.length > 0 ? 'longest wait first' : undefined} count={held.length}>
                {held.length === 0 ? (
                  <p className="px-4 pb-3 text-sm text-ink-2">{COVER_TEXT.nobodyHolds}</p>
                ) : (
                  <ul aria-label={COVER_TEXT.held} className="divide-y divide-line/70">
                    {held.slice(0, rows.held).map((row) => {
                      const can = row.can ?? NO_ACTIONS;
                      const own = !!me && row.holder?.userId === me;
                      const items: MenuItem[] = [];
                      if (can.give) items.push({ label: 'Give to…', onSelect: () => setOpen({ kind: 'give', row }) });
                      if (can.release) items.push({ label: 'Release', danger: true, onSelect: () => setOpen({ kind: 'release', row }) });
                      const wait = waitPill(row, now);
                      return (
                        <ProfileRow
                          key={row.profileId}
                          attr={own ? { 'data-held': row.profileId } : { 'data-held': row.profileId, title: `Held by ${row.holder?.name ?? ''}` }}
                          label={`${row.name}, held`}
                          name={row.name}
                          nameNode={
                            <span className="flex min-w-0 items-center gap-2">
                              {own ? (
                                <Link href={profileWorkHref(row.profileId)} aria-label={`Open ${row.name} in My Work`} className={cn('min-w-0 truncate rounded after:absolute after:inset-0', ring)}>
                                  {row.name}
                                </Link>
                              ) : (
                                <span className="min-w-0 truncate">{row.name}</span>
                              )}
                              {own && <span className={cn(pill, 'h-5 bg-chip-done-bg px-2 text-xs text-chip-done-ink')}>You</span>}
                            </span>
                          }
                          tone="held"
                          status={
                            <span data-wait={wait ? 'waiting' : 'clear'} className={cn(pill, 'h-5 px-2 text-xs', wait ? 'bg-chip-warn-bg text-chip-warn-ink' : 'bg-surface text-ink-2')}>
                              {wait ?? COVER_TEXT.clear}
                            </span>
                          }
                          holder={holderCell(row)}
                          actions={
                            <>
                              {can.take && (
                                <Button type="button" variant="outline" className={tall} disabled={takeOver.isPending} aria-label={`Take over ${row.name}`} onClick={() => take(row)}>
                                  Take over
                                </Button>
                              )}
                              {items.length > 0 && <RowMenu label={`More for ${row.name}`} items={items} />}
                            </>
                          }
                        />
                      );
                    })}
                  {held.length > rows.held && (
                    <li className="flex items-center justify-between gap-3 px-4 py-3 text-sm text-ink">
                      <span>
                        {rows.held} of {held.length} profiles
                      </span>
                      <Button type="button" variant="outline" size="sm" aria-label="Show more held profiles" onClick={() => setRows((r) => ({ ...r, held: r.held + PAGE_ROWS }))}>
                        Show more
                      </Button>
                    </li>
                  )}
                </ul>
                )}
              </Group>
            )}

            {showFree && (
              <Group id="board-free" section="free" title={COVER_TEXT.free} hint={COVER_TEXT.freeHint} count={free.length}>
                {data.profiles.length === 0 ? (
                  <p className="px-4 pb-3 text-sm text-ink-2">{LIVE_TEXT.noProfiles}</p>
                ) : free.length === 0 ? (
                  <p className="px-4 pb-3 text-sm text-ink-2">{BOARD_TEXT.allHeld}</p>
                ) : foldFree && !freeOpen && !query.trim() ? (
                  <button type="button" onClick={() => setFreeOpen(true)} className={cn('mx-4 mb-3 rounded text-sm font-medium text-brand underline-offset-4 hover:underline', ring)}>
                    Show {plural(free.length, 'free profile')}
                  </button>
                ) : (
                  <ul aria-label="Free profiles" className="divide-y divide-line/70">
                    {free.slice(0, rows.free).map((row) => {
                      const can = row.can ?? NO_ACTIONS;
                      const giveFirst = !can.take && can.give;
                      const items: MenuItem[] = [];
                      if (can.give && !giveFirst) items.push({ label: 'Give to…', onSelect: () => setOpen({ kind: 'give', row }) });
                      if (can.temporary) items.push({ label: 'Temporary access', onSelect: () => setOpen({ kind: 'temporary', row }) });
                      return (
                        <ProfileRow
                          key={row.profileId}
                          attr={{ 'data-free': row.profileId }}
                          label={`${row.name}, free`}
                          name={row.name}
                          tone="free"
                          status={
                            <>
                              <span className={cn(pill, 'h-5 bg-surface px-2 text-xs text-ink-2')}>{COVER_TEXT.clear}</span>
                              {row.freeSince && <span>{freeFor(row.freeSince, now)}</span>}
                              {row.stationName && <span>{row.stationName}</span>}
                            </>
                          }
                          actions={
                            <>
                              {can.take && (
                                <Button type="button" className={tall} disabled={takeOver.isPending} aria-label={`Take ${row.name}`} onClick={() => take(row)}>
                                  Take
                                </Button>
                              )}
                              {giveFirst && (
                                <Button type="button" variant="outline" className={tall} aria-label={`Give ${row.name} to…`} onClick={() => setOpen({ kind: 'give', row })}>
                                  Give to…
                                </Button>
                              )}
                              {items.length > 0 && <RowMenu label={`More for ${row.name}`} items={items} />}
                            </>
                          }
                        />
                      );
                    })}
                  {free.length > rows.free && (
                    <li className="flex items-center justify-between gap-3 px-4 py-3 text-sm text-ink">
                      <span>
                        {rows.free} of {free.length} profiles
                      </span>
                      <Button type="button" variant="outline" size="sm" aria-label="Show more free profiles" onClick={() => setRows((r) => ({ ...r, free: r.free + PAGE_ROWS }))}>
                        Show more
                      </Button>
                    </li>
                  )}
                </ul>
                )}
              </Group>
            )}
          </div>

          {lead && (onShiftShown.length > 0 || awayShown.length > 0 || !filtering) && (
            <section id="board-people" data-section="people" aria-labelledby="board-people-title" className={cn(card, 'min-w-0 scroll-mt-6 overflow-hidden')}>
              <div className="flex items-baseline justify-between gap-2 border-b border-line px-4 py-3">
                <h2 id="board-people-title" className="text-base font-semibold text-ink">
                  {COVER_TEXT.people}
                </h2>
                <span className="text-xs text-ink-3">{COVER_TEXT.peopleHint}</span>
              </div>
              {onShiftShown.length === 0 && awayShown.length === 0 ? (
                <p className="px-4 py-4 text-sm text-ink-2">{foldFree ? 'Nobody is on shift in these teams now. People show here when they start a shift.' : LIVE_TEXT.nobodyOnShift}</p>
              ) : (
                <ul aria-label={COVER_TEXT.people} className="divide-y divide-line/70">
                  {onShiftShown.map(({ person, holds }) => personRow(person, 'on', holds))}
                  {awayShown.filter(isRostered).map((p) => personRow(p, 'not-started'))}
                  {!foldOff && offShown.map((p) => personRow(p, 'off'))}
                  {foldOff && (
                    <li className="px-4 py-3">
                      <button type="button" onClick={() => setOffOpen(true)} className={cn('rounded text-sm font-medium text-brand underline-offset-4 hover:underline', ring)}>
                        Show {offShown.length} {offShown.length === 1 ? 'person' : 'people'} off today
                      </button>
                    </li>
                  )}
                </ul>
              )}
            </section>
          )}
        </div>
      )}

      {open?.kind === 'take' && <TakeOverDialog row={open.row} onClose={() => setOpen(null)} />}
      {open?.kind === 'release' && <ReleaseDialog row={open.row} own={open.row.holder?.userId === me} onClose={() => setOpen(null)} />}
      {(open?.kind === 'give' || open?.kind === 'temporary') && <MemberDialog mode={open.kind} target={open.row} teams={data.teams} onClose={() => setOpen(null)} />}
      {open?.kind === 'allow' && (
        <AllowListDialog member={open.member} profiles={data.profiles.filter((p) => !!p.teamId && !!allowFor?.teamIds.has(p.teamId))} onClose={() => setOpen(null)} />
      )}
    </div>
  );
}

/** The Lead's page under its older name. */
export const LeadProfiles = ProfilesCover;
