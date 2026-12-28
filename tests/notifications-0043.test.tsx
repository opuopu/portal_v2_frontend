import { act, cleanup, render, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// ADR 0043 (T-206 to T-211): sound rules, mute, deep links, Activity, push devices and settings.

const state = vi.hoisted(() => ({ pushed: [] as string[], calls: [] as { path: string; method?: string; body?: unknown }[], settings: {} as Record<string, unknown>, rows: [] as unknown[], full: [] as string[] }));

vi.mock('../src/lib/api', () => ({
  api: {
    request: async (path: string, init?: { method?: string; body?: unknown }) => {
      state.calls.push({ path, method: init?.method, body: init?.body });
      if (path === '/users/me/settings') return state.settings;
      if (path === '/work/counts') return { myWork: 0, meetings: 0, issues: 0 };
      if (path === '/notifications/mutes') return { projectIds: ['muted-p'] };
      return { token: 'x' };
    },
    requestFull: async (path: string) => {
      state.full.push(path);
      return { data: path.includes('limit=1&') || path.endsWith('limit=1') ? [] : state.rows, meta: { unreadCount: 0, nextCursor: null } };
    },
  },
}));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: (href: string) => state.pushed.push(href) }), usePathname: () => '/my-work' }));
vi.mock('next/link', () => ({ default: ({ href, children }: { href: string; children: React.ReactNode }) => <a href={href}>{children}</a> }));
vi.mock('../src/lib/auth/session', () => ({ useSession: () => ({ user: { id: 'me', name: 'Me', employeeId: 'E0' } }) }));

import { NotificationsProvider, type RealtimeClient } from '../src/components/notifications/notifications-provider';
import { noticeHref } from '../src/lib/realtime/work-notice';
import { useProjectMute } from '../src/lib/notifications/mute';
import { useUnreadCount } from '../src/components/notifications/unread';

beforeEach(() => {
  state.pushed = [];
  state.calls = [];
  state.settings = {};
  state.rows = [];
  state.full = [];
  (globalThis as unknown as { Notification: unknown }).Notification = Object.assign(function Notification() {}, { permission: 'granted', requestPermission: async () => 'granted' });
  Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true });
  vi.spyOn(document, 'hasFocus').mockReturnValue(false);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const mount = () => {
  let publish: (data: unknown) => void = () => {};
  const client: RealtimeClient = {
    on: ((event: string, cb: (ctx: { data: unknown }) => void) => {
      if (event === 'publication') publish = (data) => cb({ data });
    }) as RealtimeClient['on'],
    connect: () => {},
    disconnect: () => {},
  };
  const sound = vi.fn();
  const show = vi.fn();
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const view = render(
    <QueryClientProvider client={qc}>
      <NotificationsProvider createClient={() => client} sound={sound} showBrowser={show}>
        <p>page</p>
      </NotificationsProvider>
    </QueryClientProvider>,
  );
  return { qc, sound, show, view, publish: (d: unknown) => publish(d) };
};
const ev = (id: string, type: string, payload: Record<string, unknown>, extra: Record<string, unknown> = {}) => ({
  type: 'notification',
  notification: { id, type, payload: { projectName: 'Harbor', ...payload }, createdAt: '2026-11-30T09:00:00Z', ...extra },
});

describe('sound rules (T-206)', () => {
  it('quick updates and label changes show a toast but make no sound; a real post does', async () => {
    const { qc, sound, view, publish } = mount();
    await waitFor(() => expect(qc.getQueryData(['account', 'settings'])).toBeTruthy());
    act(() => publish(ev('1', 'WORK_QUICK_UPDATE', { projectId: 'a', popup: false, text: 'Rakib: Working on it · Harbor' })));
    act(() => publish(ev('2', 'WORK_STATUS_CHANGED', { projectId: 'b', popup: false, text: 'Rakib marked your update Done · Harbor' })));
    expect(sound).not.toHaveBeenCalled();
    expect(view.getByText('Rakib: Working on it · Harbor')).toBeTruthy();
    act(() => publish(ev('3', 'WORK_ITEM_NEW', { projectId: 'c', popup: true, text: 'New work update · Harbor · from Rakib' })));
    expect(sound).toHaveBeenCalledTimes(1);
  });

  it('meetings and issues link to their own pages', () => {
    expect(noticeHref({ type: 'MEETING_SCHEDULED', payload: { projectId: 'p1', meetingId: 'm1' } })).toBe('/meetings?meeting=m1');
    expect(noticeHref({ type: 'ISSUE_RAISED', payload: { projectId: 'p1', issueId: 'i9' } })).toBe('/issues?projectId=p1&issue=i9');
    expect(noticeHref({ type: 'PROJECT_TEAM_CHANGED', payload: { projectId: 'p1', itemId: null } })).toBe('/projects/p1');
  });
});

