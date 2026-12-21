import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, describe, expect, it, vi } from 'vitest';
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: () => undefined, replace: (to: string) => window.history.replaceState(null, '', to) }) }));
import { chipLabel, collapsedText, orderLine, orderTitle, panelLine1, panelLine2, splitByOrder, waitingText, type OrderRow, type WaitingOrder } from '../src/lib/work/orders';
import { rowAmount, rowFullName } from '../src/lib/work/sidebar';
import { orderAddedText, type Item, type ProjectView, type Side, type WorkEvent } from '../src/lib/work/v2';
vi.mock('../src/lib/auth/session', async (orig) => ({ ...(await orig<typeof import('../src/lib/auth/session')>()), useSession: () => ({ user: { id: 'me' } }) }));

// T-272 / ADR 0060 §2.6: order chips, folded old orders, the title and the Orders list.

const T = (n: number) => `2026-12-0${n}T10:00:00.000Z`;
const it_ = (id: string, at: string, orderId: string | null, body = id): Item => ({
  id, kind: 'WORK_UPDATE', fromSide: 'OPERATION', body, readyToShare: false, status: null, statusChangedAt: null, openedByReceiver: true, orderId,
  createdAt: at, createdBy: { id: 'u', fullName: 'U' }, owner: null, attachments: [], mine: false, canSetStatus: false, canTakeOver: false, canCancel: false,
});
const view = (items: Item[], events: WorkEvent[] = []): ProjectView =>
  ({
    project: { id: 'p1', orderNumber: 'FO1842', clientName: 'Acme', profileName: 'saa_pro', name: 'Acme | saa_pro | $400', status: 'WIP', dueAt: null, operationTeam: 'Ops', salesTeam: 'Sales' },
    mySide: 'SALES', readOnly: false, issueOpen: false, nextMeeting: null, lastEventId: '5', syncedAt: T(5), items, events,
  }) as ProjectView;
const order = (over: Partial<OrderRow>): OrderRow => ({
  id: 'o1', kamOrderId: 'FO1842', status: 'DELIVERED', startDate: '2026-11-01T00:00:00.000Z', deadlineAt: '2026-11-20T12:00:00.000Z', valueCents: 15000,
  instructionUrl: 'https://example.test/sheet-1', deliveredBy: 'Code Crafters', deliveredAt: '2026-11-20T08:00:00.000Z', messageCount: 8, isCurrent: false, ...over,
});
const OLD = order({});
const CUR = order({ id: 'o2', kamOrderId: 'FO2210', status: 'WIP', startDate: '2026-12-03T00:00:00.000Z', deadlineAt: '2026-12-10T12:00:00.000Z', valueCents: 25000, instructionUrl: null, deliveredBy: null, deliveredAt: null, messageCount: 1, isCurrent: true });

describe('order wording', () => {
  it('chips, order line, folded block, title and panel lines follow the wording page', () => {
    expect(chipLabel(OLD)).toBe('#FO1842 Delivered');
    expect(chipLabel(CUR)).toBe('#FO2210 WIP current');
    expect(orderLine(CUR, false)).toBe('New order #FO2210 · started 3 Dec · due 10 Dec · $250');
    expect(orderLine(OLD, true)).toBe('Order #FO1842 · started 1 Nov · due 20 Nov · $150');
    expect(orderLine({ ...CUR, deadlineAt: null }, false)).toBe('New order #FO2210 · started 3 Dec · no due date · $250');
    expect(collapsedText(OLD, 8)).toBe('8 messages on #FO1842 · Delivered 20 Nov');
    expect(collapsedText(OLD, 1)).toBe('1 message on #FO1842 · Delivered 20 Nov');
    expect(collapsedText({ ...OLD, status: 'CANCELLED', deliveredAt: null }, 8)).toBe('8 messages on #FO1842 · Cancelled');
    expect(panelLine1(OLD)).toBe('#FO1842 · Delivered · $150');
    expect(panelLine2(CUR)).toBe('Started 3 Dec · due 10 Dec');
    const p = view([]).project;
    expect(orderTitle(p, [OLD, CUR], 'x')).toBe('Acme | saa_pro | $250');
    expect(orderTitle(p, [OLD, { ...CUR, valueCents: null }], 'x')).toBe('Acme | saa_pro');
    expect(orderTitle(p, undefined, 'Acme | saa_pro | $400')).toBe('Acme | saa_pro | $400');
  });

  it('cuts the thread where the order changes and keeps item events with the item', () => {
    const ev: WorkEvent = { id: '1', itemId: 'a', type: 'POSTED', meta: null, at: T(1), actor: null };
    const runs = splitByOrder(view([it_('a', T(1), 'o1'), it_('b', T(2), 'o1'), it_('c', T(4), 'o2'), it_('d', T(5), null)], [ev]), [OLD, CUR]);
    expect(runs.map((r) => [r.order?.id, r.items.map((i) => i.id)])).toEqual([['o1', ['a', 'b']], ['o2', ['c', 'd']]]);
    expect(runs[0].events).toEqual([ev]);
  });
});

