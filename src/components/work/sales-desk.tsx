'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { ApiError } from '@/lib/api';
import { TicketStateLine, useMyTickets } from '@/components/work/ticket-card';
import { cn } from '@/lib/utils';
import {
  DESK_CARDS,
  SALES_DESK_KEY,
  deskRowHref,
  fetchSalesDesk,
  fetchWorkStage,
  isNotSales,
  workStageKey,
  workStageLine,
  type DeskCardKey,
  type DeskMeeting,
  type DeskTicket,
} from '@/lib/work/sales-desk';
import { clock, dayMonth } from '@/lib/work/v2';

// T-306 (v4 wording 3.14): the Sales desk Home cards and the Project panel's Work stage line.

const FOCUS = 'focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-accent-bar/35';
const LOAD_FAILED = 'Could not load this page. Reload to try again.';
type CardKey = DeskCardKey | 'openTickets';
type Row = { id: string; href: string; title: string; sub: string; ticket?: { openedAt: string; dueAt: string | null }; time?: string };

const subLine = (r: { orderNumber?: string | null; profileName?: string | null }) => [r.orderNumber ? `#${r.orderNumber}` : null, r.profileName].filter(Boolean).join(' · ');
const ticketRow = (t: DeskTicket): Row => ({
  id: t.id,
  href: deskRowHref(t.projectId, t.itemId),
  title: t.projectName || t.client || 'Project',
  sub: subLine(t),
  ticket: { openedAt: t.openedAt, dueAt: t.dueAt },
});
const meetingRow = (m: DeskMeeting): Row => ({ id: m.id, href: deskRowHref(m.projectId), title: m.projectName || m.client || 'Project', sub: [m.profileName, m.note].filter(Boolean).join(' · '), time: clock(m.scheduledAt) });

function Card({ label, count, extra, open, onToggle }: { label: string; count: number; extra?: string; open: boolean; onToggle: () => void }) {
  return (
    <button
      type="button"
      data-desk-card={label}
      aria-expanded={open}
      aria-label={`${label}: ${count}${extra ? `, ${extra}` : ''}`}
      onClick={onToggle}
      className={cn('flex min-w-[124px] flex-1 flex-col items-start rounded-lg border bg-paper px-3 py-2 text-left', open ? 'border-brand' : 'border-line', FOCUS)}
    >
      <span className={cn('font-serif text-[22px] leading-tight font-semibold', count > 0 ? 'text-ink' : 'text-ink-2')}>{count}</span>
      <span className="text-[13px] leading-snug text-ink-2">{label}</span>
      {extra && <span className="text-[12px] font-medium text-ink">{extra}</span>}
    </button>
  );
}

/**
 * Sales Home: Requests from Ops, Client updates due, Meetings today, Ready to deliver and Open tickets. A member sees
 * the profiles they hold, a Lead the team's. A card opens its list; a row opens the project. Nothing for a person the
 * server says is not Sales.
 */