describe('mute (T-208)', () => {
  it('a muted event still counts but shows no toast, plays no sound and pops nothing up', async () => {
    const Count = () => <p data-testid="count">{useUnreadCount()}</p>;
    let publish: (data: unknown) => void = () => {};
    const client: RealtimeClient = {
      on: ((event: string, cb: (ctx: { data: unknown }) => void) => {
        if (event === 'publication') publish = (data) => cb({ data });
      }) as RealtimeClient['on'],
      connect: () => {},
      disconnect: () => {},
    };
    const sound = vi.fn();
    const show = vi.fn();
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const view = render(
      <QueryClientProvider client={qc}>
        <NotificationsProvider createClient={() => client} sound={sound} showBrowser={show}>
          <Count />
        </NotificationsProvider>
      </QueryClientProvider>,
    );
    await waitFor(() => expect(qc.getQueryData(['account', 'settings'])).toBeTruthy());
    await waitFor(() => expect(view.getByTestId('count').textContent).toBe('0'));
    act(() => publish(ev('7', 'WORK_ITEM_NEW', { projectId: 'muted-p', popup: true, text: 'New client message · Harbor · from Nadia' }, { muted: true })));
    await waitFor(() => expect(view.getByTestId('count').textContent).toBe('1'));
    expect(view.queryByText('New client message · Harbor · from Nadia')).toBeNull();
    expect(sound).not.toHaveBeenCalled();
    expect(show).not.toHaveBeenCalled();
  });

  it('useProjectMute reads the muted list and toggles with PUT / DELETE', async () => {
    const Toggle = ({ id }: { id: string }) => {
      const m = useProjectMute(id);
      return (
        <button type="button" onClick={m.toggle}>
          {m.muted ? 'Unmute' : 'Mute'}
        </button>
      );
    };
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const view = render(
      <QueryClientProvider client={qc}>
        <Toggle id="muted-p" />
        <Toggle id="other-p" />
      </QueryClientProvider>,
    );
    await waitFor(() => expect(view.getByText('Unmute')).toBeTruthy());
    act(() => view.getByText('Mute').click());
    await waitFor(() => expect(state.calls.some((c) => c.path === '/notifications/mutes/other-p' && c.method === 'PUT')).toBe(true));
    act(() => view.getAllByText('Unmute')[0].click());
    await waitFor(() => expect(state.calls.some((c) => c.path === '/notifications/mutes/muted-p' && c.method === 'DELETE')).toBe(true));
  });
});

describe('deep links and login return (T-209)', () => {
  const P = '11111111-1111-4111-8111-111111111111';
  const I = '22222222-2222-4222-8222-222222222222';
  it('opens only notification pages', async () => {
    const { safeDeepLink } = await import('../src/lib/notifications/deep-link');
    for (const ok of [`/my-work?project=${P}&item=${I}`, `/my-work?project=${P}`, `/meetings?meeting=${I}`, `/issues?projectId=${P}&issue=${I}`, `/chat/${P}`, '/activity', '/my-work?tab=meetings']) {
      expect(safeDeepLink(ok)).toBe(ok);
    }
    for (const bad of ['https://evil.example/', '//evil.example', `/my-work?project=${P}&next=x`, '/users', 'javascript:alert(1)', null]) {
      expect(safeDeepLink(bad)).toBeNull();
    }
  });

  it('returns to a same-origin path after login, else Activity when asked for, else My Work', async () => {
    const { loginTarget, safeNextPath } = await import('../src/lib/notifications/deep-link');
    expect(safeNextPath(`/my-work?project=${P}&item=${I}`)).toBe(`/my-work?project=${P}&item=${I}`);
    for (const bad of ['//evil.example', '/\\evil.example', 'https://evil.example', '/login?next=/x', '']) expect(safeNextPath(bad)).toBeNull();
    expect(loginTarget(`/issues?projectId=${P}&issue=${I}`, true)).toBe(`/issues?projectId=${P}&issue=${I}`);
    expect(loginTarget(null, true)).toBe('/activity');
    expect(loginTarget('//evil.example', false)).toBe('/');
  });
});

