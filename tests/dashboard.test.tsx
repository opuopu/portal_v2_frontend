import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, describe, expect, it, vi } from 'vitest';

// T-322: the team summary, the company dashboard and the Sales desk, the first menu item, where "/" lands,
// the summary on top of the Ops desk and the list pages that start on the linked team.

const nav = vi.hoisted(() => ({ replace: vi.fn() }));
vi.mock('next/navigation', () => ({ usePathname: () => '/dashboard', useRouter: () => ({ replace: nav.replace, push: vi.fn() }), useSearchParams: () => null }));
const probe = vi.hoisted(() => ({ request: vi.fn(), requestFull: vi.fn() }));
vi.mock('../src/lib/api', async (original) => ({ ...(await original<typeof import('../src/lib/api')>()), api: probe }));
const session = vi.hoisted(() => ({ status: 'authenticated' as string }));
vi.mock('../src/lib/auth/session', () => ({ useSession: () => ({ status: session.status, user: { id: 'u1', name: 'Asha', employeeId: '1' }, mustChangePassword: false, logout: vi.fn() }) }));

import { Dashboard } from '../src/components/dashboard/dashboard';
import { Landing } from '../src/components/dashboard/landing';
import { TeamSummary } from '../src/components/dashboard/team-summary';
import { OpsDeskScreen } from '../src/components/ops/ops-desk';
import { ProjectList } from '../src/components/projects/project-list';
import { Nav } from '../src/components/shell/nav';
import { IssuesView } from '../src/components/work/issues-page';
import { ApiError, type ApiClient } from '../src/lib/api';
import { isOperationUser, seesMyDashboard, type Access } from '../src/lib/auth/access';
import { homeItem, landingPath, type TeamDashboard } from '../src/lib/work/dashboard';

const OPS = '11111111-1111-4111-8111-111111111111';
const SALES = '22222222-2222-4222-8222-222222222222';
const team = (over: Record<string, unknown> = {}) => ({ teamId: OPS, teamName: 'Code Crafters', side: 'OPERATION', parentName: 'Web line', openProjects: 12, openTickets: 4, runningIssues: 2, manpower: 8, unassigned: 3, valueCents: 100000, ...over });
const salesTeam = (over: Record<string, unknown> = {}) => team({ teamId: SALES, teamName: 'Deal Makers', side: 'SALES', parentName: 'Sales line', openProjects: 5, openTickets: 0, runningIssues: 0, manpower: 6, unassigned: 0, valueCents: 50000, ...over });
const dash = (over: Record<string, unknown> = {}): TeamDashboard =>
  ({ scope: 'MANAGER', teams: [team(), salesTeam()], totals: { openProjects: 15, openTickets: 4, runningIssues: 2, manpower: 14, unassigned: 3, valueCents: 123450 }, ...over }) as TeamDashboard;

const acc = (capabilities: Record<string, boolean>, systemRole = 'USER'): Access => ({ systemRole, menu: [], toolPermissions: [], capabilities });

const newClient = () => new QueryClient({ defaultOptions: { queries: { retry: false } } });
const wrap = (ui: React.ReactNode) => render(<QueryClientProvider client={newClient()}>{ui}</QueryClientProvider>);
const fakeClient = (handler: (path: string) => unknown) => ({ request: vi.fn(async (path: string) => handler(path)) }) as unknown as ApiClient;
const href = (name: string) => screen.getByRole('link', { name }).getAttribute('href');

afterEach(() => {
  cleanup();
  probe.request.mockReset();
  probe.requestFull.mockReset();
  nav.replace.mockReset();
  session.status = 'authenticated';
});

