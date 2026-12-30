import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, describe, expect, it, vi } from 'vitest';

const access = vi.hoisted(() => ({ current: { systemRole: 'MEMBER', menu: [], toolPermissions: [], capabilities: {} as Record<string, boolean> } }));
vi.mock('../src/lib/auth/access', () => ({ useAccess: () => ({ data: access.current, isLoading: false }) }));
vi.mock('../src/lib/auth/session', () => ({ useSession: () => ({ user: { id: 'me', name: 'Me', employeeId: 'E0' } }) }));
vi.mock('../src/lib/chat/hooks', () => ({ useMyPhoto: () => ({ data: null, isLoading: false }), useSetMyPhoto: () => ({ mutateAsync: vi.fn() }) }));
vi.mock('../src/components/chat/avatar', () => ({ PhotoEditor: () => null }));

import { SettingsPage, mayEditShifts, shiftEditError } from '../src/components/settings/shift-times';
import { Notifications } from '../src/components/account/account-view';
import { ApiError, type ApiClient } from '../src/lib/api';

// T-286: Settings, section Shift times, and the Lead's "Play sound for every notification".
type Opts = { method?: string; body?: Record<string, unknown> };
const shifts = () => [
  { id: 's1', name: 'Morning', startTime: '06:00', endTime: '14:00', isActive: true, isCurrent: false },
  { id: 's2', name: 'Night', startTime: '22:00', endTime: '06:00', isActive: true, isCurrent: true },
  { id: 's3', name: 'Old', startTime: '10:00', endTime: '18:00', isActive: false, isCurrent: false },
];
const fakeClient = (fail?: ApiError) => {
  const request = vi.fn(async (path: string, opts?: Opts) => {
    if (path.startsWith('/shifts') && !opts?.method) return shifts();
    if (fail) throw fail;
    return {};
  });
  return { client: { request } as unknown as ApiClient, request };
};
const wrap = (ui: React.ReactNode) => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{ui}</QueryClientProvider>);
const setAccess = (capabilities: Record<string, boolean>, systemRole = 'MEMBER') => {
  access.current = { systemRole, menu: [], toolPermissions: [], capabilities };
};
const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
afterEach(cleanup);

