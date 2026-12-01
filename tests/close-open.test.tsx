import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, describe, expect, it, vi } from 'vitest';

// T-183 / ADR 0038: Close on Open rows and in the project header, the open-project rows, the history lines,
// and the live "work_changed" refresh.

vi.mock('../src/lib/api', () => ({
  api: { request: async () => ({ token: 'x' }), requestFull: async () => ({ data: [], meta: { unreadCount: 0 } }) },
}));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: () => {} }) }));
vi.mock('../src/lib/auth/session', () => ({ useSession: () => ({ user: { id: 'me' } }) }));
vi.mock('next/link', () => ({ default: ({ href, children }: { href: string; children: React.ReactNode }) => <a href={href}>{children}</a> }));
vi.mock('../src/lib/update-sheet/files', () => ({ uploadAttachment: vi.fn(), openAttachment: vi.fn() }));

import { OpenProjectList, QueueList } from '../src/components/work/work-list';
import { NotificationsProvider, type RealtimeClient } from '../src/components/notifications/notifications-provider';
import { buildTimeline, noteFor, type OpenProjectRow, type ProjectView, type QueueRow, type WorkEvent } from '../src/lib/work/v2';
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

  it('puts the reopen note before the message that reopened it', () => {
    const at = '2026-11-30T10:00:00.000Z';
    const view = {
      items: [{ id: 'i1', kind: 'QUICK_UPDATE', createdAt: at, createdBy: { id: 'u2', fullName: 'Rakib' }, body: 'Working on it', attachments: [] }],
      events: [ev({ id: '9', type: 'REOPENED', at, meta: { byName: 'Rakib' } })],
    } as unknown as ProjectView;
    const kinds = buildTimeline(view, Date.parse(at)).filter((e) => e.kind !== 'date').map((e) => e.kind);
    expect(kinds).toEqual(['note', 'item']);
  });
});

describe('Open tab rows', () => {
  it('each waiting row has Close (when allowed) that closes its project without opening it', () => {
    const item = { id: 'i1', kind: 'CLIENT_MESSAGE', fromSide: 'SALES', body: 'New logo please', status: 'NEW', createdAt: new Date().toISOString(), createdBy: { id: 'u1', fullName: 'Nadia' } };
    const row = { id: 'p1', project: head, waitingCount: 1, newCount: 1, late: false, oldestWaiting: item, latestWaiting: item, canClose: true } as unknown as QueueRow;
    const onOpen = vi.fn();
    const onClose = vi.fn();
    render(<QueueList rows={[row, { ...row, id: 'p2', canClose: false }]} selected={null} onOpen={onOpen} onClose={onClose} />);
    const buttons = screen.getAllByRole('button', { name: /^Close / });
    expect(buttons).toHaveLength(1);
    fireEvent.click(buttons[0]);
    expect(onClose).toHaveBeenCalledWith('p1');
    expect(onOpen).not.toHaveBeenCalled();
  });

  it('lists open projects with nothing waiting, each with Close', () => {
    const rows: OpenProjectRow[] = [{ ...head, lastLine: { text: 'Working on it', byId: 'u2', byName: 'Rakib Hasan', at: '2026-11-30T09:00:00Z' }, activityAt: null, canClose: true }];
    const onClose = vi.fn();
    const onOpen = vi.fn();
    render(<OpenProjectList rows={rows} selected={null} onOpen={onOpen} onClose={onClose} />);
    expect(screen.getByText('Open · nothing waiting on you')).toBeTruthy();
    expect(screen.queryByText('Nothing waiting on you')).toBeNull();
    expect(screen.getByText('Rakib: Working on it')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /^Close / }));
    expect(onClose).toHaveBeenCalledWith('p1');
    fireEvent.click(screen.getByText('Harbor | wx_a'));
    expect(onOpen).toHaveBeenCalled();
  });

  it('shows nothing when there are no open projects', () => {
    const { container } = render(<OpenProjectList rows={[]} selected={null} onOpen={vi.fn()} onClose={vi.fn()} />);
    expect(container.textContent).toBe('');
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
  it('Close posts at once (no confirm) and the button goes away', async () => {
    vi.resetModules();
    const base = {
      project: head, mySide: 'SALES', readOnly: false, issueOpen: false, nextMeeting: null, lastEventId: '1', syncedAt: new Date().toISOString(),
      items: [], events: [], open: true, canClose: true,
    };
    const request = vi.fn(async (path: string, _init?: unknown) => {
      if (path === '/work/quick-phrases') return { SALES: [], OPERATION: [] };
      if (path === '/work/projects/p1/close') return { ...base, open: false, canClose: false, lastEventId: '2', events: [ev({ id: '2' })] };
      if (path === '/notifications/read-item') return { count: 0 };
      return base;
    });
    vi.doMock('../src/lib/api', () => ({ api: { request, requestFull: async (p: string) => ({ data: await request(p), meta: null }) } }));
    vi.doMock('../src/lib/update-sheet/files', () => ({ uploadAttachment: vi.fn(), openAttachment: vi.fn() }));
    const RQ = await import('@tanstack/react-query');
    const { ProjectPane } = await import('../src/components/work/work-project');
    const notify = vi.fn();
    render(
      <RQ.QueryClientProvider client={new RQ.QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <ProjectPane projectId="p1" focusId={null} notify={notify} offline={false} onBack={() => {}} />
      </RQ.QueryClientProvider>,
    );
    fireEvent.click(await screen.findByRole('button', { name: 'Close' }));
    await waitFor(() => expect(request).toHaveBeenCalledWith('/work/projects/p1/close', { method: 'POST', body: {} }));
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Close' })).toBeNull());
    expect(screen.getByText('Code Crafters')).toBeTruthy();
    expect(await screen.findByText(/Nadia \(Sales\) closed it/)).toBeTruthy();
    expect(notify).toHaveBeenCalledWith({ text: 'Closed · it comes back to Open with the next message' });
  });
});
