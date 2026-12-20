import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, describe, expect, it } from 'vitest';
import { UserRow, type ListedUser } from '../src/components/users/user-row';
import type { OrgMe } from '../src/lib/org/org';

afterEach(cleanup);

const user: ListedUser = { id: 'u1', name: 'Max Member', employeeId: 'E2', designation: 'Developer', teamName: 'Alpha', departmentName: 'Ops' };

const NONE: OrgMe = {
  systemRole: 'USER',
  canInvite: true,
  canListUsers: true,
  canBlock: false,
  canGrantTools: false,
  canRestore: false,
  canEditDesignations: false,
};
const HEAD: OrgMe = { ...NONE, canBlock: true, canGrantTools: true };
const SUPER: OrgMe = { ...HEAD, systemRole: 'SUPER_ADMIN', canRestore: true, canEditDesignations: true };

const row = (me: OrgMe, view: 'ACTIVE' | 'BLOCKED' | 'DELETED', person: ListedUser = user) =>
  render(
    <QueryClientProvider client={new QueryClient()}>
      <table>
        <tbody>
          <UserRow user={person} view={view} me={me} />
        </tbody>
      </table>
    </QueryClientProvider>,
  );

describe('role and team', () => {
  it('names the service line of a Manager, who has no team', () => {
    row(NONE, 'ACTIVE', { ...user, designation: 'Operation Manager', teamName: null, serviceLineName: 'App Development', departmentName: 'Operation' });
    expect(screen.getByText('Operation Manager, App Development, Operation')).toBeTruthy();
  });
});

describe('user actions', () => {
  it('shows restore only to Super Admin', () => {
    row(HEAD, 'DELETED');
    expect(screen.queryByRole('button', { name: /^Actions/ })).toBeNull();
    cleanup();
    row(SUPER, 'DELETED');
    fireEvent.click(screen.getByRole('button', { name: /^Actions/ }));
    expect(screen.getByRole('menuitem', { name: 'Restore' })).toBeTruthy();
  });

  it('hides block, delete and tool permissions from a Team Leader', () => {
    row(NONE, 'ACTIVE');
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('asks to confirm before blocking', () => {
    row(HEAD, 'ACTIVE');
    fireEvent.click(screen.getByRole('button', { name: /^Actions/ }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Block' }));
    expect(screen.getByText(/Block Max Member\?/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Yes, block' })).toBeTruthy();
  });

  it('shows unblock for a blocked person', () => {
    row(HEAD, 'BLOCKED');
    fireEvent.click(screen.getByRole('button', { name: /^Actions/ }));
    expect(screen.getByRole('menuitem', { name: 'Unblock' })).toBeTruthy();
    expect(screen.queryByRole('menuitem', { name: 'Block' })).toBeNull();
  });

  it('shows no email, phone or photo', () => {
    row(HEAD, 'ACTIVE');
    expect(screen.queryByRole('img')).toBeNull();
    expect(screen.getByText('Developer, Alpha, Ops')).toBeTruthy();
  });
});
