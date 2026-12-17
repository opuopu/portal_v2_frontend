import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, describe, expect, it, vi } from 'vitest';

// T-303, T-304: the Ops desk. Who sees it, the cards and New orders, the Assign dialog, the Board and a refused
// move, Needs attention, the QC checklist and Send back, and the live events that refetch it.

vi.mock('next/navigation', () => ({ usePathname: () => '/ops-desk' }));
vi.mock('../src/lib/auth/access', async (original) => ({ ...(await original<typeof import('../src/lib/auth/access')>()), useAccess: () => ({ data: { systemRole: 'USER', menu: [], toolPermissions: [], capabilities: {} }, isLoading: false, isSuccess: true }) }));
vi.mock('../src/lib/auth/session', () => ({ useSession: () => ({ status: 'authenticated', user: { id: 'me', name: 'Imran', teamName: 'Code Crafters' } }) }));
const probe = vi.hoisted(() => ({ request: vi.fn() }));
vi.mock('../src/lib/api', async (original) => ({ ...(await original<typeof import('../src/lib/api')>()), api: probe }));

import { Nav } from '../src/components/shell/nav';
import { OpsDeskScreen } from '../src/components/ops/ops-desk';
import { ApiError, type ApiClient } from '../src/lib/api';
import { OPS_DESK_KEY, deskError, lastLogText } from '../src/lib/ops/desk';
import { seesOpsDesk } from '../src/lib/auth/access';
import { invalidateOrderCreated, invalidateStageChange, invalidateTicketChange } from '../src/lib/realtime/holder-events';

type Opts = { method?: string; body?: Record<string, unknown> };
type Handler = (path: string, opts?: Opts) => unknown;
const fakeClient = (handler: Handler) => {
  const request = vi.fn(async (path: string, opts?: Opts) => handler(path, opts));
  return { client: { request } as unknown as ApiClient, request };
};
const newClient = () => new QueryClient({ defaultOptions: { queries: { retry: false } } });
const wrap = (ui: React.ReactNode) => render(<QueryClientProvider client={newClient()}>{ui}</QueryClientProvider>);
const writes = (request: ReturnType<typeof fakeClient>['request']) => request.mock.calls.filter(([, o]) => o?.method);
afterEach(() => {
  cleanup();
  probe.request.mockReset();
});

const order = (over: Record<string, unknown> = {}) => ({
  orderId: 'o1',
  projectId: 'p1',
  orderNumber: '2',
  client: 'acme_client',
  projectName: 'Acme site',
  profileName: 'StudioOne',
  teamId: 't1',
  deadlineAt: '2026-12-10T06:00:00.000Z',
  internalDeadlineAt: null,
  priority: null,
  instructionUrl: 'https://docs.example.com/sheet',
  risk: { code: 'DEADLINE_TODAY', label: 'Deadline today' },
  suggestion: null,
  ...over,
});
const members = [
  { id: 'u1', name: 'Rafi', activeOrders: 3, offToday: false, line: 'Rafi · 3 active orders' },
  { id: 'u2', name: 'Mitu', activeOrders: 1, offToday: true, line: 'Mitu · 1 active orders' },
];
const desk = (over: Record<string, unknown> = {}) => ({
  teams: ['t1'],
  backupFor: [],
  counts: { newOrders: 1, qcWaiting: 2, atRisk: 3 },
  newOrders: [order()],
  members: [{ teamId: 't1', members }],
  ...over,
});
const assignList = (over: Record<string, unknown> = {}) => ({
  orderId: 'o1',
  orderNumber: '2',
  teamId: 't1',
  teamName: 'Code Crafters',
  assignee: null,
  priority: null,
  internalDeadlineAt: null,
  defaultInternalDeadlineAt: '2026-12-09T12:00:00.000Z',
  suggestion: { userId: 'u1', name: 'Rafi', label: 'Assign to Rafi' },
  members,
  ...over,
});
const card = (over: Record<string, unknown> = {}) => ({ orderId: 'o5', projectId: 'p5', orderNumber: '1', client: 'beta_client', projectName: 'Beta', stage: 'IN_PROGRESS', assignee: { id: 'u1', name: 'Rafi' }, progress: 60, minutesSinceLastLog: 300, priority: 'MEDIUM', deadlineAt: null, ...over });
const board = () => ({
  teams: ['t1'],
  columns: [
    { stage: 'TODO', label: 'To do', cards: [card({ orderId: 'o4', client: 'new_client', stage: 'TODO', assignee: null, progress: 0, minutesSinceLastLog: null })] },
    { stage: 'IN_PROGRESS', label: 'In progress', cards: [card()] },
    { stage: 'WAITING_ON_SALES', label: 'Waiting on Sales', cards: [] },
    { stage: 'QC', label: 'QC', cards: [] },
    { stage: 'DELIVERY_REQUESTED', label: 'Delivery requested', cards: [] },
  ],
});
const attention = () => ({
  teams: ['t1'],
  orders: [
    {
      orderId: 'o7',
      projectId: 'p7',
      orderNumber: '3',
      client: 'late_client',
      projectName: 'Late one',
      stage: 'IN_PROGRESS',
      assignee: { id: 'u1', name: 'Rafi' },
      deadlineAt: null,
      reasons: [
        { code: 'LATE', label: 'Late' },
        { code: 'DEADLINE_TODAY', label: 'Deadline today' },
        { code: 'NO_LOG_48H', label: 'No log for 48 h' },
        { code: 'SALES_NOT_ANSWERING', label: 'Sales not answering' },
      ],
    },
  ],
});
const qcList = () => ({
  teams: ['t1'],
  checklist: [],
  orders: [{ orderId: 'o9', projectId: 'p9', orderNumber: '1', client: 'qc_client', projectName: 'QC one', assignee: { id: 'u1', name: 'Rafi' }, deadlineAt: null, submittedAt: '2026-12-07T04:00:00.000Z' }],
});

