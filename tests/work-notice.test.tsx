import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, describe, expect, it, vi } from 'vitest';

// T-179 / ADR 0037: live toasts link to the exact item, sound follows the setting, badges reload but the
// open project's history does not, and the bell shows the last 50 with unread in bold.

const state = vi.hoisted(() => ({
  settings: { notifySound: true } as Record<string, unknown>,
  rows: [] as unknown[],
  posted: [] as { path: string; body: unknown }[],
}));

vi.mock('../src/lib/api', () => ({
  api: {
    request: async (path: string, init?: { method?: string; body?: unknown }) => {
      if (path === '/users/me/settings') return state.settings;
      if (init?.method === 'POST') state.posted.push({ path, body: init.body });
      return { token: 'x', count: 0 };
    },
    requestFull: async (path: string) => ({ data: path.includes('limit=1&') || path.endsWith('limit=1') ? [] : state.rows, meta: { unreadCount: 2, nextCursor: 'more' } }),
  },
}));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: () => {} }) }));
vi.mock('../src/lib/auth/session', () => ({ useSession: () => ({ user: { id: 'me' } }) }));
vi.mock('next/link', () => ({
  default: ({ href, children, onClick, className }: { href: string; children: React.ReactNode; onClick?: () => void; className?: string }) => (
    <a href={href} className={className} onClick={onClick}>
      {children}
    </a>
  ),
}));

import { NotificationsProvider, TOAST_MS, type RealtimeClient } from '../src/components/notifications/notifications-provider';
import { NotificationList } from '../src/components/notifications/notification-list';
import { isPopup, noticeHref, onWorkNotice } from '../src/lib/realtime/work-notice';

afterEach(() => {
  cleanup();
  state.settings = { notifySound: true };
  state.rows = [];
  state.posted = [];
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

const workEvent = (id: string, payload: Record<string, unknown>, type = 'WORK_ITEM_NEW') => ({
  type: 'notification',
  notification: { id, type, payload, createdAt: '2026-11-30T09:00:00Z' },
});

describe('links and flags', () => {
  it('a My Work notification opens the exact item; chat mentions open the message', () => {
    expect(noticeHref({ type: 'WORK_ITEM_NEW', payload: { projectId: 'p1', itemId: 'i1' } })).toBe('/my-work?project=p1&item=i1');
    expect(noticeHref({ type: 'MEETING_SCHEDULED', payload: { projectId: 'p1', itemId: null } })).toBe('/my-work?project=p1');
    expect(noticeHref({ type: 'CHAT_MENTION', payload: { conversationId: 'c1', messageId: 'm1' } })).toBe('/chat/c1?m=m1');
    expect(noticeHref({ type: 'JOB_FAILED', payload: {} })).toBe('/my-work');
    expect(isPopup({ payload: { popup: false } })).toBe(false);
    expect(isPopup({ payload: { popup: true } })).toBe(true);
    expect(TOAST_MS).toBe(7000);
  });
});

describe('live notification', () => {
  const mount = (qc: QueryClient, client: RealtimeClient, sound: () => void) =>
    render(
      <QueryClientProvider client={qc}>
        <NotificationsProvider createClient={() => client} sound={sound}>
          <p>page</p>
        </NotificationsProvider>
      </QueryClientProvider>,
    );

  it('shows the server line linked to the item, plays the sound, reloads badges and tells the open project', { timeout: 8000 }, async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const spy = vi.spyOn(qc, 'invalidateQueries');
    const { client, publish } = fakeClient();
    const sound = vi.fn();
    const heard: (string | null)[] = [];
    const off = onWorkNotice((id) => heard.push(id));
    mount(qc, client, sound);
    await waitFor(() => expect(qc.getQueryData(['account', 'settings'])).toBeTruthy());

    act(() => publish(workEvent('1', { projectId: 'p1', itemId: 'i1', popup: true, text: 'New client message · Harbor · from Nadia' })));
    await screen.findByText('New client message · Harbor · from Nadia');
    expect(screen.getByRole('link', { name: 'Open chat' }).getAttribute('href')).toBe('/my-work?project=p1&item=i1');
    expect(sound).toHaveBeenCalledTimes(1);
    expect(heard).toEqual(['p1']);
    // ADR 0051: the badge reload is debounced (2 s plus up to 1 s jitter).
    await waitFor(() => expect(spy.mock.calls.map((c) => JSON.stringify(c[0]?.queryKey))).toContain(JSON.stringify(['work', 'counts'])), { timeout: 4000 });
    const keys = spy.mock.calls.map((c) => JSON.stringify(c[0]?.queryKey));
    // ADR 0039: the lists wait for the update bar's Show.
    expect(keys).not.toContain(JSON.stringify(['work', 'queue']));
    expect(keys).not.toContain(JSON.stringify(['work', 'open-projects']));
    // The history is never reloaded by a notification: no ['work'] or ['work', 'project', ...] invalidation.
    expect(keys).not.toContain(JSON.stringify(['work']));
    expect(keys.some((k) => k.startsWith('["work","project"'))).toBe(false);
    off();
  });

  it('stays silent when the person turned the sound off', async () => {
    state.settings = { notifySound: false };
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const { client, publish } = fakeClient();
    const sound = vi.fn();
    mount(qc, client, sound);
    await waitFor(() => expect(qc.getQueryData(['account', 'settings'])).toMatchObject({ notifySound: false }));
    act(() => publish(workEvent('2', { projectId: 'p1', itemId: 'i2', popup: false, text: 'Rakib: Working on it · Harbor' }, 'WORK_QUICK_UPDATE')));
    await screen.findByText('Rakib: Working on it · Harbor');
    expect(sound).not.toHaveBeenCalled();
  });
});

describe('bell list', () => {
  it('asks for the last 50, shows unread in bold, links each row and marks it read on open', async () => {
    state.rows = [
      { id: '10', type: 'WORK_ITEM_NEW', payload: { projectId: 'p1', itemId: 'i1', text: 'New work update · Harbor · from Rakib' }, readAt: null, createdAt: '2026-11-30T09:00:00Z' },
      { id: '9', type: 'WORK_STATUS_CHANGED', payload: { projectId: 'p1', itemId: 'i0', text: 'Rakib marked your update Done · Harbor' }, readAt: '2026-11-30T09:01:00Z', createdAt: '2026-11-30T08:00:00Z' },
    ];
    const onOpen = vi.fn();
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <NotificationList onOpen={onOpen} />
      </QueryClientProvider>,
    );
    const unread = await screen.findByText('New work update · Harbor · from Rakib');
    expect(unread.className).toContain('font-semibold');
    expect(unread.getAttribute('href')).toBe('/my-work?project=p1&item=i1');
    expect(screen.getByText('Rakib marked your update Done · Harbor').className).not.toContain('font-semibold');
    expect(screen.queryByText('Load more')).toBeNull();
    act(() => unread.click());
    await waitFor(() => expect(state.posted.some((p) => p.path === '/notifications/10/read')).toBe(true));
    expect(onOpen).toHaveBeenCalled();
  });
});