describe('service worker (T-209)', () => {
  const P = '11111111-1111-4111-8111-111111111111';
  const I = '22222222-2222-4222-8222-222222222222';
  type Shown = { title: string; options: { body: string; tag: string; data: { url: string; count: number } } };
  type Win = { url: string; focused: boolean; visibilityState: string; postMessage: ReturnType<typeof vi.fn>; focus: ReturnType<typeof vi.fn> };
  const load = async () => {
    const fs = await import('fs');
    const path = await import('path');
    const code = fs.readFileSync(path.join(process.cwd(), 'public', 'sw.js'), 'utf8');
    const listeners: Record<string, (e: unknown) => void> = {};
    const shown: Shown[] = [];
    const windows: Win[] = [];
    const opened: string[] = [];
    const self = {
      location: { origin: 'https://portal.test' },
      addEventListener: (name: string, cb: (e: unknown) => void) => (listeners[name] = cb),
      skipWaiting: () => undefined,
      clients: { claim: async () => undefined, matchAll: async () => windows, openWindow: async (u: string) => opened.push(u) },
      registration: {
        getNotifications: async ({ tag }: { tag: string }) => shown.filter((s) => s.options.tag === tag).map((s) => ({ data: s.options.data })),
        showNotification: async (title: string, options: Shown['options']) => shown.push({ title, options }),
      },
    };
    new Function('self', code)(self);
    const fire = async (name: string, e: Record<string, unknown>) => {
      let wait: Promise<unknown> = Promise.resolve();
      listeners[name]({ ...e, waitUntil: (p: Promise<unknown>) => (wait = p) });
      await wait;
    };
    const push = (data: unknown) => fire('push', { data: { json: () => data } });
    const click = (url: string) => fire('notificationclick', { notification: { close: () => undefined, data: { url } } });
    return { shown, windows, opened, push, click };
  };

  it('shows the item, then collapses a project into "N new updates · <project>"; a foreign link opens Activity', async () => {
    const sw = await load();
    const msg = { tag: `work-${P}`, url: `/my-work?project=${P}&item=${I}`, projectName: 'Harbor' };
    await sw.push({ ...msg, title: 'New client message · Harbor', body: 'Nadia: hi' });
    expect(sw.shown[0]).toMatchObject({ title: 'New client message · Harbor', options: { body: 'Nadia: hi', data: { url: `/my-work?project=${P}&item=${I}`, count: 1 } } });
    await sw.push({ ...msg, title: 'Meeting scheduled · Harbor', body: 'x' });
    await sw.push({ ...msg, title: 'Issue raised · Harbor', body: 'y' });
    expect(sw.shown[2]).toMatchObject({ title: '3 new updates · Harbor', options: { data: { url: `/my-work?project=${P}`, count: 3 } } });
    await sw.push({ title: 'Bad', body: '', tag: 'other', url: 'https://evil.example/' });
    expect(sw.shown[3].options.data.url).toBe('/activity');
  });

  it('a click focuses an open portal tab and asks it to open the link, else opens a new window', async () => {
    const sw = await load();
    await sw.click(`/meetings?meeting=${I}`);
    expect(sw.opened).toEqual([`/meetings?meeting=${I}`]);
    const tab: Win = { url: 'https://portal.test/chat', focused: false, visibilityState: 'hidden', postMessage: vi.fn(), focus: vi.fn(async () => undefined) };
    sw.windows.push({ url: 'https://other.example/', focused: true, visibilityState: 'visible', postMessage: vi.fn(), focus: vi.fn() }, tab);
    await sw.click(`/my-work?project=${P}&item=${I}`);
    expect(tab.postMessage).toHaveBeenCalledWith({ type: 'portal:navigate', url: `/my-work?project=${P}&item=${I}` });
    expect(tab.focus).toHaveBeenCalled();
    expect(sw.windows[0].postMessage).not.toHaveBeenCalled();
    expect(sw.opened).toHaveLength(1);
  });
});

