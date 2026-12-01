import { act, cleanup, fireEvent, render, renderHook, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// ADR 0056: the Open tab is one list of every open project, latest activity first for both sides; the Sort menu, calm rows.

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
import { OpenProjectList } from '../src/components/work/work-list';
import { useOpenSort } from '../src/lib/work/quick-filters';
import type { OpenProjectRow } from '../src/lib/work/v2';

const request = api.request as unknown as ReturnType<typeof vi.fn>;
const wrap = (ui: React.ReactNode) => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{ui}</QueryClientProvider>);

const hoursAgo = (h: number) => new Date(Date.now() - h * 3_600_000).toISOString();
const head = (id: string, client: string, team: string | null = 'Ops A') => ({
  id, orderNumber: `O-${id}`, clientName: client, profileName: 'Logo', status: 'WIP', dueAt: null, operationTeam: team, salesTeam: 'Sales A', name: `${client} | Logo`, amountCents: 125000,
});
const row = (id: string, client: string, over: Partial<OpenProjectRow> = {}): OpenProjectRow =>
  ({
    ...head(id, client),
    lastLine: { text: 'Please change the logo', byId: 'n', byName: 'Nadia Rahman', at: hoursAgo(2) },
    newCount: 0,
    late: false,
    unread: false,
    activityAt: hoursAgo(2),
    canClose: false,
    ...over,
  }) as OpenProjectRow;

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

describe('open rows', () => {
  it('keeps the given order (latest activity first) with the amount, latest line, New, the dot and the time', () => {
    const rows = [
      row('p1', 'Maria99', { newCount: 2, unread: true, late: true, lastLine: { text: 'Client wants update', byId: 'n', byName: 'Nadia Rahman', at: hoursAgo(13) } }),
      row('p2', 'Omar7', { lastLine: { text: 'Done', byId: 'u1', byName: 'Me Myself', at: hoursAgo(3) } }),
    ];
    render(<OpenProjectList rows={rows} meId="u1" selected={null} onOpen={() => {}} onClose={() => {}} />);
    const items = screen.getAllByRole('listitem');
    expect(items[0].textContent).toContain('Maria99');
    expect(items[1].textContent).toContain('Omar7');
    expect(within(items[0]).getByText('| $1,250')).toBeTruthy();
    expect(within(items[0]).getByText('Nadia: Client wants update')).toBeTruthy();
    expect(within(items[0]).getByText('New')).toBeTruthy();
    expect(within(items[0]).getByLabelText('New activity')).toBeTruthy();
    expect(within(items[0]).getByText('13h').className).toContain('text-chip-danger-ink');
    expect(within(items[1]).getByText('You: Done')).toBeTruthy();
    expect(within(items[1]).queryByText('New')).toBeNull();
    expect(within(items[1]).queryByLabelText('New activity')).toBeNull();
    expect(within(items[1]).getByText('3h').className).not.toContain('danger');
    expect(screen.queryByText(/waiting on/i)).toBeNull();
  });

  it('has no coloured left border and shows only the Operation team, or "No team yet"', () => {
    const { container } = render(
      <OpenProjectList rows={[row('p1', 'Maria99', { late: true }), row('p2', 'Omar7', head('p2', 'Omar7', null))]} selected={null} onOpen={() => {}} onClose={() => {}} />,
    );
    expect(container.querySelector('li')!.className).not.toMatch(/(^|\s)border-l(-|\s|$)/);
    expect(screen.getByText('Ops A')).toBeTruthy();
    expect(screen.getByText('No team yet')).toBeTruthy();
    expect(screen.queryByText('Sales A')).toBeNull();
  });

  it('groups under team headings when asked, keeping the order inside', () => {
    const rows = [row('p1', 'A1'), row('p2', 'B1', head('p2', 'B1', 'Ops B')), row('p3', 'A2')];
    render(<OpenProjectList rows={rows} selected={null} onOpen={() => {}} onClose={() => {}} byTeam />);
    expect(screen.getAllByRole('heading', { level: 3 }).map((h) => h.textContent)).toEqual(['Ops A', 'Ops B']);
    const names = screen.getAllByRole('listitem').map((l) => l.textContent ?? '');
    expect(names[0]).toContain('A1');
    expect(names[1]).toContain('A2');
  });
});

function serve(me: object = {}, rows: OpenProjectRow[] = [], open = rows.length) {
  request.mockImplementation(async (url: string) => {
    if (url === '/work/me') return { sides: ['OPERATION'], readOnly: false, teams: [], profiles: [], ...me };
    if (url.startsWith('/work/open-projects')) return rows;
    if (url.startsWith('/work/tab-counts')) return { open, wip: 0, maintenance: 0, delivered: 0 };
    if (url === '/work/sync-status') return { lastSuccessAt: null };
    return [];
  });
}
const urls = () => request.mock.calls.map((c) => String(c[0]));

describe('the Open tab', () => {
  it('loads one list from /work/open-projects (no waiting queue) and opens a row at the project', async () => {
    serve({}, [row('p1', 'Maria99')]);
    wrap(<MyWorkScreen side="OPERATION" />);
    fireEvent.click(await screen.findByText('Maria99 | Logo'));
    expect(await screen.findByText('open:p1:')).toBeTruthy();
    expect(urls().some((u) => u.startsWith('/work/queue'))).toBe(false);
    expect(screen.queryByText(/waiting on/i)).toBeNull();
  });

  it('has no Teams dropdown, Show select or old sort buttons in the body', async () => {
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
    serve({ teams }, [row('p1', 'Maria99'), row('p2', 'Omar7', head('p2', 'Omar7', 'Ops B'))]);
    wrap(<MyWorkScreen side="OPERATION" />);
    await screen.findByText('Maria99 | Logo');
    expect(screen.queryAllByRole('heading', { level: 3 })).toHaveLength(0);
    fireEvent.click(screen.getByRole('button', { name: 'Sort' }));
    expect(screen.getByRole('menuitemradio', { name: 'Latest activity first' })).toBeTruthy();
    fireEvent.click(screen.getByRole('menuitemradio', { name: 'Group by team' }));
    expect(screen.getAllByRole('heading', { level: 3 }).map((h) => h.textContent)).toEqual(['Ops A', 'Ops B']);
    expect(window.localStorage.getItem('mywork.openSort.u1')).toBe('team');
    cleanup();
    wrap(<MyWorkScreen side="OPERATION" />);
    await screen.findByText('Maria99 | Logo');
    expect(screen.getAllByRole('heading', { level: 3 })).toHaveLength(2);
  });

  it('ADR 0056: the Open count comes from tab-counts, not from the loaded rows', async () => {
    serve({}, [row('p1', 'Maria99')], 90);
    wrap(<MyWorkScreen side="OPERATION" />);
    await screen.findByText('Maria99 | Logo');
    expect(await screen.findByText('90')).toBeTruthy();
  });
});

describe('sort setting', () => {
  it('is remembered per user', () => {
    const { result, rerender } = renderHook(({ id }) => useOpenSort(id), { initialProps: { id: 'u1' } });
    expect(result.current[0]).toBe('latest');
    act(() => result.current[1]('team'));
    expect(result.current[0]).toBe('team');
    rerender({ id: 'u2' });
    expect(result.current[0]).toBe('latest');
    rerender({ id: 'u1' });
    expect(result.current[0]).toBe('team');
  });
});