describe('team summary', () => {
  it('shows the totals row and a card per team, grouped by side, with every figure linked to its list', () => {
    render(<TeamSummary data={dash()} />);
    const totals = screen.getByRole('group', { name: 'Totals for 2 teams' });
    expect(within(totals).getByText('15')).toBeTruthy();
    expect(within(totals).getByText('14')).toBeTruthy();
    expect(screen.getByRole('list', { name: 'Operation teams' })).toBeTruthy();
    expect(screen.getByRole('list', { name: 'Sales teams' })).toBeTruthy();

    expect(href('Open projects: 12, Code Crafters')).toBe(`/projects?team=${OPS}`);
    expect(href('Open tickets: 4, Code Crafters')).toBe(`/ops-desk?team=${OPS}&tab=tickets`);
    expect(href('Running issues: 2, Code Crafters')).toBe(`/issues?teamId=${OPS}`);
    expect(href('Manpower: 8, Code Crafters')).toBe(`/team?unit=${OPS}`);
    expect(href('Unassigned: 3, Code Crafters')).toBe(`/ops-desk?team=${OPS}&tab=new`);
    expect(href('Unassigned: 0, Deal Makers')).toBe(`/projects?scope=noteam&team=${SALES}`);
    expect(href('Open projects: 5, Deal Makers')).toBe(`/projects?team=${SALES}`);
    // A Sales lead cannot open the Ops desk, so a Sales team's tickets go to its open projects.
    expect(href('Open tickets: 0, Deal Makers')).toBe(`/projects?team=${SALES}&status=open`);
    // An issue carries its Operation team, so a Sales team asks by the Sales team of the issue's project.
    expect(href('Running issues: 0, Deal Makers')).toBe(`/issues?salesTeamId=${SALES}`);
  });

  it('the Issues page sends the linked Sales team until Show all', async () => {
    probe.request.mockImplementation(async (path: string) => (path === '/work/me' ? { teams: [], profiles: [], sides: ['SALES'] } : {}));
    probe.requestFull.mockResolvedValue({ data: { counts: { open: 0, resolved: 0 }, items: [] }, meta: null });
    wrap(<IssuesView salesTeamId={SALES} />);
    await waitFor(() => expect(probe.requestFull).toHaveBeenCalled());
    const first = String(probe.requestFull.mock.calls[0][0]);
    expect(first.startsWith('/work/issues?')).toBe(true);
    expect(first).toContain(`salesTeamId=${SALES}`);
    expect(first).not.toContain('teamIds=');
    fireEvent.click(await screen.findByRole('button', { name: 'Show all' }));
    await waitFor(() => expect(probe.requestFull.mock.calls.length).toBeGreaterThan(1));
    expect(String(probe.requestFull.mock.calls.at(-1)?.[0])).not.toContain('salesTeamId');
    expect(screen.queryByRole('button', { name: 'Show all' })).toBeNull();
  });

  it('keeps every box white and colours only the number of Running issues and Unassigned above zero', () => {
    render(<TeamSummary data={dash()} />);
    const value = (el: HTMLElement) => el.querySelector('[data-stat-value]') as HTMLElement;
    const issues = screen.getByRole('link', { name: 'Running issues: 2, Code Crafters' });
    expect(issues.getAttribute('data-tone')).toBe('danger');
    expect(value(issues).className).toContain('text-late');
    const unassigned = screen.getByRole('link', { name: 'Unassigned: 3, Code Crafters' });
    expect(unassigned.getAttribute('data-tone')).toBe('warn');
    expect(value(unassigned).className).toContain('text-mine');
    for (const name of ['Running issues: 0, Deal Makers', 'Unassigned: 0, Deal Makers', 'Open projects: 12, Code Crafters', 'Open tickets: 4, Code Crafters']) {
      const el = screen.getByRole('link', { name });
      expect(el.getAttribute('data-tone')).toBeNull();
      expect(value(el).className).toContain('text-ink');
    }
    // White cards with the card shadow: no fill from the tone, no tint, no gradient.
    for (const el of [issues, unassigned]) {
      expect(el.className).toContain('bg-paper');
      expect(el.className).toContain('rounded-2xl');
      expect(el.className).not.toMatch(/bg-chip-|-tint|gradient/);
      expect(el.className).toContain('shadow-card');
    }
  });

  it('picks the figures and their order with `boxes`, and marks the box whose list is on screen', () => {
    render(<TeamSummary data={dash({ scope: 'LEAD', teams: [team()] })} boxes={['openTickets', 'runningIssues', 'unassigned', 'manpower']} currentTeamId={OPS} currentBox="openTickets" />);
    expect(screen.getAllByRole('link').map((a) => a.getAttribute('aria-label')?.split(':')[0])).toEqual(['Open tickets', 'Running issues', 'Unassigned', 'Manpower']);
    expect(screen.queryByRole('link', { name: /^Open projects/ })).toBeNull();
    const on = screen.getByRole('link', { name: 'Open tickets: 4, Code Crafters' });
    expect(on.getAttribute('aria-current')).toBe('true');
    expect(on.className).toContain('ring-ink');
    expect(screen.getByRole('link', { name: 'Unassigned: 3, Code Crafters' }).getAttribute('aria-current')).toBeNull();
  });

  it('leaves the totals row out for one team, and hides Project value from Leads and Managers', () => {
    render(<TeamSummary data={dash({ scope: 'LEAD', teams: [team()] })} />);
    expect(screen.queryByRole('group', { name: /Totals/ })).toBeNull();
    expect(screen.queryByText('Project value')).toBeNull();
    expect(screen.getByRole('link', { name: 'Open tickets: 4, Code Crafters' })).toBeTruthy();
  });

  it('folds a long list of teams behind one button and keeps the totals', () => {
    render(<TeamSummary data={dash()} foldAfter={1} />);
    expect(screen.getByRole('group', { name: 'Totals for 2 teams' })).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'Open projects: 12, Code Crafters' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Show all 2 teams' }));
    expect(screen.getByRole('link', { name: 'Open projects: 12, Code Crafters' })).toBeTruthy();
  });
});

