import { act, cleanup, render, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// T-258 / ADR 0056: a Close or a reopen on either side reaches this tab as work_changed (or a notice), and the
// menu counts and the My Work tab counts reload without a page refresh.

const state = vi.hoisted(() => ({ calls: [] as string[], open: 4 }));

vi.mock('../src/lib/api', () => ({
  api: {
    request: async (path: string) => {
      state.calls.push(path);
      if (path === '/users/me/settings') return {};
      if (path === '/work/counts') return { myWork: state.open, meetings: 0, issues: 0 };
      if (path.startsWith('/work/tab-counts')) return { open: state.open, wip: 0, maintenance: 0, delivered: 0 };
      if (path === '/notifications/mutes') return { projectIds: [] };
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
import { api } from '../src/lib/api';
import { COUNTS_KEY, TAB_COUNTS_KEY, type TabCounts, type WorkCounts } from '../src/lib/work/v2';

beforeEach(() => {
  state.calls = [];
  state.open = 4;
  Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true });
});
afterEach(() => {
  cleanup();
});

/** Stands in for the My Work screen's tab counts query. */
function TabCountsProbe() {
  const q = useQuery({ queryKey: [...TAB_COUNTS_KEY], queryFn: () => api.request<TabCounts>('/work/tab-counts'), staleTime: Infinity });
  return <p>open {q.data?.open ?? '-'}</p>;
}

const mount = () => {
  const handlers: Record<string, (ctx?: { data: unknown }) => void> = {};
  const client: RealtimeClient = {
    on: ((event: string, cb: (ctx?: { data: unknown }) => void) => {
      handlers[event] = cb;
    }) as RealtimeClient['on'],
    connect: () => {},
    disconnect: () => {},
  };
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const view = render(
    <QueryClientProvider client={qc}>
      <NotificationsProvider createClient={() => client} sound={vi.fn()} showBrowser={vi.fn()}>
        <TabCountsProbe />
      </NotificationsProvider>
    </QueryClientProvider>,
  );
  return { qc, view, publish: (data: unknown) => act(() => handlers.publication?.({ data })) };
};

const countOf = (prefix: string) => state.calls.filter((c) => c.startsWith(prefix)).length;

describe('ADR 0056: counts follow Close and reopen live', () => {
  it('a work_changed (Close by the other side) reloads the menu count and the tab counts', async () => {
    const { qc, view, publish } = mount();
    await view.findByText('open 4');
    await waitFor(() => expect(qc.getQueryData<WorkCounts>(COUNTS_KEY)?.myWork).toBe(4));
    const menuBefore = countOf('/work/counts');
    const tabBefore = countOf('/work/tab-counts');
    state.open = 3;
    publish({ type: 'work_changed', projectId: 'p1', byId: 'someone-else' });
    await view.findByText('open 3', undefined, { timeout: 4000 });
    expect(countOf('/work/counts')).toBe(menuBefore + 1);
    expect(countOf('/work/tab-counts')).toBe(tabBefore + 1);
    expect(qc.getQueryData<WorkCounts>(COUNTS_KEY)?.myWork).toBe(3);
  }, 8000);

  it('ADR 0106: an order moved to another team (projects_changed) loads the lists again at once', async () => {
    const { view, publish } = mount();
    await view.findByText('open 4');
    state.open = 2;
    publish({ type: 'projects_changed', teamId: 't1' });
    await view.findByText('open 2', undefined, { timeout: 4000 });
  }, 8000);

  it('a reopen by my own message (work_changed with my id) also reloads both counts', async () => {
    const { qc, view, publish } = mount();
    await view.findByText('open 4');
    state.open = 5;
    publish({ type: 'work_changed', projectId: 'p1', byId: 'me' });
    await view.findByText('open 5', undefined, { timeout: 4000 });
    await waitFor(() => expect(qc.getQueryData<WorkCounts>(COUNTS_KEY)?.myWork).toBe(5));
  }, 8000);
});
