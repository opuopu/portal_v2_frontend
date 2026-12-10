'use client';

import Link from 'next/link';
import { useState } from 'react';
import { SearchInput, Select } from '@/components/ui/controls';
import { Avatar, Chip } from '@/components/ui/display';
import { EmptyState } from '@/components/ui/feedback';
import { RowMenu } from '@/components/ui/menu';
import { PageHeader } from '@/components/ui/page';
import { liveError, LIVE_TEXT, plural, useShiftActions } from '@/lib/shifts';
import {
  AllowListDialog,
  BOARD_TEXT,
  boardPeople,
  MemberDialog,
  ProfileChip,
  ReleaseDialog,
  SectionTitle,
  shiftLine,
  TakeOverDialog,
  teamLine,
  type BoardData,
  type BoardRow,
  type Open,
} from './profiles-board';

// T-330 / ADR 0069 §1: the Profiles page of a Sales member ("My profiles"). Today it still shows the board the server
// sends for a member; live-profiles.tsx picks this page or the Lead page by role.

export function MyProfiles({ data }: { data: BoardData }) {
  const [open, setOpen] = useState<Open>(null);
  const [station, setStation] = useState('');
  const [query, setQuery] = useState('');
  const [error, setError] = useState<string | null>(null);
  const { takeOver } = useShiftActions();
  const me = data.viewer?.userId ?? null;

  // The filter exists only when the rows carry stations.
  const stations = Array.from(new Map(data.profiles.filter((p) => p.stationId && p.stationName).map((p) => [p.stationId as string, p.stationName as string])).entries());
  const q = query.trim().toLowerCase();
  const hit = (text: string) => !q || text.toLowerCase().includes(q);
  const inStation = (p: BoardRow) => !station || p.stationId === station;

  const people = boardPeople(data).sort((a, b) => Number(b.member.userId === me) - Number(a.member.userId === me) || a.member.name.localeCompare(b.member.name));
  const holdsOf = (userId: string) => data.profiles.filter((p) => p.holder?.userId === userId);
  const working = people.filter((p) => p.member.onShift || holdsOf(p.member.userId).length > 0);
  const away = people.filter((p) => !working.includes(p));
  const held = data.profiles.filter((p) => p.holder).length;
  const freeAll = data.profiles.filter((p) => !p.holder);

  // A card stays when the person matches (all their profiles shown) or one of their profiles does (only those shown).
  const cards = working
    .map((p) => {
      const holds = holdsOf(p.member.userId).filter(inStation);
      const byName = hit(p.member.name);
      return { person: p, byName, holds: byName ? holds : holds.filter((h) => hit(h.name)) };
    })
    .filter((c) => (c.byName && (!station || c.holds.length > 0)) || (!c.byName && c.holds.length > 0));
  const free = freeAll.filter((p) => inStation(p) && hit(p.name));
  const awayShown = station ? [] : away.filter((p) => hit(p.member.name));
  const filtering = !!q || !!station;
  const nothing = filtering && cards.length === 0 && free.length === 0 && awayShown.length === 0;

  const take = (row: BoardRow) => {
    setError(null);
    if (row.holder) return setOpen({ kind: 'take', row });
    takeOver.mutate(row.profileId, { onError: (e) => setError(liveError(e)) });
  };
  const allowFor = open?.kind === 'allow' ? people.find((p) => p.member.userId === open.member.userId) : undefined;
  const chip = (row: BoardRow) => <ProfileChip key={row.profileId} row={row} busy={takeOver.isPending} onTake={take} onOpen={setOpen} />;

  return (
    <div className="flex flex-col gap-5">
      <PageHeader title={BOARD_TEXT.title} subtitle={`${working.length} on shift · ${plural(held, 'profile')} held · ${freeAll.length} free`} />

      <div className="flex flex-wrap items-center gap-3">
        <div className="min-w-0 flex-1 basis-56 sm:max-w-sm">
          <SearchInput aria-label={BOARD_TEXT.search} placeholder={BOARD_TEXT.search} value={query} onChange={(e) => setQuery(e.target.value)} onClear={() => setQuery('')} />
        </div>
        {stations.length > 0 && (
          <label className="flex items-center gap-2 text-[13px] text-ink-2">
            Station
            <Select value={station} onChange={(e) => setStation(e.target.value)} className="w-44">
              <option value="">{LIVE_TEXT.allStations}</option>
              {stations.map(([id, name]) => (
                <option key={id} value={id}>
                  {name}
                </option>
              ))}
            </Select>
          </label>
        )}
      </div>

      {data.viewer?.canHold && !data.viewer.onShift && (
        <p className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 rounded-xl bg-paper shadow-card px-4 py-3 text-sm text-ink">
          <span className="min-w-0 flex-1 basis-56">{BOARD_TEXT.offShift}</span>
          <Link href="/start-shift" className="shrink-0 font-medium whitespace-nowrap text-brand hover:underline">
            Start shift
          </Link>
        </p>
      )}
      {error && (
        <p role="alert" className="rounded-xl bg-chip-danger-bg px-4 py-3 text-sm text-chip-danger-ink">
          {error}
        </p>
      )}

      {nothing ? (
        <div className="rounded-xl bg-paper shadow-card">
          <EmptyState text={BOARD_TEXT.noMatch} />
        </div>
      ) : (
        <>
          {(cards.length > 0 || !filtering) && (
            <section aria-labelledby="board-on-shift" className="flex flex-col gap-2">
              <SectionTitle id="board-on-shift" text="On shift" count={cards.length} />
              {cards.length === 0 ? (
                <p className="rounded-xl bg-paper shadow-card px-4 py-6 text-center text-sm text-ink-2">{LIVE_TEXT.nobodyOnShift}</p>
              ) : (
                <ul className="grid items-start gap-3 md:grid-cols-2 xl:grid-cols-3">
                  {cards.map(({ person, holds }) => {
                    const m = person.member;
                    return (
                      <li key={m.userId} aria-label={m.name} className="rounded-xl bg-paper shadow-card p-4">
                        <div className="flex items-start gap-3">
                          <Avatar name={m.name} size="lg" />
                          <div className="min-w-0 flex-1">
                            <p className="flex items-center gap-2 text-sm font-semibold text-ink">
                              <span className="min-w-0 break-words">{m.name}</span>
                              {m.userId === me && <Chip tone="done">You</Chip>}
                            </p>
                            {teamLine(person) && <p className="truncate text-[13px] text-ink-2">{teamLine(person)}</p>}
                            <p className="truncate text-[13px] text-ink-2">{m.onShift ? shiftLine(m) : 'Not on shift'}</p>
                          </div>
                          {person.canAllow && <RowMenu label={`More for ${m.name}`} items={[{ label: 'Allowed profiles', onSelect: () => setOpen({ kind: 'allow', member: m }) }]} />}
                        </div>
                        {holds.length === 0 ? (
                          <p className="mt-3 text-[13px] text-ink-2">{BOARD_TEXT.noHolds}</p>
                        ) : (
                          <ul aria-label={`Profiles ${m.name} holds`} className="mt-3 flex flex-col gap-1.5">
                            {holds.map(chip)}
                          </ul>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>
          )}

          {(free.length > 0 || !filtering) && (
            <section aria-labelledby="board-free" className="flex flex-col gap-2">
              <SectionTitle id="board-free" text="Free profiles" count={free.length} />
              {data.profiles.length === 0 ? (
                <div className="rounded-xl bg-paper shadow-card">
                  <EmptyState text={LIVE_TEXT.noProfiles} />
                </div>
              ) : free.length === 0 ? (
                <p className="rounded-xl bg-paper shadow-card px-4 py-6 text-center text-sm text-ink-2">{BOARD_TEXT.allHeld}</p>
              ) : (
                <ul aria-label="Free profiles" className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
                  {free.map(chip)}
                </ul>
              )}
            </section>
          )}

          {awayShown.length > 0 && (
            <section aria-labelledby="board-away" className="flex flex-col gap-2">
              <SectionTitle id="board-away" text="Not on shift" count={awayShown.length} />
              <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
                {awayShown.map((person) => (
                  <li key={person.member.userId} className="flex min-h-11 items-center gap-2 rounded-lg bg-paper shadow-card py-1 pr-1 pl-3">
                    <Avatar name={person.member.name} size="sm" />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm text-ink">{person.member.name}</span>
                      {teamLine(person) && <span className="block truncate text-[12px] text-ink-2">{teamLine(person)}</span>}
                    </span>
                    {person.canAllow && (
                      <RowMenu label={`More for ${person.member.name}`} items={[{ label: 'Allowed profiles', onSelect: () => setOpen({ kind: 'allow', member: person.member }) }]} />
                    )}
                  </li>
                ))}
              </ul>
            </section>
          )}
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