describe('dashboard page', () => {
  it('shows a skeleton while loading', () => {
    wrap(<Dashboard client={fakeClient(() => new Promise(() => {}))} />);
    expect(screen.getByRole('status', { name: 'Loading…' })).toBeTruthy();
  });

  it('is the company dashboard for the Super Admin: totals from the server, a table per side, Project value not a link', async () => {
    const client = fakeClient(() => dash({ scope: 'ALL' }));
    wrap(<Dashboard client={client} />);
    expect(await screen.findByRole('heading', { level: 1, name: 'Dashboard' })).toBeTruthy();
    expect((client.request as unknown as ReturnType<typeof vi.fn>).mock.calls[0][0]).toBe('/work/dashboard');
    const totals = await screen.findByRole('group', { name: 'Totals for 2 teams' });
    // The server's total (deduped), not the sum of the two rows ($1,500.00).
    expect(within(totals).getByText('$1,234.50')).toBeTruthy();
    for (const label of ['Open projects', 'Open tickets', 'Running issues', 'Unassigned', 'Manpower', 'Project value']) expect(within(totals).getByText(label)).toBeTruthy();
    const ops = screen.getByRole('table', { name: 'Operation teams' });
    expect(within(ops).getByText('$1,000.00').closest('a')).toBeNull();
    expect(screen.getByRole('table', { name: 'Sales teams' })).toBeTruthy();
    expect(href('Open tickets: 4, Code Crafters')).toBe(`/ops-desk?team=${OPS}&tab=tickets`);
    expect(href('Manpower: 6, Deal Makers')).toBe(`/team?unit=${SALES}`);
    expect(screen.getByRole('link', { name: 'Running issues: 2, Code Crafters' }).getAttribute('data-tone')).toBe('danger');
    expect(screen.getByRole('link', { name: 'Unassigned: 3, Code Crafters' }).getAttribute('data-tone')).toBe('warn');
  });

  it('is the Sales desk for a Sales lead, with the team name as the subtitle and no Project value', async () => {
    wrap(<Dashboard client={fakeClient(() => dash({ scope: 'LEAD', teams: [salesTeam()] }))} />);
    expect(await screen.findByRole('heading', { level: 1, name: 'Sales desk' })).toBeTruthy();
    expect(screen.getByText('Deal Makers', { selector: 'p' })).toBeTruthy();
    expect(screen.queryByText('Project value')).toBeNull();
    expect(screen.queryByRole('table')).toBeNull();
  });

  it('sends someone the server refuses to My Work', async () => {
    wrap(
      <Dashboard
        client={fakeClient(() => {
          throw new ApiError(403, 'Not allowed');
        })}
      />,
    );
    await waitFor(() => expect(nav.replace).toHaveBeenCalledWith('/my-work'));
    expect(screen.queryByRole('alert')).toBeNull();
  });
});

