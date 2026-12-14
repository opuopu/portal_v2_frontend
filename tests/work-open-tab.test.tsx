import { act, cleanup, fireEvent, render, renderHook, screen, waitFor, within } from '@testing-library/react';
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
    wrap(<MyWorkScreen side={null} />);
    fireEvent.click(await screen.findByText('Maria99 | Logo'));
    expect(await screen.findByText('open:p1:')).toBeTruthy();
    expect(urls().some((u) => u.startsWith('/work/queue'))).toBe(false);
    expect(screen.getAllByRole('listitem').some((li) => /waiting on/i.test(li.textContent ?? ''))).toBe(false);
  });

  it('has no Teams dropdown, Show select or old sort buttons in the body', async () => {
    serve({ teams: [{ id: 't1', name: 'Ops A', side: 'OPERATION', waiting: 1 }, { id: 't2', name: 'Ops B', side: 'OPERATION', waiting: 1 }] }, [row('p1', 'Maria99')]);
    wrap(<MyWorkScreen side={null} />);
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
    wrap(<MyWorkScreen side={null} />);
    await screen.findByText('Maria99 | Logo');
    expect(screen.queryAllByRole('heading', { level: 3 })).toHaveLength(0);
    fireEvent.click(screen.getByRole('button', { name: 'Sort' }));
    expect(screen.getByRole('menuitemradio', { name: 'Latest activity first' })).toBeTruthy();
    fireEvent.click(screen.getByRole('menuitemradio', { name: 'Group by team' }));
    expect(screen.getAllByRole('heading', { level: 3 }).map((h) => h.textContent)).toEqual(['Ops A', 'Ops B']);
    expect(window.localStorage.getItem('mywork.openSort.u1')).toBe('team');
    cleanup();
    wrap(<MyWorkScreen side={null} />);
    await screen.findByText('Maria99 | Logo');
    expect(screen.getAllByRole('heading', { level: 3 })).toHaveLength(2);
  });

  it('ADR 0056: the Open count comes from tab-counts, not from the loaded rows', async () => {
    serve({}, [row('p1', 'Maria99')], 90);
    wrap(<MyWorkScreen side={null} />);
    await screen.findByText('Maria99 | Logo');
    expect(await screen.findByText('90')).toBeTruthy();
  });
});

// T-323, T-333: an Operation or Sales user's Open tab is the one My tickets list.
const ticketAnswer = (side: 'OPERATION' | 'SALES') => ({
  role: 'MEMBER', side, filter: 'WAITING_ON_ME', counts: { waitingOnMe: 1, archived: 0 }, teams: [], remindersToday: 0,
  rows: [{ id: 'p1', type: 'THREAD', name: 'Thread', group: 'WAITING_ON_ME', bucket: 'WAITING_ON_US', waitingOn: side, openedAt: hoursAgo(1), ageMinutes: 60, lastActivityAt: hoursAgo(1), projectId: 'p1', orderId: null, itemId: 'i4', orderNumber: null, client: 'boncreative', projectName: 'boncreative | Logo', profileName: 'Logo', stage: null, stageLabel: null, progress: null, deadlineAt: null, late: true, assignee: null, team: null, lastMessage: { text: 'Any update for the client?', byId: 'n', byName: 'Nadia', at: hoursAgo(1) }, clientIssue: null, turn: null }],
});
function serveTickets(side: 'OPERATION' | 'SALES') {
  request.mockImplementation(async (url: string) => {
    if (url === '/work/me') return { sides: [side], readOnly: false, teams: [], profiles: [] };
    if (url.startsWith('/work/my-tickets')) return ticketAnswer(side);
    if (url.startsWith('/work/tab-counts')) return { open: 5, wip: 0, maintenance: 0, delivered: 0 };
    if (url === '/work/sync-status') return { lastSuccessAt: null };
    return [];
  });
}

