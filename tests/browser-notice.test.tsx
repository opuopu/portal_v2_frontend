import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// T-180 / ADR 0037: browser notifications in a background tab, grouping inside ten seconds, the tab title
// count, the one-time permission question, and the settings on the Account page.

const state = vi.hoisted(() => ({ settings: {} as Record<string, unknown>, unread: 0, pushed: [] as string[] }));

vi.mock('../src/lib/api', () => ({
  api: {
    request: async (path: string) => (path === '/users/me/settings' ? state.settings : path === '/notifications/unread-count' ? { count: state.unread } : { token: 'x' }),
    requestFull: async () => ({ data: [], meta: { unreadCount: state.unread } }),
  },
}));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: (href: string) => state.pushed.push(href) }) }));
vi.mock('next/link', () => ({ default: ({ href, children }: { href: string; children: React.ReactNode }) => <a href={href}>{children}</a> }));
vi.mock('../src/lib/auth/session', () => ({ useSession: () => ({ user: { id: 'me', name: 'Me', employeeId: 'E0' } }) }));
vi.mock('../src/lib/auth/access', () => ({ useAccess: () => ({ data: { systemRole: 'SUPER_ADMIN' } }) }));
vi.mock('../src/lib/chat/hooks', () => ({ useMyPhoto: () => ({ data: null, isLoading: false }), useSetMyPhoto: () => ({ mutateAsync: vi.fn() }) }));
vi.mock('../src/components/chat/avatar', () => ({ PhotoEditor: () => null }));

import { NotificationsProvider, type RealtimeClient } from '../src/components/notifications/notifications-provider';
import { BrowserNotifyPrompt } from '../src/components/notifications/browser-notify-prompt';
import { Notifications, WaitingThreshold } from '../src/components/account/account-view';
import { createGrouper, titleWithCount, type ShowBrowser } from '../src/lib/realtime/browser-notice';
import type { ApiClient } from '../src/lib/api';

const requestPermission = vi.fn(async () => 'granted');
const setPermission = (p: NotificationPermission) => {
  (globalThis as unknown as { Notification: unknown }).Notification = Object.assign(function Notification() {}, { permission: p, requestPermission });
};
const setHidden = (hidden: boolean) => {
  Object.defineProperty(document, 'visibilityState', { value: hidden ? 'hidden' : 'visible', configurable: true });
  vi.spyOn(document, 'hasFocus').mockReturnValue(!hidden);
};

