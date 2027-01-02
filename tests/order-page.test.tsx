import { pickDate } from './helpers-date';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

// ADR 0102 / T-385: the order page. The real conversation runs under it; only the server is faked.

const nav = vi.hoisted(() => ({ query: '' }));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  usePathname: () => '/orders/p1',
  useSearchParams: () => new URLSearchParams(nav.query),
}));
vi.mock('next/link', () => ({ default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => <a href={href} {...rest}>{children}</a> }));
vi.mock('../src/lib/api', async () => {
  const { ApiError } = await vi.importActual<typeof import('../src/lib/api/client')>('../src/lib/api/client');
  return { ApiError, api: { request: vi.fn(), requestFull: vi.fn() } };
});

vi.mock('../src/lib/auth/session', () => ({ useSession: () => ({ user: { id: 'me', name: 'Me', employeeId: 'E0' } }) }));

import { api, ApiError } from '../src/lib/api';
import { OrderPage } from '../src/components/flow/order-page';
import { InboxContext } from '../src/components/flow/order/inbox';
import { findRestricted, segments } from '../src/components/flow/order/restricted';
import type { Checklist, OrderFiles, OrderPage as Order } from '../src/lib/flow/types';
import type { Item, ProjectView, Side } from '../src/lib/work/v2';

const request = api.request as unknown as ReturnType<typeof vi.fn>;
const requestFull = api.requestFull as unknown as ReturnType<typeof vi.fn>;

const item = (id: string, body: string, over: Partial<Item> = {}): Item => ({
  id,
  kind: 'WORK_UPDATE',
  fromSide: 'SALES',
  body,
  readyToShare: false,
  updateType: 'UPDATE',
  status: 'NEW',
  statusChangedAt: null,
  openedByReceiver: false,
  createdAt: '2026-12-10T05:00:00.000Z',
  createdBy: { id: 'u9', fullName: 'Nadia Karim' },
  owner: null,
  attachments: [],
  mine: false,
  canSetStatus: false,
  canTakeOver: false,
  canCancel: false,
  ...over,
});

type Can = Partial<Order['can']>;
const order = (over: Partial<Order> = {}, can: Can = {}): Order => ({
  orderId: 'o1',
  projectId: 'p1',
  orderNumber: 'FO1234567890',
  client: 'Bright Dental',
  profile: 'WebStudio',
  service: 'Website',
  phase: null,
  serviceLine: { id: 'sl', name: 'Web' },
  team: { id: 't1', name: 'Team Alpha' },
  assignee: { id: 'me', name: 'Rafi Islam' },
  dueAt: '2026-12-30T17:59:00.000Z',
  overdue: false,
  step: 'WORK',
  status: 'inProgress',
  stepLabel: '0% done',
  progress: null,
  openIssue: false,
  withPerson: { id: 'me', name: 'Rafi Islam' },
  nextStep: 'Do the tasks and send the Delivery.',
  salesPerson: 'Nadia Karim',
  rail: [{ step: 'WORK', label: 'Work', by: 'Rafi Islam', state: 'now' }],
  yourTurn: true,
  openIssues: [],
  startedAt: '2026-12-08T05:00:00.000Z',
  siblings: [],
  details: { service: 'Website', sheetStatus: 'WIP', instructionUrl: null, orderLink: null, lastSyncedAt: null },
  can: { assignTeam: false, assignMember: false, escalateToManager: false, confirmChecklist: false, editTasks: true, checkQc: false, addFiles: true, ...can },
  ...over,
});

const list = (over: Partial<Checklist> = {}): Checklist => ({ confirmedAt: null, confirmedBy: null, projectType: null, tasks: [], canConfirm: false, canEdit: false, ...over });

type World = { order: Order | ApiError; side: Side; items: Item[]; files: OrderFiles; checklist: Checklist; lead: boolean; post: (path: string, body: unknown) => unknown; holding?: ProjectView['holding'] };
let world: World;
const sent: { path: string; method: string; body: unknown }[] = [];