describe('My tickets (Operation and Sales)', () => {
  it('Operation: titled My tickets, waiting first, no list switch, no open threads list', async () => {
    serveTickets('OPERATION');
    wrap(<MyWorkScreen side="OPERATION" />);
    await screen.findByText('boncreative');
    expect(screen.getByRole('heading', { level: 1, name: 'Projects' })).toBeTruthy();
    expect(screen.getByText('Every project thread · waiting first')).toBeTruthy();
    expect(screen.queryByRole('tablist', { name: 'Projects' })).toBeNull();
    expect(screen.queryByText('Open threads')).toBeNull();
    expect(screen.queryByRole('status', { name: 'Open count' })).toBeNull();
    expect(urls().some((u) => u.startsWith('/work/open-projects'))).toBe(false);
    fireEvent.click(screen.getByText('boncreative'));
    expect(await screen.findByText('open:p1:i4')).toBeTruthy();
  });

  it('sends the search box text to the list as q', async () => {
    serveTickets('OPERATION');
    wrap(<MyWorkScreen side="OPERATION" />);
    await screen.findByText('boncreative');
    fireEvent.change(screen.getByLabelText('Search projects'), { target: { value: 'bon' } });
    await waitFor(() => expect(urls()).toContain('/work/my-tickets?filter=PROJECTS&q=bon'));
  });

  it('still opens a linked project that is not in the list', async () => {
    serveTickets('OPERATION');
    wrap(<MyWorkScreen side="OPERATION" initialProject="p9" initialItem="i3" />);
    expect(await screen.findByText('open:p9:i3')).toBeTruthy();
  });

  it('Operation: the header is one flex-col stack with a 12px gap, the filter row under the search box', async () => {
    serveTickets('OPERATION');
    const { container } = wrap(<MyWorkScreen side="OPERATION" />);
    await screen.findByText('boncreative');
    const stack = container.querySelector('[data-list-header]') as HTMLElement;
    expect(stack.className.split(' ')).toEqual(expect.arrayContaining(['flex', 'flex-col', 'gap-3', 'px-4', 'pb-3']));
    expect(stack.className).not.toMatch(/(^|\s)-m|absolute/);
    const below = stack.querySelector('[data-below-search]') as HTMLElement;
    expect(below.querySelector('[data-filter-row]')).toBeTruthy();
    expect(below.previousElementSibling?.querySelector('[aria-label="Search projects"]')).toBeTruthy();
    // The list below uses the same side padding and gap, so the first heading sits 12px under the stack.
    expect((container.querySelector('[data-my-ticket-list]') as HTMLElement).className).toContain('gap-3 px-4');
    // The list shows no second filter row of its own.
    expect(container.querySelectorAll('[data-filter-row]')).toHaveLength(1);
  });

  it('Sales: titled My tickets, no tabs, KAM or sync above the rows; the ... menu holds only Add maintenance project', async () => {
    serveTickets('SALES');
    wrap(<MyWorkScreen side="SALES" />);
    await screen.findByText('boncreative');
    expect(screen.getByRole('heading', { level: 1, name: 'Projects' })).toBeTruthy();
    expect(screen.queryByRole('tablist', { name: 'Projects' })).toBeNull();
    expect(screen.queryByRole('group', { name: 'Add project' })).toBeNull();
    expect(screen.getByRole('radio', { name: /^Waiting on me/ })).toBeTruthy();
    expect(screen.getByRole('button', { name: /^Archived/ })).toBeTruthy();
    expect(screen.getByRole('radio', { name: /^Projects/ }).getAttribute('aria-checked')).toBe('true');
    fireEvent.click(screen.getByRole('button', { name: 'More list actions' }));
    // ADR 0088: WIP, Maintenance and Delivered are the Projects page's status pills; Import from KAM is Add project.
    expect(screen.getAllByRole('menuitem').map((m) => m.textContent)).toEqual(['Add maintenance project']);
    expect(screen.getByRole('button', { name: 'Add project' })).toBeTruthy();
    expect(screen.queryByRole('tablist', { name: 'Projects' })).toBeNull();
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
