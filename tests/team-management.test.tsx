import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const replace = vi.fn();
vi.mock('next/navigation', () => ({ useRouter: () => ({ replace, push: vi.fn() }) }));

import { AuthGate } from '../src/components/auth-gate';
import { MyTeam } from '../src/components/team/my-team';
import { createApiClient } from '../src/lib/api/client';
import { SessionProvider } from '../src/lib/auth/session';
import type { OrgTreeData, OrgUnitNode } from '../src/lib/org/org';

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const ok = (data: unknown) => json(200, { success: true, data });

type Call = { path: string; method: string; body: unknown };
let calls: Call[] = [];
let routes: (path: string, method: string, body: unknown) => Response;

beforeEach(() => {
  calls = [];
  routes = () => ok(null);
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      const path = String(url).replace(/^https?:\/\/[^/]+(\/api\/v1)?/, '');
      const body = init?.body ? JSON.parse(String(init.body)) : undefined;
      const method = init?.method ?? 'GET';
      calls.push({ path, method, body });
      return routes(path, method, body);
    }),
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const team = (over: Partial<OrgUnitNode> = {}, lead = false): OrgUnitNode => ({
  id: 't1',
  name: 'Alpha',
  type: 'TEAM',
  departmentKind: 'SALES',
  parentId: 'd1',
  isActive: true,
  canManage: true,
  canChangeLead: false,
  canEditProfiles: true,
  members: [
    { membershipId: 'm1', userId: 'u1', name: 'Lena Lead', employeeId: 'E1', designation: null, position: 'HEAD', status: 'ACTIVE', canManage: lead },
    { membershipId: 'm2', userId: 'u2', name: 'Mia Member', employeeId: 'E2', designation: null, position: 'MEMBER', status: 'MUST_CHANGE_PASSWORD', mustChangePassword: true, lastLoginAt: null, canManage: true },
    { membershipId: 'm3', userId: 'u3', name: 'Ben Blocked', employeeId: 'E3', designation: null, position: 'MEMBER', status: 'BLOCKED', canManage: true },
  ],
  ...over,
});
const tree = (t: OrgUnitNode, role = 'USER'): OrgTreeData => ({
  me: { systemRole: role, canInvite: false, canListUsers: false, canBlock: true, canGrantTools: false, canRestore: false, canEditDesignations: false },
  units: [t],
});
const renderTeam = (data: OrgTreeData) => {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MyTeam data={data} />
    </QueryClientProvider>,
  );
};

