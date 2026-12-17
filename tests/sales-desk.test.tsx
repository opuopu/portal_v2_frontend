import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// T-306 (v4 wording 3.14, ADR 0062), T-324: the Sales My dashboard (boxes, lists, member and Lead, who sees it),
// the Project panel's Work stage line, the Request delivery bubble and the live refetch.

const request = vi.fn();
vi.mock('../src/lib/api', () => ({
  ApiError: class ApiError extends Error {
    constructor(
      public status: number,
      message: string,
    ) {
      super(message);
    }
  },
  api: { request: (...a: unknown[]) => request(...a) },
}));
vi.mock('../src/lib/auth/session', () => ({ useSession: () => ({ user: { id: 'me', name: 'Rakib' } }) }));
const router = { replace: vi.fn(), push: vi.fn() };
vi.mock('next/navigation', () => ({ useRouter: () => router, usePathname: () => '/dashboard', useSearchParams: () => null }));
vi.mock('next/link', () => ({ default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => <a href={href} {...rest}>{children}</a> }));

import { ApiError } from '../src/lib/api';
import { DashboardHome, SalesDashboardScreen } from '../src/components/dashboard/sales-dashboard';
import { Nav } from '../src/components/shell/nav';
import { WorkCountsContext } from '../src/components/notifications/unread';
import { WorkStageSection } from '../src/components/work/sales-desk';
import type { Access } from '../src/lib/auth/access';
import { boxHref, homeItem, landingPath } from '../src/lib/work/dashboard';
import { ItemBubble, KIND_BUBBLE } from '../src/components/work/work-history';
import { TicketsProvider } from '../src/components/work/ticket-card';
import { PICKER_LABEL, PICKER_TYPES } from '../src/components/work/work-composer';
import { deskTimer, SALES_DESK_KEY, workStageKey, workStageLine, type DeskTicket, type WorkStage } from '../src/lib/work/sales-desk';
import type { BoardProject, SalesBoard } from '../src/lib/work/sales-board';
import { STAGE_CHANGED, invalidateHolderChange, invalidateStageChange, invalidateTicketChange } from '../src/lib/realtime/holder-events';
import type { Item, WorkEvent } from '../src/lib/work/v2';

const NOW = '2026-12-07T10:00:00.000Z';
const row = (over: Partial<DeskTicket> = {}): DeskTicket => ({
  id: 't1', type: 'REQUEST_INFO', name: 'Request info', openedAt: NOW, ageMinutes: 5, dueAt: null, minutesLeft: null, late: false,
  projectId: 'p1', orderId: 'o1', orderNumber: 'FO123', client: 'harbor_co', projectName: 'Harbor', profileName: 'AppCake', ...over,
});

const serve = (answers: Record<string, unknown>) =>
  request.mockImplementation(async (path: string) => {
    const a = answers[path];
    if (a instanceof Error) throw a;
    if (a === undefined) throw new Error(`unexpected ${path}`);
    return a;
  });
