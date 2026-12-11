'use client';

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { buttonVariants } from '@/components/ui/button';
import { useSession } from '@/lib/auth/session';
import { emitWorkNotice } from '@/lib/realtime/work-notice';
import { cn } from '@/lib/utils';
import {
  MY_TICKETS_KEY,
  durationText,
  fetchMyTickets,
  fetchProjectTickets,
  invalidateTickets,
  projectTicketsKey,
  resolveError,
  resolveTicket,
  ticketFromEvents,
  ticketState,
  type Ticket,
  type TicketTiming,
} from '@/lib/work/tickets';
import { ageIsRed, ageText } from '@/lib/work/ops-thread';
import type { WorkEvent } from '@/lib/work/v2';

// T-301 (v4 wording 3.2): the ticket card on a bubble, the Project panel's "Open tickets" and the ticket counts.

const FOCUS = 'focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-accent-bar/35';
const TICK_MS = 30_000;

/** The clock of the time-left lines: one light timer, no refetch. */
export function useNow(everyMs = TICK_MS): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), everyMs);
    return () => clearInterval(t);
  }, [everyMs]);
  return now;
}

/** "Open · 12 min · 2 h 48 min left", red with "late by" after the reminder time, or "Closed · 25 min". */
export function TicketStateLine({ timing, closedText }: { timing: TicketTiming; closedText?: string }) {
  const now = useNow();
  const s = ticketState(timing, now);
  return (
    <p data-ticket-state={s.closed ? 'closed' : s.late ? 'late' : 'open'} className={cn('text-[12px] font-medium', s.late ? 'text-chip-danger-ink' : 'text-ink-2')}>
      {s.closed && closedText ? closedText : s.text}
    </p>
  );
}

/** The card under a ticket bubble's text: state and time left, the owner, and Resolve for the current owner only. */
export function TicketCard({
  timing,
  closedText,
  ownerLine,
  canResolve = false,
  busy = false,
  error = null,
  onResolve,
}: {
  timing: TicketTiming;
  closedText?: string;
  ownerLine?: string | null;
  canResolve?: boolean;
  busy?: boolean;
  error?: string | null;
  onResolve?: () => void;
}) {
  const closed = !!timing.closedAt;
  return (
    <div data-ticket-card className="mt-2 border-t border-line pt-2">
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <div className="min-w-0">
          <TicketStateLine timing={timing} closedText={closedText} />
          {!closed && ownerLine && <p className="text-[12px] text-ink-2">{ownerLine}</p>}
        </div>
        {!closed && canResolve && onResolve && (
          <button type="button" disabled={busy} onClick={onResolve} className={cn(buttonVariants({ variant: 'outline', size: 'sm' }), 'shrink-0')}>
            {busy ? 'Resolving…' : 'Resolve'}
          </button>
        )}
      </div>
      {error && (
        <p role="alert" className="mt-1 text-[12px] text-chip-danger-ink">
          {error}
        </p>
      )}
    </div>
  );
}

type TicketsCtx = {
  byItem: Map<string, Ticket>;
  /** Tickets this person closed here, until the thread brings the closing line. */
  closed: Map<string, Ticket>;
  canResolve: (t: Ticket) => boolean;
  resolve: (t: Ticket) => void;
  busyId: string | null;
  errors: Record<string, string>;
};
const Ctx = createContext<TicketsCtx | null>(null);

/** Resolve is for the current owner: the server names the owner, and /tickets/mine is the fallback. */
export const ownsTicket = (t: Ticket, meId: string | null, mineIds: ReadonlySet<string>): boolean => (!!meId && t.owner?.userId === meId) || mineIds.has(t.id);

export const useProjectTickets = (projectId: string) => useQuery({ queryKey: projectTicketsKey(projectId), queryFn: () => fetchProjectTickets(projectId), staleTime: 60_000 });
export const useMyTickets = (enabled = true) => useQuery({ queryKey: MY_TICKETS_KEY, queryFn: fetchMyTickets, staleTime: 60_000, enabled });