// The ORDER_ADDED event of the current order, as the backend writes it (value in cents as text).
const ADDED: WorkEvent = {
  id: '3', itemId: null, type: 'ORDER_ADDED', orderId: 'o2', at: T(3), actor: null,
  meta: { orderId: 'o2', orderNumber: 'FO2210', startDate: '2026-12-03T00:00:00.000Z', deadlineAt: '2026-12-10T12:00:00.000Z', valueCents: '25000', by: 'job' },
};

describe('order line and row title', () => {
  it('words the ORDER_ADDED event as the order line', () => {
    expect(orderAddedText(ADDED)).toBe('New order #FO2210 · started 3 Dec · due 10 Dec · $250');
    expect(orderAddedText({ ...ADDED, meta: { ...ADDED.meta, deadlineAt: null, valueCents: null } })).toBe('New order #FO2210 · started 3 Dec · no due date');
  });

  it('puts the current order value in the list row title', () => {
    const p = { clientName: 'Acme', profileName: 'saa_pro', name: null, orderNumber: null, amountCents: 40000 };
    expect(rowFullName({ ...p, orderValueCents: 25000 })).toBe('Acme | saa_pro | $250');
    expect(rowFullName({ ...p, orderValueCents: null })).toBe('Acme | saa_pro');
    expect(rowAmount({ amountCents: 40000 })).toBe('$400');
  });

  it('words the waiting-order banner', () => {
    expect(waitingText({ orderNumber: 'FO2301', missing: ['Amount', 'Instruction Sheet'] })).toBe('New order #FO2301 is waiting. Fill these in the KAM sheet first: Amount, Instruction Sheet');
  });
});