export function SalesDeskCards() {
  const desk = useQuery({ queryKey: SALES_DESK_KEY, queryFn: fetchSalesDesk, staleTime: 60_000, retry: (count, e) => !(e instanceof ApiError) && count < 1 });
  const notSales = isNotSales(desk.error);
  const mine = useMyTickets(!notSales);
  const [open, setOpen] = useState<CardKey | null>(null);
  if (desk.isLoading || notSales) return null;
  if (desk.isError || !desk.data) {
    return (
      <p role="alert" className="shrink-0 border-b border-line bg-paper px-4 py-2 text-[13px] text-ink-2">
        {LOAD_FAILED}{' '}
        <button type="button" onClick={() => void desk.refetch()} className="underline">
          Retry
        </button>
      </p>
    );
  }
  const d = desk.data;
  const tickets = mine.data?.tickets ?? [];
  const counts = mine.data?.counts ?? { mine: 0, team: 0 };
  const rows: Row[] =
    open === null
      ? []
      : open === 'meetingsToday'
        ? (d.meetingsToday ?? []).map(meetingRow)
        : open === 'openTickets'
          ? tickets.map((t) => ({ id: t.id, href: deskRowHref(t.projectId, t.itemId), title: t.projectName || 'Project', sub: t.name, ticket: { openedAt: t.openedAt, dueAt: t.dueAt } }))
          : (d[open] ?? []).map(ticketRow);
  const openLabel = open === 'openTickets' ? 'Open tickets' : DESK_CARDS.find((c) => c.key === open)?.label;
  return (
    <section aria-label="Sales desk" data-desk-scope={d.lead ? 'team' : 'mine'} className="shrink-0 border-b border-line bg-paper">
      <p className="px-4 pt-2 text-[12px] text-ink-2">{d.lead ? 'Your team' : 'Your profiles'}</p>
      <div className="flex gap-2 overflow-x-auto px-4 py-2">
        {DESK_CARDS.map((c) => (
          <Card key={c.key} label={c.label} count={d.counts?.[c.key] ?? 0} open={open === c.key} onToggle={() => setOpen(open === c.key ? null : c.key)} />
        ))}
        <Card
          label="Open tickets"
          count={counts.mine}
          extra={d.lead || counts.team > 0 ? `Team ${counts.team}` : undefined}
          open={open === 'openTickets'}
          onToggle={() => setOpen(open === 'openTickets' ? null : 'openTickets')}
        />
      </div>
      {open && (
        <div role="region" aria-label={openLabel} className="max-h-48 overflow-y-auto border-t border-line">
          {rows.length === 0 ? (
            <p className="px-4 py-2 text-[13px] text-ink-2">Nothing here now.</p>
          ) : (
            <ul className="divide-y divide-line">
              {rows.map((r) => (
                <li key={r.id}>
                  <Link href={r.href} onClick={() => setOpen(null)} className={cn('flex flex-wrap items-center justify-between gap-x-3 gap-y-0.5 px-4 py-2 hover:bg-surface', FOCUS)}>
                    <span className="min-w-0">
                      <span className="block text-[13px] font-medium break-words text-ink">{r.title}</span>
                      {r.sub && <span className="block text-[12px] break-words text-ink-2">{r.sub}</span>}
                    </span>
                    {r.ticket && <TicketStateLine timing={r.ticket} />}
                    {r.time && <span className="text-[12px] font-medium text-ink-2">{r.time}</span>}
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </section>
  );
}

/**
 * Project panel: the heading "Work stage" with "<In progress> · <60>% · <name>" or "<To do> · not assigned yet", the
 * internal deadline and the count of open tickets. Nothing when the project has no current order.
 */
export function WorkStageSection({ projectId }: { projectId: string }) {
  const q = useQuery({ queryKey: workStageKey(projectId), queryFn: () => fetchWorkStage(projectId), staleTime: 60_000, retry: (count, e) => !(e instanceof ApiError) && count < 1 });
  if (q.isLoading) return null;
  if (q.isError) {
    // A project this person may not open is told by the project itself; the line stays quiet.
    if (q.error instanceof ApiError && (q.error.status === 403 || q.error.status === 404)) return null;
    return (
      <p role="alert" className="mt-2 rounded-lg border border-line bg-paper px-3 py-2 text-[13px] text-ink-2">
        The work stage could not be loaded.{' '}
        <button type="button" onClick={() => void q.refetch()} className="underline">
          Retry
        </button>
      </p>
    );
  }
  const s = q.data?.workStage;
  if (!s) return null;
  const deadline = s.internalDeadlineAt ?? s.deadlineAt;
  const openTickets = q.data?.openTickets ?? 0;
  return (
    <div data-work-stage className="mt-2 rounded-lg border border-line bg-paper px-3 py-2">
      <h3 className="font-serif text-[15px] font-semibold text-ink">Work stage</h3>
      <p className="text-[13px] break-words text-ink">{workStageLine(s)}</p>
      <p className="text-[12px] text-ink-2">
        {deadline ? `Internal deadline ${dayMonth(deadline)}` : 'No internal deadline'} · Open tickets {openTickets}
      </p>
    </div>
  );
}
