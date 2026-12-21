import { useContext } from 'react';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// ADR 0104: the BDT screens.

const { request, requestFull, s } = vi.hoisted(() => ({ request: vi.fn(), requestFull: vi.fn(), s: { role: 'BDT', query: '', push: vi.fn(), replace: vi.fn() } }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: s.push, replace: s.replace }), useSearchParams: () => new URLSearchParams(s.query) }));
vi.mock('../src/lib/flow/role', async (real) => ({ ...(await real<object>()), useFlowRole: () => ({ role: s.role, loading: false }) }));
vi.mock('../src/lib/api', async () => {
  const { ApiError } = await vi.importActual<typeof import('../src/lib/api/client')>('../src/lib/api/client');
  return { ApiError, api: { request, requestFull } };
});

import { amountOf } from '../src/components/flow/add-order';
import { OrdersPage } from '../src/components/flow/orders-page';
import { OrderComposer, type ComposerProps } from '../src/components/flow/order/order-composer';
import { OpsName } from '../src/components/work/work-history';
import { BdtLog, BdtLogPage } from '../src/components/flow/bdt-log';

const wrap = (node: React.ReactNode) => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{node}</QueryClientProvider>);

beforeEach(() => {
  s.role = 'BDT';
  s.query = '';
  s.push.mockReset();
  s.replace.mockReset();
  request.mockReset().mockImplementation(async (url: string) =>
    url === '/work/bdt/profiles?q=shine' ? [{ id: 'pr1', name: 'shine_studio' }, { id: 'pr2', name: 'shine_two' }] : url === '/work/bdt/orders/a' ? { orderId: 'a', projectId: 'a', profile: { id: 'pr1', name: 'shine_studio' }, clientName: 'client a', orderNumber: null, amount: 250, deliveryDate: '2027-01-05', documentUrl: null } : url === '/work/bdt/profiles' ? [{ id: 'pr1', name: 'shine_studio' }] : url === '/work/bdt/orders' ? { projectId: 'p9', orderId: 'o9' } : url === '/flow/restricted-words' ? { words: [] } : {},
  );
});
afterEach(cleanup);