// The due date of these orders stays ahead, whatever day the tests run.
beforeAll(() => void vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-18T06:00:00.000Z') }));
afterAll(() => void vi.useRealTimers());
beforeEach(() => {
  nav.query = '';
  sent.length = 0;
  window.localStorage.clear();
  world = { order: order(), side: 'OPERATION', items: [item('i1', 'Please send the logo')], files: { files: [], missing: 0, canAdd: true }, checklist: list(), lead: false, post: () => ({}) };
  request.mockReset();
  requestFull.mockReset().mockResolvedValue({ data: { events: [], items: [] }, meta: { nextCursor: null } });
  request.mockImplementation(async (path: string, opts?: { method?: string; body?: unknown }) => {
    const method = opts?.method ?? 'GET';
    if (method !== 'GET') {
      if (path === '/notifications/read-item') return { count: 0 };
      sent.push({ path, method, body: opts?.body });
      return world.post(path, opts?.body);
    }
    if (path.startsWith('/flow/projects/p1')) {
      if (world.order instanceof ApiError) throw world.order;
      return world.order;
    }
    if (path === '/flow/orders/o1/checklist') return world.checklist;
    if (path === '/flow/orders/o1/files') return world.files;
    if (path === '/flow/restricted-words') return { words: ['whatsapp', 'call me'] };
    if (path === '/work/quick-phrases') return { SALES: [], OPERATION: ['Working on it now'] };
    if (path === '/work/projects/p1/orders') return { orders: [], totalValueCents: null };
    if (path === '/work/projects/p1/people') return [];
    if (path === '/work/projects/p1/work-stage') return { projectId: 'p1', workStage: null, openTickets: 0, canQc: world.lead, turn: null };
    if (path === '/work/projects/p1' || path === '/work/projects/p1?peek=1') {
      const view: ProjectView = {
        project: { id: 'p1', orderNumber: 'FO1234567890', clientName: 'Bright Dental', profileName: 'WebStudio', status: 'WIP', dueAt: null, operationTeam: 'Team Alpha', salesTeam: null },
        mySide: world.side,
        holding: world.holding,
        readOnly: false,
        issueOpen: false,
        nextMeeting: null,
        lastEventId: '1',
        syncedAt: '2026-12-10T05:00:00.000Z',
        items: world.items,
        events: [],
      };
      return view;
    }
    if (path.startsWith('/work/projects/p1/history')) return { items: [item('i7', 'The old message')], events: [], olderCursor: null, newerCursor: null, hasOlder: false, hasNewer: false };
    throw new ApiError(404, 'Not found');
  });
});
afterEach(cleanup);

const draw = (chat: boolean) =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <InboxContext.Provider value={chat}>
        <OrderPage projectId="p1" />
      </InboxContext.Provider>
    </QueryClientProvider>,
  );
/** The conversation, as the Messages page draws it. */
const open = () => draw(true);
/** The order page. */
const openOrder = () => draw(false);
const pills = async () => within(await screen.findByRole('group', { name: 'What to send' })).getAllByRole('button').map((b) => b.textContent);

