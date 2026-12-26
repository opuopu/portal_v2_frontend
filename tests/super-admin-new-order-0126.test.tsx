import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// T-409 / ADR 0126: the Super Admin adds orders exactly as Sales does: the same New order button and dialogs.

const role = vi.hoisted(() => ({ value: 'SUPER_ADMIN' }));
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
vi.mock('../src/lib/flow/role', async (orig) => ({ ...(await orig<typeof import('../src/lib/flow/role')>()), useFlowRole: () => ({ role: role.value, loading: false }) }));
vi.mock('../src/lib/flow/api', async (orig) => ({
  ...(await orig<typeof import('../src/lib/flow/api')>()),
  useOverview: () => ({ isPending: false, isError: true, data: undefined, refetch: vi.fn() }),
}));

import { api } from '../src/lib/api';
import { AdminDashboard } from '../src/components/flow/admin-dashboard';

const request = api.request as unknown as ReturnType<typeof vi.fn>;
const wrap = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <AdminDashboard />
    </QueryClientProvider>,
  );

afterEach(cleanup);
beforeEach(() => {
  request.mockReset();
  role.value = 'SUPER_ADMIN';
});

describe('Super Admin dashboard: New order', () => {
  it('shows New order for the Super Admin and not for the Viewer', () => {
    wrap();
    expect(screen.getByRole('button', { name: 'New order' })).toBeTruthy();
    cleanup();
    role.value = 'VIEWER';
    wrap();
    expect(screen.queryByRole('button', { name: 'New order' })).toBeNull();
  });

  it('opens the Sales KAM dialog; with nothing found it offers Add maintenance project, which opens the same form', async () => {
    request.mockImplementation(async (path: string) => {
      if (path.startsWith('/work/kam-import')) return { rows: [], notHeld: 0, notHeldText: null };
      if (path.startsWith('/work/maintenance/options'))
        return { profiles: [{ id: 'p1', name: 'AppCake', label: 'AppCake · Sales A · Nadia' }], teams: [{ id: 't1', name: 'Tech Squad' }] };
      return {};
    });
    wrap();
    fireEvent.click(screen.getByRole('button', { name: 'New order' }));
    const dialog = screen.getByRole('dialog');
    fireEvent.change(within(dialog).getByRole('textbox'), { target: { value: '12345' } });
    fireEvent.submit(within(dialog).getByRole('textbox').closest('form') as HTMLFormElement);
    fireEvent.click(await screen.findByRole('button', { name: 'Add maintenance project' }));
    expect(await screen.findByRole('option', { name: 'AppCake · Sales A · Nadia' })).toBeTruthy();
  });
});