describe('menu and landing', () => {
  const labels = () => screen.getAllByRole('link').map((a) => a.textContent);

  it('shows no dashboard item to someone who is not eligible, or who already has the Ops desk', () => {
    render(<Nav menu={['my-work', 'projects']} />);
    expect(labels()).toEqual(['Activity', 'My Work', 'Meetings', 'Projects']);
    cleanup();
    render(<Nav menu={['my-work']} desk home={homeItem(acc({ canSeeDashboard: true, canUseOpsDesk: true }))} />);
    expect(labels()).toEqual(['Activity', 'My Work', 'Meetings', 'Ops desk']);
  });

  it('puts Dashboard first for the Super Admin and Sales desk first for a Sales lead', () => {
    render(<Nav menu={['my-work']} desk home={homeItem(acc({ canSeeDashboard: true, canUseOpsDesk: true }, 'SUPER_ADMIN'))} />);
    expect(labels()[0]).toBe('Dashboard');
    expect(screen.getByRole('link', { name: 'Dashboard' }).getAttribute('href')).toBe('/dashboard');
    cleanup();
    render(<Nav menu={['my-work']} home={homeItem(acc({ canSeeDashboard: true }))} />);
    expect(labels()[0]).toBe('Sales desk');
    expect(screen.getByRole('link', { name: 'Sales desk' }).getAttribute('href')).toBe('/dashboard');
  });

  it('gives an Operation Deputy My dashboard first and no Sales desk', () => {
    const deputy = { ...acc({ canSeeDashboard: true, isOpsMember: true }), menu: ['my-work'] } as Access;
    render(<Nav menu={deputy.menu} desk={seesMyDashboard(deputy)} ops={isOperationUser(deputy)} home={homeItem(deputy)} />);
    expect(labels()).toEqual(['My dashboard', 'Activity', 'My tickets', 'Meetings']);
    expect(screen.queryByRole('link', { name: 'Sales desk' })).toBeNull();
  });

  it('decides the menu item and the landing page from the access flags alone', () => {
    expect(homeItem(undefined)).toBeNull();
    expect(homeItem(acc({}))).toBeNull();
    expect(homeItem(acc({ canUseOpsDesk: true }))).toBeNull();
    // The role alone is not enough: the server's flag decides.
    expect(homeItem(acc({}, 'SUPER_ADMIN'))).toBeNull();
    // Nobody on the Operation side gets "Sales desk": a Deputy (team summary, no desk), a member, the backup, a Lead.
    expect(homeItem(acc({ canSeeDashboard: true, isOpsMember: true }))).toBeNull();
    expect(homeItem(acc({ isOpsMember: true }))).toBeNull();
    expect(homeItem(acc({ canSeeDashboard: true, canUseOpsDesk: true, isOpsMember: true }))).toBeNull();
    expect(homeItem(acc({ canSeeDashboard: true }))).toBe('sales');
    expect(homeItem(acc({ canSeeDashboard: true, isOpsMember: false, canUseOpsDesk: false }))).toBe('sales');
    expect(landingPath(undefined)).toBe('/my-work');
    expect(landingPath(acc({}))).toBe('/my-work');
    // T-323: everyone on the Operation side lands on My dashboard: the backup standing in (the desk, no team
    // dashboard), a plain member, a Lead.
    expect(landingPath(acc({ canUseOpsDesk: true }))).toBe('/ops-desk');
    expect(landingPath(acc({ canSeeDashboard: false, canUseOpsDesk: true }))).toBe('/ops-desk');
    expect(landingPath(acc({ isOpsMember: true }))).toBe('/ops-desk');
    expect(landingPath(acc({ canSeeDashboard: true, isOpsMember: true }))).toBe('/ops-desk');
    // The Super Admin keeps the company dashboard, whatever else is true.
    expect(landingPath(acc({ canSeeDashboard: true, canUseOpsDesk: true, isOpsMember: true }, 'SUPER_ADMIN'))).toBe('/dashboard');
    expect(landingPath(acc({ canSeeDashboard: true, canUseOpsDesk: true }, 'SUPER_ADMIN'))).toBe('/dashboard');
    expect(landingPath(acc({ canSeeDashboard: true, canUseOpsDesk: true }))).toBe('/ops-desk');
    expect(landingPath(acc({ canSeeDashboard: true }))).toBe('/dashboard');
  });

  const land = async (capabilities: Record<string, boolean>, systemRole = 'USER') => {
    probe.request.mockImplementation(async (path: string) => (path === '/auth/me/access' ? acc(capabilities, systemRole) : null));
    wrap(<Landing />);
    await waitFor(() => expect(nav.replace).toHaveBeenCalled());
    const to = nav.replace.mock.calls[0][0];
    // The landing page reads the access answer only; it never asks the dashboard route.
    expect(probe.request.mock.calls.map(([p]) => p)).toEqual(['/auth/me/access']);
    cleanup();
    nav.replace.mockReset();
    probe.request.mockReset();
    return to;
  };

  it('lands each kind of person on their own page from "/", without asking the dashboard', async () => {
    expect(await land({ canSeeDashboard: true, canUseOpsDesk: true }, 'SUPER_ADMIN')).toBe('/dashboard');
    expect(await land({ canSeeDashboard: true, canUseOpsDesk: true })).toBe('/ops-desk');
    expect(await land({ canSeeDashboard: true })).toBe('/dashboard');
    expect(await land({})).toBe('/my-work');
    expect(await land({ canUseOpsDesk: true })).toBe('/ops-desk');
    expect(await land({ isOpsMember: true })).toBe('/ops-desk');
  });

  it('asks nothing while logged out and leaves the login step to My Work', async () => {
    session.status = 'anonymous';
    wrap(<Landing />);
    await waitFor(() => expect(nav.replace).toHaveBeenCalledWith('/my-work'));
    expect(probe.request).not.toHaveBeenCalled();
  });
});

