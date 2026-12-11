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
vi.mock('../src/lib/auth/session', () => ({ useSession: () => ({ user: { id: 'me' } }) }));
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
import { deskTimer, SALES_DESK_KEY, workStageKey, workStageLine, type DeskTicket, type SalesDesk, type WorkStage } from '../src/lib/work/sales-desk';
import { STAGE_CHANGED, invalidateHolderChange, invalidateStageChange, invalidateTicketChange } from '../src/lib/realtime/holder-events';
import type { Item, WorkEvent } from '../src/lib/work/v2';

const NOW = '2026-12-07T10:00:00.000Z';
const row = (over: Partial<DeskTicket> = {}): DeskTicket => ({
  id: 't1', type: 'REQUEST_INFO', name: 'Request info', openedAt: NOW, ageMinutes: 5, dueAt: null, minutesLeft: null, late: false,
  projectId: 'p1', orderId: 'o1', orderNumber: 'FO123', client: 'harbor_co', projectName: 'Harbor', profileName: 'AppCake', ...over,
});
const desk = (over: Partial<SalesDesk> = {}): SalesDesk => ({
  lead: false,
  heldProfileIds: ['pr1'],
  counts: { requestsFromOps: 2, clientUpdatesDue: 1, meetingsToday: 1, readyToDeliver: 3, clientIssues: 1 },
  clientIssues: [row({ id: 't7', type: 'CLIENT_ISSUE', name: 'Client issue', projectId: 'p4', client: 'pine_ltd', projectName: 'Pine' })],
  requestsFromOps: [row(), row({ id: 't2', projectId: 'p2', client: 'orchid_inc', projectName: 'Orchid', itemId: 'i9' })],
  clientUpdatesDue: [row({ id: 't3', type: 'CLIENT_UPDATE_DUE', name: 'Client update due' })],
  meetingsToday: [{ id: 'm1', projectId: 'p3', orderId: null, scheduledAt: NOW, note: 'Kick-off', link: 'https://meet.example.test/x', client: 'maple_co', projectName: 'Maple', profileName: 'CodeNest' }],
  readyToDeliver: [row({ id: 't4' }), row({ id: 't5' }), row({ id: 't6' })],
  ...over,
});
const ZERO = desk({ heldProfileIds: [], counts: { requestsFromOps: 0, clientUpdatesDue: 0, meetingsToday: 0, readyToDeliver: 0, clientIssues: 0 }, requestsFromOps: [], clientUpdatesDue: [], meetingsToday: [], readyToDeliver: [], clientIssues: [] });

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
const KEYS = ['requestsFromOps', 'readyToDeliver', 'clientIssues', 'meetingsToday', 'clientUpdatesDue'];
const NO_TICKETS = { tickets: [], counts: { mine: 0, team: 0 } };
const list = () => document.getElementById('sales-dashboard-list') as HTMLElement;
const hrefs = () => within(list()).getAllByRole('link', { name: /^Open / }).map((a) => a.getAttribute('href'));
const T1 = 'aaaaaaaa-0000-4000-8000-000000000001';
const T2 = 'aaaaaaaa-0000-4000-8000-000000000002';
const salesTeam = (teamId: string, teamName: string, openTickets: number) => ({ teamId, teamName, side: 'SALES', parentName: 'Sales line', openProjects: 4, openTickets, runningIssues: 0, manpower: 3, unassigned: 0 });
const board = { scope: 'MANAGER', teams: [salesTeam(T1, 'Deal Makers', 2), salesTeam(T2, 'Closers', 5)], totals: { openProjects: 8, openTickets: 7, runningIssues: 0, manpower: 6, unassigned: 0 } };
// T-337: both feature switches on, as before the switches existed.
const acc = (capabilities: Access['capabilities'], systemRole = 'USER') => ({ systemRole, menu: ['my-work'], toolPermissions: [], capabilities, features: { clientUpdates: true, ai: true } }) as Access;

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
const serveOnShift = (d: SalesDesk, ai: unknown = { available: false, reason: 'OFF', message: null }) =>
  serve({ '/auth/me/access': MEMBER_ACCESS, '/shifts/session/start': startData({ ...SESSION, id: `ss-${Math.random()}` }), '/work/sales-desk': d, '/ai/status': ai, '/tickets/mine': NO_TICKETS });

beforeEach(() => {
  request.mockReset();
  router.replace.mockReset();
});
afterEach(cleanup);

