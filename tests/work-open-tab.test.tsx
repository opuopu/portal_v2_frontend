import { act, cleanup, fireEvent, render, renderHook, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// T-205 / ADR 0045: one row per project in the waiting part of the Open tab, the Sort menu, the heading, calm rows.

vi.mock('next/link', () => ({ default: ({ href, children }: { href: string; children: React.ReactNode }) => <a href={href}>{children}</a> }));
vi.mock('../src/lib/update-sheet/files', () => ({ uploadAttachment: vi.fn(), openAttachment: vi.fn() }));
vi.mock('../src/lib/api', () => {
  const request = vi.fn();
  return { api: { request, requestFull: async (p: string) => ({ data: await request(p), meta: { limit: 30, nextCursor: null, at: '2026-11-30T00:00:00.000Z', changedIds: [] } }) } };
});
vi.mock('../src/lib/auth/session', () => ({ useSession: () => ({ user: { id: 'u1' } }) }));
vi.mock('../src/lib/auth/access', () => ({ useAccess: () => ({ data: { systemRole: 'USER' }, isLoading: false }) }));
vi.mock('../src/components/work/work-project', () => ({
  ProjectPane: ({ projectId, focusId }: { projectId: string; focusId: string | null }) => <p>{`open:${projectId}:${focusId ?? ''}`}</p>,
  projectKey: (id: string) => ['work', 'project', id],
}));

import { api } from '../src/lib/api';
import { MyWorkScreen } from '../src/components/work/my-work-screen';
import { QueueList, waitingLine } from '../src/components/work/work-list';
import { useOpenSort } from '../src/lib/work/quick-filters';
import type { QueueRow, WaitingItem } from '../src/lib/work/v2';

const request = api.request as unknown as ReturnType<typeof vi.fn>;
const wrap = (ui: React.ReactNode) => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{ui}</QueryClientProvider>);

const hoursAgo = (h: number) => new Date(Date.now() - h * 3_600_000).toISOString();
const item = (id: string, over: Partial<WaitingItem> = {}): WaitingItem => ({
  id, kind: 'CLIENT_MESSAGE', fromSide: 'SALES', body: 'Please change the logo', status: 'NEW', createdAt: hoursAgo(2), createdBy: { id: 'n', fullName: 'Nadia Rahman' }, ...over,
});
const head = (id: string, client: string, team = 'Ops A') => ({
  id, orderNumber: `O-${id}`, clientName: client, profileName: 'Logo', status: 'WIP', dueAt: null, operationTeam: team, salesTeam: 'Sales A', name: `${client} | Logo`, amountCents: 125000,
});
const row = (id: string, client: string, over: Partial<QueueRow> = {}): QueueRow => ({
  id, project: head(id, client), waitingCount: 1, newCount: 1, late: false, oldestWaiting: item(`${id}-a`), latestWaiting: item(`${id}-a`), canClose: false, ...over,
});

beforeEach(() => {
  request.mockReset();
  window.localStorage.clear();
  globalThis.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
});
afterEach(cleanup);

describe('waiting rows', () => {
  it('shows one row per project with the amount, the latest item, the wait time and an "n new" chip only when several wait', () => {
    const rows = [
      row('p1', 'Maria99', { waitingCount: 3, newCount: 3, oldestWaiting: item('a', { createdAt: hoursAgo(13) }), latestWaiting: item('b', { kind: 'CLIENT_WANTS_UPDATE' }), late: true }),
      row('p2', 'Omar7', { latestWaiting: item('c', { kind: 'WORK_UPDATE', fromSide: 'OPERATION', body: 'gfbeskj abc', status: 'ACKNOWLEDGED', createdBy: { id: 'c', fullName: 'Coord Sales' } }), oldestWaiting: item('c', { createdAt: hoursAgo(3) }) }),
    ];
    render(<QueueList rows={rows} side="OPERATION" selected={null} onOpen={() => {}} />);
    expect(screen.getByText('Waiting on Operation · 2 projects')).toBeTruthy();
    const first = screen.getByText('Maria99 | Logo').closest('li') as HTMLElement;
    const second = screen.getByText('Omar7 | Logo').closest('li') as HTMLElement;
    expect(within(first).getByText('| $1,250')).toBeTruthy();
    expect(within(first).getByText('Client wants update')).toBeTruthy();
    expect(within(first).getByText('13h').className).toContain('text-chip-danger-ink');
    expect(within(first).getByText('3 new')).toBeTruthy();
    expect(within(first).getByText('New')).toBeTruthy();
    expect(within(second).getByText('Coord: gfbeskj abc')).toBeTruthy();
    expect(within(second).getByText('3h').className).not.toContain('danger');
    expect(within(second).queryByText('New')).toBeNull();
    expect(within(second).queryByText(/ new$/)).toBeNull();
    expect(screen.queryByText(/Nobody has picked this up yet/)).toBeNull();
  });

  it('has no coloured left border and shows only the Operation team, or "No team yet"', () => {
    const none = { ...row('p2', 'Omar7'), project: { ...head('p2', 'Omar7'), operationTeam: null } };
    const { container } = render(<QueueList rows={[row('p1', 'Maria99', { late: true }), none]} side="SALES" selected={null} onOpen={() => {}} />);
    expect(container.querySelector('li')!.className).not.toMatch(/(^|\s)border-l(-|\s|$)/);
    expect(screen.getByText('Ops A')).toBeTruthy();
    expect(screen.getByText('No team yet')).toBeTruthy();
    expect(screen.queryByText('Sales A')).toBeNull();
  });

  it('words the heading without "the your", singular for one project, and the empty state', () => {
    const { rerender } = render(<QueueList rows={[row('p1', 'Maria99')]} side="SALES" selected={null} onOpen={() => {}} />);
    expect(screen.getByText('Waiting on Sales · 1 project')).toBeTruthy();
    rerender(<QueueList rows={[row('p1', 'Maria99')]} side={null} total={12} selected={null} onOpen={() => {}} />);
    expect(screen.getByText('Waiting on you · 12 projects')).toBeTruthy();
    rerender(<QueueList rows={[]} side={null} selected={null} onOpen={() => {}} />);
    expect(screen.getByText('All clear. Nothing is waiting.')).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/the your/);
  });

  it('groups under team headings when asked, keeping the order inside', () => {
    const rows = [row('p1', 'A1', {}), { ...row('p2', 'B1'), project: head('p2', 'B1', 'Ops B') }, { ...row('p3', 'A2'), project: head('p3', 'A2', 'Ops A') }];
    render(<QueueList rows={rows} side="OPERATION" selected={null} onOpen={() => {}} byTeam />);
    expect(screen.getAllByRole('heading', { level: 3 }).map((h) => h.textContent)).toEqual(['Ops A', 'Ops B']);
    const names = screen.getAllByRole('listitem').map((l) => l.textContent ?? '');
    expect(names[0]).toContain('A1');
    expect(names[1]).toContain('A2');
  });

  it('the line is the latest waiting item', () => {
    expect(waitingLine(item('x', { kind: 'ASK_FEEDBACK' }))).toBe('Ask for feedback');
    expect(waitingLine(item('x', { body: '\n' }))).toBe('Nadia: files');
  });
});

