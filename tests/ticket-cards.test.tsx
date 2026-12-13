import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// T-301 (v4 wording 3.2, 3.3): the ticket card's state line and red state, Resolve for the owner only, the grey
// ticket lines, and the live refetch on ticket.opened, ticket.closed and sla.alert.

const request = vi.fn();
vi.mock('../src/lib/api', () => ({
  ApiError: class ApiError extends Error {
    constructor(
      public status: number,
      message: string,
    ) {
      super(message);
    }
  },
  api: { request: (...a: unknown[]) => request(...a) },
}));
vi.mock('../src/lib/auth/session', () => ({ useSession: () => ({ user: { id: 'me' } }) }));

import { ApiError } from '../src/lib/api';
import { ItemTicket, ItemTicketState, MyTicketCount, OpenTickets, TicketCard, TicketsProvider, ownsTicket } from '../src/components/work/ticket-card';
import { durationText, resolveError, ticketLogLine, ticketState, type Ticket } from '../src/lib/work/tickets';
import { invalidateHolderChange, invalidateTicketChange, isTicketLive } from '../src/lib/realtime/holder-events';
import type { WorkEvent } from '../src/lib/work/v2';

const T0 = Date.parse('2026-12-07T10:00:00.000Z');
const MIN = 60_000;
const iso = (ms: number) => new Date(ms).toISOString();

const ticket = (over: Partial<Ticket> = {}): Ticket => ({
  id: 't1', projectId: 'p1', projectName: 'Harbor', orderId: 'o1', itemId: 'i1', type: 'REQUEST_INFO', name: 'Request info', ownerSide: 'SALES', status: 'OPEN',
  openedAt: iso(T0), ageMinutes: 12, dueAt: iso(T0 + 180 * MIN), minutesLeft: 168, late: false, closedAt: null,
  owner: { userId: 'me', name: 'Nadia', via: 'HOLDER' }, ownerLine: 'Owner: Nadia', ...over,
});
const ev = (type: string, meta: Record<string, unknown>, over: Partial<WorkEvent> = {}): WorkEvent =>
  ({ id: type, itemId: 'i1', type, meta, at: iso(T0), actor: null, ...over }) as unknown as WorkEvent;

const wrap = (ui: React.ReactNode, qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })) => render(<QueryClientProvider client={qc}>{ui}</QueryClientProvider>);

