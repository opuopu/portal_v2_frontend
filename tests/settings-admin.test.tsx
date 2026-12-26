import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn(), search: '', role: 'SUPER_ADMIN' as string }));

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: h.push, replace: h.replace }),
  useSearchParams: () => new URLSearchParams(h.search),
}));
vi.mock('next/link', () => ({
  default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));
vi.mock('../src/lib/flow/role', async (orig) => ({ ...(await orig<typeof import('../src/lib/flow/role')>()), useFlowRole: () => ({ role: h.role, loading: false }) }));
vi.mock('../src/lib/flow/api', async (orig) => ({
  ...(await orig<typeof import('../src/lib/flow/api')>()),
  useOrders: () => ({
    isPending: false,
    isError: false,
    isPlaceholderData: false,
    data: { rows: [], meta: { page: 1, limit: 30, total: 0, totalPage: 0, tabs: { open: 4, overdue: 1, soon: 2, issues: 0, delivered: 9, all: 14 } } },
    refetch: vi.fn(),
  }),
  useOverview: () => ({ data: { serviceLines: [{ id: 'sl1', name: 'Design' }] } }),
}));
vi.mock('../src/components/work/kam-import', () => ({ KamImportDialog: () => null }));
vi.mock('../src/components/work/maintenance-form', () => ({ MaintenanceForm: () => null }));
vi.mock('../src/lib/api', () => {
  const request = vi.fn();
  return { api: { request, requestFull: request }, ApiError: class extends Error {} };
});

import { api } from '../src/lib/api';
import { OrdersPage } from '../src/components/flow/orders-page';
import { SettingsPage } from '../src/components/flow/settings-page';
import { WordsTab } from '../src/components/flow/settings/words-tab';
import { ordersHref, parseOrdersAddress } from '../src/components/flow/admin/orders-address';
import { textToList } from '../src/components/flow/admin/text';

const request = api.request as unknown as ReturnType<typeof vi.fn>;
const wrap = (ui: React.ReactNode) => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{ui}</QueryClientProvider>);

beforeEach(() => {
  h.push.mockReset();
  h.replace.mockReset();
  request.mockReset();
  h.search = '';
  h.role = 'SUPER_ADMIN';
});
afterEach(cleanup);

describe('orders filters and the address', () => {
  it('reads every filter from the address and writes it back the same', () => {
    const url = '/orders?tab=overdue&status=inQc&serviceLineId=s1&teamId=t1&assigneeId=a1&q=acme&page=3';
    const q = parseOrdersAddress(new URL(url, 'http://x').searchParams);
    expect(q).toEqual({ tab: 'overdue', status: 'inQc', serviceLineId: 's1', teamId: 't1', assigneeId: 'a1', q: 'acme', page: 3 });
    expect(ordersHref(q)).toBe('/orders?tab=overdue&status=inQc&serviceLineId=s1&teamId=t1&assigneeId=a1&q=acme&page=3');
    expect(ordersHref({})).toBe('/orders');
    expect(parseOrdersAddress(new URLSearchParams('tab=nope&status=x&page=-2'))).toEqual({});
  });

  it('a tab click writes the address and starts again at page 1; the search note clears the search', () => {
    h.search = 'q=acme&page=2&serviceLineId=sl1';
    wrap(<OrdersPage />);
    expect(screen.getByText(/Results for/).textContent).toContain('acme');
    expect(screen.getByRole('link', { name: 'Clear search' }).getAttribute('href')).toBe('/orders?serviceLineId=sl1');
    fireEvent.click(screen.getByRole('tab', { name: /Overdue/ }));
    expect(h.push).toHaveBeenCalledWith('/orders?tab=overdue&serviceLineId=sl1&q=acme');
    fireEvent.change(screen.getByLabelText('Service line'), { target: { value: '' } });
    expect(h.push).toHaveBeenLastCalledWith('/orders?q=acme');
  });
});

describe('who sees New order', () => {
  it.each([
    ['SALES_MEMBER', true],
    ['SALES_LEADER', true],
    ['SUPER_ADMIN', true],
    ['OPS_MEMBER', false],
    ['VIEWER', false],
  ])('%s', (role, sees) => {
    h.role = role;
    wrap(<OrdersPage />);
    expect(!!screen.queryByRole('button', { name: 'New order' })).toBe(sees);
  });
});

describe('project type word lists', () => {
  it('cleans word lists', () => {
    expect(textToList('free\n Free \n\nbonus')).toEqual(['free', 'bonus']);
    expect(textToList('logo, brand', true)).toEqual(['logo', 'brand']);
  });
});