describe('Sales My dashboard', () => {
  // T-331 (ADR 0069 §4): the member dashboard. Off shift one Start card; on shift the note, four boxes, two lists.
  it('off shift shows one Start your shift card; Start opens the shift and takes the ticked profiles in one step', async () => {
    let onShift = false;
    request.mockImplementation(async (path: string, opts?: { method?: string; body?: unknown }) => {
      if (path === '/auth/me/access') return MEMBER_ACCESS;
      if (path === '/shifts/session/start') return startData(onShift ? SESSION : null);
      if (path === '/shifts/session/start-with-profiles') {
        onShift = true;
        return { ...SESSION, holds: [], taken: [{ profileId: 'pf1', name: 'AppCake' }], failed: [{ profileId: 'pf2', name: 'CodeNest', message: 'Your Lead has not given you CodeNest. Ask your Lead.' }] };
      }
      if (path === '/work/sales-desk') return desk();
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

  it('on shift: four boxes read the badge counts, one Client issues line, New order, Requests oldest first with Reply', async () => {
    const older = row({ id: 'old', projectId: 'p8', itemId: 'i8', openedAt: '2026-12-07T08:00:00.000Z', client: 'early_co' });
    serveOnShift(desk({ requestsFromOps: [row(), older] }));
    wrap(
      <WorkCountsContext.Provider value={{ myWork: 7, meetings: 0, issues: 4, sales: { requestsFromOps: 7, clientUpdatesDue: 5, readyToDeliver: 3, clientIssues: 4 } }}>
        <SalesDashboardScreen />
      </WorkCountsContext.Provider>,
    );
    await waitFor(() => expect(box('requestsFromOps')).toBeTruthy());
    expect(Array.from(document.querySelectorAll('[data-box]')).map((b) => b.getAttribute('data-box'))).toEqual(['requestsFromOps', 'clientUpdatesDue', 'readyToDeliver', 'meetingsToday']);
    expect(['requestsFromOps', 'clientUpdatesDue', 'readyToDeliver', 'meetingsToday'].map(countOf)).toEqual(['7', '5', '3', '1']);
    expect(screen.getByRole('button', { name: 'Client issues with Ops: 4' })).toBeTruthy();
    expect(screen.getByRole('button', { name: /New order/ })).toBeTruthy();
    const reqs = document.getElementById('sales-requests-list') as HTMLElement;
    expect(within(reqs).getAllByRole('link', { name: /^Reply / }).map((a) => a.getAttribute('href'))).toEqual(['/thread/p8?item=i8&from=%2Fdashboard', '/thread/p1?from=%2Fdashboard']);
    // The handover note can be closed.
    expect(screen.getByRole('heading', { name: 'Handover note' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Close the handover note' }));
    expect(screen.queryByRole('heading', { name: 'Handover note' })).toBeNull();
  });

  it('Client updates due rows carry the AI draft button; Ready and Meetings open their lists; no unsafe meeting link', async () => {
    const m = { ...desk().meetingsToday[0], link: 'javascript:alert(1)' };
    serveOnShift(desk({ meetingsToday: [m, { ...m, id: 'm2', link: 'https://meet.example.test/y' }] }), { available: true, reason: null, message: null });
    wrap(<SalesDashboardScreen />);
    await waitFor(() => expect(document.getElementById('sales-updates-list')).toBeTruthy());
    const updates = document.getElementById('sales-updates-list') as HTMLElement;
    const draft = await within(updates).findByRole('button', { name: /^AI draft for/ });
    expect(draft.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(draft);
    expect(draft.getAttribute('aria-expanded')).toBe('true');
    fireEvent.click(box('meetingsToday'));
    const more = document.getElementById('sales-more-list') as HTMLElement;
    expect(within(more).getAllByRole('link', { name: /^Join the meeting/ }).map((a) => a.getAttribute('href'))).toEqual(['https://meet.example.test/y']);
    fireEvent.click(box('readyToDeliver'));
    expect(within(document.getElementById('sales-more-list') as HTMLElement).getAllByRole('link', { name: /^Open / })).toHaveLength(3);
  });

  it("a Lead sees the team's numbers, the team's open tickets and the team summary", async () => {
    serve({ '/work/sales-desk': desk({ lead: true, heldProfileIds: [] }), '/work/dashboard': board });
    wrap(<SalesDashboardScreen withSummary />);
    await waitFor(() => expect(screen.getByText('Tickets waiting on your team')).toBeTruthy());
    expect(document.querySelector('[data-desk-scope]')?.getAttribute('data-desk-scope')).toBe('team');
    expect(screen.queryByText(/You are not holding a profile/)).toBeNull();
    expect(await screen.findByRole('region', { name: 'Team summary' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Your teams' })).toBeTruthy();
  });

  it("a team's Open tickets box shows that team's Requests from Operation here", async () => {
    const one = desk({ lead: true, counts: { ...desk().counts, requestsFromOps: 1 }, requestsFromOps: [row({ id: 't9', projectId: 'p9' })] });
    serve({ '/work/sales-desk': desk({ lead: true }), [`/work/sales-desk?teamId=${T1}`]: one, '/tickets/mine': NO_TICKETS, '/work/dashboard': board });
    wrap(<SalesDashboardScreen withSummary />);
    const link = await screen.findByRole('link', { name: 'Open tickets: 2, Deal Makers' });
    expect(link.getAttribute('href')).toBe(`/dashboard?team=${T1}&box=requests`);
    fireEvent.click(box('meetingsToday'));
    fireEvent.click(link);
    await waitFor(() => expect(hrefs()).toEqual(['/thread/p9?from=%2Fdashboard']));
    expect(box('requestsFromOps').getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByRole('status').textContent).toContain('Deal Makers');
    fireEvent.click(screen.getByRole('button', { name: 'Show all my teams' }));
    await waitFor(() => expect(hrefs()).toEqual(['/thread/p1?from=%2Fdashboard', '/thread/p2?item=i9&from=%2Fdashboard']));
  });

  it('sends a person who is not Sales (403) to My Work and shows nothing of the desk', async () => {
    serve({ '/work/sales-desk': new ApiError(403, 'Only Sales can see this.'), '/tickets/mine': NO_TICKETS });
    wrap(<SalesDashboardScreen />);
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/my-work'));
    expect(screen.queryByText('Only Sales can see this.')).toBeNull();
    expect(document.querySelector('[data-box]')).toBeNull();
  });

  it('says what to do when it cannot load, without technical text', async () => {
    // T-331: the dashboard reads access and the shift first; on shift, the desk itself fails.
    serve({ '/auth/me/access': MEMBER_ACCESS, '/shifts/session/start': startData(SESSION), '/work/sales-desk': new ApiError(500, 'ECONNRESET at pg'), '/ai/status': { available: false, reason: 'OFF', message: null }, '/tickets/mine': NO_TICKETS });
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

  it('a member row has one timer and no profile name; overdue is red', async () => {
    const late = new Date(Date.now() - 2 * HOUR).toISOString();
    const soon = new Date(Date.now() + 8 * HOUR - 1000).toISOString();
    serveOnShift(desk({ requestsFromOps: [row({ dueAt: soon }), row({ id: 't2', dueAt: late, openedAt: '2026-12-07T10:00:01.000Z' })] }));
    wrap(<SalesDashboardScreen />);
    const reqs = () => document.getElementById('sales-requests-list') as HTMLElement;
    await waitFor(() => expect(reqs().querySelectorAll('[data-row-timer]')).toHaveLength(2));
    const rows = Array.from(reqs().querySelectorAll('[data-desk-row]'));
    for (const r of rows) expect(r.querySelectorAll('[data-row-timer]')).toHaveLength(1);
    expect(rows[0].querySelector('[data-row-timer]')?.textContent).toBe('Reply due in 8 h');
    expect(rows[1].querySelector('[data-row-timer]')?.getAttribute('data-row-timer')).toBe('late');
    expect(within(reqs()).queryByText(/AppCake/)).toBeNull();
  });

  it('a Lead row keeps the profile name (rows span the team)', async () => {
    serve({ '/work/sales-desk': desk({ lead: true }), '/work/dashboard': board });
    wrap(<SalesDashboardScreen withSummary />);
    await waitFor(() => expect(within(list()).getAllByText(/AppCake/).length).toBeGreaterThan(0));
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
    expect(badge('My tickets')).toContain('2');
    expect(badge('My tickets')).not.toContain('9');
    expect(badge('Issues')).toContain('1');
    expect(badge('Issues')).not.toContain('4');
    cleanup();
    wrap(
      <WorkCountsContext.Provider value={zero}>
        <Nav menu={['my-work', 'issues']} />
      </WorkCountsContext.Provider>,
    );
    expect(badge('My tickets')).not.toMatch(/\d/);
    expect(badge('Issues')).not.toMatch(/\d/);
  });
});

describe('Sales My dashboard: /dashboard by role, the menu and the landing page', () => {
  it('gives Sales My dashboard and the Super Admin the company Dashboard', async () => {
    serve({ '/auth/me/access': acc({ canSeeSalesDesk: true }), '/work/sales-desk': desk(), '/tickets/mine': NO_TICKETS });
    wrap(<DashboardHome />);
    expect(await screen.findByRole('heading', { level: 1, name: 'My dashboard' })).toBeTruthy();
    expect(request.mock.calls.some((c) => c[0] === '/work/dashboard')).toBe(false);
    cleanup();
    request.mockReset();
    serve({ '/auth/me/access': acc({ canSeeDashboard: true, canSeeSalesDesk: true }, 'SUPER_ADMIN'), '/work/dashboard': { ...board, scope: 'ALL' } });
    wrap(<DashboardHome />);
    expect(await screen.findByRole('heading', { level: 1, name: 'Dashboard' })).toBeTruthy();
    expect(request.mock.calls.some((c) => String(c[0]).startsWith('/work/sales-desk'))).toBe(false);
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
    expect(labels.slice(0, 3)).toEqual(['My dashboard', 'Activity', 'My tickets']);
    expect(screen.getByRole('link', { name: 'My dashboard' }).getAttribute('href')).toBe('/dashboard');
    // Operation people keep their own My dashboard; the Super Admin keeps the company Dashboard.
    expect(homeItem(acc({ canSeeSalesDesk: true, isOpsMember: true }))).toBeNull();
    expect(landingPath(acc({ canSeeSalesDesk: true, isOpsMember: true }))).toBe('/ops-desk');
    expect(homeItem(acc({ canSeeSalesDesk: true, canSeeDashboard: true }, 'SUPER_ADMIN'))).toBe('dashboard');
    expect(homeItem(acc({}))).toBeNull();
    expect(landingPath(acc({}))).toBe('/my-work');
  });

  it('points a Sales team’s Open tickets at the list only for someone with the Sales My dashboard', () => {
    expect(boxHref({ teamId: T1, side: 'SALES' }, 'openTickets', true, true)).toBe(`/dashboard?team=${T1}&box=requests`);
    expect(boxHref({ teamId: T1, side: 'SALES' }, 'openTickets')).toBe(`/projects?team=${T1}&status=open`);
    expect(boxHref({ teamId: T1, side: 'OPERATION' }, 'openTickets', true, true)).toBe(`/ops-desk?team=${T1}&tab=tickets`);
  });
});

describe('Project panel: Work stage', () => {
  const stage = (over: Partial<WorkStage> = {}): WorkStage => ({ orderId: 'o1', orderNumber: 'FO123', stage: 'IN_PROGRESS', stageLabel: 'In progress', progress: 60, deadlineAt: '2026-12-10T12:00:00.000Z', assignee: { id: 'u1', name: 'Rahim' }, ...over });

  it('builds the line for an assigned and a not assigned order', () => {
    expect(workStageLine(stage())).toBe('In progress · 60% · Rahim');
    expect(workStageLine(stage({ stage: 'TODO', stageLabel: 'To do', progress: 0, assignee: null }))).toBe('To do · not assigned yet');
    expect(workStageLine(stage({ line: 'QC · 100% · Salma' }))).toBe('QC · 100% · Salma');
  });

  it('shows the heading, the line, the internal deadline and the open tickets', async () => {
    serve({ '/work/projects/p1/work-stage': { projectId: 'p1', workStage: stage(), openTickets: 2 } });
    wrap(<WorkStageSection projectId="p1" />);
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Work stage' })).toBeTruthy());
    expect(screen.getByText('In progress · 60% · Rahim')).toBeTruthy();
    expect(screen.getByText('Internal deadline 10 Dec · Open tickets 2')).toBeTruthy();
  });

  it('shows "not assigned yet" when nobody has the order', async () => {
    serve({ '/work/projects/p1/work-stage': { projectId: 'p1', workStage: stage({ stageLabel: 'To do', progress: 0, assignee: null, deadlineAt: null }), openTickets: 0 } });
    wrap(<WorkStageSection projectId="p1" />);
    await waitFor(() => expect(screen.getByText('To do · not assigned yet')).toBeTruthy());
    expect(screen.getByText('No internal deadline · Open tickets 0')).toBeTruthy();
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
