'use client';

import Link from 'next/link';
import { useThreadHref } from '@/lib/work/thread-link';
import { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Chip } from '@/components/ui/display';
import { useNow } from '@/components/work/ticket-card';
import { onWorkNotice } from '@/lib/realtime/work-notice';
import { cn } from '@/lib/utils';
import { onListSync } from '@/lib/work/paging';
import {
  MY_TICKET_LIST_KEY,
  ageIsRed,
  ageText,
  fetchMyTicketList,
  myTicketListKey,
  rowPreview,
  ticketRowTitle,
  type MyTicketList,
  type MyTicketRow,
  type TicketScopeRole,
} from '@/lib/work/ops-thread';

// T-329: the tickets block, first on My dashboard of a Member, a Lead and a Manager. It reads GET /work/my-tickets, the
// same answer as the My tickets page, and its number is that answer's "waiting on me" count: the sidebar badge
// (GET /work/counts myTickets), the block and the page cannot disagree. T-339 / ADR 0073: only what waits on us, so
// the second line no longer counts the threads waiting on the other side; a Manager also has Team | Mine.

const ring = 'focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-accent-bar/35';
export const BLOCK_ROWS = 5;
const TITLE: Record<TicketScopeRole, string> = { MEMBER: 'My tickets', LEAD: 'Team tickets', MANAGER: 'All teams tickets' };

function BlockRow({ row, role, now }: { row: MyTicketRow; role: TicketScopeRole; now: number }) {
  const toThread = useThreadHref();
  const red = ageIsRed(row.openedAt, now);
  // T-333: the open Client issue's text, or the thread's latest message.
  const text = rowPreview(row).text;
  return (
    <li data-ticket-row={row.id} className="border-b border-line last:border-b-0">
      <Link href={toThread(row.projectId, row.itemId)} aria-label={`Open ${row.name}, ${ticketRowTitle(row)}`} className={cn('flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2.5 hover:bg-surface', ring)}>
        <span className="min-w-0 basis-52 flex-1">
          <span className="block truncate text-[14px] font-semibold text-ink">{ticketRowTitle(row)}</span>
          <span className="block truncate text-[13px] text-ink-2">
            {text}
            {role === 'LEAD' && <span data-assignee> · {row.assignee?.name ?? 'Not assigned'}</span>}
            {role === 'MANAGER' && row.team?.name && <span data-team> · {row.team.name}</span>}
          </span>
        </span>
        <Chip tone={row.type === 'CLIENT_ISSUE' ? 'danger' : 'neutral'}>{row.name}</Chip>
        <span data-age className={cn('shrink-0 text-[12px] tabular-nums', red ? 'font-semibold text-chip-danger-ink' : 'text-ink-3')}>
          open {ageText(row.openedAt, now)}
        </span>
        <span className="inline-flex h-7 shrink-0 items-center rounded-full bg-brand px-3 text-[13px] font-semibold text-white">Reply</span>
      </Link>
    </li>
  );
}