beforeEach(() => {
  state.settings = {};
  state.unread = 0;
  state.pushed = [];
  setPermission('granted');
  setHidden(true);
  window.localStorage.clear();
  document.title = 'Portal';
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const fakeClient = () => {
  let publish: (data: unknown) => void = () => {};
  const client: RealtimeClient = {
    on: ((event: string, cb: (ctx: { data: unknown }) => void) => {
      if (event === 'publication') publish = (data) => cb({ data });
    }) as RealtimeClient['on'],
    connect: () => {},
    disconnect: () => {},
  };
  return { client, publish: (d: unknown) => publish(d) };
};
const ev = (id: string, payload: Record<string, unknown>, type = 'WORK_ITEM_NEW') => ({
  type: 'notification',
  notification: { id, type, payload: { projectId: 'p1', projectName: 'Harbor', ...payload }, createdAt: '2026-11-30T09:00:00Z' },
});
const mount = (showBrowser: ShowBrowser, sound: () => void = vi.fn()) => {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const { client, publish } = fakeClient();
  render(
    <QueryClientProvider client={qc}>
      <NotificationsProvider createClient={() => client} sound={sound} showBrowser={showBrowser}>
        <p>page</p>
      </NotificationsProvider>
    </QueryClientProvider>,
  );
  return { qc, publish };
};

describe('helpers', () => {
  it('puts the count in front of the title and replaces an old one', () => {
    expect(titleWithCount('Portal', 3)).toBe('(3) Portal');
    expect(titleWithCount('(3) Portal', 5)).toBe('(5) Portal');
    expect(titleWithCount('(5) Portal', 0)).toBe('Portal');
    expect(titleWithCount('Portal', 120)).toBe('(99+) Portal');
  });

  it('gives a stable title when the page title is empty, so the head observer cannot loop', () => {
    // During a route change the title can be empty. The browser trims document.title, so "(2) " would be read
    // back as "(2)" and rewritten forever, freezing the tab.
    expect(titleWithCount('', 2)).toBe('(2)');
    expect(titleWithCount('(2)', 2)).toBe('(2)');
    expect(titleWithCount('  Portal  ', 2)).toBe('(2) Portal');
    expect(titleWithCount('(2)', 0)).toBe('');
    // Applying it to its own (trimmed) output never changes it again.
    for (const t of ['', 'Portal', '(9) Portal', '(99+)']) {
      for (const n of [0, 2, 150]) {
        const once = titleWithCount(t, n);
        expect(titleWithCount(once.trim(), n)).toBe(once);
      }
    }
  });

  it('groups one project for ten seconds from the first notification', () => {
    const g = createGrouper();
    expect(g('p1', 0)).toBe(1);
    expect(g('p1', 4000)).toBe(2);
    expect(g('p2', 5000)).toBe(1);
    expect(g('p1', 9000)).toBe(3);
    expect(g('p1', 10_500)).toBe(1);
  });
});

describe('browser notifications', () => {
  it('a background tab gets one for a real update; the click opens the item', async () => {
    const show = vi.fn();
    const { qc, publish } = mount(show);
    await waitFor(() => expect(qc.getQueryData(['account', 'settings'])).toBeTruthy());
    act(() => publish(ev('1', { itemId: 'i1', popup: true, text: 'New work update · Harbor · from Rakib' })));
    expect(show).toHaveBeenCalledTimes(1);
    expect(show.mock.calls[0][1]).toEqual({ body: 'New work update · Harbor · from Rakib', tag: 'work-p1' });
    show.mock.calls[0][2]();
    expect(state.pushed).toEqual(['/my-work?project=p1&item=i1']);
  });

  it('never pops up for quick updates or status changes, nor in a tab the person is looking at', async () => {
    const show = vi.fn();
    const { qc, publish } = mount(show);
    await waitFor(() => expect(qc.getQueryData(['account', 'settings'])).toBeTruthy());
    act(() => publish(ev('1', { projectId: 'q1', itemId: 'i1', popup: false, text: 'Rakib: Working on it · Harbor' }, 'WORK_QUICK_UPDATE')));
    act(() => publish(ev('2', { projectId: 'q2', itemId: 'i2', popup: false, text: 'Rakib marked your update Done · Harbor' }, 'WORK_STATUS_CHANGED')));
    setHidden(false);
    act(() => publish(ev('3', { projectId: 'q3', itemId: 'i3', popup: true, text: 'New work update · Harbor · from Rakib' })));
    expect(show).not.toHaveBeenCalled();
    expect(screen.getByText('Rakib: Working on it · Harbor')).toBeTruthy();
  });

  it('respects the person turning browser notifications off, and a browser that was not allowed', async () => {
    state.settings = { notifyBrowser: false };
    const show = vi.fn();
    const { qc, publish } = mount(show);
    await waitFor(() => expect(qc.getQueryData(['account', 'settings'])).toMatchObject({ notifyBrowser: false }));
    act(() => publish(ev('1', { itemId: 'i1', popup: true, text: 'A' })));
    cleanup();
    state.settings = {};
    setPermission('denied');
    const show2 = vi.fn();
    const second = mount(show2);
    await waitFor(() => expect(second.qc.getQueryData(['account', 'settings'])).toBeTruthy());
    act(() => second.publish(ev('2', { itemId: 'i2', popup: true, text: 'B' })));
    expect(show).not.toHaveBeenCalled();
    expect(show2).not.toHaveBeenCalled();
  });

  it('three events for one project inside ten seconds read as one card and play one sound', async () => {
    const show = vi.fn();
    const sound = vi.fn();
    const { qc, publish } = mount(show, sound);
    await waitFor(() => expect(qc.getQueryData(['account', 'settings'])).toBeTruthy());
    act(() => publish(ev('1', { itemId: 'i1', popup: true, text: 'New client message · Harbor · from Nadia' })));
    act(() => publish(ev('2', { itemId: 'i2', popup: true, text: 'New client message · Harbor · from Tanvir' })));
    act(() => publish(ev('3', { itemId: 'i3', popup: true, text: 'New client message · Harbor · from Nadia' })));
    // The on-screen card: one card, "3 new messages" with the latest text; Open chat goes where the grouped toast went.
    expect(screen.getByText('3 new messages · New client message · Harbor · from Nadia')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Open chat' }).getAttribute('href')).toBe('/messages?project=p1');
    expect(screen.getAllByRole('group', { name: /^Message/ })).toHaveLength(1);
    expect(screen.queryByText(/from Tanvir/)).toBeNull();
    expect(sound).toHaveBeenCalledTimes(1);
    expect(show.mock.calls.at(-1)?.[1]).toEqual({ body: '3 new updates · Harbor', tag: 'work-p1' });
  });

  it('shows the unread count in the tab title', async () => {
    state.unread = 3;
    const { publish } = mount(vi.fn());
    await waitFor(() => expect(document.title).toBe('(3) Portal'));
    act(() => publish(ev('9', { itemId: 'i9', popup: true, text: 'x' })));
    await waitFor(() => expect(document.title).toBe('(4) Portal'));
  });
});

describe('asking for permission', () => {
  it('the old My Work prompt is retired (ADR 0043: the app-wide push prompt asks instead)', () => {
    setPermission('default');
    render(<BrowserNotifyPrompt />);
    expect(screen.queryByRole('button', { name: 'Turn on' })).toBeNull();
  });
});

describe('settings', () => {
  const settingsClient = () => {
    const saved: Record<string, unknown> = { showLastSeen: true, pushAllGroupMessages: false, pushShowPreview: true, notifySound: true, notifyBrowser: true };
    let hours = 4;
    const request = vi.fn(async (path: string, opts?: { method?: string; body?: Record<string, unknown> }) => {
      if (path === '/users/me/settings') return saved;
      if (path === '/users/me/notification-settings') return Object.assign(saved, opts?.body);
      if (path === '/notifications/settings/waiting') {
        if (opts?.method === 'PATCH') hours = opts.body?.hours as number;
        return { hours };
      }
      if (path === '/push/public-key') return { enabled: false, publicKey: null };
      return {};
    });
    return { client: { request } as unknown as ApiClient, request };
  };
  const wrap = (ui: React.ReactNode) => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{ui}</QueryClientProvider>);

  it('turns the sound and browser notifications off for the person', async () => {
    const { client, request } = settingsClient();
    wrap(<Notifications client={client} push={{ state: async () => 'off', enable: vi.fn(), disable: vi.fn() }} />);
    const sound = (await screen.findByLabelText(/Play a sound/)) as HTMLInputElement;
    await waitFor(() => expect(sound.disabled).toBe(false));
    fireEvent.click(sound);
    await waitFor(() => expect(request).toHaveBeenCalledWith('/users/me/notification-settings', { method: 'PATCH', body: { notifySound: false } }));
    fireEvent.click(screen.getByLabelText(/Browser notifications while the portal is open/));
    await waitFor(() => expect(request).toHaveBeenCalledWith('/users/me/notification-settings', { method: 'PATCH', body: { notifyBrowser: false } }));
  });

  it('Super Admin changes the waiting threshold', async () => {
    const { client, request } = settingsClient();
    wrap(<WaitingThreshold client={client} />);
    const box = (await screen.findByLabelText('Hours')) as HTMLInputElement;
    await waitFor(() => expect(box.value).toBe('4'));
    fireEvent.change(box, { target: { value: '80' } });
    expect((screen.getByRole('button', { name: 'Save' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(box, { target: { value: '6' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(request).toHaveBeenCalledWith('/notifications/settings/waiting', { method: 'PATCH', body: { hours: 6 } }));
    expect(await screen.findByText('Saved.')).toBeTruthy();
  });
});
