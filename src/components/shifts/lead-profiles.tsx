'use client';

import Link from 'next/link';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { SearchInput } from '@/components/ui/controls';
import { initialsOf } from '@/components/ui/display';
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
const pill = 'inline-flex h-6 shrink-0 items-center rounded-full px-2.5 text-[12px] font-medium whitespace-nowrap';
/** Every button on the board is at least 40 px high. */
const tall = 'h-10 px-4 text-sm';

const Initials = ({ name, className }: { name: string; className?: string }) => (
  <span aria-hidden className={cn('inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-surface text-[12px] font-semibold text-ink-2', className)}>
    {initialsOf(name)}
  </span>
);

function SummaryCard({ id, href, label, value, total, hint, tone }: { id: string; href: string; label: string; value: number; total?: number; hint: string; tone?: 'danger' | 'warn' | null }) {
  const danger = tone === 'danger';
  return (
    <a
      href={href}
      data-box={id}
      data-tone={tone ?? undefined}
      aria-label={`${label}: ${value}${total !== undefined ? ` of ${total}` : ''}`}
      className={cn('flex min-h-[104px] min-w-0 flex-col justify-between gap-1 rounded-2xl border bg-paper p-4 hover:bg-surface-2', danger ? 'border-chip-danger-ink/40' : 'border-line', ring)}
    >
      <span className="text-[13px] font-medium text-ink">{label}</span>
      <span data-stat-value className={cn('text-[30px] leading-9 font-semibold tabular-nums', danger ? 'text-chip-danger-ink' : 'text-ink')}>
        {value}
        {total !== undefined && <span className="text-base font-medium text-ink-2"> / {total}</span>}
      </span>
      <span className={cn('truncate text-[12px]', tone === 'warn' ? 'font-medium text-chip-warn-ink' : 'text-ink-2')}>{hint}</span>
    </a>
  );
}

const SectionHead = ({ id, text, hint }: { id: string; text: string; hint?: string }) => (
  <div className="flex flex-wrap items-baseline gap-x-3 px-1">
    <h2 id={id} className="text-[15px] font-semibold text-ink">
      {text}
    </h2>
    {hint && <span className="text-[13px] text-ink-2">{hint}</span>}
  </div>
);

