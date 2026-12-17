import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// ADR 0098: the Super Admin's Operation and Sales filters, the menu without My Work, the shorter More page, and no
// late label on finished projects. Other roles keep what they had.

let query = '';
vi.mock('next/navigation', () => ({ useRouter: () => ({ replace: vi.fn(), push: vi.fn() }), usePathname: () => '/issues', useSearchParams: () => new URLSearchParams(query) }));

vi.mock('../src/lib/auth/session', () => ({ useSession: () => ({ status: 'authenticated', user: { id: 'u1', name: 'Admin' } }) }));

import MorePage from '../src/app/(portal)/more/page';
import { Nav } from '../src/components/shell/nav';
import { pickedText } from '../src/components/work/side-filters';
import { IssuesView } from '../src/components/work/issues-page';
import { MeetingsView } from '../src/components/work/meetings-page';
import { ProjectList } from '../src/components/projects/project-list';
import { projectDeadline } from '../src/lib/projects/types';
import { teamGroups } from '../src/lib/work/side-filters';
import { adminHref } from '../src/lib/work/admin-dashboard';
import { DashboardHome } from '../src/components/dashboard/sales-dashboard';
import type { OrgUnitNode } from '../src/lib/org/org';

const unit = (id: string, name: string, type: string, departmentKind: string, parentId: string | null, isActive = true) => ({ id, name, type, departmentKind: type === 'DEPARTMENT' ? departmentKind : null, parentId, isActive, canManage: false, members: [] }) as OrgUnitNode;
const UNITS = [
  unit('ops', 'Operation', 'DEPARTMENT', 'OPERATION', null),
  unit('opu', 'Opu Department', 'SERVICE_LINE', 'OPERATION', 'ops'),
  unit('cc', 'Code Crafters', 'TEAM', 'OPERATION', 'opu'),
  unit('bb', 'Binary Bards', 'TEAM', 'OPERATION', 'opu'),
  unit('old', 'Closed', 'TEAM', 'OPERATION', 'opu', false),
  unit('sal', 'Sales', 'DEPARTMENT', 'SALES', null),
  unit('arif', 'Arif Team', 'TEAM', 'SALES', 'sal'),
];
let role = 'SUPER_ADMIN';
let calls: string[] = [];
const ok = (data: unknown, meta?: unknown) => new Response(JSON.stringify({ success: true, data, meta }), { status: 200, headers: { 'Content-Type': 'application/json' } });
const ALL_CAPS = { canOpenStations: true, canManageProfiles: true, canRegisterSheet: true, canReadAuditLog: true };

beforeEach(() => {
  role = 'SUPER_ADMIN';
  query = '';
  calls = [];
  window.localStorage.clear();
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      const path = String(url).replace(/^https?:\/\/[^/]+(\/api\/v1)?/, '');
      calls.push(path);
      if (path === '/auth/me/access') return ok({ systemRole: role, menu: ['my-work', 'issues', 'projects', 'team', 'more'], toolPermissions: [], capabilities: ALL_CAPS });
      if (path === '/org-units/tree') return ok({ me: {}, units: UNITS });
      if (path === '/work/me') return ok({ sides: [], teams: [{ id: 'cc', name: 'Code Crafters', waiting: 9 }], profiles: [] });
      if (path.startsWith('/work/issues') || path.startsWith('/work/meetings')) return ok({ items: [], counts: { open: 0, resolved: 0, upcoming: 0, past: 0 } }, { page: 1, limit: 20, total: 0, totalPage: 0 });
      if (path.startsWith('/projects/counts')) return ok({ NRA: 0, WIP: 0, DELIVERED: 0, REVISION: 0, ISSUES: 0, CANCELLED: 0, MAINTENANCE: 0 });
      if (path.startsWith('/projects?')) return ok([], { page: 1, limit: 20, total: 0, totalPage: 0 });
      return ok(null);
    }),
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
const wrap = (ui: React.ReactNode) => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{ui}</QueryClientProvider>);
const asked = (start: string, ...parts: string[]) => waitFor(() => expect(calls.some((c) => c.startsWith(start) && parts.every((p) => decodeURIComponent(c).includes(p)))).toBe(true));