const wrap = (ui: React.ReactNode, qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })) => render(<QueryClientProvider client={qc}>{ui}</QueryClientProvider>);
const box = (key: string) => document.querySelector(`[data-box="${key}"]`) as HTMLElement;
const countOf = (key: string) => box(key).querySelector('[data-stat-value]')?.textContent;
const NO_TICKETS = { tickets: [], counts: { mine: 0, team: 0 } };
const list = () => document.getElementById('sales-dashboard-list') as HTMLElement;
const T1 = 'aaaaaaaa-0000-4000-8000-000000000001';
const T2 = 'aaaaaaaa-0000-4000-8000-000000000002';
const salesTeam = (teamId: string, teamName: string, openTickets: number) => ({ teamId, teamName, side: 'SALES', parentName: 'Sales line', openProjects: 4, openTickets, runningIssues: 0, manpower: 3, unassigned: 0 });
const board = { scope: 'MANAGER', teams: [salesTeam(T1, 'Deal Makers', 2), salesTeam(T2, 'Closers', 5)], totals: { openProjects: 8, openTickets: 7, runningIssues: 0, manpower: 6, unassigned: 0 } };
// T-337: both feature switches on, as before the switches existed.
const acc = (capabilities: Access['capabilities'], systemRole = 'USER') => ({ systemRole, menu: ['my-work'], toolPermissions: [], capabilities, features: { clientUpdates: true, ai: true } }) as Access;
const AI_OFF = { available: false, reason: 'OFF', message: null };
// T-348 / ADR 0087: the one Sales dashboard (GET /work/sales-board). Counts are worked out from the rows, as the server does.
const MEETING = { id: 'm1', projectId: 'p3', orderId: null, scheduledAt: NOW, note: 'Kick-off', link: 'https://meet.example.test/x', client: 'maple_co', projectName: 'Maple', profileName: 'CodeNest' };
const proj = (over: Partial<BoardProject> = {}): BoardProject => ({
  projectId: 'p1', projectName: 'Harbor', client: 'harbor_co', profileId: 'pr1', profileName: 'AppCake', orderId: 'o1', orderNumber: 'FO123', stage: 'IN_PROGRESS', stageLabel: 'In progress',
  waitingOn: null, waitingSince: null, itemId: null, deadlineAt: null, late: false, lateMinutes: 0, readyToDeliver: false, clientIssue: false, holderId: 'u2', holderName: 'Rahim', ...over,
});
const PROJECTS = [
  proj({ projectId: 'p2', client: 'orchid_inc', projectName: 'Orchid', waitingOn: 'SALES', itemId: 'i9' }),
  proj({ projectId: 'p4', client: 'pine_ltd', projectName: 'Pine', waitingOn: 'OPERATION', clientIssue: true }),
  proj({ projectId: 'p5', client: 'late_co', projectName: 'Late', profileName: 'CodeNest', late: true, lateMinutes: 3000, readyToDeliver: true, deadlineAt: NOW, holderId: null, holderName: null }),
];
const CARD_KEYS = ['waitingOnMe', 'waitingOnOps', 'readyToDeliver', 'clientIssues', 'meetingsToday', 'late', 'clientUpdatesDue'];
const salesBoard = (over: Partial<SalesBoard> = {}): SalesBoard => {
  const projects = over.projects ?? PROJECTS;
  const meetingsToday = over.meetingsToday ?? [MEETING];
  const clientUpdatesDue = over.clientUpdatesDue ?? [row({ id: 't3', type: 'CLIENT_UPDATE_DUE', name: 'Client update due' })];
  const n = (f: (p: BoardProject) => boolean) => projects.filter(f).length;
  return {
    lead: false,
    teams: [],
    members: [],
    ...over,
    projects,
    meetingsToday,
    clientUpdatesDue,
    counts: {
      waitingOnMe: n((p) => p.waitingOn === 'SALES'),
      waitingOnOps: n((p) => p.waitingOn === 'OPERATION'),
      readyToDeliver: n((p) => p.readyToDeliver),
      clientIssues: n((p) => p.clientIssue),
      late: n((p) => p.late),
      meetingsToday: meetingsToday.length,
      clientUpdatesDue: clientUpdatesDue.length,
    },
  };
};
const leadBoard = (over: Partial<SalesBoard> = {}): SalesBoard =>
  salesBoard({
    lead: true,
    teams: [{ teamId: T1, name: 'Deal Makers' }, { teamId: T2, name: 'Closers' }],
    members: [
      { userId: 'u2', name: 'Rahim', onShift: true, profiles: [{ id: 'pr1', name: 'AppCake' }], projects: 2, waitingOnMe: 1, readyToDeliver: 0, clientIssues: 1, late: 0 },
      { userId: 'u3', name: 'Karim', onShift: false, profiles: [], projects: 0, waitingOnMe: 0, readyToDeliver: 0, clientIssues: 0, late: 0 },
      { userId: null, name: 'Nobody holds', onShift: false, profiles: [{ id: 'pr2', name: 'CodeNest' }], projects: 1, waitingOnMe: 0, readyToDeliver: 1, clientIssues: 0, late: 1 },
    ],
    ...over,
  });
const LEAD_ACCESS = acc({ canSeeSalesDesk: true, canSeeDashboard: true } as Access['capabilities']);
const tableHrefs = () => within(screen.getByRole('table', { name: 'Projects' })).getAllByRole('link').map((a) => a.getAttribute('href'));