describe('project pane with orders', () => {
  afterEach(() => cleanup());

  const mount = async (orders: OrderRow[] | 'fail', items: Item[], opts: { events?: WorkEvent[]; waiting?: WaitingOrder[]; mySide?: Side | null } = {}) => {
    vi.resetModules();
    vi.doMock('../src/lib/update-sheet/files', () => ({ uploadAttachment: vi.fn(), openAttachment: vi.fn() }));
    const v = { ...view(items, opts.events ?? []), mySide: opts.mySide === undefined ? 'SALES' : opts.mySide } as ProjectView;
    const request = vi.fn(async (path: string) => {
      if (path.endsWith('/orders')) {
        if (orders === 'fail') throw new Error('PrismaClientKnownRequestError: boom');
        return { orders, totalValueCents: 40000, ...(opts.waiting ? { waiting: opts.waiting } : {}) };
      }
      if (path.includes('/history')) return { items: items.filter((i) => path.includes(`orderId=${i.orderId}`)), events: [], hasOlder: false, olderCursor: null, hasNewer: false, newerCursor: null };
      if (path === '/work/quick-phrases') return { SALES: [], OPERATION: [] };
      if (path.includes('/changes')) return { ...v, items: [], events: [], removedItemIds: [], hasMore: false };
      if (path === '/notifications/read-item') return { count: 0 };
      return v;
    });
    vi.doMock('../src/lib/api', () => ({ api: { request, requestFull: async (p: string) => ({ data: await request(p), meta: { nextCursor: null } }) } }));
    const { ProjectPane } = await import('../src/components/work/work-project');
    Element.prototype.scrollIntoView = () => {};
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <ProjectPane projectId="p1" focusId={null} notify={vi.fn()} offline={false} onBack={() => {}} />
      </QueryClientProvider>,
    );
    return request;
  };
  const ITEMS = [it_('a', T(1), 'o1', 'Old first'), it_('b', T(2), 'o1', 'Old second'), it_('c', T(4), 'o2', 'New message')];

  it('shows a chip per order, the current order value in the title and old orders folded', async () => {
    await mount([OLD, CUR], ITEMS, { events: [ADDED] });
    const chips = within(await screen.findByRole('group', { name: 'Orders' }));
    expect(chips.getAllByRole('button').map((b) => b.textContent)).toEqual(['All', '#FO1842 Delivered', '#FO2210 WIP current']);
    expect(chips.getByRole('button', { name: 'All' }).getAttribute('aria-pressed')).toBe('true');
    expect(chips.getByRole('button', { name: '#FO1842 Delivered' }).getAttribute('title')).toBe("Show only this order's messages");
    expect(screen.getByRole('heading', { level: 2 }).textContent).toBe('Acme || saa_pro');

    // The Delivered order is folded; the current one is open under its order line, drawn once from its event.
    expect(screen.getAllByText(/New order #FO2210/)).toHaveLength(1);
    expect(screen.queryByText(/^Order #FO2210/)).toBeNull();
    expect(screen.queryByText('Old first')).toBeNull();
    expect(screen.getByText('New message')).toBeTruthy();
    expect(screen.getByText('New order #FO2210 · started 3 Dec · due 10 Dec · $250')).toBeTruthy();
    const fold = screen.getByRole('button', { name: '8 messages on #FO1842 · Delivered 20 Nov · Show' });

    fireEvent.click(fold);
    expect(screen.getByText('Old first')).toBeTruthy();
    expect(screen.getByText('Order #FO1842 · started 1 Nov · due 20 Nov · $150')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Hide' }));
    expect(screen.queryByText('Old first')).toBeNull();
  });

  it('an order with no event gets the plain "Order #" line, never a "New order" line from order data', async () => {
    await mount([OLD, CUR], ITEMS);
    await screen.findByRole('group', { name: 'Orders' });
    expect(screen.getByText('Order #FO2210 · started 3 Dec · due 10 Dec · $250')).toBeTruthy();
    expect(screen.queryByText(/New order #/)).toBeNull();
  });

  it('shows the waiting-order banner to Sales', async () => {
    await mount([OLD, CUR], ITEMS, { waiting: [{ orderNumber: 'FO2301', missing: ['Amount', 'Instruction Sheet'] }] });
    expect((await screen.findByRole('status')).textContent).toBe('New order #FO2301 is waiting. Fill these in the KAM sheet first: Amount, Instruction Sheet');
  });

  it('shows no banner to Operation or when nothing waits', async () => {
    await mount([OLD, CUR], ITEMS, { waiting: [{ orderNumber: 'FO2301', missing: ['Amount'] }], mySide: 'OPERATION' });
    await screen.findByRole('group', { name: 'Orders' });
    expect(screen.queryByText(/is waiting/)).toBeNull();
    cleanup();
    await mount([OLD, CUR], ITEMS, { waiting: [] });
    await screen.findByRole('group', { name: 'Orders' });
    expect(screen.queryByText(/is waiting/)).toBeNull();
  });

  it('picking a chip shows only that order, All brings every order back', async () => {
    const request = await mount([OLD, CUR], ITEMS);
    fireEvent.click(await screen.findByRole('button', { name: '#FO1842 Delivered' }));
    await screen.findByText('Old first');
    expect(screen.getByText('Old second')).toBeTruthy();
    expect(screen.queryByText('New message')).toBeNull();
    expect(request).toHaveBeenCalledWith('/work/projects/p1/history?orderId=o1');
    expect(screen.getByRole('button', { name: '#FO1842 Delivered' }).getAttribute('aria-pressed')).toBe('true');

    fireEvent.click(screen.getByRole('button', { name: 'All' }));
    await screen.findByText('New message');
    expect(screen.queryByText('Old first')).toBeNull();
  });

  it('lists the orders in the Project panel', async () => {
    await mount([OLD, CUR], ITEMS);
    // T-320: Orders sits behind Details.
    fireEvent.click(await screen.findByRole('button', { name: /Details/ }));
    const heading = await screen.findByText('Orders', { selector: 'summary' });
    const panel = within(heading.closest('details') as HTMLElement);
    expect(panel.getByText('#FO1842 · Delivered · $150')).toBeTruthy();
    expect(panel.getByText('Started 1 Nov · due 20 Nov')).toBeTruthy();
    expect(panel.getByText('#FO2210 · WIP · $250')).toBeTruthy();
    expect(panel.getAllByText('Current')).toHaveLength(1);
    expect(panel.getByRole('link', { name: 'Instruction sheet' }).getAttribute('href')).toBe('https://example.test/sheet-1');
    expect(panel.getByText('Delivered by Code Crafters')).toBeTruthy();
    expect(panel.getByText('Project total: $400')).toBeTruthy();
  });

  it('one order: no chips and the thread as before', async () => {
    await mount([{ ...CUR, id: 'o1' }], ITEMS.slice(0, 2));
    await screen.findByText('Old first');
    fireEvent.click(await screen.findByRole('button', { name: /Details/ }));
    await screen.findByText('Orders', { selector: 'summary' });
    expect(screen.queryByRole('group', { name: 'Orders' })).toBeNull();
    expect(screen.queryByText(/messages on/)).toBeNull();
    expect(screen.getByRole('heading', { level: 2 }).textContent).toBe('Acme || saa_pro');
  });

  it('a failed orders request shows the plain thread and no technical text', async () => {
    const request = await mount('fail', ITEMS);
    await screen.findByText('Old first');
    await waitFor(() => expect(request).toHaveBeenCalledWith('/work/projects/p1/orders'));
    expect(screen.getByText('New message')).toBeTruthy();
    expect(screen.queryByRole('group', { name: 'Orders' })).toBeNull();
    expect(document.body.textContent).not.toMatch(/Prisma|boom|Error/);
    expect(screen.getByRole('heading', { level: 2 }).textContent).toBe('Acme || saa_pro');
  });
});