describe('Settings · Shift times', () => {
  it('is hidden for a Lead and asks for no shifts', () => {
    setAccess({ canEditShifts: false, canManageProfiles: true, isTeamLead: true });
    const { client, request } = fakeClient();
    wrap(<SettingsPage client={client} />);
    expect(screen.queryByText('Shift times')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Add shift' })).toBeNull();
    // T-305: the page still asks for Ticket hours, which a Lead may read.
    expect(request.mock.calls.some(([path]) => String(path).startsWith('/shifts'))).toBe(false);
  });

  it('gates only on the server flag canEditShifts', () => {
    expect(mayEditShifts(undefined)).toBe(false);
    expect(mayEditShifts({ systemRole: 'MEMBER', menu: [], toolPermissions: [], capabilities: { canManageProfiles: true } })).toBe(false);
    expect(mayEditShifts({ systemRole: 'MEMBER', menu: [], toolPermissions: [], capabilities: { canManageProfiles: true, canEditShifts: false } })).toBe(false);
    expect(mayEditShifts({ systemRole: 'MEMBER', menu: [], toolPermissions: [], capabilities: { canEditShifts: true } })).toBe(true);
    expect(mayEditShifts({ systemRole: 'MEMBER', menu: [], toolPermissions: [], capabilities: {} })).toBe(false);
  });

  it('lists every shift for an editor, switched-off ones included', async () => {
    setAccess({ canEditShifts: true });
    const { client, request } = fakeClient();
    wrap(<SettingsPage client={client} />);
    expect(await screen.findByText('Morning')).toBeTruthy();
    expect(request).toHaveBeenCalledWith('/shifts?includeInactive=true');
    expect(screen.getByText('6:00 AM to 2:00 PM')).toBeTruthy();
    expect(screen.getByText(/10:00 PM to 6:00 AM, ends the next day/)).toBeTruthy();
    expect(screen.getByText('Off')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Switch on Old' })).toBeTruthy();
  });

  it('inside Settings › More leaves the shift times out (Settings has a Shifts tab)', async () => {
    setAccess({ canEditShifts: true });
    const { client, request } = fakeClient();
    wrap(<SettingsPage client={client} embedded />);
    await waitFor(() => expect(request).toHaveBeenCalled());
    expect(screen.queryByText('Morning')).toBeNull();
    expect(request).not.toHaveBeenCalledWith('/shifts?includeInactive=true');
  });

  it('adds a shift, shows the next-day hint and says Saved.', async () => {
    setAccess({ canEditShifts: true });
    const { client, request } = fakeClient();
    wrap(<SettingsPage client={client} />);
    await screen.findByText('Morning');
    fireEvent.click(screen.getByRole('button', { name: 'Add shift' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(screen.getByRole('alert').textContent).toBe('Enter a name.');
    type('Name', ' Evening ');
    type('Start', '18:00');
    type('End', '02:00');
    expect(screen.getByText('This shift ends the next day.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(request).toHaveBeenCalledWith('/shifts', { method: 'POST', body: { name: 'Evening', startTime: '18:00', endTime: '02:00' } }));
    expect(await screen.findByText('Saved.')).toBeTruthy();
  });

  it('refuses equal times without a request', async () => {
    setAccess({ canEditShifts: true });
    const { client, request } = fakeClient();
    wrap(<SettingsPage client={client} />);
    await screen.findByText('Morning');
    fireEvent.click(screen.getByRole('button', { name: 'Add shift' }));
    type('Name', 'Flat');
    type('Start', '09:00');
    type('End', '09:00');
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(screen.getByRole('alert').textContent).toBe('Start and End cannot be the same time.');
    expect(request.mock.calls.some(([, o]) => (o as Opts | undefined)?.method)).toBe(false);
  });

  it('edits a shift and sends only the changed fields', async () => {
    setAccess({ canEditShifts: true });
    const { client, request } = fakeClient();
    wrap(<SettingsPage client={client} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Edit Morning' }));
    expect((screen.getByLabelText('Name') as HTMLInputElement).value).toBe('Morning');
    type('End', '15:00');
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(request).toHaveBeenCalledWith('/shifts/s1', { method: 'PATCH', body: { endTime: '15:00' } }));
  });

  it('switches a shift off and back on', async () => {
    setAccess({ canEditShifts: true });
    const { client, request } = fakeClient();
    wrap(<SettingsPage client={client} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Switch off Morning' }));
    await waitFor(() => expect(request).toHaveBeenCalledWith('/shifts/s1', { method: 'PATCH', body: { isActive: false } }));
    await waitFor(() => expect((screen.getByRole('button', { name: 'Switch on Old' }) as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(screen.getByRole('button', { name: 'Switch on Old' }));
    await waitFor(() => expect(request).toHaveBeenCalledWith('/shifts/s3', { method: 'PATCH', body: { isActive: true } }));
  });

  it('shows the server sentence for a taken name and never technical text', async () => {
    setAccess({ canEditShifts: true });
    const taken = 'A shift with this name already exists. Use another name.';
    const { client } = fakeClient(new ApiError(409, taken));
    wrap(<SettingsPage client={client} />);
    await screen.findByText('Morning');
    fireEvent.click(screen.getByRole('button', { name: 'Add shift' }));
    type('Name', 'Morning');
    type('Start', '07:00');
    type('End', '15:00');
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText(taken)).toBeTruthy();
    expect(shiftEditError(new ApiError(500, 'PrismaClientKnownRequestError P2002'))).toBe('Something went wrong. Try again. If it keeps happening, tell your Lead.');
    expect(shiftEditError(new ApiError(403, 'Forbidden'))).toBe('You cannot do this. Ask your Lead.');
    expect(shiftEditError(new TypeError('Failed to fetch'))).toBe('Could not save. Check your connection and try again.');
  });
});

describe('Account · Play sound for every notification', () => {
  const settingsClient = (settings: Record<string, boolean>) => {
    const request = vi.fn(async (path: string, opts?: Opts) => {
      if (path === '/users/me/settings') return settings;
      if (opts?.method === 'PATCH') return Object.assign(settings, opts.body);
      return {};
    });
    return { client: { request } as unknown as ApiClient, request };
  };
  const push = { state: async () => 'off-on-server' as const, enable: vi.fn(), disable: vi.fn() };

  it('is off by default for a Lead and saves with one PATCH', async () => {
    setAccess({ isTeamLead: true });
    const { client, request } = settingsClient({ showLastSeen: true, notifySound: true, leadSoundAll: false });
    wrap(<Notifications client={client} push={push} />);
    const box = (await screen.findByLabelText(/Play sound for every notification/)) as HTMLInputElement;
    await waitFor(() => expect(box.disabled).toBe(false));
    expect(box.checked).toBe(false);
    fireEvent.click(box);
    await waitFor(() => expect(request).toHaveBeenCalledWith('/users/me/notification-settings', { method: 'PATCH', body: { leadSoundAll: true } }));
    await waitFor(() => expect((screen.getByLabelText(/Play sound for every notification/) as HTMLInputElement).checked).toBe(true));
  });

  it('is hidden when the server says the person leads no team, sends no flag, or does not send the setting', async () => {
    setAccess({ isTeamLead: false });
    const a = settingsClient({ showLastSeen: true, leadSoundAll: false });
    wrap(<Notifications client={a.client} push={push} />);
    await waitFor(() => expect((screen.getByLabelText(/Play a sound for new notifications/) as HTMLInputElement).disabled).toBe(false));
    expect(screen.queryByLabelText(/Play sound for every notification/)).toBeNull();
    cleanup();
    setAccess({});
    const c = settingsClient({ showLastSeen: true, leadSoundAll: false });
    wrap(<Notifications client={c.client} push={push} />);
    await waitFor(() => expect((screen.getByLabelText(/Play a sound for new notifications/) as HTMLInputElement).disabled).toBe(false));
    expect(screen.queryByLabelText(/Play sound for every notification/)).toBeNull();
    cleanup();
    setAccess({ isTeamLead: true });
    const b = settingsClient({ showLastSeen: true });
    wrap(<Notifications client={b.client} push={push} />);
    await waitFor(() => expect((screen.getByLabelText(/Play a sound for new notifications/) as HTMLInputElement).disabled).toBe(false));
    expect(screen.queryByLabelText(/Play sound for every notification/)).toBeNull();
  });
});