describe('open project on a live notice', () => {
  it('merges a live notice into the history at once (at the bottom), and marks the item read on open', async () => {
    vi.resetModules();
    const baseItem = {
      kind: 'CLIENT_MESSAGE', fromSide: 'SALES', readyToShare: false, status: 'NEW', statusChangedAt: null, openedByReceiver: true,
      createdBy: { id: 'u1', fullName: 'Nadia' }, owner: null, attachments: [], mine: false, canSetStatus: false, canTakeOver: false, canCancel: false,
    };
    const view = (n: number) => ({
      project: { id: 'p1', orderNumber: 'ORD-1', name: 'Harbor', clientName: 'Acme', profileName: 'P', status: 'WIP', dueAt: null, operationTeam: 'Ops', salesTeam: 'Sales' },
      mySide: 'OPERATION', readOnly: false, issueOpen: false, nextMeeting: null, lastEventId: String(n), syncedAt: new Date().toISOString(), events: [],
      items: Array.from({ length: n }, (_, i) => ({ ...baseItem, id: `i${i + 1}`, body: `Message number ${i + 1}`, createdAt: `2026-11-30T0${i}:00:00.000Z` })),
    });
    let latest = 1;
    const request = vi.fn(async (path: string, _init?: unknown) => {
      if (path === '/work/quick-phrases') return { SALES: [], OPERATION: [] };
      if (path === '/notifications/read-item') return { count: 1 };
      if (path.includes('/changes')) {
        // The changes since event 1: the new message 2, merged into the open history.
        const v = view(latest);
        return { ...v, items: v.items.slice(1), events: [], removedItemIds: [], hasMore: false };
      }
      return view(latest);
    });
    vi.doMock('../src/lib/api', () => ({ api: { request, requestFull: async (p: string) => ({ data: await request(p), meta: null }) } }));
    vi.doMock('../src/lib/update-sheet/files', () => ({ uploadAttachment: vi.fn(), openAttachment: vi.fn() }));
    const { QueryClient: QC, QueryClientProvider: QCP } = await import('@tanstack/react-query');
    const { ProjectPane } = await import('../src/components/work/work-project');
    const { emitWorkNotice } = await import('../src/lib/realtime/work-notice');
    render(
      <QCP client={new QC({ defaultOptions: { queries: { retry: false } } })}>
        <ProjectPane projectId="p1" focusId="i1" notify={vi.fn()} offline={false} onBack={() => {}} />
      </QCP>,
    );
    await screen.findByText('Message number 1');
    await waitFor(() => expect(request).toHaveBeenCalledWith('/notifications/read-item', { method: 'POST', body: { projectId: 'p1', itemId: 'i1' } }));

    const stageCalls = () => request.mock.calls.filter((c) => c[0] === '/work/projects/p1/work-stage').length;
    await waitFor(() => expect(stageCalls()).toBeGreaterThan(0));
    const before = stageCalls();
    latest = 2;
    act(() => emitWorkNotice('p1'));
    expect(await screen.findByText('Message number 2')).toBeTruthy();
    // E2E finding: the other side's reply moves the turn line ("Waiting on Ops") at once, not after a reload.
    await waitFor(() => expect(stageCalls()).toBeGreaterThan(before));
    expect(request).toHaveBeenCalledWith(expect.stringMatching(/^\/work\/projects\/p1\/changes\?sinceEventId=1/));
    expect(screen.queryByText(/new update/)).toBeNull();
    expect(screen.queryByRole('button', { name: /new messages?/ })).toBeNull();
  });
});