describe('order page', () => {
  it('gives Operation its five pills and posts a Draft as a work update', async () => {
    open();
    expect(await pills()).toEqual(['Message', 'Draft', 'Delivery', 'Ask Sales', 'Meeting']);
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Bright Dental');
    world.post = () => ({ itemId: 'i2', reopened: false, items: [], events: [], lastEventId: '2' });
    fireEvent.click(screen.getByRole('button', { name: 'Draft' }));
    const box = await screen.findByRole('dialog', { name: 'Draft' });
    expect(within(box).queryByText('Files (optional)')).toBeNull();
    fireEvent.change(within(box).getByLabelText('Message for the client'), { target: { value: 'First look at the home page' } });
    fireEvent.click(within(box).getByRole('button', { name: 'Send to Sales' }));
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]).toMatchObject({ path: '/work/projects/p1/items', body: { kind: 'WORK_UPDATE', updateType: 'DRAFT', body: 'First look at the home page' } });
  });

  it("gives the Operation Manager of the order's team an Issue pill too; a member does not get it", async () => {
    world.order = order({}, { assignTeam: true });
    open();
    expect(await pills()).toEqual(['Message', 'Draft', 'Delivery', 'Ask Sales', 'Meeting', 'Issue']);
    fireEvent.click(screen.getByRole('button', { name: 'Issue' }));
    expect(await screen.findByRole('dialog')).toBeTruthy();
  });

  it('gives Sales three pills, and Issue opens its form', async () => {
    world.side = 'SALES';
    open();
    expect(await pills()).toEqual(['Message', 'Issue', 'Meeting']);
    fireEvent.click(screen.getByRole('button', { name: 'Issue' }));
    expect(await screen.findByRole('dialog')).toBeTruthy();
  });

  it('in the chat shows only the messages and the reply box, and opens the order', async () => {
    world.order = order({ step: 'CHECKLIST', status: 'readyToStart' }, { confirmChecklist: true });
    open();
    expect(await pills()).toContain('Message');
    expect(screen.getByText('Please send the logo')).toBeTruthy();
    expect(screen.queryByText('Add the tasks to start work')).toBeNull();
    // T-404: the order panel sits beside the chat, with its tabs, and the icon hides it.
    expect(screen.getByRole('complementary', { name: 'Order panel' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Open order' }).getAttribute('href')).toBe('/orders/p1?order=o1');
    expect(request.mock.calls.some(([path]) => path === '/work/projects/p1')).toBe(true);
    expect(screen.queryByText('Ready to start')).toBeNull();
  });

  it('the chat header shows the Sales holder to both sides; Operation only sees it', async () => {
    world.holding = { profileId: 'pr1', profileName: 'WebStudio', holder: { id: 'u9', name: 'Suporna Talukder' }, youHold: false, canTakeOver: false, canTakeProfile: false };
    for (const side of ['OPERATION', 'SALES'] as const) {
      world.side = side;
      open();
      expect((await screen.findByRole('status', { name: /Suporna Talukder/ })).textContent).toBe('Sales · Suporna Talukder');
      cleanup();
    }
    world.side = 'OPERATION';
    open();
    await screen.findByRole('status', { name: /Suporna Talukder/ });
    expect(screen.queryByRole('button', { name: /Take over|Take profile/ })).toBeNull();
  });

  it('the chat header shows the profile, light and tidied, and copies the order ID (not the client or profile)', async () => {
    const writeText = vi.fn(async () => undefined);
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
    for (const side of ['SALES', 'OPERATION'] as const) {
      world.side = side;
      world.order = order({ profile: 'app_cake_fiverr' });
      open();
      expect(await screen.findByText('– app cake')).toBeTruthy();
      expect(screen.getByText('– app cake').getAttribute('title')).toBe('app_cake_fiverr');
      expect(screen.queryByRole('button', { name: 'Copy client name' })).toBeNull();
      fireEvent.click(screen.getByRole('button', { name: 'Copy order ID' }));
      await waitFor(() => expect(writeText).toHaveBeenLastCalledWith('FO1234567890'));
      cleanup();
    }
    world.order = order({ profile: '' });
    open();
    await screen.findByRole('button', { name: 'Copy order ID' });
    expect(screen.queryByText(/^– /)).toBeNull();
  });

  it('of a BDT order Sales sees the client, the profile and the amount; BDT also sees its Order ID and can edit', async () => {
    const bdt = (over: object) => ({ ...order({}, { editBdt: false }), bdt: true, profile: 'shine_studio', valueCents: '25000', dueAt: '2099-01-05T17:59:00.000Z', ...over }) as typeof world.order;
    world.side = 'SALES';
    world.order = bdt({ orderNumber: null });
    open();
    const facts = 'shine_studio · $250.00 · Delivery Mon 5 Jan 2099';
    await waitFor(() => expect(document.querySelector('[data-bdt-facts]')?.textContent).toBe(facts));
    fireEvent.click(screen.getByRole('button', { name: 'More actions' }));
    expect(screen.queryByText('Edit order')).toBeNull();
    cleanup();
    world.side = 'OPERATION';
    world.order = bdt({ orderNumber: 'FO77', can: { ...(world.order as { can: object }).can, editBdt: true } });
    open();
    await waitFor(() => expect(document.querySelector('[data-bdt-facts]')?.textContent).toBe(`${facts} · FO77`));
    fireEvent.click(screen.getByRole('button', { name: 'More actions' }));
    expect(await screen.findByText('Edit order')).toBeTruthy();
  });

  it('the order page has no messages: Send message opens the chat, and looking does not mark it read', async () => {
    openOrder();
    expect((await screen.findByRole('link', { name: 'Send message' })).getAttribute('href')).toBe('/messages?project=p1&order=o1');
    expect(screen.getByRole('complementary', { name: 'Order panel' })).toBeTruthy();
    expect(screen.queryByText('Please send the logo')).toBeNull();
    expect(screen.queryByRole('group', { name: 'What to send' })).toBeNull();
    const asked = request.mock.calls.map(([path]) => path);
    expect(asked).toContain('/work/projects/p1?peek=1');
    expect(asked).not.toContain('/work/projects/p1');
  });

  it('ticks a task, and shows only a date that is not the order\u2019s own', async () => {
    const task = (id: string, name: string, dueDate: string) => ({ id, part: 'Home', task: name, dueDate, doneAt: null, doneBy: null });
    world.checklist = list({ confirmedAt: '2026-12-10T05:00:00.000Z', canEdit: true, tasks: [task('t1', 'Header', '2026-12-30'), task('t2', 'Footer', '2026-12-28')] as Checklist['tasks'] });
    openOrder();
    const header = await screen.findByRole('checkbox', { name: 'Header' });
    expect(screen.getByText('0 of 2 done')).toBeTruthy();
    expect(header.textContent).toBe('Header');
    expect(screen.getByRole('checkbox', { name: 'Footer' }).textContent).toContain('28 Dec');
    world.post = () => world.checklist;
    fireEvent.click(header);
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]).toMatchObject({ path: '/flow/orders/o1/tasks/t1/done', body: { done: true } });
  });

  it('lists the other running orders of the client, not the delivered ones', async () => {
    const other = (orderId: string, status: string) => ({ orderId, orderNumber: orderId, label: `Order ${orderId}`, status });
    world.order = { ...order(), siblings: [other('o1', 'inProgress'), other('o2', 'delivered'), other('o3', 'needsMember')] } as typeof world.order;
    openOrder();
    const box = within(await screen.findByRole('region', { name: 'Orders from this client' }));
    expect(box.getAllByRole('link').map((a) => a.getAttribute('href')?.includes('o2'))).toEqual([false, false]);
  });

  it('on an overdue order any date ahead can be picked', async () => {
    world.order = { ...order({ step: 'CHECKLIST', status: 'readyToStart' }, { confirmChecklist: true }), dueAt: '2020-01-01T17:59:00.000Z', overdue: true };
    world.checklist = list({ canConfirm: true });
    world.post = () => list({ confirmedAt: '2026-12-10T05:00:00.000Z', tasks: [] });
    openOrder();
    const form = await screen.findByRole('form', { name: 'Checklist' });
    expect(within(form).getByText(/The due date has passed, so pick new dates/)).toBeTruthy();
    fireEvent.change(within(form).getByLabelText('Part, row 1'), { target: { value: 'Home' } });
    fireEvent.change(within(form).getByLabelText('Task, row 1'), { target: { value: 'Build the page' } });
    fireEvent.submit(form);
    await waitFor(() => expect(sent).toHaveLength(1));
  });

  it('starts with one empty row and no suggestions; the member writes the tasks and confirms', async () => {
    world.order = order({ step: 'CHECKLIST', status: 'readyToStart' }, { confirmChecklist: true });
    world.checklist = list({ canConfirm: true });
    world.post = () => list({ confirmedAt: '2026-12-10T05:00:00.000Z', tasks: [] });
    openOrder();
    const form = await screen.findByRole('form', { name: 'Checklist' });
    expect((within(form).getByLabelText('Task, row 1') as HTMLInputElement).value).toBe('');
    expect(within(form).queryByLabelText('Task, row 2')).toBeNull();
    fireEvent.submit(form);
    expect((await within(form).findByRole('alert')).textContent).toContain('Fill in the part and the task');
    fireEvent.change(within(form).getByLabelText('Part, row 1'), { target: { value: 'Home' } });
    fireEvent.change(within(form).getByLabelText('Task, row 1'), { target: { value: 'Build the page' } });
    fireEvent.click(within(form).getByRole('button', { name: 'Add a task' }));
    fireEvent.change(within(form).getByLabelText('Task, row 2'), { target: { value: 'Test the form' } });
    expect(sent).toHaveLength(0);
    pickDate('Update date, row 1', 20);
    fireEvent.click(within(form).getByRole('button', { name: 'Update date, row 2' }));
    expect((screen.getByRole('dialog', { name: 'Choose: Update date, row 2' }).querySelector('[data-day="2026-12-31"] button') as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(within(form).getByRole('button', { name: 'Update date, row 2' }));
    pickDate('Update date, row 2', 22);
    fireEvent.submit(form);
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]).toEqual({
      path: '/flow/orders/o1/checklist/confirm',
      method: 'POST',
      body: {
        tasks: [
          { part: 'Home', task: 'Build the page', dueDate: '2026-12-20' },
          { part: 'Home', task: 'Test the form', dueDate: '2026-12-22' },
        ],
      },
    });
  });

  it('ADR 0132: a Delivery goes without files; the box opens with one optional row and the round + adds another', async () => {
    open();
    fireEvent.click(await screen.findByRole('button', { name: 'Delivery' }));
    const box = await screen.findByRole('dialog', { name: 'Delivery' });
    expect(await within(box).findByText('Files (optional)')).toBeTruthy();
    expect(within(box).getAllByLabelText('File title')).toHaveLength(1);
    fireEvent.click(within(box).getByRole('button', { name: 'Add another file' }));
    expect(within(box).getAllByLabelText('File title')).toHaveLength(2);
    fireEvent.click(within(box).getAllByRole('button', { name: 'Cancel this file' })[0]);
    expect(within(box).getAllByLabelText('File title')).toHaveLength(1);
    fireEvent.change(within(box).getByLabelText('Message for the client'), { target: { value: 'Your website is ready' } });
    await waitFor(() => expect(within(box).getByRole('button', { name: 'Submit for QC' }).hasAttribute('disabled')).toBe(false));
  });

  it('ADR 0132: an added file shows its title and a bin that asks before deleting', async () => {
    world.files = { files: [{ label: 'Live site', file: { id: 'f1', url: 'https://bright.example', key: null, name: null, addedBy: 'Rafi', addedAt: '2026-12-28T05:00:00.000Z' } }], missing: 0, canAdd: true };
    open();
    fireEvent.click(await screen.findByRole('button', { name: 'Delivery' }));
    const box = await screen.findByRole('dialog', { name: 'Delivery' });
    expect(await within(box).findByText('Live site')).toBeTruthy();
    expect(within(box).queryAllByLabelText('File title')).toHaveLength(0);
    fireEvent.click(within(box).getByRole('button', { name: 'Delete Live site' }));
    expect(within(box).getByText('Delete this file?')).toBeTruthy();
    fireEvent.click(within(box).getByRole('button', { name: 'Keep' }));
    expect(within(box).queryByText('Delete this file?')).toBeNull();
  });

  it('marks restricted words before a Delivery goes, and words a Lead’s button for Sales', async () => {
    world.lead = true;
    open();
    fireEvent.click(await screen.findByRole('button', { name: 'Delivery' }));
    const box = await screen.findByRole('dialog', { name: 'Delivery' });
    const text = within(box).getByLabelText('Message for the client');
    fireEvent.change(text, { target: { value: 'Done. Message me on WhatsApp' } });
    const go = await within(box).findByRole('button', { name: 'Send to Sales' });
    await waitFor(() => expect(go.hasAttribute('disabled')).toBe(false));
    // The server has the last word when its list has one this page did not know.
    world.post = () => {
      throw new ApiError(422, 'Remove these before you send it: payoneer.');
    };
    fireEvent.click(go);
    expect((await within(box).findByRole('alert')).querySelector('mark')?.textContent).toBe('WhatsApp');
    expect(sent).toHaveLength(0);
    fireEvent.change(text, { target: { value: 'Done. Pay with Payoneer' } });
    fireEvent.click(go);
    await waitFor(() => expect(within(box).getByRole('alert').querySelector('mark')?.textContent).toBe('Payoneer'));
    expect(sent).toHaveLength(1);
  });

  it('gives Sales one set of buttons on a delivery to send, and says so once it was sent', async () => {
    world.side = 'SALES';
    world.order = order({ status: 'readyToSend', step: 'SEND' });
    world.items = [
      item('d1', 'The report is ready', { fromSide: 'OPERATION', updateType: 'DELIVERY', orderId: 'o1', qcState: 'PASSED' } as Partial<Item>),
      item('r1', 'Passed QC. Deliver it to the client.', { fromSide: 'OPERATION', kind: 'REQUEST_DELIVERY', orderId: 'o1' } as Partial<Item>),
    ];
    open();
    const box = await screen.findByRole('group', { name: 'Send this delivery' });
    // Only Sent: the copy icon is on the message, and nothing else is offered.
    expect(within(box).getAllByRole('button')).toHaveLength(1);
    fireEvent.click(within(box).getByRole('button', { name: 'Sent' }));
    // ADR 0103: Save stays off until the proof is added.
    expect((within(box).getByRole('button', { name: 'Save' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(within(box).getByLabelText('Proof that it was sent'), { target: { files: [new File(['x'], 'sent.png', { type: 'image/png' })] } });
    await waitFor(() => expect((within(box).getByRole('button', { name: 'Save' }) as HTMLButtonElement).disabled).toBe(false));
    expect(screen.queryByText('Passed QC. Deliver it to the client.')).toBeNull();
    cleanup();

    world.order = order({ status: 'readyToSend', step: 'SEND', sent: true, yourTurn: false, withPerson: null, nextStep: 'Waiting for Delivered in the KAM sheet' });
    openOrder();
    expect(await screen.findByText(/Waiting for Delivered in the KAM sheet/)).toBeTruthy();
    expect(screen.queryByRole('group', { name: 'Send this delivery' })).toBeNull();
    expect(screen.queryByText('With nobody yet')).toBeNull();
  });

  it('opens at the message in ?item=, loading it when it is not on the page', async () => {
    nav.query = 'item=i7';
    const scrolled: string[] = [];
    const before = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = function (this: Element) {
      scrolled.push(this.id);
    };
    try {
      open();
      expect(await screen.findByText('The old message')).toBeTruthy();
      expect(request.mock.calls.some(([path]) => path === '/work/projects/p1/history?around=i7')).toBe(true);
      await waitFor(() => expect(scrolled).toContain('item-i7'));
    } finally {
      Element.prototype.scrollIntoView = before;
    }
  });

  it('asks for the order in ?order=, and still opens a project with no order', async () => {
    nav.query = 'order=o1';
    open();
    await pills();
    expect(request.mock.calls.some(([path]) => path === '/flow/projects/p1?orderId=o1')).toBe(true);
    cleanup();
    world.order = new ApiError(404, 'Order not found');
    open();
    expect(await screen.findByText('Please send the logo')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Orders' }).getAttribute('href')).toBe('/orders');
  });
});

describe('giving an order to teams', () => {
  const choices = [
    { id: 't2', name: 'Team Beta', leader: 'Rahim', selected: false },
    { id: 't1', name: 'Team Alpha', leader: 'Md Jusef', selected: true },
    { id: 't3', name: 'Team Gamma', leader: null, selected: false },
  ];

  it('ticks the order\u2019s teams, counts them and sends the main team first', async () => {
    world.order = order({}, { assignTeam: true });
    const base = request.getMockImplementation() as (path: string, opts?: unknown) => Promise<unknown>;
    request.mockImplementation(async (path: string, opts?: { method?: string; body?: unknown }) => (path.startsWith('/flow/team-choices') ? choices : base(path, opts)));
    openOrder();
    fireEvent.click(await screen.findByRole('button', { name: 'More actions' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Change team' }));
    const dialog = await screen.findByRole('dialog', { name: 'Give to teams' });
    const alpha = (await within(dialog).findByRole('checkbox', { name: /Team Alpha/ })) as HTMLInputElement;
    expect(alpha.checked).toBe(true);
    expect(within(dialog).getByText('Leader: Rahim')).toBeTruthy();
    expect(within(dialog).getByRole('button', { name: 'Save · 1 team' })).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('checkbox', { name: /Team Beta/ }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save · 2 teams' }));
    await waitFor(() => expect(sent.find((c) => c.path === '/flow/orders/o1/team')?.body).toEqual({ teamIds: ['t1', 't2'] }));
  });

  // The main team is locked; changing it and removing a saved team ask first.
  const openTeams = async (list: typeof choices, over: Partial<Order> = {}) => {
    world.order = order(over, { assignTeam: true });
    const base = request.getMockImplementation() as (path: string, opts?: unknown) => Promise<unknown>;
    request.mockImplementation(async (path: string, opts?: { method?: string; body?: unknown }) => (path.startsWith('/flow/team-choices') ? list : base(path, opts)));
    openOrder();
    fireEvent.click(await screen.findByRole('button', { name: 'More actions' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: /Change team|Give to a team/ }));
    const dialog = await screen.findByRole('dialog', { name: 'Give to teams' });
    await within(dialog).findByRole('checkbox', { name: /Team Alpha/ });
    return dialog;
  };
  const box = (d: HTMLElement, name: RegExp) => within(d).getByRole('checkbox', { name }) as HTMLInputElement;
  const teamSave = () => sent.find((c) => c.path === '/flow/orders/o1/team')?.body;
  const withBeta = choices.map((c) => (c.id === 't2' ? { ...c, selected: true } : c));

  it('disables Save with no team and says one is needed', async () => {
    const dialog = await openTeams(choices.map((c) => ({ ...c, selected: false })), { team: null });
    expect(within(dialog).getByText('At least one team is needed.')).toBeTruthy();
    expect((within(dialog).getByRole('button', { name: 'Save · 0 teams' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(box(dialog, /Team Beta/));
    expect(within(dialog).queryByText('At least one team is needed.')).toBeNull();
  });

  it('keeps a saved team that only its own Manager can remove', async () => {
    const dialog = await openTeams(withBeta.map((c) => ({ ...c, removable: c.id !== 't2' })));
    const beta = box(dialog, /Team Beta/);
    expect(beta.checked).toBe(true);
    expect(beta.disabled).toBe(true);
    expect(within(beta.closest('label') as HTMLElement).getByText("Only this team's manager can remove it")).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save \u00b7 2 teams' }));
    await waitFor(() => expect(teamSave()).toEqual({ teamIds: ['t1', 't2'] }));
  });

  it('labels the main team and does not let it be unticked', async () => {
    const dialog = await openTeams(choices);
    const alpha = box(dialog, /Team Alpha/);
    expect(alpha.disabled).toBe(true);
    expect(alpha.closest('label')?.getAttribute('title')).toBe('This is the main team. Use Make main on another team to change it.');
    expect(within(alpha.closest('label') as HTMLElement).getByText('Main')).toBeTruthy();
    fireEvent.click(box(dialog, /Team Beta/));
    expect(within(box(dialog, /Team Beta/).closest('label') as HTMLElement).getByRole('button', { name: 'Make main' })).toBeTruthy();
  });

  it('asks before Make main; Keep changes nothing; Change + Save sends it first with the confirm', async () => {
    let dialog = await openTeams(withBeta);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Make main' }));
    let ask = screen.getByRole('dialog', { name: 'Change the main team to Team Beta?' });
    expect(within(ask).getByText("This order moves to Team Beta's thread. Team Alpha's members no longer see this order, and its members are removed unless they are also in the new team.")).toBeTruthy();
    fireEvent.click(within(ask).getByRole('button', { name: 'Keep' }));
    dialog = screen.getByRole('dialog', { name: 'Give to teams' });
    expect(box(dialog, /Team Alpha/).disabled).toBe(true);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Make main' }));
    ask = screen.getByRole('dialog', { name: 'Change the main team to Team Beta?' });
    fireEvent.click(within(ask).getByRole('button', { name: 'Change' }));
    dialog = screen.getByRole('dialog', { name: 'Give to teams' });
    expect(box(dialog, /Team Beta/).disabled).toBe(true);
    expect(within(box(dialog, /Team Alpha/).closest('label') as HTMLElement).getByRole('button', { name: 'Make main' })).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save · 2 teams' }));
    await waitFor(() => expect(teamSave()).toEqual({ teamIds: ['t2', 't1'], confirmMainChange: true }));
  });

  it('asks before removing a saved team; Keep keeps it, Remove drops it from the save', async () => {
    let dialog = await openTeams(withBeta);
    fireEvent.click(box(dialog, /Team Beta/));
    let ask = screen.getByRole('dialog', { name: 'Remove Team Beta?' });
    expect(within(ask).getByText('Its members lose access to this project, and their orders here become unassigned.')).toBeTruthy();
    fireEvent.click(within(ask).getByRole('button', { name: 'Keep' }));
    dialog = screen.getByRole('dialog', { name: 'Give to teams' });
    expect(box(dialog, /Team Beta/).checked).toBe(true);
    fireEvent.click(box(dialog, /Team Beta/));
    ask = screen.getByRole('dialog', { name: 'Remove Team Beta?' });
    fireEvent.click(within(ask).getByRole('button', { name: 'Remove' }));
    dialog = screen.getByRole('dialog', { name: 'Give to teams' });
    expect(box(dialog, /Team Beta/).checked).toBe(false);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save · 1 team' }));
    await waitFor(() => expect(teamSave()).toEqual({ teamIds: ['t1'] }));
  });

  it('unticks a team ticked in this dialog without asking', async () => {
    const dialog = await openTeams(choices);
    fireEvent.click(box(dialog, /Team Gamma/));
    fireEvent.click(box(dialog, /Team Gamma/));
    expect(screen.queryByRole('dialog', { name: /Remove/ })).toBeNull();
    expect(box(dialog, /Team Gamma/).checked).toBe(false);
  });

  it("says that only the leader of an added team comes in", async () => {
    const dialog = await openTeams(choices);
    fireEvent.click(box(dialog, /Team Beta/));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save · 2 teams' }));
    await waitFor(() => expect(teamSave()).toEqual({ teamIds: ['t1', 't2'] }));
    expect(await screen.findByText("Given to Team Alpha + Team Beta. Team Beta's leader was added. Members are added by the leader.")).toBeTruthy();
  });

  it('heads the order with every team', async () => {
    world.order = order({ teams: [{ id: 't1', name: 'Team Alpha' }, { id: 't2', name: 'Team Beta' }] });
    openOrder();
    expect(await screen.findByText(/Team Alpha \+ Team Beta/)).toBeTruthy();
  });
});

describe('restricted words', () => {
  it('marks words, emails and phone numbers, not prices, dates or order numbers', () => {
    const bad = 'Call me at +8801712345678 or a@b.com';
    const hit = findRestricted(bad, ['call me']);
    expect(hit.found).toEqual(['call me', 'an email address', 'a phone number']);
    expect(segments(bad, hit.marks).filter((s) => s.marked).map((s) => s.text)).toEqual(['Call me', '+8801712345678', 'a@b.com']);
    expect(findRestricted('Order 1234567890 on 2026-12-18 costs $12,000.50, see https://x.com/1234567890123', ['email']).found).toEqual([]);
    expect(findRestricted('Ref code 1234567890', [], ['1234567890']).found).toEqual([]);
  });
});