/** Loads the open project's tickets once for every bubble under it. */
export function TicketsProvider({ projectId, children }: { projectId: string; children: React.ReactNode }) {
  const qc = useQueryClient();
  const { user } = useSession();
  const meId = user?.id ?? null;
  const project = useProjectTickets(projectId);
  const mine = useMyTickets();
  const [closed, setClosed] = useState<Map<string, Ticket>>(() => new Map());
  const [busyId, setBusyId] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});

  const byItem = useMemo(() => new Map((project.data?.tickets ?? []).filter((t) => t.itemId).map((t) => [t.itemId as string, t])), [project.data]);
  const mineIds = useMemo(() => new Set((mine.data?.tickets ?? []).map((t) => t.id)), [mine.data]);
  const canResolve = useCallback((t: Ticket) => ownsTicket(t, meId, mineIds), [meId, mineIds]);
  const resolve = useCallback(
    (t: Ticket) => {
      setBusyId(t.id);
      setErrors((e) => ({ ...e, [t.id]: '' }));
      resolveTicket(t.id)
        .then((done) => {
          if (t.itemId) setClosed((m) => new Map(m).set(t.itemId as string, { ...t, ...done, closedAt: done?.closedAt ?? new Date().toISOString() }));
          invalidateTickets(qc);
          // The open project pulls its changes, so the closing line shows.
          emitWorkNotice(projectId, false);
        })
        .catch((err: unknown) => {
          setErrors((e) => ({ ...e, [t.id]: resolveError(err) }));
          // Someone else may have closed it or taken the profile: read the tickets again.
          invalidateTickets(qc);
        })
        .finally(() => setBusyId(null));
    },
    [qc, projectId],
  );
  const value = useMemo(() => ({ byItem, closed, canResolve, resolve, busyId, errors }), [byItem, closed, canResolve, resolve, busyId, errors]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

/**
 * The ticket of one bubble (Request info, Client issue, Client wants update, Request delivery). Open tickets come
 * from the project's list; a closed one is read from the item's own log events. Nothing when the item has no ticket.
 */
export function ItemTicket({ itemId, events }: { itemId: string; events: WorkEvent[] }) {
  const ctx = useContext(Ctx);
  const ev = ticketFromEvents(events);
  const done = ctx?.closed.get(itemId);
  const open = ctx?.byItem.get(itemId);
  // ADR 0079: the header chip carries the state, the time and (on hover) the owner. Under the text only what
  // someone can do is left: Resolve for the owner, and its error.
  if (ev.closedAt || done || !open || !ctx) return null;
  const error = ctx.errors[open.id] || null;
  if (!ctx.canResolve(open) && !error) return null;
  const busy = ctx.busyId === open.id;
  return (
    <div data-ticket-card className="mt-2 flex flex-wrap items-center justify-end gap-2">
      {error && (
        <p role="alert" className="mr-auto text-[12px] text-chip-danger-ink">
          {error}
        </p>
      )}
      {ctx.canResolve(open) && (
        <button type="button" disabled={busy} onClick={() => ctx.resolve(open)} className={cn(buttonVariants({ variant: 'outline', size: 'sm' }), 'shrink-0')}>
          {busy ? 'Resolving…' : 'Resolve'}
        </button>
      )}
    </div>
  );
}

/**
 * T-326: the state of a ticket bubble, as one small chip in the bubble's header: "Open · 3 h" (red after 12 hours),
 * "Answered" when the owner's reply closed it, or "Closed". Nothing when the item has no ticket.
 */
export function ItemTicketState({ itemId, events }: { itemId: string; events: WorkEvent[] }) {
  const ctx = useContext(Ctx);
  const now = useNow();
  const ev = ticketFromEvents(events);
  const done = ctx?.closed.get(itemId);
  const open = ctx?.byItem.get(itemId);
  const chip = 'inline-flex h-[22px] shrink-0 items-center rounded-full px-2 text-[12px] font-medium whitespace-nowrap';
  if (ev.closedAt || done) {
    const answered = ev.answered && !done;
    const took = ev.closedMinutes !== null ? `Closed after ${durationText(ev.closedMinutes)}` : undefined;
    return (
      <span data-ticket-chip={answered ? 'answered' : 'closed'} title={took} className={cn(chip, answered ? 'bg-chip-done-bg text-chip-done-ink' : 'bg-subtle text-ink-2')}>
        {answered ? 'Answered' : 'Closed'}
      </span>
    );
  }
  const openedAt = open?.openedAt ?? ev.openedAt;
  if (!openedAt) return null;
  // ADR 0079: one chip instead of a second card: "Late" once past the reminder time; the full line and the owner on hover.
  const s = ticketState({ openedAt, dueAt: open?.dueAt ?? null, remindedAt: ev.remindedAt }, now);
  const red = s.late || ageIsRed(openedAt, now);
  return (
    <span
      data-ticket-chip="open"
      data-ticket-state={s.late ? 'late' : 'open'}
      title={[s.text, open?.ownerLine].filter(Boolean).join('\n')}
      className={cn(chip, red ? 'bg-chip-danger-bg text-chip-danger-ink' : 'bg-chip-warn-bg text-chip-warn-ink')}
    >
      {s.late ? 'Late' : 'Open'} · {ageText(openedAt, now)}
    </span>
  );
}

/** Project panel: the heading "Open tickets" with the list, or "No open tickets." Folded like the Orders list. */
export function OpenTickets({ projectId }: { projectId: string }) {
  const q = useProjectTickets(projectId);
  if (q.isLoading) return null;
  const tickets = q.data?.tickets ?? [];
  return (
    <details className="mt-2 rounded-lg bg-paper shadow-card">
      <summary className={cn('cursor-pointer px-3 py-2 font-serif text-[15px] font-semibold text-ink', FOCUS)}>
        Open tickets{tickets.length > 0 && <span className="ml-1.5 font-sans text-[13px] font-medium text-ink-2">{tickets.length}</span>}
      </summary>
      {q.isError ? (
        <p role="alert" className="border-t border-line px-3 py-2 text-[13px] text-ink-2">
          The tickets could not be loaded.{' '}
          <button type="button" onClick={() => void q.refetch()} className="underline">
            Retry
          </button>
        </p>
      ) : tickets.length === 0 ? (
        <p className="border-t border-line px-3 py-2 text-[13px] text-ink-2">No open tickets.</p>
      ) : (
        <ul className="divide-y divide-line border-t border-line">
          {tickets.map((t) => (
            <li key={t.id} className="px-3 py-2 text-[13px] text-ink">
              <p className="font-medium">{t.name}</p>
              <TicketStateLine timing={{ openedAt: t.openedAt, dueAt: t.dueAt }} />
              {t.ownerLine && <p className="text-xs text-ink-2">{t.ownerLine}</p>}
            </li>
          ))}
        </ul>
      )}
    </details>
  );
}

/** Home / My Work: "Open tickets <n>" from /tickets/mine, and the team's count for a Lead. Nothing at zero. */
export function MyTicketCount({ className }: { className?: string }) {
  const q = useMyTickets();
  const c = q.data?.counts;
  if (!c || (c.mine === 0 && c.team === 0)) return null;
  return (
    <p data-my-tickets className={cn('text-[13px] text-ink-2', className)}>
      Open tickets <span className="font-medium text-ink">{c.mine}</span>
      {c.team > 0 && (
        <>
          {' '}
          · Team <span className="font-medium text-ink">{c.team}</span>
        </>
      )}
    </p>
  );
}
