import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// T-306 (v4 wording 3.14, ADR 0062): the Sales desk Home cards (counts, zero state, member and Lead, who sees them),
// the Project panel's Work stage line, the Request delivery bubble and the live refetch.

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
vi.mock('next/link', () => ({ default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => <a href={href} {...rest}>{children}</a> }));

import { ApiError } from '../src/lib/api';
import { SalesDeskCards, WorkStageSection } from '../src/components/work/sales-desk';
import { ItemBubble, KIND_BUBBLE } from '../src/components/work/work-history';
import { TicketsProvider } from '../src/components/work/ticket-card';
import { PICKER_LABEL, PICKER_TYPES } from '../src/components/work/work-composer';
import { SALES_DESK_KEY, workStageKey, workStageLine, type DeskTicket, type SalesDesk, type WorkStage } from '../src/lib/work/sales-desk';
import { STAGE_CHANGED, invalidateHolderChange, invalidateStageChange, invalidateTicketChange } from '../src/lib/realtime/holder-events';
import type { Item, WorkEvent } from '../src/lib/work/v2';

const NOW = '2026-12-07T10:00:00.000Z';
const row = (over: Partial<DeskTicket> = {}): DeskTicket => ({
  id: 't1', type: 'REQUEST_INFO', name: 'Request info', openedAt: NOW, ageMinutes: 5, dueAt: null, minutesLeft: null, late: false,
  projectId: 'p1', orderId: 'o1', orderNumber: 'FO123', client: 'harbor_co', projectName: 'Harbor', profileName: 'AppCake', ...over,
});
const desk = (over: Partial<SalesDesk> = {}): SalesDesk => ({
  lead: false,
  heldProfileIds: ['pr1'],
  counts: { requestsFromOps: 2, clientUpdatesDue: 1, meetingsToday: 1, readyToDeliver: 3 },
  requestsFromOps: [row(), row({ id: 't2', projectId: 'p2', projectName: 'Orchid', itemId: 'i9' })],
  clientUpdatesDue: [row({ id: 't3', type: 'CLIENT_UPDATE_DUE', name: 'Client update due' })],
  meetingsToday: [{ id: 'm1', projectId: 'p3', orderId: null, scheduledAt: NOW, note: 'Kick-off', link: null, client: 'c', projectName: 'Maple', profileName: 'CodeNest' }],
  readyToDeliver: [row({ id: 't4' }), row({ id: 't5' }), row({ id: 't6' })],
  ...over,
});
const ZERO = desk({ heldProfileIds: [], counts: { requestsFromOps: 0, clientUpdatesDue: 0, meetingsToday: 0, readyToDeliver: 0 }, requestsFromOps: [], clientUpdatesDue: [], meetingsToday: [], readyToDeliver: [] });

const serve = (answers: Record<string, unknown>) =>
  request.mockImplementation(async (path: string) => {
    const a = answers[path];
    if (a instanceof Error) throw a;
    if (a === undefined) throw new Error(`unexpected ${path}`);
    return a;
  });
const wrap = (ui: React.ReactNode, qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })) => render(<QueryClientProvider client={qc}>{ui}</QueryClientProvider>);
const card = (label: string) => document.querySelector(`[data-desk-card="${label}"]`) as HTMLElement;
const countOf = (label: string) => card(label).querySelector('span')?.textContent;

beforeEach(() => {
  request.mockReset();
});
afterEach(cleanup);

