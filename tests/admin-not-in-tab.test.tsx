import { cleanup, render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Overview } from '../src/lib/flow/types';

// ADR 0147: the Super Admin's safety list of open orders that the current KAM tab does not have.

const data = vi.hoisted(() => ({ value: null as unknown }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), usePathname: () => '/dashboard', useSearchParams: () => new URLSearchParams() }));
vi.mock('next/link', () => ({
  default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));
vi.mock('../src/lib/update-sheet/files', () => ({ uploadAttachment: vi.fn(), openAttachment: vi.fn() }));
vi.mock('../src/lib/api', async () => {
  const { ApiError } = await vi.importActual<typeof import('../src/lib/api/client')>('../src/lib/api/client');
  return { ApiError, api: { request: vi.fn() } };
});
vi.mock('../src/lib/auth/session', () => ({ useSession: () => ({ status: 'authenticated', user: { id: 'u1', name: 'Admin' } }) }));
vi.mock('../src/lib/flow/role', async (orig) => ({ ...(await orig<typeof import('../src/lib/flow/role')>()), useFlowRole: () => ({ role: 'SUPER_ADMIN', loading: false }) }));
vi.mock('../src/lib/flow/api', async (orig) => ({
  ...(await orig<typeof import('../src/lib/flow/api')>()),
  useOverview: () => ({ isPending: false, isError: false, data: data.value, refetch: vi.fn() }),
}));

import { AdminDashboard } from '../src/components/flow/admin-dashboard';

const base: Overview = {
  role: 'SUPER_ADMIN',
  scope: [],
  counts: { needsTeam: 0, needsMember: 0, readyToStart: 0, inProgress: 0, inQc: 0, readyToSend: 0, delivered: 0 },
  overdue: 0,
  dueSoon: 0,
  openIssues: 0,
  whoHasWork: [],
  openTotal: 0,
  serviceLines: [],
  teams: [],
  members: [],
  assignTeam: [],
  assignMember: [],
  issuesToResolve: [],
  nextSteps: [],
  myOrders: [],
  lead: null,
  notInTab: null,
};
const wrap = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <AdminDashboard />
    </QueryClientProvider>,
  );

afterEach(cleanup);

describe("Open, but not in this month's tab", () => {
  it('lists each order with client, order number, team and last month, and opens the order', () => {
    data.value = {
      ...base,
      notInTab: {
        total: 2,
        rows: [
          { orderId: 'o1', projectId: 'p1', client: 'harbor_studio', orderNumber: 'FO5521', team: 'Falcon', lastMonth: '2026-12' },
          { orderId: 'o2', projectId: 'p2', client: 'lumen_apps', orderNumber: null, team: null, lastMonth: '2026-11' },
        ],
      },
    };
    wrap();
    const table = screen.getByRole('table', { name: "Open, but not in this month's tab" });
    expect(screen.getByText("Open, but not in this month's tab · 2")).toBeTruthy();
    const first = within(table).getByRole('link', { name: 'harbor_studio' });
    expect(first.getAttribute('href')).toBe('/orders/p1?order=o1');
    expect(within(table).getByText('FO5521')).toBeTruthy();
    expect(within(table).getByText('December 2026')).toBeTruthy();
    expect(within(table).getByText('No order number')).toBeTruthy();
    expect(within(table).getByText('No team')).toBeTruthy();
    expect(within(table).getByText('November 2026')).toBeTruthy();
  });

  it('is not shown when every open order is in the tab', () => {
    data.value = { ...base, notInTab: { total: 0, rows: [] } };
    wrap();
    expect(screen.queryByText(/not in this month's tab/)).toBeNull();
  });
});
