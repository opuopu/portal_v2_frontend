import { cleanup, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, describe, expect, it } from 'vitest';
import { UnitCard } from '../src/components/team/org-tree';
import type { OrgMe, OrgUnitNode } from '../src/lib/org/org';

afterEach(cleanup);

const unit: OrgUnitNode = {
  id: 't1',
  name: 'Team Alpha',
  type: 'TEAM',
  departmentKind: 'OPERATION',
  parentId: 's1',
  isActive: true,
  canManage: true,
  members: [
    { membershipId: 'm1', userId: 'u1', name: 'Lena Lead', employeeId: 'E1', designation: 'Developer', position: 'HEAD' },
    { membershipId: 'm2', userId: 'u2', name: 'Max Member', employeeId: 'E2', designation: null, position: 'MEMBER' },
  ],
};

const TEAM_LEADER: OrgMe = {
  systemRole: 'USER',
  canInvite: true,
  canListUsers: true,
  canBlock: false,
  canGrantTools: false,
  canRestore: false,
  canEditDesignations: false,
};

const show = (me: OrgMe) =>
  render(
    <QueryClientProvider client={new QueryClient()}>
      <UnitCard unit={unit} me={me} />
    </QueryClientProvider>,
  );

describe('team unit actions', () => {
  it('shows add member to a Team Leader but not block or grant', () => {
    show(TEAM_LEADER);
    expect(screen.getByRole('button', { name: 'Add member' })).toBeTruthy();
    expect(screen.queryByText(/manage access/i)).toBeNull();
    expect(screen.queryByText(/block/i)).toBeNull();
    expect(screen.queryByText(/tool permission/i)).toBeNull();
  });

  it('shows the Leader first with designations, and the access link only when the caller can block or grant', () => {
    show({ ...TEAM_LEADER, canBlock: true, canGrantTools: true });
    const rows = screen.getAllByRole('listitem');
    expect(rows[0].textContent).toContain('Lena Lead');
    expect(rows[0].textContent).toContain('Leader · Developer');
    expect(screen.getAllByText('Manage access')).toHaveLength(2);
  });
});