describe('Sales desk Home cards', () => {
  it('shows the four cards and Open tickets with their counts (member)', async () => {
    serve({ '/work/sales-desk': desk(), '/tickets/mine': { tickets: [], counts: { mine: 4, team: 0 } } });
    wrap(<SalesDeskCards />);
    await waitFor(() => expect(card('Requests from Ops')).toBeTruthy());
    expect(['Requests from Ops', 'Client updates due', 'Meetings today', 'Ready to deliver'].map(countOf)).toEqual(['2', '1', '1', '3']);
    await waitFor(() => expect(countOf('Open tickets')).toBe('4'));
    expect(screen.getByText('Your profiles')).toBeTruthy();
    expect(screen.queryByText(/^Team /)).toBeNull();
    expect(screen.getByLabelText('Sales desk').getAttribute('data-desk-scope')).toBe('mine');
  });

  it("a Lead sees the team's numbers and the team's open tickets", async () => {
    serve({ '/work/sales-desk': desk({ lead: true }), '/tickets/mine': { tickets: [], counts: { mine: 1, team: 7 } } });
    wrap(<SalesDeskCards />);
    await waitFor(() => expect(screen.getByText('Your team')).toBeTruthy());
    await waitFor(() => expect(screen.getByText('Team 7')).toBeTruthy());
    expect(screen.getByLabelText('Sales desk').getAttribute('data-desk-scope')).toBe('team');
  });

  it('shows zeros and an empty list when nothing waits', async () => {
    serve({ '/work/sales-desk': ZERO, '/tickets/mine': { tickets: [], counts: { mine: 0, team: 0 } } });
    wrap(<SalesDeskCards />);
    await waitFor(() => expect(card('Ready to deliver')).toBeTruthy());
    expect(['Requests from Ops', 'Client updates due', 'Meetings today', 'Ready to deliver', 'Open tickets'].map(countOf)).toEqual(['0', '0', '0', '0', '0']);
    fireEvent.click(card('Ready to deliver'));
    expect(screen.getByText('Nothing here now.')).toBeTruthy();
  });

  it('a card opens its list and a row opens the project on the item', async () => {
    serve({ '/work/sales-desk': desk(), '/tickets/mine': { tickets: [], counts: { mine: 0, team: 0 } } });
    wrap(<SalesDeskCards />);
    await waitFor(() => expect(card('Requests from Ops')).toBeTruthy());
    fireEvent.click(card('Requests from Ops'));
    const list = screen.getByRole('region', { name: 'Requests from Ops' });
    const links = within(list).getAllByRole('link');
    expect(links.map((a) => a.getAttribute('href'))).toEqual(['/my-work?project=p1', '/my-work?project=p2&item=i9']);
    expect(within(list).getByText('Orchid')).toBeTruthy();
    expect(card('Requests from Ops').getAttribute('aria-expanded')).toBe('true');
    // Another card swaps the list; the same card again closes it.
    fireEvent.click(card('Meetings today'));
    expect(within(screen.getByRole('region', { name: 'Meetings today' })).getByText('Maple')).toBeTruthy();
    fireEvent.click(card('Meetings today'));
    expect(screen.queryByRole('region', { name: 'Meetings today' })).toBeNull();
  });

  it('shows nothing to a person who is not Sales (403), and asks for no tickets', async () => {
    serve({ '/work/sales-desk': new ApiError(403, 'Only Sales can see this.') });
    const { container } = wrap(<SalesDeskCards />);
    await waitFor(() => expect(request).toHaveBeenCalledWith('/work/sales-desk'));
    await waitFor(() => expect(container.textContent).toBe(''));
    expect(screen.queryByText('Only Sales can see this.')).toBeNull();
  });

  it('says what to do when the cards cannot load, without technical text', async () => {
    serve({ '/work/sales-desk': new ApiError(500, 'ECONNRESET at pg'), '/tickets/mine': { tickets: [], counts: { mine: 0, team: 0 } } });
    wrap(<SalesDeskCards />);
    await waitFor(() => expect(screen.getByRole('alert').textContent).toContain('Could not load this page. Reload to try again.'));
    expect(screen.queryByText(/ECONNRESET/)).toBeNull();
  });
});

describe('Project panel: Work stage', () => {
  const stage = (over: Partial<WorkStage> = {}): WorkStage => ({ orderId: 'o1', orderNumber: 'FO123', stage: 'IN_PROGRESS', stageLabel: 'In progress', progress: 60, deadlineAt: '2026-12-10T12:00:00.000Z', assignee: { id: 'u1', name: 'Rahim' }, ...over });

  it('builds the line for an assigned and a not assigned order', () => {
    expect(workStageLine(stage())).toBe('In progress · 60% · Rahim');
    expect(workStageLine(stage({ stage: 'TODO', stageLabel: 'To do', progress: 0, assignee: null }))).toBe('To do · not assigned yet');
    expect(workStageLine(stage({ line: 'QC · 100% · Salma' }))).toBe('QC · 100% · Salma');
  });

  it('shows the heading, the line, the internal deadline and the open tickets', async () => {
    serve({ '/work/projects/p1/work-stage': { projectId: 'p1', workStage: stage(), openTickets: 2 } });
    wrap(<WorkStageSection projectId="p1" />);
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Work stage' })).toBeTruthy());
    expect(screen.getByText('In progress · 60% · Rahim')).toBeTruthy();
    expect(screen.getByText('Internal deadline 10 Dec · Open tickets 2')).toBeTruthy();
  });

  it('shows "not assigned yet" when nobody has the order', async () => {
    serve({ '/work/projects/p1/work-stage': { projectId: 'p1', workStage: stage({ stageLabel: 'To do', progress: 0, assignee: null, deadlineAt: null }), openTickets: 0 } });
    wrap(<WorkStageSection projectId="p1" />);
    await waitFor(() => expect(screen.getByText('To do · not assigned yet')).toBeTruthy());
    expect(screen.getByText('No internal deadline · Open tickets 0')).toBeTruthy();
  });

  it('shows nothing with no current order or for a project the person may not open', async () => {
    serve({ '/work/projects/p1/work-stage': { projectId: 'p1', workStage: null, openTickets: 0 }, '/work/projects/p2/work-stage': new ApiError(404, 'Project not found') });
    const a = wrap(<WorkStageSection projectId="p1" />);
    await waitFor(() => expect(request).toHaveBeenCalledWith('/work/projects/p1/work-stage'));
    const b = wrap(<WorkStageSection projectId="p2" />);
    await waitFor(() => expect(request).toHaveBeenCalledWith('/work/projects/p2/work-stage'));
    await waitFor(() => expect(a.container.textContent + b.container.textContent).toBe(''));
  });
});