const MEMBER_ACCESS = acc({ canHoldProfiles: true } as Access['capabilities']);
const SESSION = { id: 'ss1', shiftId: 's1', shiftName: 'Evening', startedAt: NOW, plannedEndAt: NOW, holds: [], openRequests: 0, handoverNote: null, handoverText: '2 open requests' };
const startData = (session: unknown) => ({
  shifts: [{ id: 's1', name: 'Evening', startTime: '15:31', endTime: '23:00', isActive: true, isCurrent: true }],
  currentShiftId: 's1',
  limited: true,
  profiles: [
    { id: 'pf1', name: 'AppCake', teamId: 'tm', openProjects: 1, openRequests: 0, meetings: 0, firstMeetingAt: null, holder: null },
    { id: 'pf2', name: 'CodeNest', teamId: 'tm', openProjects: 0, openRequests: 0, meetings: 0, firstMeetingAt: null, holder: { userId: 'u2', name: 'Rahim', since: NOW, isMe: false, isTemporary: false } },
  ],
  handover: { openRequests: 0, meetings: 0, firstMeetingAt: null, text: 'Nothing open on these profiles.' },
  session,
});
const serveOnShift = (d: SalesBoard, ai: unknown = { available: false, reason: 'OFF', message: null }) =>
  serve({ '/auth/me/access': MEMBER_ACCESS, '/shifts/session/start': startData({ ...SESSION, id: `ss-${Math.random()}` }), '/work/sales-board': d, '/ai/status': ai, '/tickets/mine': NO_TICKETS });

beforeEach(() => {
  request.mockReset();
  router.replace.mockReset();
});
afterEach(cleanup);

