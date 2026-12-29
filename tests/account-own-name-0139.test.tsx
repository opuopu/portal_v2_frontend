import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, describe, expect, it, vi } from 'vitest';

const renamed = vi.fn();
let role = 'SUPER_ADMIN';
vi.mock('../src/lib/auth/session', () => ({ useSession: () => ({ user: { id: 'me', name: 'Kamruzzaman', employeeId: 'SA-1' }, renamed }) }));
vi.mock('../src/lib/auth/access', () => ({ useAccess: () => ({ data: { systemRole: role } }) }));
vi.mock('../src/lib/chat/hooks', () => ({ useMyPhoto: () => ({ data: null, isLoading: false }), useSetMyPhoto: () => ({ mutateAsync: vi.fn() }) }));
vi.mock('../src/components/chat/avatar', () => ({ PhotoEditor: () => null }));

import { AccountView } from '../src/components/account/account-view';
import type { ApiClient } from '../src/lib/api';

const fakeClient = () => {
  const request = vi.fn(async (path: string, opts?: { method?: string; body?: unknown }) => {
    if (path === '/users/me' && opts?.method === 'PATCH') return {};
    if (path === '/users/me/settings') return { showLastSeen: true, pushAllGroupMessages: false, pushShowPreview: true };
    if (path === '/push/public-key') return { enabled: false, publicKey: null };
    return { id: 'me', name: 'Md Kamruzzaman' };
  });
  return { client: { request } as unknown as ApiClient, request };
};
const wrap = (ui: React.ReactNode) => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{ui}</QueryClientProvider>);
afterEach(() => {
  cleanup();
  renamed.mockClear();
  role = 'SUPER_ADMIN';
});

describe('ADR 0139 · the Super Admin edits their own name', () => {
  it('Edit opens a box; Save sends the tidied name and updates the session', async () => {
    const { client, request } = fakeClient();
    wrap(<AccountView client={client} />);
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
    const box = screen.getByLabelText('Your name') as HTMLInputElement;
    expect(box.value).toBe('Kamruzzaman');
    fireEvent.change(box, { target: { value: '  Md   Kamruzzaman ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(request).toHaveBeenCalledWith('/users/me', { method: 'PATCH', body: { fullName: 'Md Kamruzzaman' } }));
    await waitFor(() => expect(renamed).toHaveBeenCalledWith('Md Kamruzzaman'));
    expect(screen.queryByLabelText('Your name')).toBeNull();
  });

  it('Save stays off until the name changes, and nobody else sees Edit', () => {
    const { client } = fakeClient();
    const first = wrap(<AccountView client={client} />);
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
    expect((screen.getByRole('button', { name: 'Save' }) as HTMLButtonElement).disabled).toBe(true);
    first.unmount();
    role = 'OPS_MEMBER';
    wrap(<AccountView client={client} />);
    expect(screen.queryByRole('button', { name: 'Edit' })).toBeNull();
  });
});
