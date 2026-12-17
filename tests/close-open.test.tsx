import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, describe, expect, it, vi } from 'vitest';

// T-183 / ADR 0038: the open-project rows, the history lines and the live "work_changed" refresh.
// ADR 0085: Close project is gone from the rows and from the project header.

vi.mock('../src/lib/api', () => ({
  api: { request: async () => ({ token: 'x' }), requestFull: async () => ({ data: [], meta: { unreadCount: 0 } }) },
}));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: () => {} }) }));
vi.mock('../src/lib/auth/session', () => ({ useSession: () => ({ user: { id: 'me' } }) }));
vi.mock('next/link', () => ({ default: ({ href, children }: { href: string; children: React.ReactNode }) => <a href={href}>{children}</a> }));
vi.mock('../src/lib/update-sheet/files', () => ({ uploadAttachment: vi.fn(), openAttachment: vi.fn() }));

import { OpenProjectList } from '../src/components/work/work-list';
import { NotificationsProvider, type RealtimeClient } from '../src/components/notifications/notifications-provider';
import { buildTimeline, fullLogText, noteFor, type OpenProjectRow, type ProjectView, type WorkEvent } from '../src/lib/work/v2';
import { onWorkNotice } from '../src/lib/realtime/work-notice';

afterEach(cleanup);

const head = {
  id: 'p1', orderNumber: 'ORD-1', name: 'Harbor | wx_a | $500', amountMissing: false, noTeam: false, operationTeamId: 't1',
  clientName: 'Harbor', profileName: 'wx_a', status: 'WIP', dueAt: null, operationTeam: 'Code Crafters', salesTeam: 'Sales A',
};
const ev = (over: Partial<WorkEvent>): WorkEvent =>
  ({ id: '1', itemId: null, type: 'CLOSED', meta: {}, at: '2026-11-30T09:05:00.000Z', actor: { id: 'u1', fullName: 'Nadia Rahman', side: 'SALES' }, ...over }) as WorkEvent;