describe('members list', () => {
  it('shows status labels and hides actions on the Lead for a non Super Admin', () => {
    renderTeam(tree(team()));
    expect(screen.getByText('Must change password')).toBeTruthy();
    expect(screen.getByText('Blocked')).toBeTruthy();
    // T-321: one menu per member. The Lead's holds only the access link, the others the account actions too.
    const menus = screen.getAllByRole('button', { name: /^Actions for (Lena Lead|Mia Member|Ben Blocked)$/ });
    expect(menus).toHaveLength(3);
    fireEvent.click(screen.getByRole('button', { name: 'Actions for Lena Lead' }));
    expect(screen.getByRole('menuitem', { name: 'Manage access' })).toBeTruthy();
    for (const name of ['Reset password', 'Block', 'Unblock', 'Permanently delete']) expect(screen.queryByRole('menuitem', { name })).toBeNull();
    menus.forEach((m) => fireEvent.click(m));
    expect(screen.getByRole('menuitem', { name: 'Unblock' })).toBeTruthy();
    expect(screen.getAllByRole('menuitem', { name: 'Reset password' })).toHaveLength(2);
    fireEvent.click(screen.getByRole('button', { name: 'Actions for Alpha' }));
    expect(screen.queryByRole('menuitem', { name: 'Change Team Lead' })).toBeNull();
  });

  it('Super Admin may act on the Lead and sees Change Team Lead when the tree allows it', () => {
    renderTeam(tree(team({ canChangeLead: true }, true), 'SUPER_ADMIN'));
    const menus = screen.getAllByRole('button', { name: /^Actions for (Lena Lead|Mia Member|Ben Blocked)$/ });
    menus.forEach((m) => fireEvent.click(m));
    expect(screen.getAllByRole('menuitem', { name: 'Reset password' })).toHaveLength(3);
    fireEvent.click(screen.getByRole('button', { name: 'Actions for Alpha' }));
    expect(screen.getByRole('menuitem', { name: 'Change Team Lead' })).toBeTruthy();
  });

  it('offers Add Team Lead on a team with no Lead, and searches that team\'s own members', async () => {
    routes = (path) => (path.startsWith('/memberships/candidates') ? ok([{ id: 'u2', employeeId: 'E2', fullName: 'Mia Member' }]) : ok(null));
    const noLead = team({ canChangeLead: true, members: team().members.filter((m) => m.position !== 'HEAD') }, true);
    renderTeam(tree(noLead, 'SUPER_ADMIN'));
    fireEvent.click(screen.getByRole('button', { name: 'Add Team Lead' }));
    expect(screen.getByText('Add a Lead to Alpha')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Team Lead (name or employee ID)'), { target: { value: 'E2' } });
    fireEvent.click(await screen.findByRole('button', { name: /^Mia Member\s?E2$/ }));
    expect(calls.some((c) => c.path.startsWith('/memberships/candidates?q=E2&teamId=t1'))).toBe(true);
    expect((screen.getByRole('button', { name: 'Make Lead' }) as HTMLButtonElement).disabled).toBe(false);
  });

  it('adds a member and shows the one-time password', async () => {
    routes = (path, method) =>
      path === '/teams/t1/members' && method === 'POST'
        ? json(201, { success: true, data: { user: { fullName: 'Nia New' }, temporaryPassword: 'Tmp#Pass12345', tempPasswordExpiresAt: '2026-12-06T00:00:00Z' } })
        : ok([]);
    renderTeam(tree(team()));
    fireEvent.click(screen.getByRole('button', { name: 'Add member' }));
    fireEvent.change(screen.getByLabelText('Full name'), { target: { value: 'Nia New' } });
    fireEvent.change(screen.getByLabelText(/^Email/), { target: { value: 'nia@x.com' } });
    fireEvent.change(screen.getByLabelText('Employee ID'), { target: { value: 'E9' } });
    fireEvent.submit(screen.getByLabelText('Full name').closest('form')!);
    await screen.findByText('Tmp#Pass12345');
    expect(screen.getByText(/Share this temporary password with Nia New\. It won.t be shown again\./)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Copy' })).toBeTruthy();
    expect(calls.find((c) => c.path === '/teams/t1/members')?.body).toEqual({ fullName: 'Nia New', email: 'nia@x.com', employeeId: 'E9' });
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    expect(screen.queryByText('Tmp#Pass12345')).toBeNull();
  });

  it('asks before a permanent delete with the exact text, then purges', async () => {
    renderTeam(tree(team()));
    fireEvent.click(screen.getByRole('button', { name: 'Actions for Mia Member' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Permanently delete' }));
    expect(screen.getByText(/Permanently delete Mia Member\? Their history stays as .Deleted user.\. This can.t be undone\./)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Delete permanently' }));
    await waitFor(() => expect(calls.some((c) => c.path === '/users/u2/purge' && c.method === 'POST')).toBe(true));
  });
});

describe('sales profiles', () => {
  const profiles = [{ id: 'p1', name: 'Acme Co', isActive: true, stationId: null }];
  const setup = (canMove: boolean) => {
    routes = (path, method) => {
      if (path === '/teams/t1/profiles' && method === 'GET') return ok(profiles);
      if (path === '/teams/t1/profiles' && method === 'POST') return ok({ added: 1, alreadyAssigned: [{ id: 'p9', name: 'Zed', teamName: 'Beta' }], alreadyHere: 0 });
      return ok(null);
    };
    renderTeam(tree(team({ canMoveProfiles: canMove })));
    fireEvent.click(screen.getByRole('tab', { name: 'Profiles' })); // T-321: profiles are a tab of the team panel
  };

  it('removes a profile after the confirm text', async () => {
    setup(false);
    await screen.findByText('Acme Co');
    fireEvent.click(screen.getByRole('button', { name: 'Remove Acme Co from Alpha' }));
    expect(screen.getByText('Remove Acme Co from Alpha? Its projects will no longer show for this team.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Remove' }));
    await waitFor(() => expect(calls.some((c) => c.path === '/teams/t1/profiles/p1' && c.method === 'DELETE')).toBe(true));
  });

  it('lists names already assigned and offers Move here only to managers', async () => {
    setup(false);
    await screen.findByText('Acme Co');
    fireEvent.change(screen.getByLabelText('Add profiles'), { target: { value: 'Zed, Acme' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add profiles' }));
    await screen.findByText('In another team');
    expect(screen.getByText(/is on Beta/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Move here' })).toBeNull();
    cleanup();
    setup(true);
    await screen.findByText('Acme Co');
    fireEvent.change(screen.getByLabelText('Add profiles'), { target: { value: 'Zed' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add profiles' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Move here' }));
    await waitFor(() => expect(calls.some((c) => c.path === '/teams/t1/profiles/move')).toBe(true));
  });
});

describe('first-login password gate', () => {
  const clientWith = (handler: (path: string) => Response) =>
    createApiClient({
      baseUrl: 'http://api.test',
      fetchImpl: (async (url: RequestInfo | URL) => handler(String(url).replace('http://api.test', ''))) as typeof fetch,
    });

  it('shows only the set-password screen while flagged, then the app', async () => {
    let flagged = true;
    const client = clientWith((path) => {
      if (path === '/auth/refresh') return ok({ accessToken: 't' });
      if (path === '/auth/me') return ok({ id: 'u1', name: 'Rina', employeeId: 'E1', mustChangePassword: flagged });
      if (path === '/auth/password/first') {
        flagged = false;
        return ok({ accessToken: 't2' });
      }
      return ok(null);
    });
    render(
      <SessionProvider client={client}>
        <AuthGate>
          <p>the app</p>
        </AuthGate>
      </SessionProvider>,
    );
    await screen.findByText('Set your new password');
    expect(screen.queryByText('the app')).toBeNull();
    fireEvent.change(screen.getByLabelText('New password'), { target: { value: 'Brand-new-pass1' } });
    fireEvent.change(screen.getByLabelText('Confirm new password'), { target: { value: 'Brand-new-pass1' } });
    fireEvent.click(screen.getByRole('button', { name: 'Set password' }));
    await screen.findByText('the app');
  });

  it('also gates on a 403 MUST_CHANGE_PASSWORD from any call', async () => {
    const client = clientWith((path) => {
      if (path === '/auth/refresh') return ok({ accessToken: 't' });
      if (path === '/auth/me') return ok({ id: 'u1', name: 'Rina', employeeId: 'E1' });
      return json(403, { success: false, message: 'Set a new password', code: 'MUST_CHANGE_PASSWORD' });
    });
    function Probe() {
      return <button onClick={() => void client.request('/projects').catch(() => undefined)}>go</button>;
    }
    render(
      <SessionProvider client={client}>
        <AuthGate>
          <Probe />
        </AuthGate>
      </SessionProvider>,
    );
    fireEvent.click(await screen.findByText('go'));
    await screen.findByText('Set your new password');
  });
});