describe('team groups', () => {
  it('groups active teams by sub-department, and teams directly under the department last', () => {
    expect(teamGroups(UNITS, 'OPERATION')).toEqual([{ id: 'opu', name: 'Opu Department', teams: [{ id: 'bb', name: 'Binary Bards' }, { id: 'cc', name: 'Code Crafters' }] }]);
    expect(teamGroups(UNITS, 'SALES')[0]).toMatchObject({ name: 'No sub-department', teams: [{ id: 'arif', name: 'Arif Team' }] });
  });
  it('names what is picked', () => {
    const g = teamGroups(UNITS, 'OPERATION');
    expect([pickedText(g, []), pickedText(g, ['cc']), pickedText(g, ['cc', 'bb']), pickedText(g, ['cc', 'zz'])]).toEqual(['All teams', 'Code Crafters', 'Opu Department', '2 teams']);
  });
});

describe('the two filters', () => {
  it('Issues: a sub-department ticks its teams, and both sides go to the server apart', async () => {
    wrap(<IssuesView />);
    fireEvent.click(await screen.findByRole('button', { name: 'Operation teams' }));
    fireEvent.click(await screen.findByLabelText('Opu Department', { selector: 'input' }));
    await asked('/work/issues', 'opsTeamIds=bb,cc');
    fireEvent.click(screen.getByRole('button', { name: 'Sales teams' }));
    fireEvent.click(await screen.findByLabelText('Arif Team'));
    await asked('/work/issues', 'opsTeamIds=bb,cc', 'salesTeamIds=arif');
    expect(calls.some((c) => /[?&]teamIds=/.test(c))).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: 'Clear teams' }));
    expect(screen.getByRole('button', { name: 'Operation teams' }).textContent).toContain('All teams');
  });

  it('Meetings and Projects start on the teams of a link', async () => {
    query = 'ops=cc&sales=arif';
    wrap(<MeetingsView />);
    await asked('/work/meetings', 'opsTeamIds=cc', 'salesTeamIds=arif');
    cleanup();
    wrap(<ProjectList />);
    await asked('/projects?', 'opsTeamIds=cc', 'salesTeamIds=arif');
    await asked('/projects/counts', 'opsTeamIds=cc', 'salesTeamIds=arif');
  });

  it('every other role keeps the one Teams filter', async () => {
    role = 'USER';
    query = 'ops=cc';
    wrap(<IssuesView />);
    expect(await screen.findByRole('button', { name: 'Teams' })).toBeTruthy();
    await asked('/work/issues');
    expect(screen.queryByRole('button', { name: 'Operation teams' })).toBeNull();
    expect(calls.some((c) => c.includes('opsTeamIds'))).toBe(false);
  });
});

describe('menu and More', () => {
  const labels = () => within(screen.getByRole('navigation')).getAllByRole('link').map((a) => a.textContent);
  it('hides My Work only when asked, and keeps Meetings', () => {
    wrap(<Nav menu={['my-work', 'issues', 'projects', 'team', 'more']} hideWork />);
    expect(labels()).toEqual(['Activity', 'Meetings', 'Issues', 'Projects', 'Team', 'More']);
    cleanup();
    wrap(<Nav menu={['my-work', 'issues']} />);
    expect(labels()).toContain('My Work');
  });

  const rows = () => screen.getAllByRole('link').map((a) => a.getAttribute('href'));
  it('More is short for the Super Admin and unchanged for others', async () => {
    wrap(<MorePage />);
    await screen.findByText('Profiles');
    expect(rows()).toEqual(['/more/profiles', '/more/sync', '/more/settings', '/more/complaints', '/more/audit-log']);
    cleanup();
    role = 'USER';
    wrap(<MorePage />);
    await screen.findByText('Profiles');
    expect(rows()).toEqual(expect.arrayContaining(['/more/update-sheet', '/more/stations', '/more/sheet-problems']));
    expect(rows()).not.toContain('/more/announcements');
  });
});

