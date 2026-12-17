import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../src/lib/api', () => ({
  api: { request: vi.fn() },
  ApiError: class extends Error {},
}));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock('next/link', () => ({ default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => <a href={href} {...rest}>{children}</a> }));

import { UnitCard } from '../src/components/team/org-tree';
import { TeamStructure } from '../src/components/team/team-structure';
import { AddUnit } from '../src/components/team/unit-actions';
import { api } from '../src/lib/api';
import type { OrgMe, OrgUnitNode } from '../src/lib/org/org';

const request = api.request as unknown as ReturnType<typeof vi.fn>;

const ME: OrgMe = { systemRole: 'USER', canInvite: true, canListUsers: true, canBlock: false, canGrantTools: false, canRestore: false, canEditDesignations: false };

const unit = (over: Partial<OrgUnitNode> = {}): OrgUnitNode => ({
  id: 't1',
  name: 'Team Alpha',
  type: 'TEAM',
  departmentKind: 'OPERATION',
  parentId: 's1',
  isActive: true,
  canManage: true,
  members: [
    { membershipId: 'm1', userId: 'u1', name: 'Lena Lead', employeeId: 'E1', designation: null, position: 'HEAD' },
    { membershipId: 'm2', userId: 'u2', name: 'Max Member', employeeId: 'E2', designation: null, position: 'MEMBER' },
  ],
  ...over,
});
const OTHER: OrgUnitNode = unit({ id: 't2', name: 'Team Beta', members: [] });

const show = (u: OrgUnitNode, others: OrgUnitNode[] = []) =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <UnitCard unit={u} me={ME} otherTeams={others} />
    </QueryClientProvider>,
  );

beforeEach(() => {
  request.mockReset();
  request.mockResolvedValue({});
});
afterEach(cleanup);

// T-321: unit actions live in the unit's menu, member actions in the member's menu.
const unitMenu = (name = 'Team Alpha') => fireEvent.click(screen.getByRole('button', { name: `Actions for ${name}` }));
const memberMenu = (name = 'Max Member') => fireEvent.click(screen.getByRole('button', { name: `Actions for ${name}` }));
const item = (name: string) => screen.getByRole('menuitem', { name });

describe('names on screen', () => {
  it('calls the head of a team the Leader, of a sub-department the Manager, and the units by their new names', () => {
    show(unit());
    expect(screen.getByText('Leader')).toBeTruthy();
    expect(screen.getByText('Team')).toBeTruthy();
    cleanup();
    show(unit({ type: 'SERVICE_LINE', name: 'Web', members: [{ membershipId: 'm9', userId: 'u9', name: 'Mona Manager', employeeId: 'E9', designation: null, position: 'HEAD' }] }));
    expect(screen.getByText('Manager')).toBeTruthy();
    expect(screen.getByText('Sub-department')).toBeTruthy();
  });
});