function serve(me: object = {}, rows: QueueRow[] = []) {
  request.mockImplementation(async (url: string) => {
    if (url === '/work/me') return { sides: ['OPERATION'], readOnly: false, teams: [], profiles: [], ...me };
    if (url.startsWith('/work/queue')) return rows;
    if (url.startsWith('/work/open-projects')) return [];
    if (url.startsWith('/work/tab-counts')) return { open: rows.length, wip: 0, maintenance: 0, delivered: 0 };
    if (url === '/work/sync-status') return { lastSuccessAt: null };
    return [];
  });
}

describe('the Open tab', () => {
  it('opening a project row jumps to its oldest waiting item', async () => {
    serve({}, [row('p1', 'Maria99', { waitingCount: 2, oldestWaiting: item('old-item'), latestWaiting: item('new-item') })]);
    wrap(<MyWorkScreen side="OPERATION" />);
    fireEvent.click(await screen.findByText('Maria99 | Logo'));
    expect(await screen.findByText('open:p1:old-item')).toBeTruthy();
  });

  it('has no Teams dropdown, Show select or Oldest first / By team buttons in the body', async () => {
    serve({ teams: [{ id: 't1', name: 'Ops A', side: 'OPERATION', waiting: 1 }, { id: 't2', name: 'Ops B', side: 'OPERATION', waiting: 1 }] }, [row('p1', 'Maria99')]);
    wrap(<MyWorkScreen side="OPERATION" />);
    await screen.findByText('Maria99 | Logo');
    expect(screen.queryByRole('combobox', { name: 'Show' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Teams' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Oldest first' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'By team' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Sort' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Filter' })).toBeTruthy();
  });

  it('Sort groups by team and the choice is remembered', async () => {
    const teams = [{ id: 't1', name: 'Ops A', side: 'OPERATION', waiting: 1 }, { id: 't2', name: 'Ops B', side: 'OPERATION', waiting: 1 }];
    serve({ teams }, [row('p1', 'Maria99'), { ...row('p2', 'Omar7'), project: head('p2', 'Omar7', 'Ops B') }]);
    wrap(<MyWorkScreen side="OPERATION" />);
    await screen.findByText('Maria99 | Logo');
    expect(screen.queryAllByRole('heading', { level: 3 })).toHaveLength(0);
    fireEvent.click(screen.getByRole('button', { name: 'Sort' }));
    fireEvent.click(screen.getByRole('menuitemradio', { name: 'Group by team' }));
    expect(screen.getAllByRole('heading', { level: 3 }).map((h) => h.textContent)).toEqual(['Ops A', 'Ops B']);
    expect(window.localStorage.getItem('mywork.openSort.u1')).toBe('team');
    cleanup();
    wrap(<MyWorkScreen side="OPERATION" />);
    await screen.findByText('Maria99 | Logo');
    expect(screen.getAllByRole('heading', { level: 3 })).toHaveLength(2);
  });

  it('ADR 0056: the waiting heading counts the loaded rows; tab counts have no waiting split', async () => {
    request.mockImplementation(async (url: string) => {
      if (url === '/work/me') return { sides: ['OPERATION'], readOnly: false, teams: [], profiles: [] };
      if (url.startsWith('/work/queue')) return [row('p1', 'Maria99')];
      if (url.startsWith('/work/tab-counts')) return { open: 90, wip: 0, maintenance: 0, delivered: 0 };
      return [];
    });
    wrap(<MyWorkScreen side="OPERATION" />);
    expect(await screen.findByText('Waiting on Operation · 1 project')).toBeTruthy();
  });
});

describe('sort setting', () => {
  it('is remembered per user', () => {
    const { result, rerender } = renderHook(({ id }) => useOpenSort(id), { initialProps: { id: 'u1' } });
    expect(result.current[0]).toBe('oldest');
    act(() => result.current[1]('team'));
    expect(result.current[0]).toBe('team');
    rerender({ id: 'u2' });
    expect(result.current[0]).toBe('oldest');
    rerender({ id: 'u1' });
    expect(result.current[0]).toBe('team');
  });
});

