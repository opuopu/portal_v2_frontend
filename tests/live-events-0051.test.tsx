import { act, cleanup, render, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// ADR 0051 (T-233): the shared payload, mute from the cached list, bell dedupe by eventId, debounced counts,
// count resync on reconnect, stale events stay quiet.

const state = vi.hoisted(() => ({ calls: [] as string[] }));

vi.mock('../src/lib/api', () => ({
  api: {
    request: async (path: string) => {
      state.calls.push(path);
      if (path === '/users/me/settings') return {};
      if (path === '/work/counts') return { myWork: 0, meetings: 0, issues: 0 };
      if (path === '/notifications/mutes') return { projectIds: ['muted-p'] };
      if (path === '/notifications/unread-count') return { count: 0 };
      return { token: 'x' };
    },
    requestFull: async () => ({ data: [], meta: { nextCursor: null } }),
  },
}));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: () => undefined }), usePathname: () => '/my-work' }));
vi.mock('next/link', () => ({ default: ({ href, children }: { href: string; children: React.ReactNode }) => <a href={href}>{children}</a> }));
vi.mock('../src/lib/auth/session', () => ({ useSession: () => ({ user: { id: 'me', name: 'Me', employeeId: 'E0' } }) }));

import { NotificationsProvider, type RealtimeClient } from '../src/components/notifications/notifications-provider';
import { MUTES_KEY } from '../src/lib/notifications/mute';
import { createDebouncedRefetch } from '../src/lib/notifications/throttle';
import { notificationFromEvent, readPath } from '../src/lib/realtime/notifications';

beforeEach(() => {
  state.calls = [];
  Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const mount = () => {
  const handlers: Record<string, (ctx?: { data: unknown }) => void> = {};
  const client: RealtimeClient = {
    on: ((event: string, cb: (ctx?: { data: unknown }) => void) => {
      handlers[event] = cb;
    }) as RealtimeClient['on'],
    connect: () => {},
    disconnect: () => {},
  };
  const sound = vi.fn();
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const view = render(
    <QueryClientProvider client={qc}>
      <NotificationsProvider createClient={() => client} sound={sound} showBrowser={vi.fn()}>
        <p>page</p>
      </NotificationsProvider>
    </QueryClientProvider>,
  );
  return {
    qc,
    sound,
    view,
    publish: (data: unknown) => act(() => handlers.publication?.({ data })),
    connected: () => act(() => handlers.connected?.()),
  };
};

/** The shared payload the worker broadcasts (ADR 0051). */
const ev = (eventId: string, projectId: string, extra: Record<string, unknown> = {}) => ({
  type: 'notification',
  eventId,
  notificationType: 'WORK_ITEM_NEW',
  projectId,
  itemId: null,
  actorId: 'a1',
  actorName: 'Rakib',
  projectName: 'Harbor',
  text: `New client message · Harbor · ${eventId}`,
  popup: true,
  time: '2026-11-30T09:00:00Z',
  ...extra,
});
const countOf = (path: string) => state.calls.filter((c) => c === path).length;

describe('shared payload', () => {
  it('becomes a live row keyed by eventId, marked read through read-event', () => {
    const n = notificationFromEvent(ev('e-1', 'p1'), new Set(['p1']));
    expect(n).toMatchObject({ id: 'event:e-1', eventId: 'e-1', type: 'WORK_ITEM_NEW', muted: true });
    expect(readPath(n!)).toBe('/notifications/read-event/e-1');
    expect(readPath({ id: '42' })).toBe('/notifications/42/read');
  });
});

describe('live events in the provider', () => {
  it('the same eventId twice gives +1 once', async () => {
    const { qc, publish } = mount();
    await waitFor(() => expect(qc.getQueryData(['notifications', 'unread-count'])).toBe(0));
    publish(ev('e-1', 'p1'));
    publish(ev('e-1', 'p1'));
    expect(qc.getQueryData(['notifications', 'unread-count'])).toBe(1);
    publish(ev('e-2', 'p1'));
    expect(qc.getQueryData(['notifications', 'unread-count'])).toBe(2);
  });

  it('a muted project gives no toast or sound but still counts', async () => {
    const { qc, sound, view, publish } = mount();
    await waitFor(() => expect(qc.getQueryData(MUTES_KEY)).toEqual({ projectIds: ['muted-p'] }));
    await waitFor(() => expect(qc.getQueryData(['notifications', 'unread-count'])).toBe(0));
    publish(ev('e-m', 'muted-p'));
    expect(qc.getQueryData(['notifications', 'unread-count'])).toBe(1);
    expect(sound).not.toHaveBeenCalled();
    expect(view.queryByText(/e-m/)).toBeNull();
    publish(ev('e-n', 'open-p'));
    expect(sound).toHaveBeenCalledTimes(1);
    expect(view.getByText(/e-n/)).toBeTruthy();
  });

  it('a stale event counts but makes no toast or sound', async () => {
    const { qc, sound, view, publish } = mount();
    await waitFor(() => expect(qc.getQueryData(['notifications', 'unread-count'])).toBe(0));
    publish(ev('e-s', 'p1', { stale: true }));
    expect(qc.getQueryData(['notifications', 'unread-count'])).toBe(1);
    expect(sound).not.toHaveBeenCalled();
    expect(view.queryByText(/e-s/)).toBeNull();
  });

  it('reconnect resyncs the count', async () => {
    const { qc, connected } = mount();
    await waitFor(() => expect(qc.getQueryData(['notifications', 'unread-count'])).toBe(0));
    connected();
    const before = countOf('/notifications/unread-count');
    connected();
    await waitFor(() => expect(countOf('/notifications/unread-count')).toBe(before + 1));
  });

  it('20 events in 1 s give one counts refetch', async () => {
    const { qc, publish } = mount();
    await waitFor(() => expect(qc.getQueryData(['work', 'counts']) ?? countOf('/work/counts')).toBeTruthy());
    await waitFor(() => expect(countOf('/work/counts')).toBeGreaterThan(0));
    const before = countOf('/work/counts');
    for (let i = 0; i < 20; i++) publish(ev(`b-${i}`, 'p1'));
    publish({ type: 'work_changed', projectId: 'p1', byId: 'x' });
    expect(countOf('/work/counts')).toBe(before);
    await waitFor(() => expect(countOf('/work/counts')).toBe(before + 1), { timeout: 4000 });
    await new Promise((r) => setTimeout(r, 300));
    expect(countOf('/work/counts')).toBe(before + 1);
  }, 8000);
});

describe('counts debounce', () => {
  it('waits 2 s plus jitter, folds a burst into one run, and keeps 2 s between runs', () => {
    vi.useFakeTimers();
    const run = vi.fn();
    let t = 0;
    const d = createDebouncedRefetch(run, { random: () => 0.5, now: () => t });
    for (let i = 0; i < 20; i++) d.schedule();
    vi.advanceTimersByTime(2499);
    expect(run).not.toHaveBeenCalled();
    t = 2500;
    vi.advanceTimersByTime(1);
    expect(run).toHaveBeenCalledTimes(1);
    d.schedule();
    vi.advanceTimersByTime(2500);
    expect(run).toHaveBeenCalledTimes(2);
  });
});