/** A desk server: reads answer from fixtures, writes go to `write` (default: an empty reply). */
const deskClient = (over: { desk?: unknown; write?: Handler } = {}) =>
  fakeClient((path, opts) => {
    if (opts?.method) return over.write ? over.write(path, opts) : {};
    if (path === '/work/ops-desk') return over.desk ?? desk();
    if (path === '/work/board') return board();
    if (path === '/work/needs-attention') return attention();
    if (path === '/work/qc') return qcList();
    if (path.endsWith('/assign-list')) return assignList();
    if (path.endsWith('/off-today')) return { teamId: 't1', day: '2026-12-07', userIds: ['u2'] };
    if (path.endsWith('/helpers')) return { projectId: 'p1', teamId: 't1', helpers: [{ userId: 'u2', name: 'Mitu' }], members: [{ id: 'u1', name: 'Rafi' }] };
    return {};
  });

describe('Ops desk · who sees it', () => {
  it('the menu shows Ops desk only when the shell says so', () => {
    render(<Nav menu={['my-work', 'team']} />);
    expect(screen.queryByRole('link', { name: 'Ops desk' })).toBeNull();
    cleanup();
    render(<Nav menu={['my-work', 'team']} desk />);
    expect(screen.getByRole('link', { name: 'Ops desk' }).getAttribute('href')).toBe('/ops-desk');
    expect(screen.getByRole('link', { name: 'Ops desk' }).getAttribute('aria-current')).toBe('page');
  });

  it('follows the canUseOpsDesk flag of the access payload, without asking the desk route', () => {
    const access = (canUseOpsDesk?: boolean) => ({ systemRole: 'USER', menu: [], toolPermissions: [], capabilities: { canUseOpsDesk } });
    expect(seesOpsDesk(access(true))).toBe(true);
    expect(seesOpsDesk(access(false))).toBe(false);
    expect(seesOpsDesk(access())).toBe(false);
    expect(seesOpsDesk(undefined)).toBe(false);
    expect(probe.request).not.toHaveBeenCalled();
  });

  it('a person the server refuses gets one plain sentence and no lists', async () => {
    const { client } = fakeClient(() => {
      throw new ApiError(403, 'Only an Ops Lead can see the Ops desk.');
    });
    wrap(<OpsDeskScreen client={client} />);
    expect((await screen.findByRole('alert')).textContent).toBe('You cannot do this. Ask your Lead.');
    expect(screen.queryByRole('tab', { name: 'Board' })).toBeNull();
  });
});