export function TicketsBlock({ role, fixedTeam = null }: { role: TicketScopeRole; /** A Manager reading one team's Lead view: the block is that team's. */ fixedTeam?: string | null }) {
  const qc = useQueryClient();
  const now = useNow();
  const [teamId, setTeamId] = useState<string | null>(fixedTeam);
  const [mine, setMine] = useState(false);
  const team = useQuery({ queryKey: myTicketListKey('WAITING_ON_ME', teamId), queryFn: () => fetchMyTicketList('WAITING_ON_ME', teamId), staleTime: 30_000, refetchInterval: 60_000, retry: false, placeholderData: (p) => p });
  const own = useQuery({ queryKey: myTicketListKey('WAITING_ON_ME', null, true), queryFn: () => fetchMyTicketList('WAITING_ON_ME', null, true), enabled: role === 'LEAD' || (role === 'MANAGER' && !fixedTeam), staleTime: 30_000, refetchInterval: 60_000, retry: false });
  useEffect(() => {
    const again = () => void qc.invalidateQueries({ queryKey: MY_TICKET_LIST_KEY });
    const offSync = onListSync(again);
    const offNotice = onWorkNotice(again);
    return () => {
      offSync();
      offNotice();
    };
  }, [qc]);

  const ok = (d: MyTicketList | undefined): d is MyTicketList => !!d && typeof d === 'object' && !!d.counts && Array.isArray(d.rows);
  const teamData = ok(team.data) ? team.data : undefined;
  const ownData = ok(own.data) ? own.data : undefined;
  const shownData = role !== 'MEMBER' && mine ? ownData : teamData;
  const n = teamData?.counts.waitingOnMe ?? 0;
  const over12 = teamData ? teamData.rows.filter((r) => ageIsRed(r.openedAt, now)).length : 0;
  const rows = (shownData?.rows ?? []).slice(0, BLOCK_ROWS);
  const teams = teamData?.teams ?? [];
  const second = role === 'MEMBER' ? '' : `${over12} over 12h`;

  return (
    <section id="my-tickets" aria-labelledby="tickets-block-heading" data-tickets-block className="scroll-mt-6 space-y-2">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2 id="tickets-block-heading" className="text-lg font-semibold text-ink">
          {TITLE[role]} <span data-tickets-count className="font-sans text-base tabular-nums">{n}</span>
          {role === 'MEMBER' && <span className="font-sans text-[13px] font-medium text-ink-2"> (waiting on me)</span>}
        </h2>
        {teamData && second && (
          <p data-tickets-second className="text-[13px] text-ink-2">
            {second}
          </p>
        )}
      </div>
      {role !== 'MEMBER' && (
        <div className="flex flex-wrap items-center gap-2">
          {(role === 'LEAD' || !fixedTeam) && (
            <div role="radiogroup" aria-label="Tickets shown" className="flex gap-1.5">
              {[
                { on: !mine, label: 'Team', count: n, set: () => setMine(false) },
                { on: mine, label: 'Mine', count: ownData?.counts.waitingOnMe, set: () => setMine(true) },
              ].map((c) => (
                <button
                  key={c.label}
                  type="button"
                  role="radio"
                  aria-checked={c.on}
                  onClick={c.set}
                  className={cn('inline-flex h-7 items-center gap-1 rounded-full border px-2.5 text-[12px]', ring, c.on ? 'border-ink bg-brand-soft font-medium text-brand' : 'border-line bg-paper text-ink-2 hover:text-ink')}
                >
                  {c.label}
                  {typeof c.count === 'number' && <span className="tabular-nums">{c.count}</span>}
                </button>
              ))}
            </div>
          )}
          {role === 'MANAGER' && !fixedTeam && teams.length > 1 && (
            <label className="flex items-center gap-2 text-[12px] text-ink-2">
              Team
              <select value={teamId ?? ''} onChange={(e) => setTeamId(e.target.value || null)} className={cn('h-7 rounded-md border border-input bg-background px-2 text-[13px] text-ink', ring)}>
                <option value="">All teams</option>
                {teams.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>
      )}
      {team.isLoading ? (
        <p className="rounded-xl bg-paper shadow-card px-4 py-3 text-sm text-ink-2">Loading…</p>
      ) : !teamData ? (
        <p role="alert" className="rounded-xl bg-paper shadow-card px-4 py-3 text-sm text-ink-2">
          The tickets could not be loaded.{' '}
          <button type="button" onClick={() => void team.refetch()} className="underline">
            Retry
          </button>
        </p>
      ) : rows.length === 0 ? (
        <p data-empty-line className="rounded-xl bg-paper shadow-card px-4 py-3 text-sm text-ink-2">
          No tickets waiting on you
        </p>
      ) : (
        <ul className="overflow-hidden rounded-xl bg-paper shadow-card">
          {rows.map((r) => (
            <BlockRow key={r.id} row={r} role={role} now={now} />
          ))}
        </ul>
      )}
      {teamData && (
        <Link href="/my-work" className={cn('inline-block rounded text-[13px] font-medium text-brand underline-offset-4 hover:underline', ring)}>
          All my tickets →
        </Link>
      )}
    </section>
  );
}