beforeEach(() => {
  request.mockReset();
  vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
  vi.setSystemTime(T0 + 12 * MIN);
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('time left', () => {
  const timing = { openedAt: iso(T0), dueAt: iso(T0 + 180 * MIN) };

  it('formats durations like the log lines', () => {
    expect([durationText(12), durationText(60), durationText(168), durationText(720)]).toEqual(['12 min', '1 h', '2 h 48 min', '12 h']);
  });

  it('reads "Open · 12 min · 2 h 48 min left" before the reminder time', () => {
    expect(ticketState(timing, T0 + 12 * MIN)).toEqual({ text: 'Open · 12 min · 2 h 48 min left', late: false, closed: false });
  });

  it('is late with "late by" after the reminder time, and stays late once the reminder fired', () => {
    expect(ticketState(timing, T0 + 200 * MIN)).toEqual({ text: 'Open · 3 h 20 min · late by 20 min', late: true, closed: false });
    // The server moved dueAt on to the escalation; the reminder's own time keeps the card late.
    const moved = { openedAt: iso(T0), dueAt: iso(T0 + 720 * MIN), remindedAt: iso(T0 + 180 * MIN) };
    expect(ticketState(moved, T0 + 200 * MIN)).toEqual({ text: 'Open · 3 h 20 min · late by 20 min', late: true, closed: false });
  });

  it('reads "Closed · 25 min" when closed', () => {
    expect(ticketState({ ...timing, closedAt: iso(T0 + 25 * MIN) }, T0 + 999 * MIN)).toEqual({ text: 'Closed · 25 min', late: false, closed: true });
  });

  it('the card turns red by its own 30 s timer, without a refetch', () => {
    vi.setSystemTime(T0 + 179 * MIN + 45_000);
    render(<TicketCard timing={timing} ownerLine="Owner: Nadia" />);
    const line = screen.getByText('Open · 2 h 59 min · 1 min left');
    expect(line.className).not.toContain('text-chip-danger-ink');
    act(() => {
      vi.advanceTimersByTime(30_000);
    });
    const late = screen.getByText('Open · 3 h · late by 0 min');
    expect(late.className).toContain('text-chip-danger-ink');
    expect(late.getAttribute('data-ticket-state')).toBe('late');
    expect(request).not.toHaveBeenCalled();
  });
});

describe('Resolve', () => {
  it('belongs to the current owner: by the owner on the ticket, or by /tickets/mine', () => {
    expect(ownsTicket(ticket(), 'me', new Set())).toBe(true);
    expect(ownsTicket(ticket({ owner: { userId: 'u2', name: 'Rakib', via: 'HOLDER' } }), 'me', new Set())).toBe(false);
    expect(ownsTicket(ticket({ owner: null }), 'me', new Set(['t1']))).toBe(true);
    expect(ownsTicket(ticket({ owner: { userId: null, name: null, via: 'SALES_LEAD' } }), null, new Set())).toBe(false);
  });

  it('is hidden for a non-owner, with each owner line shown', () => {
    for (const ownerLine of ['Owner: Rakib', 'Owner: Sales Lead · nobody holds wx_a', 'Owner: Ops Lead · not assigned']) {
      render(<TicketCard timing={{ openedAt: iso(T0), dueAt: iso(T0 + 180 * MIN) }} ownerLine={ownerLine} canResolve={false} onResolve={() => {}} />);
      expect(screen.getByText(ownerLine)).toBeTruthy();
      expect(screen.queryByRole('button', { name: 'Resolve' })).toBeNull();
      cleanup();
    }
  });

  const serve = (tickets: Ticket[], mine: Ticket[] = []) =>
    request.mockImplementation(async (path: string, init?: { method?: string }) => {
      if (path === '/tickets/projects/p1') return { tickets };
      if (path === '/tickets/mine') return { tickets: mine, counts: { mine: mine.length, team: 0 } };
      if (path === '/tickets/t1/resolve' && init?.method === 'POST') return { ...tickets[0], status: 'CLOSED', closedAt: iso(T0 + 25 * MIN) };
      throw new Error(`unexpected ${path}`);
    });

  it('the owner presses Resolve: POST /tickets/{id}/resolve, then the chip reads Closed', async () => {
    serve([ticket()]);
    wrap(
      <TicketsProvider projectId="p1">
        <ItemTicketState itemId="i1" events={[]} />
        <ItemTicket itemId="i1" events={[]} />
      </TicketsProvider>,
    );
    const button = await waitFor(() => screen.getByRole('button', { name: 'Resolve' }));
    // ADR 0079: one chip; the full state and the owner on hover, no second card.
    const chip = screen.getByText('Open · 12 min');
    expect(chip.getAttribute('title')).toBe('Open · 12 min · 2 h 48 min left\nOwner: Nadia');
    expect(screen.queryByText('Owner: Nadia')).toBeNull();
    fireEvent.click(button);
    await waitFor(() => expect(screen.getByText('Closed')).toBeTruthy());
    expect(request).toHaveBeenCalledWith('/tickets/t1/resolve', { method: 'POST' });
    expect(screen.queryByRole('button', { name: 'Resolve' })).toBeNull();
  });

  it('someone else sees only the chip, without Resolve; /tickets/mine can still name the owner', async () => {
    const theirs = ticket({ owner: { userId: 'u2', name: 'Rakib', via: 'HOLDER' }, ownerLine: 'Owner: Rakib' });
    serve([theirs]);
    wrap(
      <TicketsProvider projectId="p1">
        <ItemTicketState itemId="i1" events={[]} />
        <ItemTicket itemId="i1" events={[]} />
      </TicketsProvider>,
    );
    await waitFor(() => expect(screen.getByText('Open · 12 min').getAttribute('title')).toContain('Owner: Rakib'));
    expect(screen.queryByRole('button', { name: 'Resolve' })).toBeNull();
    expect(document.querySelector('[data-ticket-card]')).toBeNull();
    cleanup();

    const noOwner = ticket({ owner: null, ownerLine: null });
    serve([noOwner], [noOwner]);
    wrap(
      <TicketsProvider projectId="p1">
        <ItemTicket itemId="i1" events={[]} />
      </TicketsProvider>,
    );
    await waitFor(() => screen.getByRole('button', { name: 'Resolve' }));
  });

  it('a refused Resolve shows a friendly line', async () => {
    request.mockImplementation(async (path: string) => {
      if (path === '/tickets/projects/p1') return { tickets: [ticket()] };
      if (path === '/tickets/mine') return { tickets: [], counts: { mine: 0, team: 0 } };
      throw new ApiError(409, 'This ticket is already closed.');
    });
    wrap(
      <TicketsProvider projectId="p1">
        <ItemTicket itemId="i1" events={[]} />
      </TicketsProvider>,
    );
    fireEvent.click(await waitFor(() => screen.getByRole('button', { name: 'Resolve' })));
    await waitFor(() => expect(screen.getByRole('alert').textContent).toBe('This ticket is already closed.'));
    expect(resolveError(new Error('ECONNRESET at socket'))).toBe("Couldn't resolve the ticket. Try again.");
  });

  it('a closed ticket reads from the item events, with no list at all', () => {
    const events = [ev('TICKET_OPENED', {}), ev('TICKET_CLOSED', { afterMinutes: 25 }, { at: iso(T0 + 25 * MIN + 20_000) })];
    render(
      <>
        <ItemTicketState itemId="i1" events={events} />
        <ItemTicket itemId="i1" events={events} />
      </>,
    );
    expect(screen.getByText('Closed').getAttribute('title')).toBe('Closed after 25 min');
    expect(screen.queryByRole('button', { name: 'Resolve' })).toBeNull();
  });
});

describe('Project panel and counts', () => {
  it('lists the open tickets under "Open tickets", or says "No open tickets."', async () => {
    request.mockResolvedValue({ tickets: [ticket()] });
    wrap(<OpenTickets projectId="p1" />);
    await waitFor(() => screen.getByText('Request info'));
    expect(screen.getByText(/^Open tickets/)).toBeTruthy();
    expect(screen.getByText('Open · 12 min · 2 h 48 min left')).toBeTruthy();
    cleanup();
    request.mockResolvedValue({ tickets: [] });
    wrap(<OpenTickets projectId="p1" />);
    await waitFor(() => screen.getByText('No open tickets.'));
  });

  it('the My Work count reads /tickets/mine', async () => {
    request.mockResolvedValue({ tickets: [], counts: { mine: 3, team: 7 } });
    wrap(<MyTicketCount />);
    await waitFor(() => expect(document.querySelector('[data-my-tickets]')?.textContent).toBe('Open tickets 3 · Team 7'));
    expect(request).toHaveBeenCalledWith('/tickets/mine');
  });
});

describe('ticket log lines', () => {
  it("uses the server's line as written", () => {
    expect(ticketLogLine(ev('TICKET_CLOSED', { line: 'Ticket closed by Nadia · 25 min' }))).toBe('Ticket closed by Nadia · 25 min');
    expect(ticketLogLine(ev('TICKET_REMINDER', { line: 'Reminder sent to Nadia · 3 h' }))).toBe('Reminder sent to Nadia · 3 h');
    expect(ticketLogLine(ev('TICKET_ESCALATED', { line: 'Escalated to Sales Lead · 12 h' }))).toBe('Escalated to Sales Lead · 12 h');
  });

  it('builds the same wording when the line is missing', () => {
    expect(ticketLogLine(ev('TICKET_CLOSED', { by: 'Nadia', afterMinutes: 25 }))).toBe('Ticket closed by Nadia · 25 min');
    expect(ticketLogLine(ev('TICKET_REMINDER', { toName: 'Nadia', hours: 3 }))).toBe('Reminder sent to Nadia · 3 h');
    expect(ticketLogLine(ev('TICKET_ESCALATED', { toRole: 'SALES_LEAD', hours: 12 }))).toBe('Escalated to Sales Lead · 12 h');
    expect(ticketLogLine(ev('TICKET_OPENED', { type: 'REQUEST_INFO', ownerName: 'Nadia' }))).toBe('Request info ticket opened for Nadia');
    expect(ticketLogLine(ev('TICKET_MOVED', { toName: 'Rakib' }))).toBe('Ticket moved to Rakib');
    expect(ticketLogLine(ev('STATUS_CHANGED', { to: 'DONE' }))).toBeNull();
  });
});

describe('live events', () => {
  const keysOf = (run: (qc: QueryClient) => void) => {
    const qc = new QueryClient();
    const spy = vi.spyOn(qc, 'invalidateQueries');
    run(qc);
    return spy.mock.calls.map((c) => JSON.stringify(c[0]?.queryKey));
  };

  it('ticket.opened, ticket.closed and sla.alert are ticket events', () => {
    expect(['ticket.opened', 'ticket.closed', 'sla.alert', 'assignment.changed'].map(isTicketLive)).toEqual([true, true, true, true]);
    expect(['work_changed', 'message', undefined].map(isTicketLive)).toEqual([false, false, false]);
  });

  it('a ticket event refetches the tickets (cards and counts) and the menu counts', () => {
    const keys = keysOf(invalidateTicketChange);
    expect(keys).toContain(JSON.stringify(['tickets']));
    expect(keys).toContain(JSON.stringify(['work', 'counts']));
  });

  it('a holder change refetches the tickets too, since the owner follows the holder', () => {
    expect(keysOf(invalidateHolderChange)).toContain(JSON.stringify(['tickets']));
  });

  it('the ["tickets"] key covers the project list and /tickets/mine', async () => {
    vi.useRealTimers();
    request.mockImplementation(async (path: string) => (path === '/tickets/mine' ? { tickets: [], counts: { mine: 1, team: 0 } } : { tickets: [] }));
    const qc = new QueryClient();
    wrap(
      <>
        <OpenTickets projectId="p1" />
        <MyTicketCount />
      </>,
      qc,
    );
    await waitFor(() => expect(request).toHaveBeenCalledTimes(2));
    act(() => invalidateTicketChange(qc));
    await waitFor(() => expect(request.mock.calls.map((c) => c[0]).sort()).toEqual(['/tickets/mine', '/tickets/mine', '/tickets/projects/p1', '/tickets/projects/p1']));
  });
});
