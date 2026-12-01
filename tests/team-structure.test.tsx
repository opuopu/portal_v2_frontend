import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../src/lib/api', () => ({
  api: { request: vi.fn() },
  ApiError: class extends Error {},
}));
vi.mock('next/link', () => ({ default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => <a href={href} {...rest}>{children}</a> }));

import { UnitCard } from '../src/components/team/org-tree';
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
    for (const name of ['Rename', 'Close', 'Remove', 'Add team', 'Add sub-department', 'Make Leader']) expect(screen.queryByRole('button', { name })).toBeNull();
  });

  it('a Manager sees add team, rename, close, make Leader, remove and move on their teams', () => {
    show(unit({ canEdit: true, canAppointHead: true, canRemoveMembers: true }), [OTHER]);
    expect(screen.getByRole('button', { name: 'Rename' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Close' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Make Leader' })).toBeTruthy(); // only for the member, not the Leader
    expect(screen.getAllByRole('button', { name: 'Remove' })).toHaveLength(2);
    expect(screen.getByLabelText('Move Max Member to another team')).toBeTruthy();
  });

  it('a sub-department shows Add team; a department shows Add sub-department', () => {
    show(unit({ type: 'SERVICE_LINE', canAddTeam: true }));
    expect(screen.getByRole('button', { name: 'Add team' })).toBeTruthy();
    cleanup();
    show(unit({ type: 'DEPARTMENT', departmentKind: 'SALES', canAddSubDepartment: true }));
    expect(screen.getByRole('button', { name: 'Add sub-department' })).toBeTruthy();
  });
});

describe('actions send the right request', () => {
  it('makes a member the Leader', async () => {
    show(unit({ canAppointHead: true }));
    fireEvent.click(screen.getByRole('button', { name: 'Make Leader' }));
    await waitFor(() => expect(request).toHaveBeenCalledWith('/memberships/m2', { method: 'PATCH', body: { position: 'HEAD' } }));
  });

  it('asks once before removing, then removes', async () => {
    show(unit({ canRemoveMembers: true }));
    const row = screen.getByText('Max Member').closest('li')!;
    fireEvent.click(within(row).getByRole('button', { name: 'Remove' }));
    expect(request).not.toHaveBeenCalledWith('/memberships/m2', expect.anything()); // the first click only asks
    fireEvent.click(within(row).getByRole('button', { name: 'Remove' }));
    await waitFor(() => expect(request).toHaveBeenCalledWith('/memberships/m2', { method: 'DELETE' }));
  });

  it('moves a member to another team', async () => {
    show(unit({ canRemoveMembers: true }), [OTHER]);
    fireEvent.change(screen.getByLabelText('Move Max Member to another team'), { target: { value: 't2' } });
    fireEvent.click(screen.getByRole('button', { name: 'Move' }));
    await waitFor(() => expect(request).toHaveBeenCalledWith('/memberships/m2/move', { method: 'POST', body: { unitId: 't2' } }));
  });

  it('renames and closes a unit', async () => {
    show(unit({ canEdit: true }));
    fireEvent.click(screen.getByRole('button', { name: 'Rename' }));
    fireEvent.change(screen.getByLabelText('New name'), { target: { value: 'Team Omega' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(request).toHaveBeenCalledWith('/org-units/t1', { method: 'PATCH', body: { name: 'Team Omega' } }));
    cleanup();
    show(unit({ canEdit: true }));
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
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
    fireEvent.click(screen.getByRole('button', { name: 'Make Leader' }));
    expect(await screen.findByRole('alert')).toBeTruthy();
  });
});