describe('push prompt (T-209)', () => {
  it('asks once after login; only "Turn on" opens the browser prompt, "Later" just remembers', async () => {
    const { PushPrompt, PUSH_ASKED_KEY } = await import('../src/components/notifications/push-prompt');
    window.localStorage.clear();
    const requestPermission = vi.fn(async () => 'granted');
    (globalThis as unknown as { Notification: unknown }).Notification = Object.assign(function Notification() {}, { permission: 'default', requestPermission });
    Object.defineProperty(navigator, 'serviceWorker', { value: { addEventListener: () => undefined, removeEventListener: () => undefined }, configurable: true });
    (window as unknown as { PushManager: unknown }).PushManager = function PushManager() {};
    const client = { request: async () => ({ enabled: true, publicKey: 'k' }) } as never;
    const enable = vi.fn(async () => 'on' as const);
    const qc = new QueryClient();
    const text = 'Get notified about new updates even when the portal is closed';
    const view = render(
      <QueryClientProvider client={qc}>
        <PushPrompt client={client} enable={enable} />
      </QueryClientProvider>,
    );
    expect(await view.findByText(text)).toBeTruthy();
    expect(requestPermission).not.toHaveBeenCalled();
    act(() => view.getByRole('button', { name: 'Turn on' }).click());
    await waitFor(() => expect(enable).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(view.queryByText(text)).toBeNull());
    expect(window.localStorage.getItem(PUSH_ASKED_KEY)).toBe('1');
    cleanup();
    const again = render(
      <QueryClientProvider client={qc}>
        <PushPrompt client={client} enable={enable} />
      </QueryClientProvider>,
    );
    await new Promise((r) => setTimeout(r, 0));
    expect(again.queryByRole('button', { name: 'Turn on' })).toBeNull();

    cleanup();
    window.localStorage.clear();
    const later = render(
      <QueryClientProvider client={qc}>
        <PushPrompt client={client} enable={enable} />
      </QueryClientProvider>,
    );
    const btn = await later.findByRole('button', { name: 'Later' });
    act(() => btn.click());
    expect(window.localStorage.getItem(PUSH_ASKED_KEY)).toBe('1');
    expect(enable).toHaveBeenCalledTimes(1);
    delete (navigator as unknown as { serviceWorker?: unknown }).serviceWorker;
  });
});

describe('service worker message (T-209)', () => {
  it('the open tab opens a safe link the service worker sends, and ignores anything else', async () => {
    const handlers: ((e: MessageEvent) => void)[] = [];
    Object.defineProperty(navigator, 'serviceWorker', {
      value: { addEventListener: (_: string, cb: (e: MessageEvent) => void) => handlers.push(cb), removeEventListener: () => undefined },
      configurable: true,
    });
    mount();
    await waitFor(() => expect(handlers.length).toBeGreaterThan(0));
    const P = '11111111-1111-4111-8111-111111111111';
    act(() => handlers.forEach((h) => h({ data: { type: 'portal:navigate', url: `/my-work?project=${P}` } } as MessageEvent)));
    act(() => handlers.forEach((h) => h({ data: { type: 'portal:navigate', url: 'https://evil.example' } } as MessageEvent)));
    expect(state.pushed).toEqual([`/my-work?project=${P}`]);
    delete (navigator as unknown as { serviceWorker?: unknown }).serviceWorker;
  });
});