describe('restricted words', () => {
  it('saves the cleaned list with the Save button', async () => {
    request.mockImplementation(async (path: string, opts?: { method?: string }) => (opts?.method === 'PUT' ? { words: ['refund', 'free'] } : { words: ['refund'] }));
    wrap(<WordsTab />);
    const box = (await screen.findByLabelText(/One word or phrase per line/)) as HTMLTextAreaElement;
    expect(box.value).toBe('refund');
    expect((screen.getByRole('button', { name: 'Save' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(box, { target: { value: 'refund\n Free \n\nfree' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(request).toHaveBeenCalledWith('/flow/restricted-words', { method: 'PUT', body: { words: ['refund', 'Free'] } }));
    expect(await screen.findByText('Restricted words saved')).toBeTruthy();
  });
});

describe('settings access', () => {
  it('sends anyone but the Super Admin home and shows no tabs', () => {
    h.role = 'OPS_MANAGER';
    wrap(<SettingsPage />);
    expect(h.replace).toHaveBeenCalledWith('/dashboard');
    expect(screen.queryByRole('tab', { name: 'People' })).toBeNull();
  });
  it('sends BDT to Send update (ADR 0123)', () => {
    h.role = 'BDT';
    wrap(<SettingsPage />);
    expect(h.replace).toHaveBeenCalledWith('/send-update');
  });
});

const U = (o: Record<string, unknown>) => ({ isActive: true, canManage: true, members: [], parentId: null, departmentKind: null, ...o });
const M = (id: string, name: string, position: string) => ({ membershipId: `m-${id}`, userId: id, name, employeeId: `E-${id}`, designation: null, position, status: 'ACTIVE', canManage: true });
const TREE = {
  me: { systemRole: 'SUPER_ADMIN', canInvite: true, canListUsers: true, canBlock: true, canGrantTools: true, canRestore: true, canEditDesignations: true },
  units: [
    U({ id: 'od', name: 'Operation', type: 'DEPARTMENT', departmentKind: 'OPERATION', canAddTeam: true }),
    U({ id: 'l1', name: 'Design', type: 'SERVICE_LINE', parentId: 'od' }),
    U({ id: 't1', name: 'Design Team 1', type: 'TEAM', parentId: 'l1', canChangeLead: true, canEdit: true, canAddMembers: true, canAppointHead: true, members: [M('a', 'Rina Lead', 'HEAD'), M('b', 'Sam Member', 'MEMBER')] }),
    U({ id: 'sd', name: 'Sales', type: 'DEPARTMENT', departmentKind: 'SALES', canAddTeam: true, canAddMembers: true }),
    U({ id: 's1', name: 'Sales Team A', type: 'TEAM', parentId: 'sd', severalLeaders: true, canChangeLead: true, canEdit: true, canAddMembers: true, canAppointHead: true, members: [M('c', 'Lia Lead', 'HEAD')] }),
  ],
};
const serve = () =>
  request.mockImplementation(async (path: string, opts?: { method?: string; body?: unknown }) => {
    if (path === '/org-units/tree') return TREE;
    if (path.startsWith('/team-aliases')) return { data: [{ id: 'al1', text: 'dsg 1', createdAt: '', team: { id: 't1', name: 'Design Team 1' } }], meta: null };
    if (path.startsWith('/users?') || path === '/designations') return [];
    if (path === '/teams/t1/members' && opts?.method === 'POST') return { user: { fullName: 'New Person' }, temporaryPassword: 'Temp-1234', tempPasswordExpiresAt: new Date().toISOString() };
    return [];
  });

describe('Settings: teams and people', () => {
  it('a team name opens its members with the add action; Operation keeps the KAM names column', async () => {
    serve();
    h.search = 'tab=teams';
    wrap(<SettingsPage />);
    expect(await screen.findByRole('columnheader', { name: 'KAM names' })).toBeTruthy();
    expect(screen.getByText('dsg 1')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Design Team 1' }));
    expect(await screen.findByText('Sam Member')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Add member' })).toBeTruthy();
  });

  it('the Sales switch is kept in the address; Sales teams have several leaders and no KAM names', async () => {
    serve();
    h.search = 'tab=teams';
    const first = wrap(<SettingsPage />);
    await screen.findByRole('columnheader', { name: 'KAM names' });
    fireEvent.click(screen.getByRole('button', { name: 'Sales' }));
    expect(h.replace).toHaveBeenCalledWith('/settings?tab=teams&side=sales');
    first.unmount();
    h.search = 'tab=teams&side=sales';
    wrap(<SettingsPage />);
    expect(await screen.findByText('Sales Team A')).toBeTruthy();
    expect(screen.queryByRole('columnheader', { name: 'KAM names' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Actions for Sales Team A' }));
    expect(screen.getByRole('menuitem', { name: 'Add another leader' })).toBeTruthy();
    expect(screen.getByRole('menuitem', { name: 'Members' })).toBeTruthy();
  });

  it('ADR 0112 Add member: department, team, role; a team with a leader takes a Member; the password shows once', async () => {
    serve();
    h.search = 'tab=people';
    wrap(<SettingsPage />);
    fireEvent.click(await screen.findByRole('button', { name: 'Add member' }));
    // Operation first: its one team, which already has a leader.
    expect((screen.getByLabelText('Team') as HTMLSelectElement).value).toBe('t1');
    expect(screen.getByText(/Rina Lead already leads Design Team 1/)).toBeTruthy();
    expect(screen.queryByRole('tab', { name: 'Leader' })).toBeNull();
    fireEvent.change(screen.getByLabelText('Full name'), { target: { value: 'New Person' } });
    fireEvent.change(screen.getByLabelText('Employee ID'), { target: { value: 'E-77' } });
    fireEvent.click(screen.getAllByRole('button', { name: 'Add member' }).at(-1)!);
    expect((await screen.findByTestId('temp-password')).textContent).toBe('Temp-1234');
    const post = request.mock.calls.find((c) => c[0] === '/teams/t1/members');
    expect(post?.[1].body).toEqual({ fullName: 'New Person', employeeId: 'E-77', position: 'MEMBER' });
  });

  it('ADR 0112 Add member: Sales offers the whole department for a Manager', async () => {
    serve();
    h.search = 'tab=people';
    wrap(<SettingsPage />);
    fireEvent.click(await screen.findByRole('button', { name: 'Add member' }));
    fireEvent.click(screen.getByRole('tab', { name: 'Sales' }));
    const team = screen.getByLabelText('Team') as HTMLSelectElement;
    expect([...team.options].map((o) => o.textContent)).toEqual(['Whole Sales department (for a Manager)', 'Sales Team A']);
    fireEvent.change(team, { target: { value: 'sd' } });
    expect(screen.getByText('Joins the Sales department as a Manager.')).toBeTruthy();
  });
});