describe('Ops desk · cards and New orders (T-303)', () => {
  it('shows one pill row with the four counts and Board, the order row and the backup banner', async () => {
    const { client } = deskClient({ desk: desk({ backupFor: [{ teamId: 't1', leadId: 'l1', leadName: 'Sadia', until: '2026-12-12' }] }) });
    wrap(<OpsDeskScreen client={client} />);
    const pills = await screen.findByRole('tablist', { name: 'Ops desk lists' });
    expect(within(pills).getAllByRole('tab').map((t) => t.textContent)).toEqual(['New orders1', 'QC waiting2', 'At risk3', 'Board']);
    expect(screen.getByRole('tab', { name: /New orders/ }).getAttribute('aria-selected')).toBe('true');
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('My dashboard');
    // T-380: the page subtitle is only the team name; the long sentence is gone.
    expect(screen.queryByText(/Assign new orders, pass QC/)).toBeNull();
    expect(screen.getByText('You are backup for Sadia until 12 Dec.')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'acme_client · #2' })).toBeTruthy();
    expect(screen.getByText('Deadline today')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Instruction sheet' }).getAttribute('href')).toBe('https://docs.example.com/sheet');
    // No one-click button without a suggestion: Assign is the one main button.
    expect(screen.queryByRole('button', { name: /^Assign to / })).toBeNull();
    expect(screen.queryByRole('button', { name: /^Pick someone/ })).toBeNull();
    expect(screen.getByRole('button', { name: 'Assign acme_client · #2' })).toBeTruthy();
  });

  it('puts the team name in the subtitle', async () => {
    const { client } = deskClient();
    wrap(<OpsDeskScreen client={client} teamName="Code Crafters" />);
    await screen.findByRole('tablist', { name: 'Ops desk lists' });
    expect(screen.getByText('Code Crafters')).toBeTruthy();
  });

  it('with a suggestion, Pick someone opens the Assign dialog', async () => {
    const { client } = deskClient({ desk: desk({ newOrders: [order({ suggestion: { userId: 'u1', name: 'Rafi', label: 'Assign to Rafi' } })] }) });
    wrap(<OpsDeskScreen client={client} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Pick someone for acme_client · #2' }));
    expect(screen.getByRole('dialog', { name: 'Assign' })).toBeTruthy();
  });

  it('shows the empty text, and has no Open tickets list (ADR 0091)', async () => {
    const { client } = deskClient({ desk: desk({ newOrders: [], counts: { newOrders: 0, qcWaiting: 0, atRisk: 0 } }) });
    wrap(<OpsDeskScreen client={client} />);
    expect(await screen.findByText('No new orders.')).toBeTruthy();
    expect(screen.queryByRole('tab', { name: /Open tickets/ })).toBeNull();
  });

  it('the one-click button assigns to the last assignee and shows the message', async () => {
    const { client, request } = deskClient({ desk: desk({ newOrders: [order({ suggestion: { userId: 'u1', name: 'Rafi', label: 'Assign to Rafi' } })] }), write: () => ({ message: 'Assigned to Rafi.' }) });
    wrap(<OpsDeskScreen client={client} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Assign to Rafi' }));
    expect(await screen.findByText('Assigned to Rafi.')).toBeTruthy();
    expect(writes(request)).toEqual([['/work/orders/o1/assign', { method: 'POST', body: { assigneeId: 'u1' } }]]);
    // The desk is asked again, so the order leaves the list and the count drops.
    await waitFor(() => expect(request.mock.calls.filter(([p]) => p === '/work/ops-desk').length).toBeGreaterThan(1));
  });

  it('Ask Sales needs a question, then posts it', async () => {
    const { client, request } = deskClient({ write: () => ({ message: 'Sent to Sales.' }) });
    wrap(<OpsDeskScreen client={client} />);
    fireEvent.click(await screen.findByRole('button', { name: 'More actions acme_client · #2' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Ask Sales' }));
    const dialog = screen.getByRole('dialog', { name: 'Ask Sales' });
    expect(within(dialog).getByPlaceholderText('What do you need from Sales?')).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Send' }));
    expect(within(dialog).getByRole('alert').textContent).toBe('Write what you need from Sales.');
    expect(writes(request)).toHaveLength(0);
    fireEvent.change(within(dialog).getByRole('textbox'), { target: { value: 'Which logo file?' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Send' }));
    expect(await screen.findByText('Sent to Sales.')).toBeTruthy();
    expect(writes(request)[0]).toEqual(['/work/orders/o1/ask-sales', { method: 'POST', body: { text: 'Which logo file?' } }]);
  });

  it('Add helper lists helpers with Remove and says who can now see the project', async () => {
    const { client, request } = deskClient({ write: (_p, o) => (o?.method === 'POST' ? { message: 'Rafi can now see this project.' } : {}) });
    wrap(<OpsDeskScreen client={client} />);
    fireEvent.click(await screen.findByRole('button', { name: 'More actions acme_client · #2' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Add helper' }));
    const dialog = screen.getByRole('dialog', { name: 'Add a helper to acme_client' });
    expect(await within(dialog).findByText('They can see and post in this project.')).toBeTruthy();
    expect(within(dialog).getByRole('button', { name: 'Remove Mitu' }).textContent).toBe('Remove');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Add' }));
    expect(within(dialog).getByRole('alert').textContent).toBe('Pick a person first.');
    fireEvent.change(within(dialog).getByRole('combobox'), { target: { value: 'u1' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Add' }));
    expect(await within(dialog).findByText('Rafi can now see this project.')).toBeTruthy();
    expect(writes(request)[0]).toEqual(['/work/projects/p1/helpers', { method: 'POST', body: { userId: 'u1' } }]);
  });
});

describe('Ops desk · Assign dialog (T-303)', () => {
  const openDialog = async (write?: Handler) => {
    const made = deskClient({ write });
    wrap(<OpsDeskScreen client={made.client} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Assign acme_client · #2' }));
    const dialog = screen.getByRole('dialog', { name: 'Assign' });
    await within(dialog).findByRole('list', { name: 'Team members' });
    return { ...made, dialog };
  };

  it('lists each member with the load, shows no Off today mark and starts the internal deadline one day before the KAM deadline', async () => {
    const { dialog } = await openDialog();
    const rows = within(within(dialog).getByRole('list', { name: 'Team members' })).getAllByRole('listitem');
    expect(rows.map((r) => r.textContent)).toEqual(['Rafi · 3 active orders', 'Mitu · 1 active orders']);
    expect((within(dialog).getByLabelText('Internal deadline') as HTMLInputElement).value).toBe('2026-12-09');
    expect(within(dialog).getByText('Starts at one day before the KAM deadline.')).toBeTruthy();
    expect((within(dialog).getByLabelText('Priority') as HTMLSelectElement).value).toBe('MEDIUM');
    expect(within(within(dialog).getByLabelText('Priority')).getAllByRole('option').map((o) => o.textContent)).toEqual(['Low', 'Medium', 'High']);
  });

  it('refuses with no person, takes the suggestion, sends priority and deadline, and shows the message', async () => {
    const { dialog, request } = await openDialog(() => ({ message: 'Assigned to Rafi.' }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Assign' }));
    expect(within(dialog).getByRole('alert').textContent).toBe('Pick a person first.');
    expect(writes(request)).toHaveLength(0);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Assign to Rafi' }));
    expect((within(dialog).getByRole('radio', { name: /Rafi/ }) as HTMLInputElement).checked).toBe(true);
    fireEvent.change(within(dialog).getByLabelText('Priority'), { target: { value: 'HIGH' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Assign' }));
    expect(await screen.findByText('Assigned to Rafi.')).toBeTruthy();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(writes(request)).toEqual([['/work/orders/o1/assign', { method: 'POST', body: { assigneeId: 'u1', priority: 'HIGH', internalDeadlineAt: '2026-12-09T17:59:00.000Z' } }]]);
  });

  it("shows the server's words when someone else assigned it first", async () => {
    const { dialog } = await openDialog(() => {
      throw new ApiError(409, 'Mitu already has this order. Use Reassign to change it.');
    });
    fireEvent.click(within(dialog).getByRole('radio', { name: /Mitu/ }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Assign' }));
    expect((await within(dialog).findByRole('alert')).textContent).toBe('Mitu already has this order. Use Reassign to change it.');
  });
});

describe('Ops desk · Board (T-304)', () => {
  const openBoard = async (write?: Handler) => {
    const made = deskClient({ write });
    wrap(<OpsDeskScreen client={made.client} />);
    fireEvent.click(await screen.findByRole('tab', { name: 'Board' }));
    await screen.findByRole('region', { name: 'To do' });
    return made;
  };

  it('has a column per board stage, the card texts and the empty column text', async () => {
    await openBoard();
    const boardBox = screen.getByRole('region', { name: 'Board' });
    expect(within(boardBox).getAllByRole('heading', { level: 3 }).map((h) => h.textContent?.replace(/\d+$/, ''))).toEqual(['To do', 'In progress', 'Waiting on Sales', 'QC', 'QC failed', 'Delivery requested', 'Revision']);
    expect(screen.getByRole('link', { name: 'beta_client · Rafi' })).toBeTruthy();
    expect(screen.getByText('#1 · 60% · Last log 5 h ago')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'new_client · Not assigned' })).toBeTruthy();
    expect(screen.getByText('#1 · 0% · No log yet')).toBeTruthy();
    expect(screen.getAllByText('Nothing here.')).toHaveLength(5);
    expect(lastLogText(null)).toBe('No log yet');
  });

  it('moves a card with the Move menu', async () => {
    const { request } = await openBoard(() => ({ message: 'Moved to QC.' }));
    fireEvent.click(screen.getByRole('button', { name: 'Move beta_client · #1' }));
    expect(screen.getAllByRole('menuitem').map((m) => m.textContent)).toEqual(['To do', 'Waiting on Sales', 'QC', 'QC failed', 'Delivery requested', 'Revision']);
    fireEvent.click(screen.getByRole('menuitem', { name: 'QC' }));
    expect(await screen.findByText('Moved to QC.')).toBeTruthy();
    expect(writes(request)).toEqual([['/work/orders/o5/stage', { method: 'POST', body: { stage: 'QC' } }]]);
  });

  it("a refused move to Delivery requested shows the server's sentence", async () => {
    await openBoard(() => {
      throw new ApiError(422, 'Use QC pass to request delivery.');
    });
    fireEvent.click(screen.getByRole('button', { name: 'Move beta_client · #1' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Delivery requested' }));
    expect((await screen.findByRole('alert')).textContent).toBe('Use QC pass to request delivery.');
  });

  const cardEl = (id: string) => document.querySelector(`[data-card="${id}"]`) as HTMLElement;
  const column = (name: string) => screen.getByRole('region', { name });
  const posts = (request: ReturnType<typeof fakeClient>['request']) => writes(request).filter(([p]) => String(p).endsWith('/stage'));

  it('drops a card on another column: the same move route, shown at once', async () => {
    let finish: (v: unknown) => void = () => undefined;
    const { request } = await openBoard(() => new Promise((ok) => (finish = ok)));
    fireEvent.dragStart(cardEl('o5'));
    // While dragging: a 2px brand border and slight opacity on the card, soft green on the column under it.
    expect(cardEl('o5').className).toContain('border-2 border-ink');
    expect(cardEl('o5').className).toContain('opacity-60');
    fireEvent.dragOver(column('QC'));
    expect(column('QC').getAttribute('data-drop')).toBe('over');
    expect(column('QC').className).toContain('bg-brand-soft');
    fireEvent.drop(column('QC'));
    // Before the server answers, the card is already in QC.
    await waitFor(() => expect(within(column('QC')).getByRole('link', { name: 'beta_client · Rafi' })).toBeTruthy());
    expect(within(column('In progress')).queryByRole('link', { name: 'beta_client · Rafi' })).toBeNull();
    expect(posts(request)).toEqual([['/work/orders/o5/stage', { method: 'POST', body: { stage: 'QC' } }]]);
    finish({ message: 'Moved to QC.' });
    expect(await screen.findByText('Moved to QC.')).toBeTruthy();
    // The Move menu and Add helper stay on every card.
    expect(screen.getByRole('button', { name: 'Move beta_client · #1' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Add helper beta_client · #1' })).toBeTruthy();
  });

  it('a drop on a column the card may not move to does nothing', async () => {
    const { request } = await openBoard(() => ({}));
    fireEvent.dragStart(cardEl('o5'));
    for (const name of ['Delivery requested', 'In progress']) {
      fireEvent.dragOver(column(name));
      expect(column(name).getAttribute('data-drop')).toBeNull();
      expect(column(name).className).not.toContain('bg-brand-soft');
      fireEvent.drop(column(name));
    }
    fireEvent.dragEnd(cardEl('o5'));
    expect(posts(request)).toEqual([]);
    expect(within(column('In progress')).getByRole('link', { name: 'beta_client · Rafi' })).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('puts the card back and says why when the server refuses a drop', async () => {
    const { request } = await openBoard(() => {
      throw new ApiError(403, 'Only an Ops Lead can move this order.');
    });
    fireEvent.dragStart(cardEl('o5'));
    fireEvent.dragOver(column('To do'));
    fireEvent.drop(column('To do'));
    const toast = await screen.findByRole('alert');
    expect(toast.getAttribute('data-toast')).not.toBeNull();
    expect(toast.textContent).toBeTruthy();
    expect(toast.className).not.toMatch(/shadow|gradient/);
    expect(posts(request)).toEqual([['/work/orders/o5/stage', { method: 'POST', body: { stage: 'TODO' } }]]);
    await waitFor(() => expect(within(column('In progress')).getByRole('link', { name: 'beta_client · Rafi' })).toBeTruthy());
    expect(within(column('To do')).queryByRole('link', { name: 'beta_client · Rafi' })).toBeNull();
  });

  it('keeps the plain refusals and never shows technical text', () => {
    expect(deskError(new ApiError(422, 'Delivered comes only from the KAM sheet.'))).toBe('Delivered comes only from the KAM sheet.');
    expect(deskError(new ApiError(429, 'Already sent to the Sales Lead. Try again in 12 min.'))).toBe('Already sent to the Sales Lead. Try again in 12 min.');
    expect(deskError(new ApiError(500, 'PrismaClientKnownRequestError: P2002'))).toBe('Something went wrong. Try again. If it keeps happening, tell your Lead.');
    expect(deskError(new ApiError(404, 'Order not found'))).toBe('This is no longer here. Reload and try again.');
    expect(deskError(new TypeError('Failed to fetch'))).toBe('Could not save. Check your connection and try again.');
  });
});

describe('Ops desk · Needs attention (T-304)', () => {
  it('shows the four reasons, escalates, and reassigns with the note about tickets', async () => {
    const { client, request } = deskClient({ write: (p) => (p.endsWith('/escalate-sales') ? { message: 'Sent to the Sales Lead.' } : {}) });
    wrap(<OpsDeskScreen client={client} />);
    fireEvent.click(await screen.findByRole('tab', { name: /At risk/ }));
    expect(await screen.findByRole('link', { name: 'late_client · #3' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Needs attention' })).toBeTruthy();
    for (const reason of ['Late', 'Deadline today', 'No log for 48 h', 'Sales not answering']) expect(screen.getByText(reason)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'More actions late_client · #3' }));
    expect(screen.getAllByRole('menuitem').map((m) => m.textContent)).toEqual(['Escalate to Sales Lead', 'Ask Sales']);
    fireEvent.click(screen.getByRole('menuitem', { name: 'Escalate to Sales Lead' }));
    expect(await screen.findByText('Sent to the Sales Lead.')).toBeTruthy();
    expect(writes(request)[0]).toEqual(['/work/orders/o7/escalate-sales', { method: 'POST' }]);
    fireEvent.click(screen.getByRole('button', { name: 'More actions late_client · #3' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Ask Sales' }));
    fireEvent.click(within(screen.getByRole('dialog', { name: 'Ask Sales' })).getByRole('button', { name: 'Cancel' }));
    fireEvent.click(screen.getByRole('button', { name: 'Reassign late_client · #3' }));
    const dialog = screen.getByRole('dialog', { name: 'Reassign' });
    expect(await within(dialog).findByText('Open tickets move with the order.')).toBeTruthy();
  });

  it('shows the wait when Escalate was pressed a moment ago', async () => {
    const { client } = deskClient({
      write: () => {
        throw new ApiError(429, 'Already sent to the Sales Lead. Try again in 20 min.');
      },
    });
    wrap(<OpsDeskScreen client={client} />);
    fireEvent.click(await screen.findByRole('tab', { name: /At risk/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'More actions late_client · #3' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Escalate to Sales Lead' }));
    expect((await screen.findByRole('alert')).textContent).toBe('Already sent to the Sales Lead. Try again in 20 min.');
  });
});

describe('Ops desk · QC (T-304)', () => {
  const openQc = async (write?: Handler) => {
    const made = deskClient({ write });
    wrap(<OpsDeskScreen client={made.client} />);
    fireEvent.click(await screen.findByRole('tab', { name: /QC waiting/ }));
    await screen.findByRole('link', { name: 'qc_client · #1' });
    return made;
  };

  it('QC pass needs all three ticks', async () => {
    const { request } = await openQc(() => ({ message: 'Passed. Sales has been asked to deliver.' }));
    const boxes = screen.getAllByRole('checkbox');
    expect(boxes.map((b) => b.closest('label')?.textContent)).toEqual(['Matches instruction sheet', 'Meeting action items done', 'Files attached']);
    fireEvent.click(boxes[0]);
    fireEvent.click(boxes[1]);
    fireEvent.click(screen.getByRole('button', { name: 'QC pass qc_client · #1' }));
    expect(screen.getByRole('alert').textContent).toBe('Tick every item, or send it back.');
    expect(writes(request)).toHaveLength(0);
    fireEvent.click(boxes[2]);
    expect(screen.queryByRole('alert')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'QC pass qc_client · #1' }));
    expect(await screen.findByText('Passed. Sales has been asked to deliver.')).toBeTruthy();
    expect(writes(request)).toEqual([['/work/orders/o9/qc-pass', { method: 'POST', body: { checklist: { matchesInstructionSheet: true, meetingActionItemsDone: true, filesAttached: true } } }]]);
  });

  it('Send back needs notes, then says who it went back to', async () => {
    const { request } = await openQc(() => ({ message: 'Sent back to Rafi.' }));
    fireEvent.click(screen.getByRole('button', { name: 'Send back qc_client · #1' }));
    const dialog = screen.getByRole('dialog', { name: 'Send back' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Send back' }));
    expect(within(dialog).getByRole('alert').textContent).toBe('Write what needs fixing.');
    expect(writes(request)).toHaveLength(0);
    fireEvent.change(within(dialog).getByLabelText('What needs fixing'), { target: { value: 'Footer links are broken' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Send back' }));
    expect(await screen.findByText('Sent back to Rafi.')).toBeTruthy();
    expect(writes(request)).toEqual([['/work/orders/o9/send-back', { method: 'POST', body: { notes: 'Footer links are broken' } }]]);
  });

  it("shows the server's words when the order changed meanwhile", async () => {
    await openQc(() => {
      throw new ApiError(409, 'This order changed. Reload and check it again.');
    });
    screen.getAllByRole('checkbox').forEach((b) => fireEvent.click(b));
    fireEvent.click(screen.getByRole('button', { name: 'QC pass qc_client · #1' }));
    expect((await screen.findByRole('alert')).textContent).toBe('This order changed. Reload and check it again.');
  });
});

describe('Ops desk · live events', () => {
  const invalidated = (run: (qc: QueryClient) => void) => {
    const qc = newClient();
    const spy = vi.spyOn(qc, 'invalidateQueries');
    run(qc);
    return spy.mock.calls.some(([f]) => JSON.stringify((f as { queryKey?: unknown })?.queryKey) === JSON.stringify(OPS_DESK_KEY));
  };

  it('assignment.changed, ticket.*, stage.changed and order.created refetch the desk', () => {
    expect(invalidated((qc) => invalidateTicketChange(qc))).toBe(true);
    expect(invalidated((qc) => invalidateStageChange(qc))).toBe(true);
    expect(invalidated((qc) => invalidateOrderCreated(qc, 'p1'))).toBe(true);
  });

  it('an event makes the open desk ask the server again', async () => {
    const { client, request } = deskClient();
    const qc = newClient();
    render(
      <QueryClientProvider client={qc}>
        <OpsDeskScreen client={client} />
      </QueryClientProvider>,
    );
    await screen.findByRole('tablist', { name: 'Ops desk lists' });
    const before = request.mock.calls.filter(([p]) => p === '/work/ops-desk').length;
    invalidateStageChange(qc);
    await waitFor(() => expect(request.mock.calls.filter(([p]) => p === '/work/ops-desk').length).toBe(before + 1));
  });
});