describe('Sales My dashboard', () => {
  // T-331 (ADR 0069 §4): the member dashboard. Off shift one Start card; on shift the note, then the one design (T-348).
  it('off shift shows one Start your shift card; Start opens the shift and takes the ticked profiles in one step', async () => {
    let onShift = false;
    request.mockImplementation(async (path: string, opts?: { method?: string; body?: unknown }) => {
      if (path === '/auth/me/access') return MEMBER_ACCESS;
      if (path === '/shifts/session/start') return startData(onShift ? SESSION : null);
      if (path === '/shifts/session/start-with-profiles') {
        onShift = true;
        return { ...SESSION, holds: [], taken: [{ profileId: 'pf1', name: 'AppCake' }], failed: [{ profileId: 'pf2', name: 'CodeNest', message: 'Your Lead has not given you CodeNest. Ask your Lead.' }] };
      }
      if (path === '/work/sales-board') return salesBoard();
      if (path === '/ai/status') return { available: false, reason: 'OFF', message: null };
      throw new Error(`unexpected ${path} ${opts?.method ?? ''}`);
    });
    wrap(<SalesDashboardScreen />);
    expect(await screen.findByRole('heading', { name: 'Start your shift' })).toBeTruthy();
    expect(document.querySelector('[data-box]')).toBeNull();
    expect(screen.getByText('Free')).toBeTruthy();
    expect(screen.getByText(/Held by Rahim/)).toBeTruthy();
    fireEvent.click(screen.getByRole('checkbox', { name: 'AppCake' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'CodeNest' }));
    expect(screen.getByText(/you will take it over/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Start shift with 2 profiles' }));
    await waitFor(() =>
      expect(request.mock.calls.find((c) => c[0] === '/shifts/session/start-with-profiles')?.[1]).toEqual({ method: 'POST', body: { shiftId: 's1', profileIds: ['pf1', 'pf2'] } }),
    );
    // On shift: the refused profile is named, and the handover note follows.
    expect(await screen.findByText(/some profiles were not taken/)).toBeTruthy();
    expect(screen.getByText(/CodeNest: Your Lead has not given you CodeNest/)).toBeTruthy();
    expect(await screen.findByRole('heading', { name: 'Handover note' })).toBeTruthy();
    expect(screen.getByText('2 open requests')).toBeTruthy();
  });

  it('on shift (T-348 / T-380): the cards are links, New order, and no projects table on the summary; no repeated Requests block', async () => {
    serveOnShift(salesBoard());
    wrap(<SalesDashboardScreen />);
    await waitFor(() => expect(box('waitingOnMe')).toBeTruthy());
    expect(Array.from(document.querySelectorAll('[data-box]')).map((b) => b.getAttribute('data-box'))).toEqual(CARD_KEYS);
    expect(CARD_KEYS.map(countOf)).toEqual(['1', '1', '1', '1', '1', '1', '1']);
    // Each card is a link to its own list page (?box=), not a button that filters in place.
    expect(CARD_KEYS.map((k) => box(k).getAttribute('href'))).toEqual(['/dashboard?box=waiting', '/dashboard?box=ops', '/dashboard?box=delivery', '/dashboard?box=issues', '/dashboard?box=meetings', '/dashboard?box=late', '/dashboard?box=updates']);
    expect(document.querySelectorAll('[data-box][aria-pressed]')).toHaveLength(0);
    expect(screen.getByRole('button', { name: /New order/ })).toBeTruthy();
    expect(document.getElementById('sales-requests-list')).toBeNull();
    expect(screen.queryByRole('table', { name: 'Projects' })).toBeNull();
    expect(screen.getByRole('link', { name: /^All my projects/ }).getAttribute('href')).toBe('/dashboard?box=all');
    // The handover note can be closed.
    expect(screen.getByRole('heading', { name: 'Handover note' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Close the handover note' }));
    expect(screen.queryByRole('heading', { name: 'Handover note' })).toBeNull();
  });

  it('T-380: ?box=all lists every project; a card’s box lists exactly the rows it counts, with a way back', async () => {
    serveOnShift(salesBoard());
    wrap(<SalesDashboardScreen box="all" />);
    expect(await screen.findByRole('heading', { level: 1, name: 'My projects' })).toBeTruthy();
    expect(screen.getByText('3 projects')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Back to My dashboard' }).getAttribute('href')).toBe('/dashboard');
    expect(tableHrefs()).toEqual(['/thread/p2?item=i9&from=%2Fdashboard', '/thread/p4?from=%2Fdashboard', '/thread/p5?from=%2Fdashboard']);
    const table = screen.getByRole('table', { name: 'Projects' });
    expect(within(table).getByText('Late by 2 d')).toBeTruthy();
    expect(within(table).getByText('You')).toBeTruthy();
    // A member's rows are all on their own profiles: no Held by line.
    expect(within(table).queryByText('Rahim')).toBeNull();
    // The summary things are not on a list page.
    expect(document.querySelector('[data-box]')).toBeNull();
    expect(screen.queryByRole('button', { name: /New order/ })).toBeNull();
    cleanup();
    wrap(<SalesDashboardScreen box="waiting" />);
    expect(await screen.findByRole('heading', { level: 1, name: 'Waiting on me' })).toBeTruthy();
    expect(tableHrefs()).toEqual(['/thread/p2?item=i9&from=%2Fdashboard']);
    expect(screen.getByRole('tab', { name: /^Waiting on me/ }).getAttribute('aria-selected')).toBe('true');
    // The tab row moves to another list on the same route.
    fireEvent.click(screen.getByRole('tab', { name: /^Late/ }));
    expect(router.replace).toHaveBeenCalledWith('/dashboard?box=late');
    cleanup();
    wrap(<SalesDashboardScreen box="late" />);
    expect(await screen.findByRole('heading', { level: 1, name: 'Late' })).toBeTruthy();
    expect(tableHrefs()).toEqual(['/thread/p5?from=%2Fdashboard']);
  });

  it('Client updates due opens its rows with the AI draft; Meetings opens its list; no unsafe meeting link', async () => {
    const m = { ...MEETING, link: 'javascript:alert(1)' };
    serveOnShift(salesBoard({ meetingsToday: [m, { ...m, id: 'm2', link: 'https://meet.example.test/y' }] }), { available: true, reason: null, message: null });
    wrap(<SalesDashboardScreen box="updates" />);
    expect(await screen.findByRole('heading', { level: 1, name: 'Client updates due' })).toBeTruthy();
    expect(screen.getByRole('tab', { name: /^Client updates due/ }).getAttribute('aria-selected')).toBe('true');
    const draft = await screen.findByRole('button', { name: /^AI draft for/ });
    expect(draft.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(draft);
    expect(draft.getAttribute('aria-expanded')).toBe('true');
    cleanup();
    wrap(<SalesDashboardScreen box="meetings" />);
    expect(await screen.findByRole('heading', { level: 1, name: 'Meetings today' })).toBeTruthy();
    expect(screen.getAllByRole('link', { name: /^Join the meeting/ }).map((a) => a.getAttribute('href'))).toEqual(['https://meet.example.test/y']);
    expect(screen.getByRole('tab', { name: /^Meetings today/ }).textContent).toContain('2');
  });

  it('a Lead (T-348 / T-380): the same cards over the team, one row per member that links to that member’s projects page', async () => {
    serve({ '/auth/me/access': LEAD_ACCESS, '/ai/status': AI_OFF, '/work/sales-board': leadBoard() });
    wrap(<SalesDashboardScreen withSummary />);
    await waitFor(() => expect(screen.getByRole('table', { name: 'Team members' })).toBeTruthy());
    expect(document.querySelector('[data-desk-scope]')?.getAttribute('data-desk-scope')).toBe('team');
    await waitFor(() => expect(Array.from(document.querySelectorAll('[data-box]')).map((b) => b.getAttribute('data-box'))).toEqual(CARD_KEYS));
    expect(screen.getByText('Requests from Operation on your team')).toBeTruthy();
    // No repeated blocks: no station table, no second set of boxes, no team summary; and no projects table on the summary.
    expect(screen.queryByRole('table', { name: 'By station' })).toBeNull();
    expect(screen.queryByRole('region', { name: 'Team summary' })).toBeNull();
    expect(screen.queryByRole('table', { name: 'Projects' })).toBeNull();
    const members = screen.getByRole('table', { name: 'Team members' });
    expect(Array.from(members.querySelectorAll('[data-member]')).map((r) => r.getAttribute('data-member'))).toEqual(['u2', 'u3', 'nobody']);
    expect(within(members).getByText('On shift')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Open the projects of Rahim' }).getAttribute('href')).toBe('/dashboard?box=all&member=u2');
    expect(screen.getByRole('link', { name: 'Open the projects nobody holds' }).getAttribute('href')).toBe('/dashboard?box=cover');
    expect(screen.getByRole('link', { name: /^All projects/ }).getAttribute('href')).toBe('/dashboard?box=all');
    cleanup();

    // ?box=all&member=u2: that member's projects, on their own page.
    serve({ '/auth/me/access': LEAD_ACCESS, '/ai/status': AI_OFF, '/work/sales-board': leadBoard() });
    wrap(<SalesDashboardScreen withSummary box="all" member="u2" />);
    expect(await screen.findByRole('heading', { level: 1, name: 'Projects of Rahim' })).toBeTruthy();
    expect(screen.getByText('2 projects')).toBeTruthy();
    expect(tableHrefs()).toEqual(['/thread/p2?item=i9&from=%2Fdashboard', '/thread/p4?from=%2Fdashboard']);
    // A Lead's table names who holds each profile.
    expect(within(screen.getByRole('table', { name: 'Projects' })).getAllByText('Rahim')).toHaveLength(2);
    expect(screen.getByRole('link', { name: 'Back to My dashboard' }).getAttribute('href')).toBe('/dashboard');
    cleanup();

    serve({ '/auth/me/access': LEAD_ACCESS, '/ai/status': AI_OFF, '/work/sales-board': leadBoard() });
    wrap(<SalesDashboardScreen withSummary box="cover" />);
    expect(await screen.findByRole('heading', { level: 1, name: 'Projects nobody holds' })).toBeTruthy();
    expect(tableHrefs()).toEqual(['/thread/p5?from=%2Fdashboard']);
    expect(screen.getByRole('link', { name: 'Give them out on Profiles' }).getAttribute('href')).toBe('/live-profiles');
  });

  it('a Lead narrows to one team with the team buttons, and an old ?team=&box=requests link opens Waiting on me', async () => {
    const one = leadBoard({ projects: [proj({ projectId: 'p9', waitingOn: 'SALES', holderId: 'u2' })] });
    serve({ '/auth/me/access': LEAD_ACCESS, '/ai/status': AI_OFF, '/work/sales-board': leadBoard(), [`/work/sales-board?teamId=${T1}`]: one });
    wrap(<SalesDashboardScreen withSummary />);
    fireEvent.click(await screen.findByRole('button', { name: 'Deal Makers' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Deal Makers' }).getAttribute('aria-pressed')).toBe('true'));
    await waitFor(() => expect(countOf('waitingOnMe')).toBe('1'));
    // The picked team stays in the card links.
    expect(box('late').getAttribute('href')).toBe(`/dashboard?team=${T1}&box=late`);
    cleanup();
    wrap(<SalesDashboardScreen withSummary team={T1} box="requests" />);
    expect(await screen.findByRole('heading', { level: 1, name: 'Waiting on me' })).toBeTruthy();
    expect(screen.getByRole('tab', { name: /^Waiting on me/ }).getAttribute('aria-selected')).toBe('true');
    await waitFor(() => expect(tableHrefs()).toEqual(['/thread/p9?from=%2Fdashboard']));
  });

  it('sends a person who is not Sales (403) to My Work and shows nothing of the desk', async () => {
    serve({ '/work/sales-board': new ApiError(403, 'Only Sales can see this.'), '/tickets/mine': NO_TICKETS });
    wrap(<SalesDashboardScreen />);
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/my-work'));
    expect(screen.queryByText('Only Sales can see this.')).toBeNull();
    expect(document.querySelector('[data-box]')).toBeNull();
  });

  it('says what to do when it cannot load, without technical text', async () => {
    // T-331: the dashboard reads access and the shift first; on shift, the desk itself fails.
    serve({ '/auth/me/access': MEMBER_ACCESS, '/shifts/session/start': startData(SESSION), '/work/sales-board': new ApiError(500, 'ECONNRESET at pg'), '/ai/status': { available: false, reason: 'OFF', message: null }, '/tickets/mine': NO_TICKETS });
    wrap(<SalesDashboardScreen />);
    await waitFor(() => expect(screen.getByRole('alert').textContent).toContain('Could not load your dashboard.'));
    expect(screen.queryByText(/ECONNRESET/)).toBeNull();
  });
});

describe('T-330 · one timer per row, no repeated profile name, badges = boxes', () => {
  const HOUR = 3600_000;
  it('words the one timer: due in, overdue (red), or open for', () => {
    const now = Date.parse(NOW);
    const at = (h: number) => new Date(now + h * HOUR).toISOString();
    expect(deskTimer({ type: 'CLIENT_UPDATE_DUE', openedAt: at(-1), dueAt: at(8) }, now)).toEqual({ text: 'Update due in 8 h', late: false });
    expect(deskTimer({ type: 'CLIENT_UPDATE_DUE', openedAt: at(-9), dueAt: at(-2) }, now)).toEqual({ text: 'Update overdue by 2 h', late: true });
    expect(deskTimer({ type: 'REQUEST_INFO', openedAt: at(-1), dueAt: at(0.5) }, now)).toEqual({ text: 'Reply due in 30 min', late: false });
    expect(deskTimer({ type: 'CLIENT_ISSUE', openedAt: at(-3), dueAt: null }, now)).toEqual({ text: 'Open 3 h', late: false });
  });

  it('the Sales menu badges read the Sales count: My tickets (T-333) = Waiting on me (requestsFromOps), Issues = Client issues', () => {
    const counts = { myWork: 9, meetings: 0, issues: 4, myTickets: null, sales: { requestsFromOps: 2, clientUpdatesDue: 5, readyToDeliver: 1, clientIssues: 1 } };
    const zero = { myWork: 0, meetings: 0, issues: 0, myTickets: null, sales: { requestsFromOps: 0, clientUpdatesDue: 0, readyToDeliver: 0, clientIssues: 0 } };
    const badge = (name: string) => screen.getByRole('link', { name: new RegExp(`^${name}`) }).textContent;
    wrap(
      <WorkCountsContext.Provider value={counts}>
        <Nav menu={['my-work', 'issues']} />
      </WorkCountsContext.Provider>,
    );
    expect(badge('Projects')).toContain('2');
    expect(badge('Projects')).not.toContain('9');
    expect(badge('Issues')).toContain('1');
    expect(badge('Issues')).not.toContain('4');
    cleanup();
    wrap(
      <WorkCountsContext.Provider value={zero}>
        <Nav menu={['my-work', 'issues']} />
      </WorkCountsContext.Provider>,
    );
    expect(badge('Projects')).not.toMatch(/\d/);
    expect(badge('Issues')).not.toMatch(/\d/);
  });
});

describe('Sales My dashboard: /dashboard by role, the menu and the landing page', () => {
  it('gives Sales My dashboard and the Super Admin the company Dashboard (ADR 0098)', async () => {
    serve({ '/auth/me/access': acc({ canSeeSalesDesk: true }), '/work/sales-board': salesBoard(), '/tickets/mine': NO_TICKETS });
    wrap(<DashboardHome />);
    expect(await screen.findByRole('heading', { level: 1, name: /^Good (morning|afternoon|evening), Rakib$/  })).toBeTruthy();
    expect(request.mock.calls.some((c) => c[0] === '/work/dashboard')).toBe(false);
    cleanup();
    request.mockReset();
    serve({ '/auth/me/access': acc({ canSeeDashboard: true, canSeeSalesDesk: true, canUseOpsDesk: true }, 'SUPER_ADMIN') });
    wrap(<DashboardHome />);
    expect(await screen.findByRole('heading', { level: 1, name: 'Dashboard' })).toBeTruthy();
    expect(router.replace).not.toHaveBeenCalled();
    expect(request.mock.calls.some((c) => String(c[0]).startsWith('/work/sales-'))).toBe(false);
  });

  it('puts My dashboard first for a Sales member and a Sales Lead, and lands them on it', () => {
    const member = acc({ canSeeSalesDesk: true });
    const lead = acc({ canSeeSalesDesk: true, canSeeDashboard: true });
    for (const a of [member, lead]) {
      expect(homeItem(a)).toBe('mine');
      expect(landingPath(a)).toBe('/dashboard');
    }
    wrap(<Nav menu={['my-work']} home={homeItem(member)} />);
    const labels = Array.from(document.querySelectorAll('nav a')).map((x) => x.textContent?.trim());
    expect(labels.slice(0, 3)).toEqual(['My dashboard', 'Activity', 'Projects']);
    expect(screen.getByRole('link', { name: 'My dashboard' }).getAttribute('href')).toBe('/dashboard');
    // Operation people keep their own My dashboard; the Super Admin keeps the company Dashboard.
    expect(homeItem(acc({ canSeeSalesDesk: true, isOpsMember: true }))).toBeNull();
    expect(landingPath(acc({ canSeeSalesDesk: true, isOpsMember: true }))).toBe('/ops-desk');
    expect(homeItem(acc({ canSeeSalesDesk: true, canSeeDashboard: true }, 'SUPER_ADMIN'))).toBe('company');
    expect(homeItem(acc({}))).toBeNull();
    expect(landingPath(acc({}))).toBe('/my-work');
  });

  it('sends an Operation team’s Unassigned to the Ops desk, or to its open projects without the desk (ADR 0091: no Open tickets box)', () => {
    expect(boxHref({ teamId: T1, side: 'OPERATION' }, 'unassigned')).toBe(`/ops-desk?team=${T1}&tab=new`);
    expect(boxHref({ teamId: T1, side: 'OPERATION' }, 'unassigned', false)).toBe(`/projects?team=${T1}&status=open`);
  });
});

describe('Project panel: Work stage', () => {
  const stage = (over: Partial<WorkStage> = {}): WorkStage => ({ orderId: 'o1', orderNumber: 'FO123', stage: 'IN_PROGRESS', stageLabel: 'In progress', progress: 60, deadlineAt: '2026-12-10T12:00:00.000Z', assignee: { id: 'u1', name: 'Rahim' }, ...over });

  it('builds the line for an assigned and a not assigned order', () => {
    expect(workStageLine(stage())).toBe('In progress · 60% · Rahim');
    expect(workStageLine(stage({ stage: 'TODO', stageLabel: 'To do', progress: 0, assignee: null }))).toBe('To do · not assigned yet');
    expect(workStageLine(stage({ line: 'QC · 100% · Salma' }))).toBe('QC · 100% · Salma');
  });

  it('shows the heading, the line and the internal deadline, and no ticket count (ADR 0091)', async () => {
    serve({ '/work/projects/p1/work-stage': { projectId: 'p1', workStage: stage(), openTickets: 2 } });
    wrap(<WorkStageSection projectId="p1" />);
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Work stage' })).toBeTruthy());
    expect(screen.getByText('In progress · 60% · Rahim')).toBeTruthy();
    expect(screen.getByText('Internal deadline 10 Dec')).toBeTruthy();
    expect(screen.queryByText(/Open tickets/)).toBeNull();
  });

  it('shows "not assigned yet" when nobody has the order', async () => {
    serve({ '/work/projects/p1/work-stage': { projectId: 'p1', workStage: stage({ stageLabel: 'To do', progress: 0, assignee: null, deadlineAt: null }), openTickets: 0 } });
    wrap(<WorkStageSection projectId="p1" />);
    await waitFor(() => expect(screen.getByText('To do · not assigned yet')).toBeTruthy());
    expect(screen.getByText('No internal deadline')).toBeTruthy();
  });

  it('shows nothing with no current order or for a project the person may not open', async () => {
    serve({ '/work/projects/p1/work-stage': { projectId: 'p1', workStage: null, openTickets: 0 }, '/work/projects/p2/work-stage': new ApiError(404, 'Project not found') });
    const a = wrap(<WorkStageSection projectId="p1" />);
    await waitFor(() => expect(request).toHaveBeenCalledWith('/work/projects/p1/work-stage'));
    const b = wrap(<WorkStageSection projectId="p2" />);
    await waitFor(() => expect(request).toHaveBeenCalledWith('/work/projects/p2/work-stage'));
    await waitFor(() => expect(a.container.textContent + b.container.textContent).toBe(''));
  });
});

describe('Request delivery bubble (ADR 0062)', () => {
  const item = {
    id: 'i1', kind: 'REQUEST_DELIVERY', fromSide: 'OPERATION', body: 'FO123 passed QC.', readyToShare: false, status: null, statusChangedAt: null, openedByReceiver: true,
    createdAt: NOW, createdBy: { id: 'u1', fullName: 'Rahim Ops' }, owner: null, attachments: [], mine: false, canSetStatus: false, canTakeOver: false, canCancel: false,
  } as Item;
  const actions = { onStatus: vi.fn(), onTakeOver: vi.fn(), onCancel: vi.fn() };

  it('has the title "Request delivery", the Ops side and its ticket card', async () => {
    serve({
      '/tickets/projects/p1': {
        tickets: [{ id: 't1', projectId: 'p1', projectName: 'Harbor', orderId: 'o1', itemId: 'i1', type: 'REQUEST_DELIVERY', name: 'Request delivery', ownerSide: 'SALES', status: 'OPEN', openedAt: NOW, ageMinutes: 1, dueAt: null, minutesLeft: null, late: false, closedAt: null, owner: { userId: 'me', name: 'Nadia', via: 'HOLDER' }, ownerLine: 'Owner: Nadia' }],
      },
      '/tickets/mine': { tickets: [], counts: { mine: 0, team: 0 } },
    });
    wrap(
      <TicketsProvider projectId="p1">
        <ItemBubble item={item} events={[] as WorkEvent[]} mySide="SALES" first actions={actions} />
      </TicketsProvider>,
    );
    expect(screen.getByText('Request delivery')).toBeTruthy();
    expect(screen.getByText(/· Operation/)).toBeTruthy();
    expect(screen.getByText('FO123 passed QC.')).toBeTruthy();
    expect(document.querySelector('[data-kind="REQUEST_DELIVERY"]')).toBeTruthy();
    // ADR 0079: the owner gets Resolve under the text; the state and the owner sit in the header chip.
    await waitFor(() => expect(document.querySelector('[data-ticket-card]')).toBeTruthy());
    expect(document.querySelector('[data-ticket-chip="open"]')?.getAttribute('title')).toContain('Owner: Nadia');
    expect(screen.getByRole('button', { name: 'Resolve' })).toBeTruthy();
  });

  it('is not in the type picker of either side', () => {
    expect(KIND_BUBBLE.REQUEST_DELIVERY?.title).toBe('Request delivery');
    expect([...PICKER_TYPES.SALES, ...PICKER_TYPES.OPERATION].map(String)).not.toContain('REQUEST_DELIVERY');
    expect(Object.values(PICKER_LABEL)).not.toContain('Request delivery');
  });
});

describe('live refetch', () => {
  const spy = () => {
    const qc = new QueryClient();
    const calls: unknown[] = [];
    vi.spyOn(qc, 'invalidateQueries').mockImplementation(async (f?: { queryKey?: unknown }) => void calls.push(f?.queryKey));
    const hit = () => calls.some((k) => JSON.stringify(k) === JSON.stringify(SALES_DESK_KEY)) && calls.some((k) => JSON.stringify(k) === JSON.stringify(['work', 'work-stage']));
    return { qc, hit };
  };

  it('stage.changed, ticket and assignment events and holder.changed refetch the cards and the Work stage line', () => {
    expect(STAGE_CHANGED).toBe('stage.changed');
    for (const run of [invalidateStageChange, invalidateTicketChange, invalidateHolderChange]) {
      const { qc, hit } = spy();
      run(qc);
      expect(hit()).toBe(true);
    }
    expect(workStageKey('p1').slice(0, 2)).toEqual(['work', 'work-stage']);
  });
});