describe('Add order', () => {
  const fill = (id: string, value: string) => fireEvent.change(screen.getByLabelText(id), { target: { value } });
  it('says what is missing, sends the order and opens its chat', async () => {
    requestFull.mockResolvedValue({ data: [], meta: { page: 1, limit: 30, total: 0, totalPage: 0, tabs: { open: 0, overdue: 0, soon: 0, issues: 0, delivered: 3, all: 3 } } });
    wrap(<OrdersPage />);
    fireEvent.click(screen.getByRole('button', { name: 'Add order' }));
    const save = await within(screen.getByRole('dialog', { name: 'Add order' })).findByRole('button', { name: 'Add order' });
    expect(await screen.findByText('WIP')).toBeTruthy();
    expect(screen.queryByText('Overdue')).toBeNull();
    fireEvent.click(save);
    expect(screen.getByRole('alert').textContent).toBe('Type the profile name and choose it from the suggestions.');
    // Nothing is listed until a name is typed.
    fireEvent.focus(screen.getByLabelText('Profile'));
    expect(screen.queryByRole('listbox')).toBeNull();
    fill('Profile', 's');
    fill('Profile', 'shine');
    const hits = within(await screen.findByRole('listbox', { name: 'Profiles' })).getAllByRole('option');
    expect(hits.map((h) => h.textContent)).toEqual(['shine_studio', 'shine_two']);
    fireEvent.click(hits[0]);
    expect((screen.getByLabelText('Profile') as HTMLInputElement).value).toBe('shine_studio');
    expect(screen.queryByRole('listbox')).toBeNull();
    expect(request).not.toHaveBeenCalledWith('/work/bdt/profiles?q=s', expect.anything());
    fill('Client name', ' maria ');
    fill('Order amount ($)', 'abc');
    fireEvent.click(save);
    expect(screen.getByRole('alert').textContent).toMatch(/^Enter the order amount/);
    fill('Order amount ($)', '$1,200.50');
    fill('SO doc (special order document link, optional)', 'docs.example.com');
    fireEvent.click(save);
    expect(screen.getByRole('alert').textContent).toMatch(/^Paste the full link/);
    fill('SO doc (special order document link, optional)', '');
    fireEvent.click(save);
    await waitFor(() => expect(s.push).toHaveBeenCalledWith('/messages?project=p9'));
    expect(request).toHaveBeenCalledWith('/work/bdt/orders', { method: 'POST', body: { profileId: 'pr1', clientName: 'maria', amount: 1200.5 } });
  });

  it('a typed name that was not chosen is not a profile', async () => {
    requestFull.mockResolvedValue({ data: [], meta: { page: 1, limit: 30, total: 0, totalPage: 0 } });
    wrap(<OrdersPage />);
    fireEvent.click(screen.getByRole('button', { name: 'Add order' }));
    fill('Profile', 'shine');
    fireEvent.click(await screen.findByRole('option', { name: 'shine_two' }));
    fill('Profile', 'shine_tw');
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Add order' }));
    expect(screen.getByRole('alert').textContent).toMatch(/choose it from the suggestions/);
  });

  it('BDT fills in the Order ID later, and has no Delete', async () => {
    requestFull.mockResolvedValue({ data: [{ orderId: 'a', projectId: 'a', orderNumber: null, bdt: true, client: 'client a', profile: 'shine_studio', phase: null, assignee: null, orderDate: '2026-12-05', status: 'inProgress' }], meta: { page: 1, limit: 30, total: 1, totalPage: 1 } });
    wrap(<OrdersPage />);
    expect(await screen.findByText('No Order ID yet')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /delete/i })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Edit order of client a' }));
    const id = await screen.findByLabelText('Order ID (optional, you can add it later)');
    expect((screen.getByLabelText('Profile') as HTMLInputElement).value).toBe('shine_studio');
    fireEvent.change(id, { target: { value: 'FO77' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Order saved')).toBeTruthy();
    expect(request).toHaveBeenCalledWith('/work/bdt/orders/a', { method: 'PUT', body: { profileId: 'pr1', clientName: 'client a', orderId: 'FO77', amount: 250, deliveryDate: '2027-01-05' } });
    expect(s.push).not.toHaveBeenCalled();
  });

  it('is not for Sales', () => {
    s.role = 'SALES_MEMBER';
    wrap(<OrdersPage />);
    expect(screen.queryByRole('button', { name: 'Add order' })).toBeNull();
  });

  it('reads an amount', () => {
    expect(['250', '1,200.5', '$ 9.99', '0', '-1', '1.234', ''].map(amountOf)).toEqual([250, 1200.5, 9.99, null, null, null, null]);
  });
});

describe('the message box of a BDT order', () => {
  const onSend = vi.fn(async () => {});
  const box = (over: Partial<ComposerProps>) =>
    wrap(
      <OrderComposer side="OPERATION" lead={false} bdt orderId="o9" client="maria" orderNumbers={[]} phrases={[{ id: 'q', text: 'Hi there' } as never]} busy={false} files={null} seed={null} onQuick={vi.fn()} onSend={onSend} onIssue={vi.fn()} loadPeople={async () => []} {...over} />,
    );
  const pills = () => within(screen.getByRole('group', { name: 'What to send' })).getAllByRole('button').map((b) => b.textContent);

  it('BDT has Send update and Delivery, and a Delivery goes straight to Sales without files', async () => {
    box({});
    expect(pills()).toEqual(['Send update', 'Delivery']);
    expect(screen.queryByText('Quick reply')).toBeNull();
    expect(screen.getByPlaceholderText('Write to Sales')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Delivery' }));
    const dialog = screen.getByRole('dialog', { name: 'Delivery' });
    expect(within(dialog).queryByText('Required files')).toBeNull();
    fireEvent.change(within(dialog).getByLabelText('Message for the client'), { target: { value: 'Everything is ready' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Send to Sales' }));
    await waitFor(() => expect(onSend).toHaveBeenCalledWith(expect.objectContaining({ body: 'Everything is ready', updateType: 'DELIVERY' })));
    expect(request.mock.calls.some(([u]) => String(u).includes('/files'))).toBe(false);
  });

  it('Sales only writes to BDT', () => {
    box({ side: 'SALES' });
    expect(pills()).toEqual(['Message']);
    expect(screen.getByPlaceholderText('Write to BDT')).toBeTruthy();
  });
});

it('the BDT log keeps the line of a removed order', async () => {
  requestFull.mockResolvedValue({ data: { items: [{ id: '1', orderId: 'o1', projectId: null, orderNumber: 'FO77', client: 'maria', profile: 'shine_studio', addedBy: 'Bela', addedAt: '2026-12-01T05:00:00.000Z', state: 'REMOVED' }] }, meta: { page: 1, limit: 20, total: 1, totalPage: 1 } });
  wrap(<BdtLog />);
  const row = (await screen.findByText('FO77')).closest('tr')!;
  expect(row.textContent).toContain('mariashine_studioBela');
  expect(within(row).getByText('Removed')).toBeTruthy();
  expect(within(row).queryByRole('button')).toBeNull();
  expect(within(row).queryByRole('link')).toBeNull();
  await screen.findByRole('option', { name: 'shine_studio' });
  fireEvent.change(screen.getByLabelText('Filter by profile'), { target: { value: 'pr1' } });
  fireEvent.change(screen.getByLabelText('Search by Order ID or name'), { target: { value: 'maria' } });
  await waitFor(() => expect(String(requestFull.mock.calls.at(-1)?.[0])).toMatch(/profileId=pr1.*q=maria|q=maria.*profileId=pr1/));
});

it('the Super Admin deletes a wrong order, after being asked once', async () => {
  requestFull.mockResolvedValue({ data: { items: [{ id: '1', orderId: 'o1', projectId: 'p1', orderNumber: 'FO77', client: 'maria', profile: 'shine_studio', addedBy: 'Bela', addedAt: '2026-12-01T05:00:00.000Z', state: 'WIP' }] }, meta: { page: 1, limit: 20, total: 1, totalPage: 1 } });
  wrap(<BdtLog />);
  const open = () => fireEvent.click(screen.getByRole('button', { name: 'Delete order FO77' }));
  const deletes = () => request.mock.calls.filter(([, o]) => o?.method === 'DELETE').map(([u]) => u);
  await screen.findByText('FO77');
  fireEvent.click(screen.getByText('maria'));
  expect(s.push).toHaveBeenLastCalledWith('/orders/p1');
  s.push.mockReset();
  open();
  fireEvent.click(screen.getByRole('button', { name: 'Keep' }));
  expect(deletes()).toEqual([]);
  open();
  fireEvent.click(within(screen.getByRole('dialog', { name: 'Delete order' })).getByRole('button', { name: 'Delete order' }));
  await screen.findByText('Order deleted');
  expect(deletes()).toEqual(['/work/bdt/orders/o1']);
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(s.push).not.toHaveBeenCalled();
});

it('the BDT page is the Super Admin\'s only', () => {
  wrap(<BdtLogPage />);
  expect(s.replace).toHaveBeenCalled();
  expect(requestFull).not.toHaveBeenCalled();
});

it('a BDT message says BDT, not Operation', () => {
  const Side = () => <>{useContext(OpsName)}</>;
  render(<Side />);
  expect(document.body.textContent).toBe('Operation');
  cleanup();
  render(<OpsName.Provider value="BDT"><Side /></OpsName.Provider>);
  expect(document.body.textContent).toBe('BDT');
});

it('the Orders list says WIP until an order is delivered', async () => {
  const row = (id: string, status: string) => ({ orderId: id, projectId: id, orderNumber: id, client: `client ${id}`, profile: 'shine_studio', service: '', phase: null, serviceLine: null, team: null, assignee: null, orderDate: '2026-12-05', dueAt: null, overdue: false, step: 'WORK', status, stepLabel: '', progress: null, openIssue: false, withPerson: null, nextStep: '' });
  requestFull.mockResolvedValue({ data: [row('a', 'inProgress'), row('b', 'readyToSend'), row('c', 'delivered')], meta: { page: 1, limit: 30, total: 3, totalPage: 1 } });
  wrap(<OrdersPage />);
  const chip = async (id: string) => (await screen.findByText(`client ${id}`)).closest('tr')!.querySelector('.f-chip')!.textContent;
  expect([await chip('a'), await chip('b'), await chip('c')]).toEqual(['WIP', 'WIP', 'Delivered']);
});

it('BDT searches and filters its orders; everything is in the address', async () => {
  s.query = 'tab=delivered&from=2026-12-01&to=2026-12-31';
  requestFull.mockResolvedValue({ data: [], meta: { page: 1, limit: 30, total: 0, totalPage: 0 } });
  wrap(<OrdersPage />);
  await waitFor(() => expect(String(requestFull.mock.calls.at(-1)?.[0])).toContain('from=2026-12-01&to=2026-12-31'));
  await screen.findByRole('option', { name: 'shine_studio' });
  fireEvent.change(screen.getByLabelText('Filter by profile'), { target: { value: 'pr1' } });
  expect(s.replace).toHaveBeenLastCalledWith('/orders?tab=delivered&profileId=pr1&from=2026-12-01&to=2026-12-31');
  fireEvent.change(screen.getByLabelText('Search by Order ID or name'), { target: { value: ' FO77 ' } });
  await waitFor(() => expect(s.replace).toHaveBeenLastCalledWith('/orders?tab=delivered&from=2026-12-01&to=2026-12-31&q=FO77'));
  fireEvent.click(screen.getByRole('button', { name: 'Clear filters' }));
  expect(s.replace).toHaveBeenLastCalledWith('/orders?tab=delivered');
});