describe('Activity (T-210)', () => {
  const P = '11111111-1111-4111-8111-111111111111';
  const I = '22222222-2222-4222-8222-222222222222';

  it('groups by Today / Yesterday / date and writes "<who> <what>"', async () => {
    const { activityLine, dayLabel, groupByDay } = await import('../src/lib/notifications/activity');
    const now = new Date(2026, 10, 30, 15, 0);
    expect(dayLabel(new Date(2026, 10, 30, 9, 0).toISOString(), now)).toBe('Today');
    expect(dayLabel(new Date(2026, 10, 29, 23, 0).toISOString(), now)).toBe('Yesterday');
    expect(dayLabel(new Date(2026, 10, 24, 9, 0).toISOString(), now)).toMatch(/24 Nov/);
    expect(dayLabel(new Date(2025, 10, 24, 9, 0).toISOString(), now)).toMatch(/2025/);
    const rows = [new Date(2026, 10, 30, 9).toISOString(), new Date(2026, 10, 30, 8).toISOString(), new Date(2026, 10, 29, 8).toISOString()].map((createdAt) => ({ createdAt }));
    expect(groupByDay(rows, now).map((g) => [g.label, g.rows.length])).toEqual([['Today', 2], ['Yesterday', 1]]);
    expect(activityLine({ type: 'WORK_ITEM_NEW', payload: { actorName: 'Nadia', kind: 'CLIENT_MESSAGE' } })).toEqual({ who: 'Nadia', what: 'sent a client message' });
    expect(activityLine({ type: 'ISSUE_STATUS_CHANGED', payload: { actorName: 'Imran', status: 'WIP' } })).toEqual({ who: 'Imran', what: 'moved an issue to in progress' });
    expect(activityLine({ type: 'MEETING_REMINDER', payload: { text: 'Meeting in 30 minutes · Harbor' } })).toEqual({ who: 'STA PORTAL', what: 'reminds you: meeting in 30 minutes' });
  });

  it('lists rows with project, preview, unread dot and muted icon; filters ask the server; a click marks read and opens the item', async () => {
    const { ActivityView } = await import('../src/components/notifications/activity-view');
    state.rows = [
      { id: '5', type: 'WORK_ITEM_NEW', payload: { projectId: P, itemId: I, projectName: 'Harbor', actorName: 'Nadia', kind: 'CLIENT_MESSAGE', preview: 'Client wants the dark theme' }, readAt: null, createdAt: new Date().toISOString(), muted: true },
      { id: '4', type: 'MEETING_SCHEDULED', payload: { projectId: P, meetingId: I, projectName: 'Harbor', actorName: 'Lina' }, readAt: new Date().toISOString(), createdAt: new Date().toISOString(), muted: false },
    ];
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const view = render(
      <QueryClientProvider client={qc}>
        <ActivityView />
      </QueryClientProvider>,
    );
    expect(await view.findByText('sent a client message')).toBeTruthy();
    expect(state.full.some((p) => p === '/notifications?limit=20&filter=all')).toBe(true);
    expect(view.getByText('Client wants the dark theme')).toBeTruthy();
    expect(view.getByLabelText('Today')).toBeTruthy();
    expect(view.getAllByLabelText('Unread')).toHaveLength(1);
    expect(view.getAllByLabelText('Muted project')).toHaveLength(1);
    act(() => view.getByRole('tab', { name: 'Meetings' }).click());
    await waitFor(() => expect(state.full.some((p) => p === '/notifications?limit=20&filter=meetings')).toBe(true));
    const unreadRow = (await view.findByText('sent a client message')).closest('button') as HTMLButtonElement;
    act(() => unreadRow.click());
    await waitFor(() => expect(state.calls.some((c) => c.path === '/notifications/5/read' && c.method === 'POST')).toBe(true));
    expect(state.pushed).toEqual([`/my-work?project=${P}&item=${I}`]);
    act(() => view.getByText('scheduled a meeting').closest('button')!.click());
    expect(state.pushed.at(-1)).toBe(`/meetings?meeting=${I}`);
    expect(state.calls.filter((c) => c.path === '/notifications/4/read')).toHaveLength(0);
  });

  it('the bell asks for the last 10 and links to all activity', async () => {
    const { NotificationBell } = await import('../src/components/notifications/bell');
    const view = render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <NotificationBell />
      </QueryClientProvider>,
    );
    act(() => view.getByRole('button', { name: 'Notifications' }).click());
    await waitFor(() => expect(state.full.some((p) => p === '/notifications?limit=10')).toBe(true));
    expect(view.getByText('See all activity').getAttribute('href')).toBe('/activity');
  });

  it('the Meetings and Issues pages mark their count seen', async () => {
    const { MarkSeen } = await import('../src/components/notifications/mark-seen');
    render(
      <QueryClientProvider client={new QueryClient()}>
        <MarkSeen area="meetings" />
      </QueryClientProvider>,
    );
    await waitFor(() => expect(state.calls).toContainEqual({ path: '/notifications/seen', method: 'POST', body: { area: 'meetings' } }));
  });
});

