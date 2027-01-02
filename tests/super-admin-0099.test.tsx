import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// ADR 0098 and 0099: the Super Admin's org screens, Operation Desk and Live profiles. Other roles keep theirs.

let query = '';
vi.mock('next/navigation', () => ({ useRouter: () => ({ replace: vi.fn(), push: vi.fn() }), usePathname: () => '/team', useSearchParams: () => new URLSearchParams(query) }));
vi.mock('../src/lib/auth/session', () => ({ useSession: () => ({ status: 'authenticated', user: { id: 'u1', name: 'Admin' } }) }));

import { AssignDialog } from '../src/components/ops/ops-desk-dialogs';
import { OpsDesk } from '../src/components/ops/ops-desk';
import { boardOfTeams } from '../src/components/shifts/live-profiles';
import { ProfilesCover } from '../src/components/shifts/lead-profiles';
import type { BoardData } from '../src/components/shifts/profiles-board';
import { movePlaces, TeamStructure } from '../src/components/team/team-structure';
import { api } from '../src/lib/api';
import type { OrgMe, OrgUnitNode } from '../src/lib/org/org';

type Call = { path: string; method: string; body?: unknown };
let calls: Call[] = [];
let role = 'SUPER_ADMIN';
let attention: unknown[] = [];
let newOrders: unknown[] = [];
const ok = (data: unknown) => new Response(JSON.stringify({ success: true, data }), { status: 200, headers: { 'Content-Type': 'application/json' } });

const person = (id: string, name: string, position: 'HEAD' | 'MEMBER' | 'MANAGER' = 'MEMBER') => ({ membershipId: `m-${id}`, userId: id, name, employeeId: `E-${id}`, designation: null, position, canManage: true });
const unit = (id: string, name: string, type: OrgUnitNode['type'], parentId: string | null, departmentKind: OrgUnitNode['departmentKind'], over: Partial<OrgUnitNode> = {}): OrgUnitNode => ({
  id, name, type, parentId, departmentKind: type === 'DEPARTMENT' ? departmentKind : null, isActive: true, canManage: true, canEdit: true, canAppointHead: true, canRemoveMembers: true, canChangeLead: type === 'TEAM',
  canAddTeam: type !== 'TEAM', canMove: type === 'TEAM', canClose: type !== 'DEPARTMENT', severalLeaders: type === 'TEAM' && departmentKind === 'SALES', members: [], ...over,
});
const UNITS = [
  unit('sal', 'Sales', 'DEPARTMENT', null, 'SALES'),
  unit('sub', 'Fiverr', 'SERVICE_LINE', 'sal', 'SALES'),
  unit('arif', 'Arif Team', 'TEAM', 'sal', 'SALES', { members: [person('a', 'Arif', 'HEAD'), person('b', 'Bela', 'HEAD'), person('c', 'Chan')] }),
  unit('ops', 'Operation', 'DEPARTMENT', null, 'OPERATION'),
  unit('l1', 'Opu', 'SERVICE_LINE', 'ops', 'OPERATION'),
  unit('l2', 'Web', 'SERVICE_LINE', 'ops', 'OPERATION'),
  unit('cc', 'Code Crafters', 'TEAM', 'l1', 'OPERATION', { members: [person('o', 'Omar', 'HEAD'), person('p', 'Pia')] }),
  unit('bdt', 'BDT', 'DEPARTMENT', null, 'BDT', { members: [person('d', 'Dina')] }),
];
const ME: OrgMe = { systemRole: 'SUPER_ADMIN', canInvite: true, canListUsers: true, canBlock: true, canGrantTools: true, canRestore: true, canEditDesignations: true };

beforeEach(() => {
  query = '';
  calls = [];
  role = 'SUPER_ADMIN';
  attention = [];
  newOrders = [];
  window.localStorage.clear();
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      const path = String(url).replace(/^https?:\/\/[^/]+(\/api\/v1)?/, '');
      calls.push({ path, method: init?.method ?? 'GET', body: init?.body ? JSON.parse(String(init.body)) : undefined });
      if (path === '/auth/me/access') return ok({ systemRole: role, menu: [], toolPermissions: [], capabilities: { canUseOpsDesk: true, canSeeDashboard: true } });
      if (path === '/org-units/tree') return ok({ me: ME, units: UNITS });
      if (path === '/org-units/closed') return ok([{ id: 'x', name: 'Old team', type: 'TEAM', parentId: 'l1', parentName: 'Opu', canReopen: true }, { id: 'y', name: 'Lost team', type: 'TEAM', parentId: 'z', parentName: 'Shut line', canReopen: false }]);
      if (path === '/designations') return ok([]);
      if (/^\/teams\/.*\/members$/.test(path)) return ok({ user: { fullName: 'Nia' }, temporaryPassword: 'once-only', tempPasswordExpiresAt: '2026-12-20T00:00:00.000Z' });
      if (path.startsWith('/work/ops-desk')) return ok({ teams: ['cc', 'zz'], counts: { newOrders: newOrders.length, atRisk: attention.length, qcWaiting: 0, late: 0, openTickets: 0 }, newOrders, openTickets: [], members: [], backupFor: [] });
      if (path.startsWith('/work/needs-attention')) return ok({ teams: ['cc'], orders: attention, systemTickets: [] });
      if (path.includes('/assign-list')) return ok({ orderId: 'o1', priority: 'MEDIUM', internalDeadlineAt: null, defaultInternalDeadlineAt: '2020-01-01T12:00:00.000Z', suggestion: null, members: [] });
      return ok(null);
    }),
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
const wrap = (ui: React.ReactNode) => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{ui}</QueryClientProvider>);
const sent = (method: string, path: string) => waitFor(() => {
  const c = calls.find((x) => x.method === method && x.path === path);
  expect(c).toBeTruthy();
  return c!;
});
const structure = (at: string, me: OrgMe = ME) => wrap(<TeamStructure data={{ me, units: UNITS }} initialUnit={at} />);
const menu = (name: string) => fireEvent.click(screen.getByRole('button', { name: `Actions for ${name}` }));
const item = (name: string) => screen.getByRole('menuitem', { name });

