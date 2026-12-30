import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// The Team and Member filters of the Orders page: who gets which select, a team change clears the member, and both
// values stay in the address so the tabs and the list keep them.

const { request, requestFull, s } = vi.hoisted(() => ({ request: vi.fn(), requestFull: vi.fn(), s: { role: 'OPS_MANAGER', query: '', push: vi.fn(), replace: vi.fn() } }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: s.push, replace: s.replace }), useSearchParams: () => new URLSearchParams(s.query) }));
vi.mock('../src/lib/flow/role', async (real) => ({ ...(await real<object>()), useFlowRole: () => ({ role: s.role, loading: false }) }));
vi.mock('../src/lib/api', async () => {
  const { ApiError } = await vi.importActual<typeof import('../src/lib/api/client')>('../src/lib/api/client');
  return { ApiError, api: { request, requestFull } };
});

import { OrdersPage } from '../src/components/flow/orders-page';
import { orderFilterSelects } from '../src/components/flow/orders-filters';

const CHOICES = {
  teams: [
    { id: 't1', name: 'Code Crafters' },
    { id: 't2', name: 'Team Astra' },
  ],
  members: [
    { id: 'm1', name: 'Rafi Ahmed', teamIds: ['t1'] },
    { id: 'm2', name: 'Sabbir Hossain', teamIds: ['t2'] },
    { id: 'm3', name: 'Tania Akter', teamIds: ['t1', 't2'] },
  ],
};
const wrap = () => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><OrdersPage /></QueryClientProvider>);
const options = (label: string) => Array.from((screen.getByLabelText(label) as HTMLSelectElement).options).map((o) => o.textContent);

beforeEach(() => {
  s.role = 'OPS_MANAGER';
  s.query = '';
  s.push.mockReset();
  request.mockReset().mockImplementation(async (url: string) => (url === '/flow/order-filters' ? CHOICES : url === '/flow/overview' ? { serviceLines: [] } : {}));
  requestFull.mockReset().mockResolvedValue({ data: [], meta: { page: 1, limit: 30, total: 0, totalPage: 0, tabs: { open: 2, overdue: 0, soon: 0, issues: 0, delivered: 1, all: 3 } } });
});
afterEach(cleanup);

describe('Orders page Team and Member filters', () => {
  it('gives each role its selects', () => {
    expect(orderFilterSelects('SUPER_ADMIN')).toEqual({ team: true, member: true });
    expect(orderFilterSelects('VIEWER')).toEqual({ team: true, member: true });
    expect(orderFilterSelects('OPS_MANAGER')).toEqual({ team: true, member: true });
    expect(orderFilterSelects('OPS_LEADER')).toEqual({ team: false, member: true });
    for (const r of ['OPS_MEMBER', 'SALES_LEADER', 'SALES_MEMBER', 'BDT', 'NONE'] as const) expect(orderFilterSelects(r)).toEqual({ team: false, member: false });
  });

  it('an Operations Manager gets both; the members follow the chosen team, and a team change clears the member', async () => {
    s.query = 'tab=overdue&teamId=t2&assigneeId=m2&page=3';
    wrap();
    await waitFor(() => expect(options('Team')).toEqual(['All teams', 'Code Crafters', 'Team Astra']));
    expect(options('Member')).toEqual(['All members', 'Sabbir Hossain', 'Tania Akter']);
    expect((screen.getByLabelText('Member') as HTMLSelectElement).value).toBe('m2');
    // The list asks the server with both filters, and the tab counts come from that answer.
    expect(requestFull).toHaveBeenCalledWith('/flow/orders?tab=overdue&teamId=t2&assigneeId=m2&page=3&limit=30');
    fireEvent.change(screen.getByLabelText('Team'), { target: { value: 't1' } });
    expect(s.push).toHaveBeenLastCalledWith('/orders?tab=overdue&teamId=t1');
    fireEvent.change(screen.getByLabelText('Member'), { target: { value: 'm3' } });
    expect(s.push).toHaveBeenLastCalledWith('/orders?tab=overdue&teamId=t2&assigneeId=m3');
    fireEvent.change(screen.getByLabelText('Team'), { target: { value: '' } });
    expect(s.push).toHaveBeenLastCalledWith('/orders?tab=overdue');
  });

  it('a tab change keeps both filters in the address', async () => {
    s.query = 'teamId=t1&assigneeId=m1';
    wrap();
    fireEvent.click(await screen.findByRole('tab', { name: /Delivered/ }));
    expect(s.push).toHaveBeenLastCalledWith('/orders?tab=delivered&teamId=t1&assigneeId=m1');
  });

  it('with no team chosen the Manager sees every member of their teams; "All members" removes the filter', async () => {
    s.query = 'assigneeId=m1';
    wrap();
    await waitFor(() => expect(options('Member')).toEqual(['All members', 'Rafi Ahmed', 'Sabbir Hossain', 'Tania Akter']));
    fireEvent.change(screen.getByLabelText('Member'), { target: { value: '' } });
    expect(s.push).toHaveBeenLastCalledWith('/orders');
  });

  it('a Team Leader gets the Member select only', async () => {
    s.role = 'OPS_LEADER';
    wrap();
    await waitFor(() => expect(options('Member')).toHaveLength(4));
    expect(screen.queryByLabelText('Team')).toBeNull();
  });

  it('an Operation member and Sales get nothing new and never ask for the choices', async () => {
    for (const role of ['OPS_MEMBER', 'SALES_MEMBER']) {
      s.role = role;
      wrap();
      await screen.findByRole('tab', { name: /Delivered/ });
      expect(screen.queryByLabelText('Team')).toBeNull();
      expect(screen.queryByLabelText('Member')).toBeNull();
      cleanup();
    }
    expect(request).not.toHaveBeenCalledWith('/flow/order-filters');
  });
});