describe('settings and manifest (T-211)', () => {
  const settingsClient = (devices: unknown[]) => {
    const saved: Record<string, unknown> = { showLastSeen: true, notifySound: true, notifyBrowser: true, notifyPush: true, openActivityOnLogin: false };
    const request = vi.fn(async (path: string, opts?: { method?: string; body?: Record<string, unknown> }) => {
      if (path === '/users/me/settings') return saved;
      if (path === '/users/me/notification-settings') return Object.assign(saved, opts?.body);
      if (path === '/push/subscriptions') return devices;
      return {};
    });
    return { client: { request } as never, request };
  };

  it('saves web push and open Activity on login, lists my devices and removes one', async () => {
    const { Notifications } = await import('../src/components/account/account-view');
    const devices = [
      { id: 'd1', browser: 'Chrome on Windows', createdAt: '2026-11-01T00:00:00Z', lastUsedAt: '2026-11-29T00:00:00Z', key: 'aaaa' },
      { id: 'd2', browser: 'Safari on iOS', createdAt: '2026-11-02T00:00:00Z', lastUsedAt: null, key: 'bbbb' },
    ];
    const { client, request } = settingsClient(devices);
    const disable = vi.fn(async () => undefined);
    const view = render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <Notifications client={client} push={{ state: async () => 'off', enable: vi.fn(), disable }} />
      </QueryClientProvider>,
    );
    const push = (await view.findByLabelText(/Notifications when the portal is closed/)) as HTMLInputElement;
    await waitFor(() => expect(push.disabled).toBe(false));
    expect(push.checked).toBe(true);
    act(() => push.click());
    await waitFor(() => expect(request).toHaveBeenCalledWith('/users/me/notification-settings', { method: 'PATCH', body: { notifyPush: false } }));
    const open = view.getByLabelText(/Open Activity when I log in/) as HTMLInputElement;
    expect(open.checked).toBe(false);
    await waitFor(() => expect(open.disabled).toBe(false));
    act(() => open.click());
    await waitFor(() => expect(request).toHaveBeenCalledWith('/users/me/notification-settings', { method: 'PATCH', body: { openActivityOnLogin: true } }));
    expect(await view.findByText('Safari on iOS')).toBeTruthy();
    expect(view.getByText(/last used never/)).toBeTruthy();
    act(() => view.getByRole('button', { name: 'Remove Safari on iOS' }).click());
    await waitFor(() => expect(request).toHaveBeenCalledWith('/push/subscriptions/d2', { method: 'DELETE' }));
    expect(disable).not.toHaveBeenCalled();
  });

  it('the manifest names the app Portal with icons and the brand theme colour', async () => {
    const { default: manifest } = await import('../src/app/manifest');
    const m = manifest();
    expect(m).toMatchObject({ name: 'STA PORTAL', short_name: 'STA PORTAL', display: 'standalone', theme_color: '#1b3f14' });
    expect(m.icons?.map((i) => i.sizes)).toEqual(['192x192', '512x512', '512x512']);
    const fs = await import('fs');
    const path = await import('path');
    for (const f of ['icon-192.png', 'icon-512.png', 'apple-touch-icon.png']) expect(fs.existsSync(path.join(process.cwd(), 'public', 'icons', f))).toBe(true);
    const css = fs.readFileSync(path.join(process.cwd(), 'src', 'app', 'globals.css'), 'utf8');
    expect(css).toMatch(/--side: #1b3f14;/);
  });
});