describe('org screens', () => {
  it('names every leader of a Sales team, takes one off, and adds another without replacing', async () => {
    structure('arif');
    expect(screen.getByText(/Leaders: Arif, Bela/)).toBeTruthy();
    menu('Bela');
    fireEvent.click(item('Remove as leader'));
    expect((await sent('PATCH', '/memberships/m-b')).body).toEqual({ position: 'MEMBER' });
    menu('Arif Team');
    expect(item('Add another leader')).toBeTruthy();
  });

  it('sets the one leader of BDT, and offers no Close on a department', async () => {
    structure('bdt');
    expect(screen.getByText(/Leader: not set yet/)).toBeTruthy();
    menu('BDT');
    expect(screen.queryByRole('menuitem', { name: /Close/ })).toBeNull();
    fireEvent.keyDown(document, { key: 'Escape' });
    menu('Dina');
    fireEvent.click(item('Make Leader'));
    expect((await sent('PATCH', '/memberships/m-d')).body).toEqual({ position: 'MANAGER' });
  });

  it('creates a person without an email in a sub-department, as its leader, and shows the password once', async () => {
    structure('l2');
    fireEvent.click(screen.getByRole('button', { name: 'Add member' }));
    fireEvent.change(screen.getByLabelText('Full name'), { target: { value: 'Nia' } });
    fireEvent.change(screen.getByLabelText('Employee ID'), { target: { value: 'EMP-9' } });
    fireEvent.click(screen.getByLabelText('Make this person the manager'));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Add member' }));
    expect((await sent('POST', '/teams/l2/members')).body).toEqual({ fullName: 'Nia', employeeId: 'EMP-9', position: 'HEAD' });
    expect((await screen.findByTestId('temp-password')).textContent).toBe('once-only');
    expect(screen.getByText(/They log in with the employee ID EMP-9/)).toBeTruthy();
  });

  it('says who steps down before a new leader is made outside Sales', () => {
    structure('cc');
    fireEvent.click(screen.getByRole('button', { name: 'Add member' }));
    fireEvent.click(screen.getByLabelText('Make this person the leader'));
    expect(screen.getByText('Omar becomes a member.')).toBeTruthy();
  });

  it('moves a team only inside its own department', async () => {
    const of = (id: string) => UNITS.find((u) => u.id === id)!;
    expect(movePlaces(UNITS, of('cc'))).toEqual([{ id: 'l2', name: 'Web' }]);
    expect(movePlaces(UNITS, of('arif'))).toEqual([{ id: 'sub', name: 'Fiverr' }]);
    structure('cc');
    menu('Code Crafters');
    fireEvent.click(item('Move this team'));
    fireEvent.change(screen.getByLabelText('Move under'), { target: { value: 'l2' } });
    fireEvent.click(screen.getByRole('button', { name: 'Move team' }));
    expect((await sent('POST', '/org-units/cc/move')).body).toEqual({ parentId: 'l2' });
  });

  it('adds a team with no leader yet, and reopens a closed one', async () => {
    structure('l1');
    menu('Opu');
    expect(screen.queryByRole('menuitem', { name: 'Create team with a Lead' })).toBeNull();
    fireEvent.click(item('Add team'));
    fireEvent.change(screen.getByLabelText('Team name'), { target: { value: 'Fresh' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create team' }));
    expect((await sent('POST', '/org-units')).body).toEqual({ type: 'TEAM', name: 'Fresh', parentId: 'l1' });
    expect(screen.getByText('Reopen Shut line first')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Reopen Old team' }));
    await sent('POST', '/org-units/x/reopen');
  });

  it('a Manager keeps their own menu: no tree, no move, no closed list', async () => {
    wrap(<TeamStructure data={{ me: { ...ME, systemRole: 'USER' }, units: UNITS.map((u) => ({ ...u, canMove: false })) }} initialUnit="l1" />);
    menu('Opu');
    expect(item('Create team with a Lead')).toBeTruthy();
    expect(screen.queryByRole('navigation', { name: 'Structure' })).toBeNull();
    expect(calls.some((c) => c.path === '/org-units/closed')).toBe(false);
  });
});

describe('Operation Desk', () => {
  const order = (n: number) => ({ orderId: `o${n}`, projectId: `p${n}`, orderNumber: String(n), client: `client-${n}`, projectName: 'App', profileName: 'prof', teamId: 'cc', deadlineAt: null, risk: null, suggestion: null, instructionUrl: null });
  it('starts on the teams of a link, filters by both sides, shows 20 a page and no team block', async () => {
    query = 'tab=new&ops=cc';
    newOrders = Array.from({ length: 23 }, (_, i) => order(i + 1));
    wrap(<OpsDesk />);
    expect(await screen.findByText('client-1')).toBeTruthy();
    expect(screen.queryByText('client-21')).toBeNull();
    // The team comes first, and the profile is not said twice.
    expect(await screen.findAllByText((_, el) => el?.tagName === 'P' && !!el.textContent?.startsWith('Code Crafters · App'))).toHaveLength(20);
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(screen.getByText('client-21')).toBeTruthy();
    expect(calls.some((c) => c.path === '/work/ops-desk?opsTeamIds=cc')).toBe(true);
    expect(calls.some((c) => c.path.startsWith('/work/dashboard'))).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: 'Sales teams' }));
    fireEvent.click(await screen.findByLabelText('Arif Team'));
    await waitFor(() => expect(calls.some((c) => c.path === '/work/ops-desk?opsTeamIds=cc&salesTeamIds=arif')).toBe(true));
  });
  it('says how long an order has really waited', async () => {
    attention = [{ ...order(1), stage: 'TODO', assignee: null, reasons: [{ code: 'UNASSIGNED_3H', label: 'Unassigned for 3 h' }], tickets: [], unassignedText: '4 d', qcWaitText: null }];
    wrap(<OpsDesk tab="attention" />);
    expect(await screen.findByText('Unassigned for 4 d')).toBeTruthy();
    expect(screen.queryByText('Unassigned for 3 h')).toBeNull();
  });
  it('never fills in a deadline that has passed', async () => {
    wrap(<AssignDialog noPastDate order={{ orderId: 'o1', projectId: 'p1', client: 'c', title: 'c #1' }} client={api} onClose={() => undefined} onDone={() => undefined} />);
    const date = (await screen.findByLabelText('Internal deadline')) as HTMLInputElement;
    expect(date.value > '2026-01-01').toBe(true);
    expect(screen.getByText('The KAM deadline has passed, so today is filled in.')).toBeTruthy();
  });
});

describe('Live profiles', () => {
  const row = (id: string, teamId: string) => ({ profileId: id, name: `prof-${id}`, teamId, teamName: teamId, holder: null, waiting: 0 });
  const data = { viewer: { userId: 'u1' }, teams: [{ teamId: 'arif', name: 'Arif Team', leads: true, members: [] }, { teamId: 'nill', name: 'Nill Team', leads: true, members: [] }], profiles: [row('1', 'arif'), row('2', 'nill')] } as unknown as BoardData;
  it('narrows the board to the picked Sales teams', () => {
    expect(boardOfTeams(data, [])).toBe(data);
    const one = boardOfTeams(data, ['arif']);
    expect([one.teams.map((t) => t.teamId), one.profiles.map((p) => p.profileId)]).toEqual([['arif'], ['1']]);
  });
  it('folds the free profiles for the Super Admin only', () => {
    wrap(<ProfilesCover data={data} foldFree />);
    expect(screen.queryByText('prof-1')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Show 2 free profiles' }));
    expect(screen.getByText('prof-1')).toBeTruthy();
    cleanup();
    wrap(<ProfilesCover data={data} />);
    expect(screen.getByText('prof-1')).toBeTruthy();
  });
  it('counts the teams and folds the people who are off, for the Super Admin only', () => {
    const teams = ['a', 'b', 'c', 'd'].map((id) => ({ teamId: id, name: `Team ${id}`, leads: true, members: [{ userId: `p-${id}`, name: `Person ${id}`, onShift: false }] }));
    const many = { ...data, teams } as unknown as BoardData;
    wrap(<ProfilesCover data={many} foldFree />);
    expect(screen.getByText('4 Sales teams')).toBeTruthy();
    expect(screen.queryByText('Person a')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Show 4 people off today' }));
    expect(screen.getByText('Person a')).toBeTruthy();
    cleanup();
    wrap(<ProfilesCover data={many} />);
    expect(screen.getByText('Team a, Team b, Team c, Team d')).toBeTruthy();
    expect(screen.getByText('Person a')).toBeTruthy();
  });
});
