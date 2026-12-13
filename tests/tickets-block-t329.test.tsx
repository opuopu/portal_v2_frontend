import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// T-329: the tickets block on My dashboard. Its number is the My tickets answer's "waiting on me" count, which is also
// what GET /work/counts myTickets returns (backend test), so the block, the badge and the page agree for each role.

vi.mock('next/link', () => ({ default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => <a href={href} {...rest}>{children}</a> }));
vi.mock('../src/lib/api', async () => {
  const { ApiError } = await vi.importActual<typeof import('../src/lib/api/client')>('../src/lib/api/client');
  return { ApiError, api: { request: vi.fn() } };
});

import { TicketsBlock } from '../src/components/ops/tickets-block';
import { MyTicketsList } from '../src/components/work/my-tickets-list';
import { api } from '../src/lib/api';

const request = api.request as unknown as ReturnType<typeof vi.fn>;
const wrap = (ui: React.ReactNode) => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{ui}</QueryClientProvider>);
const HOUR = 3_600_000;
const row = (id: string, extra: Record<string, unknown> = {}) => ({
  id, type: 'NO_DAILY_LOG', name: 'No daily log', bucket: 'WAITING_ON_US', waitingOn: 'OPERATION', qc: false, openedAt: new Date(Date.now() - 2 * HOUR).toISOString(), ageMinutes: 120, dueAt: null,
  projectId: 'p1', orderId: 'o1', itemId: null, orderNumber: 'FO1', client: 'john_doe', projectName: 'AppCake', profileName: 'dev', stage: 'IN_PROGRESS', stageLabel: 'In progress', progress: 10,
  deadlineAt: null, late: false, assignee: { id: 'u1', name: 'Rakib' }, team: { id: 't1', name: 'Crafters' }, lastMessage: { text: 'Client wants a change', byId: 'u9', byName: 'Sana', at: '2026-12-10T00:00:00Z' }, ...extra,
});
const answer = (role: string, n: number, over: Record<string, unknown> = {}) => ({
  role, filter: 'WAITING_ON_ME', counts: { waitingOnMe: n, clear: 0 },
  teams: [{ id: 't1', name: 'Crafters' }, { id: 't2', name: 'Pixel' }],
  rows: Array.from({ length: n }, (_, i) => row(`k${i}`, i === 0 ? { itemId: 'i7', openedAt: new Date(Date.now() - 20.5 * HOUR).toISOString() } : {})), ...over,
});
const serve = (role: string, n: number, mineN = 1) =>
  request.mockImplementation(async (raw?: string) => {
    const path = String(raw);
    if (path.includes('mine=1')) return answer(role, mineN);
    if (path.includes('teamId=t2')) return answer(role, 1);
    return answer(role, n);
  });

beforeEach(() => request.mockReset());
afterEach(cleanup);

describe('tickets block', () => {
  for (const [role, title] of [['MEMBER', 'My tickets'], ['LEAD', 'Team tickets'], ['MANAGER', 'All teams tickets']] as const) {
    it(`${role}: shows the same number as the My tickets page, the five oldest rows and the all-tickets link`, async () => {
      serve(role, 7);
      wrap(<TicketsBlock role={role} />);
      const head = await screen.findByRole('heading', { level: 2, name: new RegExp(`^${title}`) });
      await waitFor(() => expect(document.querySelectorAll('[data-ticket-row]').length).toBe(5));
      const block = document.querySelector('[data-tickets-count]') as HTMLElement;
      expect(block.textContent).toBe('7');
      expect(head.textContent).toContain('7');
      // The page of the same role reads the same answer: its "Waiting on me" chip carries the same number.
      cleanup();
      wrap(<MyTicketsList selected={null} onOpen={() => undefined} />);
      await waitFor(() => expect(screen.getByRole('radio', { name: /^Waiting on me/ }).getAttribute('aria-label')).toBe('Waiting on me 7'));
      expect(request.mock.calls.every(([p]) => String(p).startsWith('/work/my-tickets?filter='))).toBe(true);
    });
  }

  it('T-339: counts only what waits on us; a Lead and a Manager see what is over 12h', async () => {
    serve('MEMBER', 3);
    wrap(<TicketsBlock role="MEMBER" />);
    await waitFor(() => expect(document.querySelector('[data-tickets-count]')?.textContent).toBe('3'));
    expect(document.querySelector('[data-tickets-second]')).toBeNull();
    expect(screen.queryByText(/waiting on Sales/)).toBeNull();
    cleanup();
    serve('LEAD', 3);
    wrap(<TicketsBlock role="LEAD" />);
    expect((await screen.findByText('1 over 12h')).textContent).toBeTruthy();
  });

  it('opens the exact message, shows the assignee for a Lead and the team for a Manager', async () => {
    serve('LEAD', 2);
    wrap(<TicketsBlock role="LEAD" />);
    await waitFor(() => expect(document.querySelector('[data-ticket-row="k0"]')).toBeTruthy());
    const first = document.querySelector('[data-ticket-row="k0"]') as HTMLElement;
    expect(within(first).getByRole('link', { name: /^Open No daily log/ }).getAttribute('href')).toBe('/thread/p1?item=i7&from=%2Fdashboard');
    expect(within(document.querySelector('[data-ticket-row="k1"]') as HTMLElement).getByRole('link').getAttribute('href')).toBe('/thread/p1?from=%2Fdashboard');
    expect(first.querySelector('[data-assignee]')?.textContent).toContain('Rakib');
    expect(first.querySelector('[data-age]')?.textContent).toBe('open 20 h');
    expect(first.querySelector('[data-age]')?.className).toContain('text-chip-danger-ink');
    expect(within(first).getByText('Reply')).toBeTruthy();
    cleanup();
    serve('MANAGER', 2);
    wrap(<TicketsBlock role="MANAGER" />);
    await waitFor(() => expect(document.querySelector('[data-team]')?.textContent).toContain('Crafters'));
  });

  it('gives a Lead the Team and Mine chips, and a Manager the team filter, from the same endpoint', async () => {
    serve('LEAD', 4, 1);
    wrap(<TicketsBlock role="LEAD" />);
    const mine = await screen.findByRole('radio', { name: /^Mine/ });
    await waitFor(() => expect(mine.textContent).toBe('Mine1'));
    fireEvent.click(mine);
    await waitFor(() => expect(document.querySelectorAll('[data-ticket-row]').length).toBe(1));
    // The headline number stays the team's one.
    expect(document.querySelector('[data-tickets-count]')?.textContent).toBe('4');
    cleanup();
    request.mockReset();
    serve('MANAGER', 4);
    wrap(<TicketsBlock role="MANAGER" />);
    // T-339: a Manager has Team | Mine too; Mine asks with mine=1 (orders assigned to them).
    const mgrMine = await screen.findByRole('radio', { name: /^Mine/ });
    await waitFor(() => expect(mgrMine.textContent).toBe('Mine1'));
    expect(request.mock.calls.map(([p]) => p)).toContain('/work/my-tickets?filter=WAITING_ON_ME&mine=1');
    fireEvent.change(await screen.findByLabelText('Team'), { target: { value: 't2' } });
    await waitFor(() => expect(request.mock.calls.map(([p]) => p)).toContain('/work/my-tickets?filter=WAITING_ON_ME&teamId=t2'));
  });

  it('is one line when nothing waits on the person', async () => {
    serve('MEMBER', 0);
    wrap(<TicketsBlock role="MEMBER" />);
    expect(await screen.findByText('No tickets waiting on you')).toBeTruthy();
  });
});
