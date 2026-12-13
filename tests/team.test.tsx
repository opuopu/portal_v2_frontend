import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, describe, expect, it, vi } from 'vitest';

const push = vi.fn();
vi.mock('next/navigation', () => ({ useRouter: () => ({ push }) }));
vi.mock('../src/lib/api', () => ({
  api: { request: vi.fn().mockResolvedValue(null) },
  ApiError: class extends Error {},
}));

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
    const rows = screen.getAllByRole('row').slice(1); // the first row is the table heading
    expect(rows[0].textContent).toContain('Lena Lead');
    expect(rows[0].textContent).toContain('Developer');
    expect(rows[0].textContent).toContain('Leader');
    // T-321: the access link is now an item in each member's menu.
    const menus = screen.getAllByRole('button', { name: /^Actions for (Lena Lead|Max Member)$/ });
    expect(menus).toHaveLength(2);
    fireEvent.click(menus[1]);
    fireEvent.click(screen.getByRole('menuitem', { name: 'Manage access' }));
    expect(push).toHaveBeenCalledWith('/users?q=E2');
  });
});