describe('notification loading (T-216, ADR 0047)', () => {
  const row = (id: string, extra: Record<string, unknown> = {}) => ({
    id,
    type: 'WORK_ITEM_NEW',
    payload: { projectId: 'p1', projectName: 'Harbor', actorName: 'Nadia', kind: 'CLIENT_MESSAGE', text: `row ${id}` },
    readAt: null,
    createdAt: new Date().toISOString(),
    muted: false,
    ...extra,
  });

  it('Activity asks for 20, the next 20 on scroll with the cursor; a live event lands on top with no refetch; Mark all read is one request', async () => {
    const { ActivityView } = await import('../src/components/notifications/activity-view');
    const { insertLive } = await import('../src/lib/notifications/live');
    state.rows = Array.from({ length: 20 }, (_, i) => row(String(100 - i)));
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    // The first page says more remain.
    const { api } = await import('../src/lib/api');
    const full = vi.spyOn(api, 'requestFull').mockImplementation((async (path: string) => {
      state.full.push(path);
      return path.includes('cursor=') ? { data: [row('60')], meta: { nextCursor: null } } : { data: state.rows, meta: { nextCursor: 'c1' } };
    }) as never);
    const view = render(
      <QueryClientProvider client={qc}>
        <ActivityView />
      </QueryClientProvider>,
    );
    expect((await view.findAllByText('sent a client message')).length).toBeGreaterThan(0);
    // No IntersectionObserver in tests: the footer asks for the next page at once.
    await waitFor(() => expect(state.full).toContain('/notifications?limit=20&filter=all&cursor=c1'));
    expect(state.full.every((p) => p.includes('limit=20'))).toBe(true);
    const before = state.full.length;

    act(() => insertLive(qc, row('200', { payload: { projectId: 'p1', projectName: 'Harbor', actorName: 'Lina', kind: 'WORK_UPDATE' } }) as never));
    expect(await view.findByText('posted a work update')).toBeTruthy();
    const buttons = view.getAllByRole('button').filter((b) => b.getAttribute('data-unread') !== null || b.textContent?.includes('Harbor'));
    expect(buttons[0].textContent).toContain('Lina');
    expect(state.full.length).toBe(before);

    // A live event that does not fit the filter is not added to that list.
    act(() => view.getByRole('tab', { name: 'Meetings' }).click());
    await waitFor(() => expect(state.full.some((p) => p.includes('filter=meetings'))).toBe(true));

    qc.setQueryData(['notifications', 'unread-count'], 21);
    act(() => view.getByRole('tab', { name: 'All' }).click());
    const markAll = await view.findByRole('button', { name: 'Mark all read' });
    await waitFor(() => expect((markAll as HTMLButtonElement).disabled).toBe(false));
    const calls = state.calls.length;
    act(() => markAll.click());
    await waitFor(() => expect(state.calls.slice(calls).filter((c) => c.path === '/notifications/read-all')).toHaveLength(1));
    expect(state.calls.slice(calls).filter((c) => /\/notifications\/\d+\/read/.test(c.path))).toHaveLength(0);
    await waitFor(() => expect(view.queryAllByLabelText('Unread')).toHaveLength(0));
    expect(qc.getQueryData(['notifications', 'unread-count'])).toBe(0);
    full.mockRestore();
  });

  it('the bell keeps only the latest 10 when live rows arrive; the provider never refetches a list for an event', async () => {
    const { insertLive, inFilter } = await import('../src/lib/notifications/live');
    const qc = new QueryClient();
    qc.setQueryData(['notifications', 'list', 10], { pages: [{ data: Array.from({ length: 10 }, (_, i) => row(String(10 - i))), meta: null }], pageParams: [''] });
    insertLive(qc, row('11') as never);
    const bell = qc.getQueryData<{ pages: { data: { id: string }[] }[] }>(['notifications', 'list', 10])!;
    expect(bell.pages[0].data.map((r) => r.id)).toEqual(['11', '10', '9', '8', '7', '6', '5', '4', '3', '2']);
    expect(inFilter('meetings', { type: 'WORK_ITEM_NEW', readAt: null })).toBe(false);
    expect(inFilter('unread', { type: 'WORK_ITEM_NEW', readAt: null })).toBe(true);

    const { publish, qc: pqc } = mount();
    await waitFor(() => expect(pqc.getQueryData(['account', 'settings'])).toBeTruthy());
    const fetches = state.full.length;
    act(() => publish(ev('77', 'WORK_ITEM_NEW', { projectId: 'p9', popup: true, text: 'New client message · Harbor · from Nadia' })));
    expect(state.full.filter((p, i) => i >= fetches && !p.includes('unread'))).toHaveLength(0);
    expect(state.calls.some((c) => c.path === '/notifications/unread-count')).toBe(true);
  });
});