describe('controls follow the flags', () => {
  it('shows no structure control when no flag is set', () => {
    show(unit());
    unitMenu();
    for (const name of ['Rename', 'Close team', 'Add team', 'Add sub-department', 'Change Team Lead']) expect(screen.queryByRole('menuitem', { name })).toBeNull();
    // No member action at all, so no member menu.
    expect(screen.queryByRole('button', { name: 'Actions for Max Member' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Actions for Lena Lead' })).toBeNull();
  });

  it('a Manager sees add team, rename, close, make Leader, remove and move on their teams', () => {
    show(unit({ canEdit: true, canAppointHead: true, canRemoveMembers: true }), [OTHER]);
    unitMenu();
    expect(item('Rename')).toBeTruthy();
    expect(item('Close team')).toBeTruthy();
    memberMenu('Lena Lead');
    memberMenu();
    expect(item('Make Leader')).toBeTruthy(); // only for the member, not the Leader
    expect(screen.getAllByRole('menuitem', { name: 'Remove from team' })).toHaveLength(2);
    fireEvent.click(item('Move to another team'));
    expect(screen.getByLabelText('Move Max Member to another team')).toBeTruthy();
  });

  it('a sub-department shows Add team; a department shows Add sub-department', () => {
    show(unit({ type: 'SERVICE_LINE', canAddTeam: true }));
    unitMenu();
    expect(item('Add team')).toBeTruthy();
    expect(item('Create team with a Lead')).toBeTruthy();
    fireEvent.click(item('Add team'));
    expect(screen.getByLabelText('Name')).toBeTruthy();
    cleanup();
    show(unit({ type: 'DEPARTMENT', departmentKind: 'SALES', canAddSubDepartment: true }));
    unitMenu();
    expect(item('Add sub-department')).toBeTruthy();
  });
});

describe('actions send the right request', () => {
  it('makes a member the Leader', async () => {
    show(unit({ canAppointHead: true }));
    memberMenu();
    fireEvent.click(item('Make Leader'));
    await waitFor(() => expect(request).toHaveBeenCalledWith('/memberships/m2', { method: 'PATCH', body: { position: 'HEAD' } }));
  });

  it('asks once before removing, then removes', async () => {
    show(unit({ canRemoveMembers: true }));
    memberMenu();
    fireEvent.click(item('Remove from team'));
    expect(request).not.toHaveBeenCalledWith('/memberships/m2', expect.anything()); // the menu item only asks
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Remove' }));
    await waitFor(() => expect(request).toHaveBeenCalledWith('/memberships/m2', { method: 'DELETE' }));
  });

  it('moves a member to another team', async () => {
    show(unit({ canRemoveMembers: true }), [OTHER]);
    memberMenu();
    fireEvent.click(item('Move to another team'));
    fireEvent.change(screen.getByLabelText('Move Max Member to another team'), { target: { value: 't2' } });
    fireEvent.click(screen.getByRole('button', { name: 'Move' }));
    await waitFor(() => expect(request).toHaveBeenCalledWith('/memberships/m2/move', { method: 'POST', body: { unitId: 't2' } }));
  });

  it('renames and closes a unit', async () => {
    show(unit({ canEdit: true }));
    unitMenu();
    fireEvent.click(item('Rename'));
    fireEvent.change(screen.getByLabelText('New name'), { target: { value: 'Team Omega' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(request).toHaveBeenCalledWith('/org-units/t1', { method: 'PATCH', body: { name: 'Team Omega' } }));
    cleanup();
    show(unit({ canEdit: true }));
    unitMenu();
    fireEvent.click(item('Close team'));
    fireEvent.click(screen.getByRole('button', { name: 'Close it' }));
    await waitFor(() => expect(request).toHaveBeenCalledWith('/org-units/t1/close', { method: 'POST' }));
  });

  it('adds a team under a sub-department and a department with its kind', async () => {
    render(
      <QueryClientProvider client={new QueryClient()}>
        <AddUnit type="TEAM" parentId="sl1" parentName="Web" />
      </QueryClientProvider>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Add team' }));
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Team Gamma' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));
    await waitFor(() => expect(request).toHaveBeenCalledWith('/org-units', { method: 'POST', body: { type: 'TEAM', name: 'Team Gamma', parentId: 'sl1' } }));
    cleanup();
    request.mockClear();
    render(
      <QueryClientProvider client={new QueryClient()}>
        <AddUnit type="DEPARTMENT" kinds={['BDT']} />
      </QueryClientProvider>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Add department' }));
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Business Dev' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));
    await waitFor(() => expect(request).toHaveBeenCalledWith('/org-units', { method: 'POST', body: { type: 'DEPARTMENT', name: 'Business Dev', departmentKind: 'BDT' } }));
  });

  it('shows the reason when the server refuses', async () => {
    request.mockRejectedValue(new Error('x'));
    show(unit({ canAppointHead: true }));
    memberMenu();
    fireEvent.click(item('Make Leader'));
    expect(await screen.findByRole('alert')).toBeTruthy();
  });
});

// T-323: no tree. One searchable unit picker on top, the selected unit below at full width.
describe('unit picker', () => {
  const DEPT = unit({ id: 'd1', name: 'Operations', type: 'DEPARTMENT', parentId: null, members: [] });
  const LINE = unit({ id: 's1', name: 'Web', type: 'SERVICE_LINE', parentId: 'd1', members: [{ membershipId: 'm9', userId: 'u9', name: 'Mona Manager', employeeId: 'E9', designation: null, position: 'HEAD' }] });
  const BETA = unit({ id: 't2', name: 'Team Beta', members: [{ membershipId: 'm5', userId: 'u5', name: 'Bea Builder', employeeId: 'E5', designation: null, position: 'MEMBER' }] });
  const structure = (units: OrgUnitNode[], initialUnit?: string) =>
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <TeamStructure data={{ me: ME, units }} initialUnit={initialUnit} />
      </QueryClientProvider>,
    );
  const openPicker = () => fireEvent.click(screen.getByRole('button', { name: /Change unit/ }));

  it('lists units grouped by department with lead and member count, and opens the one picked', () => {
    structure([DEPT, LINE, unit(), BETA]);
    expect(screen.queryByRole('complementary')).toBeNull(); // the tree column is gone
    expect(screen.getByRole('region', { name: 'Team Alpha' })).toBeTruthy(); // the first team the caller manages
    openPicker();
    const names = screen.getAllByRole('option').map((o) => o.textContent);
    expect(names).toEqual(['Operations4 members', 'WebMona Manager · 4 members', 'Team AlphaLena Lead · 2 members', 'Team Beta1 member']);
    fireEvent.click(screen.getByRole('option', { name: /Team Beta/ }));
    expect(screen.getByRole('region', { name: 'Team Beta' })).toBeTruthy();
    expect(screen.queryByRole('listbox')).toBeNull();
  });

  it('searches units and people', () => {
    structure([DEPT, LINE, unit(), BETA]);
    openPicker();
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'bea' } });
    expect(screen.queryByRole('option', { name: /Team Alpha/ })).toBeNull();
    fireEvent.click(screen.getByRole('option', { name: /Bea Builder/ }));
    expect(screen.getByRole('region', { name: 'Team Beta' })).toBeTruthy();
    openPicker();
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'zzz' } });
    expect(screen.getByText('No team or person matches.')).toBeTruthy();
  });

  it('opens on the unit a link asks for', () => {
    structure([DEPT, LINE, unit(), BETA], 't2');
    expect(screen.getByRole('region', { name: 'Team Beta' })).toBeTruthy();
  });

  it('shows no picker to someone who sees one team', () => {
    structure([unit()]);
    expect(screen.queryByRole('button', { name: /Change unit/ })).toBeNull();
    expect(screen.getByRole('region', { name: 'Team Alpha' })).toBeTruthy();
  });

  it('shows only the list: no Chart view (client, 2026-12-10)', () => {
    structure([DEPT, LINE, unit(), BETA]);
    expect(screen.queryByRole('tab', { name: 'Chart' })).toBeNull();
    expect(screen.getByRole('button', { name: /Change unit/ })).toBeTruthy();
  });
});

describe("a Lead's own team, sent without its department (ADR 0099)", () => {
  const open = (over: Partial<OrgUnitNode>) =>
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <TeamStructure data={{ me: ME, units: [unit({ departmentKind: null, parentId: null, ...over })], superAdmins: [] }} />
      </QueryClientProvider>,
    );

  it('shows Backup on an Operation team and Profiles on a Sales team', () => {
    open({ side: 'OPERATION' });
    expect(screen.getByRole('tab', { name: 'Backup' })).toBeTruthy();
    expect(screen.queryByRole('tab', { name: 'Profiles' })).toBeNull();
    cleanup();
    open({ side: 'SALES', canEditProfiles: true });
    expect(screen.getByRole('tab', { name: 'Profiles' })).toBeTruthy();
    expect(screen.queryByRole('tab', { name: 'Backup' })).toBeNull();
  });

  it('shows neither to someone who does not lead the team', () => {
    open({ side: 'OPERATION', canManage: false });
    expect(screen.queryByRole('tab', { name: 'Backup' })).toBeNull();
  });
});