describe('Request delivery bubble (ADR 0062)', () => {
  const item = {
    id: 'i1', kind: 'REQUEST_DELIVERY', fromSide: 'OPERATION', body: 'FO123 passed QC.', readyToShare: false, status: null, statusChangedAt: null, openedByReceiver: true,
    createdAt: NOW, createdBy: { id: 'u1', fullName: 'Rahim Ops' }, owner: null, attachments: [], mine: false, canSetStatus: false, canTakeOver: false, canCancel: false,
  } as Item;
  const actions = { onStatus: vi.fn(), onTakeOver: vi.fn(), onCancel: vi.fn() };

  it('has the title "Request delivery", the Ops side and its ticket card', async () => {
    serve({
      '/tickets/projects/p1': {
        tickets: [{ id: 't1', projectId: 'p1', projectName: 'Harbor', orderId: 'o1', itemId: 'i1', type: 'REQUEST_DELIVERY', name: 'Request delivery', ownerSide: 'SALES', status: 'OPEN', openedAt: NOW, ageMinutes: 1, dueAt: null, minutesLeft: null, late: false, closedAt: null, owner: { userId: 'me', name: 'Nadia', via: 'HOLDER' }, ownerLine: 'Owner: Nadia' }],
      },
      '/tickets/mine': { tickets: [], counts: { mine: 0, team: 0 } },
    });
    wrap(
      <TicketsProvider projectId="p1">
        <ItemBubble item={item} events={[] as WorkEvent[]} mySide="SALES" first actions={actions} />
      </TicketsProvider>,
    );
    expect(screen.getByText('Request delivery')).toBeTruthy();
    expect(screen.getByText(/· Operation/)).toBeTruthy();
    expect(screen.getByText('FO123 passed QC.')).toBeTruthy();
    expect(document.querySelector('[data-kind="REQUEST_DELIVERY"]')).toBeTruthy();
    await waitFor(() => expect(document.querySelector('[data-ticket-card]')).toBeTruthy());
    expect(screen.getByText('Owner: Nadia')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Resolve' })).toBeTruthy();
  });

  it('is not in the type picker of either side', () => {
    expect(KIND_BUBBLE.REQUEST_DELIVERY?.title).toBe('Request delivery');
    expect([...PICKER_TYPES.SALES, ...PICKER_TYPES.OPERATION].map(String)).not.toContain('REQUEST_DELIVERY');
    expect(Object.values(PICKER_LABEL)).not.toContain('Request delivery');
  });
});

describe('live refetch', () => {
  const spy = () => {
    const qc = new QueryClient();
    const calls: unknown[] = [];
    vi.spyOn(qc, 'invalidateQueries').mockImplementation(async (f?: { queryKey?: unknown }) => void calls.push(f?.queryKey));
    const hit = () => calls.some((k) => JSON.stringify(k) === JSON.stringify(SALES_DESK_KEY)) && calls.some((k) => JSON.stringify(k) === JSON.stringify(['work', 'work-stage']));
    return { qc, hit };
  };

  it('stage.changed, ticket and assignment events and holder.changed refetch the cards and the Work stage line', () => {
    expect(STAGE_CHANGED).toBe('stage.changed');
    for (const run of [invalidateStageChange, invalidateTicketChange, invalidateHolderChange]) {
      const { qc, hit } = spy();
      run(qc);
      expect(hit()).toBe(true);
    }
    expect(workStageKey('p1').slice(0, 2)).toEqual(['work', 'work-stage']);
  });
});