describe('summary on the Ops desk', () => {
  const OTHER = '33333333-3333-4333-8333-333333333333';
  const order = (over: Record<string, unknown>) => ({ orderId: 'o1', projectId: 'p1', orderNumber: '2', client: 'acme_client', projectName: 'Acme site', teamId: OPS, deadlineAt: null, internalDeadlineAt: null, priority: null, instructionUrl: null, risk: null, suggestion: null, ...over });
  const desk = {
    teams: [OPS, OTHER],
    backupFor: [],
    counts: { newOrders: 2, qcWaiting: 0, atRisk: 0, openTickets: 1 },
    newOrders: [order({}), order({ orderId: 'o2', projectId: 'p2', client: 'other_client', teamId: OTHER })],
    openTickets: [
      { id: 'k1', name: 'Ticket one', client: 'acme_client', projectName: 'Acme site', projectId: 'p1', orderNumber: '2', ownerLine: null, teamId: OPS, projectTeamId: OPS },
      { id: 'k2', name: 'Ticket two', client: 'other_client', projectName: 'Other site', projectId: 'p2', orderNumber: '3', ownerLine: null, teamId: OTHER, projectTeamId: OTHER },
      // Delivered by the other team, on a Code Crafters project: it shows under both.
      { id: 'k3', name: 'Ticket three', client: 'acme_client', projectName: 'Acme site', projectId: 'p1', orderNumber: '4', ownerLine: null, teamId: OTHER, projectTeamId: OPS },
    ],
    members: [],
  };
  const summary = dash({ scope: 'MANAGER', teams: [team(), team({ teamId: OTHER, teamName: 'Pixel Smiths' })] });
  const client = (withSummary = true) =>
    fakeClient((path) => {
      if (path === '/work/ops-desk') return desk;
      if (path === '/work/dashboard') {
        if (!withSummary) throw new ApiError(403, 'Not allowed');
        return summary;
      }
      return null;
    });

  it('sits above the lists, and Unassigned shows that team\'s new orders in place', async () => {
    wrap(<OpsDeskScreen client={client()} />);
    const box = await screen.findByRole('link', { name: 'Unassigned: 3, Code Crafters' });
    const pills = screen.getByRole('tablist', { name: 'Ops desk lists' });
    expect(box.compareDocumentPosition(pills) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getByText('other_client')).toBeTruthy();
    // Leads and Managers do not see Project value.
    expect(screen.queryByText('Project value')).toBeNull();

    fireEvent.click(screen.getByRole('tab', { name: /Board/ }));
    fireEvent.click(screen.getByRole('link', { name: 'Unassigned: 3, Code Crafters' }));
    expect(screen.getByRole('tab', { name: /New orders/ }).getAttribute('aria-selected')).toBe('true');
    expect(screen.getByText('acme_client')).toBeTruthy();
    expect(screen.queryByText('other_client')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Show all teams' }));
    expect(screen.getByText('other_client')).toBeTruthy();

    fireEvent.click(screen.getByRole('link', { name: 'Open tickets: 4, Code Crafters' }));
    expect(screen.getByRole('tab', { name: /Open tickets/ }).getAttribute('aria-selected')).toBe('true');
    expect(screen.getByText(/Ticket one/)).toBeTruthy();
    expect(screen.getByText(/Ticket three/)).toBeTruthy();
    expect(screen.queryByText(/Ticket two/)).toBeNull();
    expect(screen.getByText(/Open tickets of Code Crafters/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Show all teams' }));
    expect(screen.getByText(/Ticket two/)).toBeTruthy();
  });

  it('filters the tickets to the linked team (?team=&tab=tickets), and does not ask for a summary it may not see', async () => {
    const c = client();
    wrap(<OpsDeskScreen client={c} team={OTHER} tab="tickets" withSummary={false} />);
    expect(await screen.findByText(/Ticket two/)).toBeTruthy();
    expect(screen.getByText(/Ticket three/)).toBeTruthy();
    expect(screen.queryByText(/Ticket one/)).toBeNull();
    expect((c.request as unknown as ReturnType<typeof vi.fn>).mock.calls.map(([p]) => p)).not.toContain('/work/dashboard');
    expect(screen.queryByRole('region', { name: 'Team summary' })).toBeNull();
  });

  it('starts on the linked team and list, and shows no summary to someone without a dashboard', async () => {
    wrap(<OpsDeskScreen client={client(false)} team={OTHER} tab="new" />);
    expect(await screen.findByText('other_client')).toBeTruthy();
    expect(screen.queryByText('acme_client')).toBeNull();
    expect(screen.queryByRole('region', { name: 'Team summary' })).toBeNull();
    cleanup();
    wrap(<OpsDeskScreen client={client()} tab="tickets" />);
    expect((await screen.findByRole('tab', { name: /Open tickets/ })).getAttribute('aria-selected')).toBe('true');
  });
});

describe('projects list from a dashboard link', () => {
  const paths = () => probe.requestFull.mock.calls.map(([p]) => String(p));
  const mock = () => {
    probe.request.mockImplementation(async (path: string) => (path === '/work/dashboard' ? dash() : path.startsWith('/auth/me/access') ? acc({ canSeeDashboard: true }) : null));
    probe.requestFull.mockResolvedValue({ data: [], meta: { page: 1, limit: 20, total: 0, totalPage: 0 } });
  };

  it('starts on the team, names it, and lets the person take the filter off', async () => {
    mock();
    wrap(<ProjectList team={OPS} />);
    await waitFor(() => expect(paths().some((p) => p.includes(`teamId=${OPS}`))).toBe(true));
    // The box counts open projects, so the list starts on the Open pill.
    expect(paths().every((p) => p.includes('status=open'))).toBe(true);
    expect(screen.getByRole('tab', { name: /^Open/ }).getAttribute('aria-selected')).toBe('true');
    expect(paths().every((p) => !p.includes('operationTeam'))).toBe(true);
    expect(await screen.findByText('Code Crafters')).toBeTruthy();
    probe.requestFull.mockClear();
    fireEvent.click(screen.getByRole('button', { name: 'Remove team filter' }));
    await waitFor(() => expect(paths().length).toBeGreaterThan(0));
    expect(paths().every((p) => !p.includes('teamId'))).toBe(true);
  });

  it('asks for a Sales team\'s projects with no Operation team when the link says scope=noteam', async () => {
    mock();
    wrap(<ProjectList team={SALES} scope="noteam" />);
    await waitFor(() => expect(paths().some((p) => p.includes(`teamId=${SALES}`) && p.includes('operationTeam=none'))).toBe(true));
    expect(screen.getByText('No Operation team')).toBeTruthy();
    expect(paths().every((p) => p.includes('status=open'))).toBe(true);
  });

  it('starts on All without a team, honours ?status=, and does not ask the dashboard for someone without one', async () => {
    probe.request.mockImplementation(async (path: string) => (path.startsWith('/auth/me/access') ? acc({}) : path.startsWith('/projects/counts') ? { NRA: 1, WIP: 2, REVISION: 0, ISSUES: 1, DELIVERED: 5, CANCELLED: 3, MAINTENANCE: 1 } : null));
    probe.requestFull.mockResolvedValue({ data: [], meta: { page: 1, limit: 20, total: 0, totalPage: 0 } });
    wrap(<ProjectList />);
    await waitFor(() => expect(paths().length).toBeGreaterThan(0));
    expect(paths().every((p) => !p.includes('status='))).toBe(true);
    // Open = everything but Delivered and Cancelled.
    expect((await screen.findByRole('tab', { name: /^Open/ })).textContent).toContain('5');
    fireEvent.click(screen.getByRole('tab', { name: /^Open/ }));
    await waitFor(() => expect(paths().some((p) => p.includes('status=open'))).toBe(true));
    cleanup();
    probe.requestFull.mockClear();
    probe.request.mockClear();
    wrap(<ProjectList team={SALES} status="DELIVERED" />);
    await waitFor(() => expect(paths().some((p) => p.includes(`teamId=${SALES}`) && p.includes('status=DELIVERED'))).toBe(true));
    await waitFor(() => expect(probe.request.mock.calls.some(([p]) => String(p).startsWith('/auth/me/access'))).toBe(true));
    expect(probe.request.mock.calls.map(([p]) => p)).not.toContain('/work/dashboard');
    expect(screen.getByText('One team')).toBeTruthy();
  });
});