/** The board for both roles. The People card and the Lead tools show only to someone who leads a team on it. */
export function ProfilesCover({ data }: { data: BoardData }) {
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
  const filtering = !!q || !!station;
  const nothing = filtering && cover.length === 0 && held.length === 0 && free.length === 0 && onShiftShown.length === 0 && awayShown.length === 0;

  // The line under the title: the viewer's own shift when they are on one, then the team.
  const mine = me ? personOf.get(me)?.member : undefined;
  const teamNames = data.teams.map((t) => t.name).filter(Boolean).join(', ');
  const subtitle = [mine?.shift ? `${mine.shift.name} shift` : '', mine?.shift ? `${clock(mine.shift.startedAt)} – ${clock(mine.shift.plannedEndAt)}` : '', teamNames].filter(Boolean).join(' · ');

  const take = (row: BoardRow) => {
    setError(null);
    if (row.holder) return setOpen({ kind: 'take', row });
    takeOver.mutate(row.profileId, { onError: (e) => setError(liveError(e)) });
  };
  const allowFor = open?.kind === 'allow' ? people.find((p) => p.member.userId === open.member.userId) : undefined;
  const allowMenu = (person: Person) =>
    person.canAllow ? <RowMenu label={`More for ${person.member.name}`} items={[{ label: 'Allowed profiles', onSelect: () => setOpen({ kind: 'allow', member: person.member }) }]} /> : null;
  const personRow = (person: Person, state: 'on' | 'not-started' | 'off', holds: BoardRow[] = []) => {
    const m = person.member;
    const sub = [teamLine(person), state === 'on' && m.onShift ? shiftLine(m) : '', state === 'off' && m.workedToday ? 'Shift ended' : ''].filter(Boolean).join(' · ');
    return (
      <li key={m.userId} aria-label={m.name} data-person={state} className="flex min-h-12 items-center gap-3 border-b border-line py-2 last:border-b-0">
        <span className="min-w-0 flex-1">
          <span className="block text-sm break-words text-ink">
            {m.name}
            {m.userId === me && <span className="ml-2 text-[12px] text-ink-2">You</span>}
          </span>
          {sub && <span className="block truncate text-[12px] text-ink-2">{sub}</span>}
          {holds.length > 0 && (
            <span aria-label={`Profiles ${m.name} holds`} className="mt-0.5 flex flex-wrap gap-x-2 text-[12px] text-ink-2">
              {holds.map((h) => (
                <span key={h.profileId}>{h.name}</span>
              ))}
            </span>
          )}
        </span>
        <span className={cn('shrink-0 text-right text-[13px]', state === 'not-started' ? 'font-semibold text-chip-warn-ink' : 'text-ink-2')}>
          {state === 'on' ? `On shift · ${holds.length === 0 ? 'no profile' : plural(holds.length, 'profile')}` : state === 'not-started' ? COVER_TEXT.notStarted : COVER_TEXT.off}
        </span>
        {allowMenu(person)}
      </li>
    );
  };

  return (
    <div className="flex w-full min-w-0 flex-col gap-5">
      <header className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
        <div className="min-w-0">
          <h1 className="text-[24px] leading-tight font-semibold text-ink">{BOARD_TEXT.title}</h1>
          {subtitle && (
            <p data-board-subtitle className="mt-1 text-[13px] text-ink-2">
              {subtitle}
            </p>
          )}
        </div>
        <div className="flex min-w-0 flex-col gap-2 sm:flex-row sm:items-center">
          {stations.length > 0 && (
            <div role="group" aria-label="Station" className="flex max-w-full flex-wrap gap-1 rounded-xl bg-surface p-1">
              {[['', LIVE_TEXT.allStations] as [string, string], ...stations].map(([id, name]) => (
                <button
                  key={id || 'all'}
                  type="button"
                  aria-pressed={station === id}
                  onClick={() => setStation(id)}
                  className={cn('h-10 rounded-lg px-3 text-[13px] font-medium whitespace-nowrap', station === id ? 'bg-paper text-ink' : 'text-ink-2 hover:text-ink', ring)}
                >
                  {name}
                </button>
              ))}
            </div>
          )}
          <div className="w-full min-w-0 sm:w-64">
            <SearchInput aria-label={BOARD_TEXT.search} placeholder="Search profile or person" value={query} onChange={(e) => setQuery(e.target.value)} onClear={() => setQuery('')} />
          </div>
        </div>
      </header>

      <section aria-label="Summary" className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <SummaryCard id="cover" href={coverAll.length > 0 ? '#board-cover' : '#board-held'} label={COVER_TEXT.cover} value={coverAll.length} hint={coverAll.length === 1 ? 'Free profile with replies waiting' : 'Free profiles with replies waiting'} tone={coverAll.length > 0 ? 'danger' : null} />
        <SummaryCard id="held" href="#board-held" label={COVER_TEXT.held} value={heldAll.length} hint={`${heldWaiting} with replies waiting`} />
        <SummaryCard id="free" href="#board-free" label={COVER_TEXT.free} value={clearAll.length} hint={COVER_TEXT.freeHint} />
        {lead ? (
          <SummaryCard id="people" href="#board-people" label="People on shift" value={working.length} total={working.length + notStarted.length} hint={notStarted.length > 0 ? `${notStarted.length} rostered, not started` : 'Everyone rostered has started'} tone={notStarted.length > 0 ? 'warn' : null} />
        ) : (
          <SummaryCard id="people" href="#board-held" label="People on shift" value={working.length} hint="On your team now" />
        )}
      </section>

      {data.viewer?.canHold && !data.viewer.onShift && (
        <p className={cn(card, 'flex flex-wrap items-center justify-between gap-x-3 gap-y-1 px-4 py-3 text-sm text-ink')}>
          <span className="min-w-0 flex-1 basis-56">{BOARD_TEXT.offShift}</span>
          <Link href="/start-shift" className="shrink-0 font-medium whitespace-nowrap text-brand hover:underline">
            Start shift
          </Link>
        </p>
      )}
      {error && (
        <p role="alert" className="rounded-xl bg-paper shadow-card px-4 py-3 text-sm text-chip-danger-ink">
          {error}
        </p>
      )}

      {nothing ? (
        <p className={cn(card, 'px-4 py-8 text-center text-sm text-ink-2')}>{BOARD_TEXT.noMatch}</p>
      ) : (
        <>
          {cover.length > 0 && (
            <section id="board-cover" data-section="cover" aria-labelledby="board-cover-title" className="flex scroll-mt-6 flex-col gap-2">
              <SectionHead id="board-cover-title" text={COVER_TEXT.cover} hint={COVER_TEXT.coverHint} />
              <ul aria-label={COVER_TEXT.cover} className="flex flex-col gap-2">
                {cover.map((row) => {
                  const can = row.can ?? NO_ACTIONS;
                  const items: MenuItem[] = can.temporary ? [{ label: 'Temporary access', onSelect: () => setOpen({ kind: 'temporary', row }) }] : [];
                  return (
                    <li key={row.profileId} data-cover={row.profileId} aria-label={`${row.name}, needs someone`} className="flex flex-col gap-3 rounded-2xl border border-chip-danger-ink/25 bg-chip-danger-bg p-4 sm:flex-row sm:items-center">
                      <div className="flex min-w-0 flex-1 items-center gap-3">
                        <Initials name={row.name} className="rounded-xl bg-paper text-chip-danger-ink" />
                        <div className="min-w-0">
                          <p className="text-[15px] font-semibold break-words text-ink">{row.name}</p>
                          <p className="flex flex-wrap gap-x-2 text-[13px] text-ink">
                            <span>{freeFor(row.freeSince, now)}</span>
                            <span data-wait className="font-semibold text-chip-danger-ink">
                              {repliesLine(row, now)}
                            </span>
                            {row.notified && <span data-notified>{COVER_TEXT.notified}</span>}
                            {row.stationName && <span>{row.stationName}</span>}
                          </p>
                        </div>
                      </div>
                      {(can.take || can.give || items.length > 0) && (
                        <div className="flex shrink-0 flex-wrap items-center gap-2">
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
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            </section>
          )}

          {(held.length > 0 || !filtering) && (
            <section id="board-held" data-section="held" aria-labelledby="board-held-title" className="flex scroll-mt-6 flex-col gap-2">
              <SectionHead id="board-held-title" text={COVER_TEXT.held} hint={held.length > 0 ? `${plural(held.length, 'profile')} · sorted by longest wait` : undefined} />
              {held.length === 0 ? (
                <p className={cn(card, 'px-4 py-4 text-sm text-ink-2')}>{COVER_TEXT.nobodyHolds}</p>
              ) : (
                <ul aria-label={COVER_TEXT.held} className="grid gap-3 [grid-template-columns:repeat(auto-fill,minmax(min(280px,100%),1fr))]">
                  {held.map((row) => {
                    const can = row.can ?? NO_ACTIONS;
                    const holderName = row.holder?.name ?? '';
                    const holder = row.holder ? personOf.get(row.holder.userId)?.member : undefined;
                    const own = !!me && row.holder?.userId === me;
                    const items: MenuItem[] = [];
                    if (can.give) items.push({ label: 'Give to…', onSelect: () => setOpen({ kind: 'give', row }) });
                    if (can.release) items.push({ label: 'Release', danger: true, onSelect: () => setOpen({ kind: 'release', row }) });
                    const due = row.updatesDue ?? 0;
                    const wait = waitPill(row, now);
                    const times = [row.since ? `since ${clock(row.since)}` : '', holder?.shift ? `ends ${clock(holder.shift.plannedEndAt)}` : '', row.holder?.isTemporary ? 'Temporary' : '', due > 0 ? `${due} ${due === 1 ? 'update' : 'updates'} due` : ''].filter(Boolean).join(' · ');
                    return (
                      <li key={row.profileId} data-held={row.profileId} aria-label={`${row.name}, held`} title={own ? undefined : `Held by ${holderName}`} className={cn(card, 'relative flex min-w-0 flex-col gap-3 p-4', own && 'hover:bg-surface-2')}>
                        <div className="flex min-w-0 items-center gap-2">
                          <p className="flex min-w-0 flex-1 items-center gap-2 text-sm font-semibold text-ink">
                            {own ? (
                              <Link href={profileWorkHref(row.profileId)} aria-label={`Open ${row.name} in My Work`} className={cn('min-w-0 truncate rounded after:absolute after:inset-0 after:rounded-2xl', ring)}>
                                {row.name}
                              </Link>
                            ) : (
                              <span className="min-w-0 truncate">{row.name}</span>
                            )}
                            {own && <span className={cn(pill, 'h-5 bg-chip-done-bg px-2 text-[11px] text-chip-done-ink')}>You</span>}
                          </p>
                          <span data-wait={wait ? 'waiting' : 'clear'} className={cn(pill, wait ? 'bg-chip-warn-bg text-chip-warn-ink' : 'bg-surface text-ink-2')}>
                            {wait ?? COVER_TEXT.clear}
                          </span>
                          {can.take && (
                            <Button type="button" variant="outline" className={cn(tall, 'relative z-10 shrink-0 px-3')} disabled={takeOver.isPending} aria-label={`Take over ${row.name}`} onClick={() => take(row)}>
                              Take over
                            </Button>
                          )}
                          {items.length > 0 && (
                            <span className="relative z-10 shrink-0">
                              <RowMenu label={`More for ${row.name}`} items={items} />
                            </span>
                          )}
                        </div>
                        <div className="flex min-w-0 items-center gap-3">
                          <Initials name={holderName} />
                          <div className="min-w-0">
                            <p className="truncate text-[13px] font-medium text-ink">{holderName}</p>
                            {times && <p className="truncate text-[12px] text-ink-2">{times}</p>}
                          </div>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>
          )}

          <div className={cn('grid items-start gap-4', lead && 'lg:grid-cols-2')}>
            {(free.length > 0 || !filtering) && (
              <section id="board-free" data-section="free" aria-labelledby="board-free-title" className={cn(card, 'flex scroll-mt-6 flex-col gap-2 p-4')}>
                <SectionHead id="board-free-title" text={COVER_TEXT.free} hint={COVER_TEXT.freeHint} />
                {data.profiles.length === 0 ? (
                  <p className="px-1 py-3 text-sm text-ink-2">{LIVE_TEXT.noProfiles}</p>
                ) : free.length === 0 ? (
                  <p className="px-1 py-3 text-sm text-ink-2">{BOARD_TEXT.allHeld}</p>
                ) : (
                  <ul aria-label="Free profiles" className="flex flex-col">
                    {free.map((row) => {
                      const can = row.can ?? NO_ACTIONS;
                      const giveFirst = !can.take && can.give;
                      const items: MenuItem[] = [];
                      if (can.give && !giveFirst) items.push({ label: 'Give to…', onSelect: () => setOpen({ kind: 'give', row }) });
                      if (can.temporary) items.push({ label: 'Temporary access', onSelect: () => setOpen({ kind: 'temporary', row }) });
                      return (
                        <li key={row.profileId} data-free={row.profileId} className="flex min-h-14 items-center gap-2 border-b border-line px-1 py-2 last:border-b-0">
                          <span className="min-w-0 flex-1 text-sm break-words text-ink">{row.name}</span>
                          {can.take && (
                            <Button type="button" variant="outline" className={cn(tall, 'text-brand')} disabled={takeOver.isPending} aria-label={`Take ${row.name}`} onClick={() => take(row)}>
                              Take
                            </Button>
                          )}
                          {giveFirst && (
                            <Button type="button" variant="outline" className={tall} aria-label={`Give ${row.name} to…`} onClick={() => setOpen({ kind: 'give', row })}>
                              Give to…
                            </Button>
                          )}
                          {items.length > 0 && <RowMenu label={`More for ${row.name}`} items={items} />}
                        </li>
                      );
                    })}
                  </ul>
                )}
              </section>
            )}

            {lead && (onShiftShown.length > 0 || awayShown.length > 0 || !filtering) && (
              <section id="board-people" data-section="people" aria-labelledby="board-people-title" className={cn(card, 'flex scroll-mt-6 flex-col gap-2 p-4')}>
                <SectionHead id="board-people-title" text={COVER_TEXT.people} hint={COVER_TEXT.peopleHint} />
                {onShiftShown.length === 0 && awayShown.length === 0 ? (
                  <p className="px-1 py-3 text-sm text-ink-2">{LIVE_TEXT.nobodyOnShift}</p>
                ) : (
                  <ul aria-label={COVER_TEXT.people} className="flex flex-col px-1">
                    {onShiftShown.map(({ person, holds }) => personRow(person, 'on', holds))}
                    {awayShown.filter(isRostered).map((p) => personRow(p, 'not-started'))}
                    {awayShown.filter((p) => !isRostered(p)).map((p) => personRow(p, 'off'))}
                  </ul>
                )}
              </section>
            )}
          </div>
        </>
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
