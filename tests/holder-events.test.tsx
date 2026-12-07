import { act, cleanup, render } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// T-282 (ADR 0060 §5): holder.changed and order.created refetch the right queries; silent rows (T-281) count but
// make no sound or browser notification; sla.alert is a loud notification.

vi.mock('../src/lib/api', () => ({
  api: {
    request: async (path: string) => {
      if (path === '/users/me/settings') return {};
      if (path === '/work/counts') return { myWork: 0, meetings: 0, issues: 0 };
      if (path === '/notifications/mutes') return { projectIds: [] };
      if (path === '/notifications/unread-count') return { count: 0 };
      return { token: 'x' };
    },
    requestFull: async () => ({ data: [], meta: { nextCursor: null } }),
  },
  ApiError: class extends Error {},
}));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: () => undefined }), usePathname: () => '/my-work' }));
vi.mock('next/link', () => ({ default: ({ href, children }: { href: string; children: React.ReactNode }) => <a href={href}>{children}</a> }));
vi.mock('../src/lib/auth/session', () => ({ useSession: () => ({ user: { id: 'me', name: 'Me', employeeId: 'E0' } }) }));

import { NotificationsProvider, type RealtimeClient } from '../src/components/notifications/notifications-provider';
import { UNREAD_KEY } from '../src/components/notifications/unread';
import { isSilentFor } from '../src/lib/realtime/holder-events';

beforeEach(() => {
  // A hidden tab, so a loud notice would also show a browser notification.
  Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true });
  Object.defineProperty(document, 'hidden', { value: true, configurable: true });
  (globalThis as { Notification?: unknown }).Notification = { permission: 'granted' };
});
afterEach(() => {
  cleanup();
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
  const showBrowser = vi.fn();
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <NotificationsProvider createClient={() => client} sound={sound} showBrowser={showBrowser}>
        <p>page</p>
      </NotificationsProvider>
    </QueryClientProvider>,
  );
  const invalidated = vi.spyOn(qc, 'invalidateQueries');
  return { qc, sound, showBrowser, invalidated, publish: (data: unknown) => act(() => handlers.publication?.({ data })) };
};

const keysOf = (spy: { mock: { calls: unknown[][] } }) =>
  spy.mock.calls.map((c) => JSON.stringify((c[0] as { queryKey?: unknown } | undefined)?.queryKey ?? 'predicate'));

const notice = (eventId: string, extra: Record<string, unknown> = {}) => ({
  type: 'notification',
  eventId,
  notificationType: 'WORK_ITEM_NEW',
  projectId: 'p1',
  itemId: null,
  actorId: 'a1',
  projectName: 'Harbor',
  text: 'New client message · Harbor · from Rakib',
  popup: true,
  time: '2026-12-07T09:00:00Z',
  delivery: 'normal',
  silentFor: [],
  ...extra,
});

describe('holder.changed', () => {
  it('refetches the shift screens, lists, tab counts, counts, search and the open project holding line', () => {
    const { publish, invalidated } = mount();
    publish({ type: 'holder.changed', profileId: 'pr1', teamId: 't1', oldHolderId: 'me', holderId: 'u2' });
    const keys = keysOf(invalidated);
    for (const k of [['shift'], ['work', 'list'], ['work', 'open-tab'], ['work', 'tab-counts'], ['work', 'counts'], ['work', 'search'], ['work', 'search-groups']]) {
      expect(keys).toContain(JSON.stringify(k));
    }
    // The open project's "Held by" line is matched by a predicate.
    const pred = invalidated.mock.calls.map((c) => (c[0] as { predicate?: (q: { queryKey: unknown[] }) => boolean }).predicate).find(Boolean)!;
    expect(pred({ queryKey: ['work', 'project', 'p1', 'holding'] })).toBe(true);
    expect(pred({ queryKey: ['work', 'project', 'p1'] })).toBe(false);
  });

  it('makes no toast, sound or bell count', () => {
    const { publish, sound, qc } = mount();
    publish({ type: 'holder.changed', profileId: 'pr1', teamId: 't1', oldHolderId: null, holderId: 'me' });
    expect(sound).not.toHaveBeenCalled();
    expect(qc.getQueryData(UNREAD_KEY) ?? 0).toBe(0);
  });
});

describe('order.created', () => {
  it('refetches the project orders and the counts', () => {
    const { publish, invalidated, sound } = mount();
    publish({ type: 'order.created', projectId: 'p9', orderId: 'o1' });
    const keys = keysOf(invalidated);
    for (const k of [['work', 'project-orders', 'p9'], ['work', 'tab-counts'], ['work', 'counts']]) expect(keys).toContain(JSON.stringify(k));
    expect(sound).not.toHaveBeenCalled();
  });
});

describe('silent rows (T-281)', () => {
  it('a row silent for me counts but plays no sound and shows no browser notification', () => {
    const { publish, sound, showBrowser, qc } = mount();
    publish(notice('e-silent', { silentFor: ['me'], delivery: 'normal' }));
    expect(qc.getQueryData(UNREAD_KEY)).toBe(1);
    expect(sound).not.toHaveBeenCalled();
    expect(showBrowser).not.toHaveBeenCalled();
  });

  it('the same event for someone else is loud for me', () => {
    const { publish, sound } = mount();
    publish(notice('e-loud', { silentFor: ['lead-1'] }));
    expect(sound).toHaveBeenCalledTimes(1);
  });

  it('sla.alert is a loud notification', () => {
    const { publish, sound, qc } = mount();
    publish(notice('e-sla', { type: 'sla.alert', notificationType: 'NOBODY_HOLDING', projectId: null, text: 'Nobody holding: Byte', delivery: 'escalation' }));
    expect(qc.getQueryData(UNREAD_KEY)).toBe(1);
    expect(sound).toHaveBeenCalledTimes(1);
  });

  it('isSilentFor reads silentFor', () => {
    expect(isSilentFor({ silentFor: ['me'] }, 'me')).toBe(true);
    expect(isSilentFor({ silentFor: ['x'] }, 'me')).toBe(false);
    expect(isSilentFor({}, 'me')).toBe(false);
    expect(isSilentFor({ silentFor: ['me'] }, null)).toBe(false);
  });
});