describe('late label', () => {
  const now = new Date('2026-12-16T00:00:00Z');
  const at = '2026-11-01T00:00:00Z';
  it('is never shown on Delivered or Cancelled', () => {
    expect(projectDeadline({ status: 'DELIVERED', deadlineAt: at }, now)).toEqual({ text: 'Delivered', late: false });
    expect(projectDeadline({ status: 'CANCELLED', deadlineAt: at }, now).late).toBe(false);
    expect(projectDeadline({ status: 'WIP', deadlineAt: at }, now).late).toBe(true);
  });
});

describe('the company dashboard', () => {
  const zero = { running: 0, delivered: 0, late: 0, atRisk: 0, openIssues: 0, waitingOnOps: 0, waitingOnSales: 0, qcWaiting: 0, needsSomeone: 0 };
  const row = (teamId: string, teamName: string, n: object) => ({ ...zero, teamId, teamName, parentId: null, parentName: null, ...n });
  it('links a number to its own list with the same teams', () => {
    expect(adminHref('late', { ops: ['a', 'b'], sales: ['s'] })).toBe('/projects?due=late&ops=a,b&sales=s');
    expect(adminHref('openIssues', {})).toBe('/issues');
    expect(adminHref('qcWaiting', { ops: ['a'] })).toBe('/ops-desk?tab=qc&ops=a');
    expect(adminHref('needsSomeone', { ops: ['a'], sales: ['s'] })).toBe('/live-profiles?sales=s');
  });
  it('shows cards and a table per side, worst team first, and the filters go to the server', async () => {
    const base = globalThis.fetch;
    const board = { month: '2026-11-01', lastSyncAt: null, totals: { ...zero, late: 3, running: 9 }, operation: [row('bb', 'Binary Bards', { running: 4 }), row('cc', 'Code Crafters', { late: 3, running: 5 })], sales: [row('arif', 'Arif Team', { running: 9 })], noOperationTeam: 2, noSalesTeam: 0 };
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => (String(url).includes('/work/admin-dashboard') ? (calls.push(String(url).replace(/^.*\/api\/v1/, '')), ok(board)) : base(url, init))));
    wrap(<DashboardHome />);
    const table = await screen.findByRole('region', { name: 'Operation teams' });
    expect(within(table).getAllByRole('row').slice(1).map((r) => r.textContent?.slice(0, 5))).toEqual(['Code ', 'Binar']);
    expect(within(table).getByRole('link', { name: 'Code Crafters, Late: 3' }).getAttribute('href')).toBe('/projects?due=late&ops=cc');
    expect(screen.getByRole('link', { name: 'Late projects: 3' }).getAttribute('href')).toBe('/projects?due=late');
    expect(screen.getByRole('link', { name: '2 with no Operation team' }).getAttribute('href')).toBe('/projects?status=open&scope=noteam');
    expect(screen.getByText(/November 2026 KAM sheet/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Sales teams' }));
    fireEvent.click(await screen.findByLabelText('Arif Team'));
    await asked('/work/admin-dashboard', 'salesTeamIds=arif');
    expect(screen.getByRole('link', { name: 'Code Crafters, Late: 3' }).getAttribute('href')).toBe('/projects?due=late&ops=cc&sales=arif');
  });
  it('Projects opens on the dashboard number and the chip takes it off', async () => {
    wrap(<ProjectList due="late" />);
    await asked('/projects?', 'due=late');
    await asked('/projects/counts', 'due=late');
    calls = [];
    fireEvent.click(screen.getByRole('button', { name: 'Remove Late filter' }));
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Remove Late filter' })).toBeNull());
  });
});
