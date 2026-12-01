import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../src/lib/auth/session', () => ({ useSession: () => ({ user: { id: 'me', name: 'Me Myself', employeeId: 'E0' } }) }));
vi.mock('../src/lib/chat/hooks', () => ({ useMyPhoto: () => ({ data: null, isLoading: false }), useSetMyPhoto: () => ({ mutateAsync: vi.fn() }) }));
vi.mock('../src/components/chat/avatar', () => ({ PhotoEditor: () => null }));

import { AccountView, Notifications } from '../src/components/account/account-view';
import type { ApiClient } from '../src/lib/api';

// T-144 "Show my last seen" and T-148 notifications on the Account page.
const fakeClient = () => {
  const settings = { showLastSeen: true, pushAllGroupMessages: false, pushShowPreview: true };
  const request = vi.fn(async (path: string, opts?: { method?: string; body?: Record<string, boolean> }) => {
    if (path === '/users/me/settings') return settings;
    if (opts?.method === 'PATCH') return Object.assign(settings, opts.body);
    if (path === '/push/public-key') return { enabled: false, publicKey: null };
    return {};
  });
  return { client: { request } as unknown as ApiClient, request };
};
const wrap = (ui: React.ReactNode) => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{ui}</QueryClientProvider>);
afterEach(cleanup);

describe('account settings', () => {
  it('saves "Show my last seen" for the caller', async () => {
    const { client, request } = fakeClient();
    wrap(<AccountView client={client} />);
    const box = (await screen.findByLabelText(/Show my last seen/)) as HTMLInputElement;
    await waitFor(() => expect(box.disabled).toBe(false));
    expect(box.checked).toBe(true);
    fireEvent.click(box);
    await waitFor(() => expect(request).toHaveBeenCalledWith('/users/me/privacy-settings', { method: 'PATCH', body: { showLastSeen: false } }));
  });

  it('says when push is not set up on the server, and still offers the settings with their defaults', async () => {
    const { client } = fakeClient();
    wrap(<Notifications client={client} push={{ state: async () => 'off-on-server', enable: vi.fn(), disable: vi.fn() }} />);
    expect(await screen.findByText(/not set up on this portal/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Turn on' })).toBeNull();
    await waitFor(() => expect((screen.getByLabelText(/Notify me for all group messages/) as HTMLInputElement).disabled).toBe(false));
    expect((screen.getByLabelText(/Notify me for all group messages/) as HTMLInputElement).checked).toBe(false);
    expect((screen.getByLabelText(/Show message preview/) as HTMLInputElement).checked).toBe(true);
    expect(screen.getByText(/Add to Home Screen/)).toBeTruthy();
  });

  it('turns this browser on after a click, and saves the two settings', async () => {
    const { client, request } = fakeClient();
    const enable = vi.fn(async () => 'on' as const);
    wrap(<Notifications client={client} push={{ state: async () => 'off', enable, disable: vi.fn() }} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Turn on' }));
    expect(await screen.findByRole('button', { name: 'Turn off on this browser' })).toBeTruthy();
    expect(enable).toHaveBeenCalledWith(client);
    const groups = screen.getByLabelText(/Notify me for all group messages/) as HTMLInputElement;
    await waitFor(() => expect(groups.disabled).toBe(false));
    fireEvent.click(groups);
    await waitFor(() => expect(request).toHaveBeenCalledWith('/users/me/notification-settings', { method: 'PATCH', body: { pushAllGroupMessages: true } }));
  });
});