describe('Activity rows and system notices (T-218)', () => {
  it('every user-facing type reads "<who> <what>" with a project name and a preview where the payload has one', async () => {
    const { activityLine, activityPreview, activityKind, projectNameOf } = await import('../src/lib/notifications/activity');
    const types = [
      'WORK_ITEM_NEW', 'WORK_QUICK_UPDATE', 'WORK_STATUS_CHANGED', 'WORK_WAITING', 'MAINTENANCE_PROJECT_CREATED', 'PROJECT_TEAM_CHANGED',
      'PROJECT_BULK_ASSIGNED', 'PROJECT_ASSIGNED', 'ISSUE_RAISED', 'ISSUE_STATUS_CHANGED', 'ISSUE_LINKED', 'MEETING_SCHEDULED', 'MEETING_CHANGED',
      'MEETING_CANCELLED', 'MEETING_REMINDER', 'DEADLINE_24H', 'DEADLINE_2H', 'UPDATE_SHEET_CREATED', 'UPDATE_WAITING', 'CHAT_MENTION',
      'COMPLAINT_CREATED', 'COMPLAINT_STATUS_CHANGED',
    ];
    for (const type of types) {
      const line = activityLine({ type, payload: { projectName: 'Harbor', status: 'DONE', uniqueId: 'SC-1', clientName: 'Acme', orderNumber: 'FO1', count: 7 } });
      expect(line.who, type).not.toBe('');
      expect(line.what, type).not.toBe('');
      expect(line.what, type).not.toMatch(/_/);
    }
    const { noticeHref } = await import('../src/lib/realtime/work-notice');
    const open = { type: 'ISSUES_OPEN', payload: { text: "20 issues are open and 10 in WIP. Don't forget to close them." } };
    expect(activityLine(open)).toEqual({ who: 'STA PORTAL', what: open.payload.text });
    expect(activityKind('ISSUES_OPEN')).toBe('issue');
    expect(noticeHref(open)).toBe('/issues');
    expect(activityLine({ type: 'PROJECT_TEAM_CHANGED', payload: {} })).toEqual({ who: 'KAM sheet', what: 'assigned a new project to your team' });
    expect(activityLine({ type: 'PROJECT_BULK_ASSIGNED', payload: { count: 7 } }).what).toBe('assigned 7 new projects to your team');
    expect(activityLine({ type: 'CHAT_MENTION', payload: { senderName: 'Nadia', preview: 'look here' } })).toEqual({ who: 'Nadia', what: 'mentioned you' });
    expect(activityPreview({ type: 'CHAT_MENTION', payload: { preview: 'look here' } })).toBe('look here');
    expect(activityPreview({ type: 'WORK_QUICK_UPDATE', payload: { text: 'Rakib: Working on it · Harbor' } })).toBe('Working on it');
    expect(activityPreview({ type: 'ISSUE_STATUS_CHANGED', payload: { from: 'OPEN', to: 'WIP' } })).toBe('open → wip');
    expect(projectNameOf({ payload: { teamName: 'Code Crafters' } })).toBe('Code Crafters');
    expect(activityKind('DEADLINE_2H')).toBe('waiting');
  });

  it('a technical notice arriving live is ignored: no count, no toast, no list row', async () => {
    const { isSystemNotice, insertLive } = await import('../src/lib/notifications/live');
    expect(isSystemNotice({ type: 'JOB_FAILED' })).toBe(true);
    const qc = new QueryClient();
    qc.setQueryData(['notifications', 'list', 10], { pages: [{ data: [], meta: null }], pageParams: [''] });
    insertLive(qc, { id: '1', type: 'SYNC_ERROR', payload: {}, readAt: null, createdAt: new Date().toISOString() });
    expect(qc.getQueryData<{ pages: { data: unknown[] }[] }>(['notifications', 'list', 10])!.pages[0].data).toHaveLength(0);

    const { publish, qc: pqc, view } = mount();
    await waitFor(() => expect(pqc.getQueryData(['account', 'settings'])).toBeTruthy());
    const before = pqc.getQueryData<number>(['notifications', 'unread-count']) ?? 0;
    act(() => publish(ev('5', 'JOB_FAILED', { jobName: 'cleanup', text: 'Job failed' })));
    expect(pqc.getQueryData<number>(['notifications', 'unread-count']) ?? 0).toBe(before);
    expect(view.queryByText('Job failed')).toBeNull();
  });

  it('the System log lists technical notices for a Super Admin', async () => {
    const { SystemLog, systemLine } = await import('../src/components/notifications/system-log');
    expect(systemLine({ type: 'JOB_FAILED', payload: { jobName: 'cleanup', failures: 3 } })).toBe('Job "cleanup" failed 3 times in a row');
    expect(systemLine({ type: 'SYNC_ERROR', payload: { message: 'Sheet unreadable' } })).toBe('KAM sheet sync failed: Sheet unreadable');
    state.rows = [{ id: '1', type: 'SYNC_ERROR', payload: { message: 'Sheet unreadable' }, readAt: null, createdAt: new Date().toISOString() }];
    const view = render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <SystemLog />
      </QueryClientProvider>,
    );
    expect(await view.findByText('KAM sheet sync failed: Sheet unreadable')).toBeTruthy();
    expect(state.full).toContain('/notifications/system?limit=20');
  });
});