describe('history lines', () => {
  it('reads "<name> (<side>) closed it" and "Reopened by <name>\'s message"', () => {
    expect(noteFor(ev({}))?.text).toMatch(/^Nadia \(Sales\) closed it · \d{1,2}:\d{2} [AP]M$/);
    const reopened = noteFor(ev({ type: 'REOPENED', meta: { byName: 'Rakib Hasan', side: 'OPERATION' }, actor: { id: 'u2', fullName: 'Rakib Hasan', side: 'OPERATION' } }));
    expect(reopened?.text).toMatch(/^Reopened by Rakib's message · /);
    expect(noteFor(ev({ type: 'PROJECT_CREATED', meta: { side: 'SALES' } }))?.text).toMatch(/^Nadia \(Sales\) created this maintenance project · /);
  });

  it('T-380: the reopen note is not between the messages; it is in the Full log', () => {
    const at = '2026-11-30T10:00:00.000Z';
    const view = {
      items: [{ id: 'i1', kind: 'QUICK_UPDATE', createdAt: at, createdBy: { id: 'u2', fullName: 'Rakib' }, body: 'Working on it', attachments: [] }],
      events: [ev({ id: '9', type: 'REOPENED', at, meta: { byName: 'Rakib' } })],
    } as unknown as ProjectView;
    const kinds = buildTimeline(view, Date.parse(at)).filter((e) => e.kind !== 'date').map((e) => e.kind);
    expect(kinds).toEqual(['item']);
    expect(fullLogText(view.events[0], undefined)).toBe("Reopened by Rakib's message");
  });
});

describe('Open tab rows', () => {
  const line = { text: 'Working on it', byId: 'u2', byName: 'Rakib Hasan', at: '2026-11-30T09:00:00Z' };
  const openRow = (over: Partial<OpenProjectRow> = {}): OpenProjectRow => ({ ...head, lastLine: line, newCount: 0, late: false, unread: false, activityAt: null, canClose: true, ...over });

  it('ADR 0085: rows have no Close button, even when the server still sends canClose', () => {
    render(<OpenProjectList rows={[openRow(), openRow({ id: 'p2', canClose: false })]} selected={null} onOpen={vi.fn()} onClose={vi.fn()} />);
    expect(screen.queryAllByRole('button', { name: /^Close/ })).toHaveLength(0);
  });

  it('lists every open project with its latest line and no "waiting on you" heading', () => {
    const onOpen = vi.fn();
    render(<OpenProjectList rows={[openRow()]} selected={null} onOpen={onOpen} onClose={vi.fn()} />);
    expect(screen.queryByText(/waiting on you/i)).toBeNull();
    expect(screen.getByText('Rakib: Working on it')).toBeTruthy();
    fireEvent.click(screen.getByText('Harbor | wx_a'));
    expect(onOpen).toHaveBeenCalled();
  });

  it('shows an empty state when there are no open projects', () => {
    render(<OpenProjectList rows={[]} selected={null} onOpen={vi.fn()} onClose={vi.fn()} />);
    expect(screen.getByText('No open projects.')).toBeTruthy();
  });
});

describe('live refresh', () => {
  it('work_changed reloads only the badge (lists wait for Show), never the project history', { timeout: 8000 }, async () => {
    let publish: (d: unknown) => void = () => {};
    const client: RealtimeClient = {
      on: ((event: string, cb: (ctx: { data: unknown }) => void) => {
        if (event === 'publication') publish = (data) => cb({ data });
      }) as RealtimeClient['on'],
      connect: () => {},
      disconnect: () => {},
    };
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const spy = vi.spyOn(qc, 'invalidateQueries');
    const heard: (string | null)[] = [];
    const off = onWorkNotice((id) => heard.push(id));
    render(
      <QueryClientProvider client={qc}>
        <NotificationsProvider createClient={() => client} sound={vi.fn()}>
          <p>page</p>
        </NotificationsProvider>
      </QueryClientProvider>,
    );
    spy.mockClear();
    act(() => publish({ type: 'work_changed', projectId: 'p1' }));
    // ADR 0051: the badge reload is debounced (2 s plus up to 1 s jitter).
    await waitFor(() => expect(spy.mock.calls.map((c) => JSON.stringify(c[0]?.queryKey))).toContain(JSON.stringify(['work', 'counts'])), { timeout: 4000 });
    const keys = spy.mock.calls.map((c) => JSON.stringify(c[0]?.queryKey));
    expect(keys).toContain(JSON.stringify(['work', 'counts']));
    expect(keys).not.toContain(JSON.stringify(['work', 'queue']));
    expect(keys).not.toContain(JSON.stringify(['work', 'open-projects']));
    expect(keys.some((k) => k.startsWith('["work","project"'))).toBe(false);
    expect(heard).toEqual(['p1']);
    off();
  });
});

describe('project header', () => {
  it('ADR 0085: the More actions menu has no Close and nothing posts to /close', async () => {
    vi.resetModules();
    const base = {
      project: head, mySide: 'SALES', readOnly: false, issueOpen: false, nextMeeting: null, lastEventId: '1', syncedAt: new Date().toISOString(),
      items: [], events: [], open: true, canClose: true,
    };
    const request = vi.fn(async (path: string, _init?: unknown) => {
      if (path === '/work/quick-phrases') return { SALES: [], OPERATION: [] };
      if (path === '/notifications/read-item') return { count: 0 };
      return base;
    });
    vi.doMock('../src/lib/api', () => ({ api: { request, requestFull: async (p: string) => ({ data: await request(p), meta: null }) } }));
    vi.doMock('../src/lib/update-sheet/files', () => ({ uploadAttachment: vi.fn(), openAttachment: vi.fn() }));
    const RQ = await import('@tanstack/react-query');
    const { ProjectPane } = await import('../src/components/work/work-project');
    render(
      <RQ.QueryClientProvider client={new RQ.QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <ProjectPane projectId="p1" focusId={null} notify={vi.fn()} offline={false} onBack={() => {}} />
      </RQ.QueryClientProvider>,
    );
    expect((await screen.findByRole('heading', { level: 2 })).textContent).toBe('Harbor || wx_a');
    const more = screen.queryByRole('button', { name: 'More actions' });
    if (more) fireEvent.click(more);
    expect(screen.queryByRole('menuitem', { name: 'Close' })).toBeNull();
    expect(request.mock.calls.some((c) => String(c[0]).endsWith('/close'))).toBe(false);
  });
});

describe('own post refreshes the Open list', () => {
  it('"Client wants update" on a closed project asks the list to sync, so the row shows in Open without a reload', async () => {
    vi.resetModules();
    const base = {
      project: head, mySide: 'SALES', readOnly: false, issueOpen: false, nextMeeting: null, lastEventId: '1', syncedAt: new Date().toISOString(),
      items: [], events: [], open: false, canClose: false,
    };
    const request = vi.fn(async (path: string, _init?: unknown) => {
      if (path === '/work/quick-phrases') return { SALES: [], OPERATION: [] };
      if (path === '/work/projects/p1/items') return { itemId: 'i1', reopened: true, items: [], events: [], lastEventId: '2' };
      if (path.startsWith('/work/projects/p1/changes')) return { items: [], events: [], removedItemIds: [], hasMore: false, lastEventId: '2' };
      if (path === '/notifications/read-item') return { count: 0 };
      return base;
    });
    vi.doMock('../src/lib/api', () => ({ api: { request, requestFull: async (p: string) => ({ data: await request(p), meta: null }) } }));
    vi.doMock('../src/lib/update-sheet/files', () => ({ uploadAttachment: vi.fn(), openAttachment: vi.fn() }));
    const RQ = await import('@tanstack/react-query');
    const { ProjectPane } = await import('../src/components/work/work-project');
    const { onListSync } = await import('../src/lib/work/paging');
    const synced = vi.fn();
    const off = onListSync(synced);
    render(
      <RQ.QueryClientProvider client={new RQ.QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <ProjectPane projectId="p1" focusId={null} notify={vi.fn()} offline={false} onBack={() => {}} />
      </RQ.QueryClientProvider>,
    );
    fireEvent.click(await screen.findByRole('button', { name: /Client wants update/ }));
    await waitFor(() => expect(request).toHaveBeenCalledWith('/work/projects/p1/items', { method: 'POST', body: { kind: 'CLIENT_WANTS_UPDATE' } }));
    await waitFor(() => expect(synced).toHaveBeenCalled());
    off();
  });

  const closeCase = async (canClear: boolean, extra: Record<string, unknown> = {}) => {
    vi.resetModules();
    const base = {
      project: head, mySide: 'SALES', readOnly: false, issueOpen: false, nextMeeting: null, lastEventId: '1', syncedAt: new Date().toISOString(),
      items: [], events: [], open: true, canClose: true, ...extra,
    };
    const turn = {
      side: canClear ? 'OPERATION' : null, since: null, ageMinutes: null, preview: null, latestItemId: null, cleared: null, clientIssue: null,
      line: canClear ? 'Waiting on Operation · 1m' : 'All clear', turnLine: '', canAct: false, marked: [], canClear, canSendToClient: false, canResolveIssue: false, reopenable: null,
    };
    const request = vi.fn(async (path: string, _init?: unknown) => {
      if (path.includes('/work-stage')) return { ...base, turn };
      if (path === '/work/quick-phrases') return { SALES: [], OPERATION: [] };
      if (path === '/notifications/read-item') return { count: 0 };
      return base;
    });
    vi.doMock('../src/lib/api', async () => ({ ...(await vi.importActual<typeof import('../src/lib/api')>('../src/lib/api')), api: { request, requestFull: async (p: string) => ({ data: await request(p), meta: null }) } }));
    vi.doMock('../src/lib/update-sheet/files', () => ({ uploadAttachment: vi.fn(), openAttachment: vi.fn() }));
    const RQ = await import('@tanstack/react-query');
    const { ProjectPane } = await import('../src/components/work/work-project');
    const notify = vi.fn();
    const onBack = vi.fn();
    render(
      <RQ.QueryClientProvider client={new RQ.QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <ProjectPane projectId="p1" focusId={null} notify={notify} offline={false} onBack={onBack} />
      </RQ.QueryClientProvider>,
    );
    return { request, notify, onBack };
  };

  it('Close ticket is in the More actions menu while the ticket is open and posts CLEAR, so nobody has to reply first', async () => {
    const { request, notify, onBack } = await closeCase(true);
    await waitFor(() => expect(request.mock.calls.some((c) => String(c[0]).includes('/work-stage'))).toBe(true));
    fireEvent.click(await screen.findByRole('button', { name: 'More actions' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Close ticket' }));
    await waitFor(() => expect(request).toHaveBeenCalledWith('/work/projects/p1/turn', { method: 'POST', body: { action: 'CLEAR' } }));
    await waitFor(() => expect(notify).toHaveBeenCalledWith({ text: 'Ticket closed' }));
    // A closed ticket leaves the thread (no onClosed given here, so Back).
    await waitFor(() => expect(onBack).toHaveBeenCalled());
  });

  it('ADR 0096: Leave thread shows only for someone who kept the thread, asks first, then leaves it', async () => {
    const { request, notify, onBack } = await closeCase(false, { mySide: 'OPERATION', canLeave: true });
    fireEvent.click(await screen.findByRole('button', { name: 'More actions' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Leave thread' }));
    expect(screen.getByText('Leave this thread?')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Leave thread' }));
    await waitFor(() => expect(request).toHaveBeenCalledWith('/work/projects/p1/leave', expect.objectContaining({ method: 'POST' })));
    await waitFor(() => expect(notify).toHaveBeenCalledWith({ text: 'You left the thread' }));
    expect(onBack).toHaveBeenCalled();
  });

  it('ADR 0097 §12: the new Lead sees People from the old team and removes one', async () => {
    const { request, notify } = await closeCase(true, { canRemoveFollowers: true, followers: [{ userId: 'u9', name: 'Nusrat' }] });
    fireEvent.click(await screen.findByRole('button', { name: 'More actions' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'People from the old team' }));
    expect(screen.getByText('Nusrat')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Remove' }));
    await waitFor(() => expect(request).toHaveBeenCalledWith('/work/projects/p1/followers/u9', expect.objectContaining({ method: 'DELETE' })));
    await waitFor(() => expect(notify).toHaveBeenCalledWith({ text: 'Nusrat was removed from the thread' }));
  });

  it('ADR 0097 §12: no People from the old team without the right or without followers', async () => {
    await closeCase(true, { canRemoveFollowers: false, followers: [{ userId: 'u9', name: 'Nusrat' }] });
    fireEvent.click(await screen.findByRole('button', { name: 'More actions' }));
    await screen.findByRole('menuitem', { name: 'Close ticket' });
    expect(screen.queryByRole('menuitem', { name: 'People from the old team' })).toBeNull();
  });

  it('ADR 0096: no Leave thread for the project team itself', async () => {
    await closeCase(true);
    fireEvent.click(await screen.findByRole('button', { name: 'More actions' }));
    await screen.findByRole('menuitem', { name: 'Close ticket' });
    expect(screen.queryByRole('menuitem', { name: 'Leave thread' })).toBeNull();
  });

  it('ADR 0095 §6: no Close ticket while the thread waits on nobody', async () => {
    const { request } = await closeCase(false);
    await waitFor(() => expect(request.mock.calls.some((c) => String(c[0]).includes('/work-stage'))).toBe(true));
    // The menu may have nothing else in it, so it may not show at all.
    const more = screen.queryByRole('button', { name: 'More actions' });
    if (more) fireEvent.click(more);
    expect(screen.queryByRole('menuitem', { name: 'Close ticket' })).toBeNull();
  });
});
