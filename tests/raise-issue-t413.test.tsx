import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('next/navigation', () => ({
  useSearchParams: () => new URLSearchParams(),
  usePathname: () => '/issues',
  useRouter: () => ({ push: () => undefined, replace: () => undefined }),
}));
vi.mock('next/link', () => ({
  default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));
vi.mock('../src/lib/update-sheet/files', () => ({ uploadAttachment: vi.fn(async () => 'ISSUE_ATTACHMENT/u1/k-shot.png'), openAttachment: vi.fn() }));
vi.mock('../src/lib/auth/session', () => ({ useSession: () => ({ user: { id: 'u1' } }) }));
vi.mock('../src/lib/api', () => {
  const request = vi.fn();
  const requestFull = async (p: string) => {
    const r = await request(p);
    return r?.paged ?? { data: r, meta: null };
  };
  return { api: { request, requestFull }, ApiError: class extends Error {} };
});

import { api } from '../src/lib/api';
import { IssuesView } from '../src/components/work/issues-page';

const request = api.request as unknown as ReturnType<typeof vi.fn>;
const wrap = (ui: React.ReactNode) => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{ui}</QueryClientProvider>);
const person = { id: 'u', fullName: 'Nadia Rahman' };
const base = {
  reason: 'CLIENT_UNHAPPY',
  summary: 'Client is upset.',
  status: 'OPEN',
  version: 1,
  createdAt: new Date().toISOString(),
  raisedBy: person,
  resolvedBy: null,
  resolvedAt: null,
  canChangeStatus: true,
  statusChoices: ['WIP', 'RESOLVED'],
};
const normal = { ...base, id: 'i1', reasonLabel: 'Client unhappy', project: { id: 'p1', orderNumber: 'ORD-1', name: 'Harbor Bites', clientName: 'Harbor', profileName: 'X' } };
const off = {
  ...base,
  id: 'i2',
  reasonLabel: 'Deadline at risk',
  project: null,
  offPortal: true,
  serviceLine: { id: 'sl1', name: 'Custom' },
  clientName: 'mikara_shop',
  team: null,
  members: [],
  canAssignTeam: true,
  teamChoices: [{ id: 't1', name: 'Code Crafters', leadName: 'Rafi' }],
  canAssignMembers: false,
  memberChoices: [],
};
let role = 'SALES_MEMBER';
let items: unknown[] = [normal, off];
const access = () => (role === 'SUPER_ADMIN' ? { systemRole: 'SUPER_ADMIN', capabilities: {} } : { systemRole: 'USER', flowRole: role, capabilities: {} });

beforeEach(() => {
  role = 'SALES_MEMBER';
  items = [normal, off];
  request.mockReset();
  request.mockImplementation(async (url: string, opts?: { method?: string; body?: Record<string, unknown> }) => {
    if (url === '/auth/me/access') return access();
    if (url === '/work/me') return { sides: ['SALES'], readOnly: false, teams: [], profiles: [] };
    if (url.startsWith('/projects?search=')) return [{ id: 'p9', orderNumber: 'FO-91D2', clientUserId: 'mikara_shop', profileName: 'nova_studio', teamName: 'Code Crafters' }];
    if (url === '/issues/raise-options')
      return {
        serviceLines: [
          {
            id: 'sl1',
            name: 'Custom',
            managers: [
              { id: 'm1', fullName: 'Opu' },
              { id: 'm2', fullName: 'Fahim' },
            ],
          },
        ],
      };
    if (url === '/issues/i2/team') return { ...off, team: { id: 't1', name: 'Code Crafters', leadName: 'Rafi' }, canAssignTeam: false };
    if (url === '/issues/i2/members') return { ...off, members: [{ id: 'a', fullName: 'Asif' }], version: 2 };
    if (opts?.method === 'POST') return {};
    return { paged: { data: { counts: { open: items.length, resolved: 0 }, items }, meta: { page: 1, limit: 10, total: items.length, totalPage: 1 } } };
  });
});
afterEach(cleanup);

const addShot = async () => {
  fireEvent.click(screen.getByRole('radio', { name: 'Client may cancel' }));
  fireEvent.drop(document.querySelector('[data-issue-drop]') as HTMLElement, { dataTransfer: { files: [new File(['xy'], 'shot.png', { type: 'image/png' })] } });
  await screen.findByRole('button', { name: 'Remove shot.png' });
};

describe('Raise an issue on the Issues page (T-413)', () => {
  it('shows the button for Sales and the Super Admin only', async () => {
    wrap(<IssuesView />);
    expect(await screen.findByRole('button', { name: 'Raise an issue' })).toBeTruthy();
    cleanup();
    role = 'SUPER_ADMIN';
    wrap(<IssuesView />);
    expect(await screen.findByRole('button', { name: 'Raise an issue' })).toBeTruthy();
    cleanup();
    role = 'OPS_LEADER';
    wrap(<IssuesView />);
    await screen.findByRole('table', { name: 'Issues' });
    expect(screen.queryByRole('button', { name: 'Raise an issue' })).toBeNull();
  });

  it('search shows the Operation team, and the picked project raises on its endpoint', async () => {
    wrap(<IssuesView />);
    fireEvent.click(await screen.findByRole('button', { name: 'Raise an issue' }));
    fireEvent.change(screen.getByLabelText('Project'), { target: { value: 'mikara' } });
    const hit = await screen.findByText('Operation team: Code Crafters');
    fireEvent.click(hit.closest('button') as HTMLElement);
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText('Operation team: Code Crafters')).toBeTruthy();
    expect(within(dialog).getByRole('button', { name: 'Change' })).toBeTruthy();
    await addShot();
    fireEvent.click(screen.getByRole('button', { name: 'Raise issue' }));
    await waitFor(() => expect(request).toHaveBeenCalledWith('/work/projects/p9/issues', expect.objectContaining({ method: 'POST' })));
  });

  it('raises without a project for the service line managers', async () => {
    wrap(<IssuesView />);
    fireEvent.click(await screen.findByRole('button', { name: 'Raise an issue' }));
    fireEvent.click(screen.getByRole('button', { name: /Can.t find the project/ }));
    const select = await screen.findByLabelText(/Service line/);
    await waitFor(() => expect((select as HTMLSelectElement).disabled).toBe(false));
    fireEvent.change(select, { target: { value: 'sl1' } });
    expect(screen.getByText('Opu, Fahim (Custom managers) will get this issue.')).toBeTruthy();
    await addShot();
    const submit = screen.getByRole('button', { name: 'Raise issue' }) as HTMLButtonElement;
    expect(submit.disabled).toBe(true);
    fireEvent.change(screen.getByPlaceholderText("The client's name"), { target: { value: 'mikara_shop' } });
    expect(submit.disabled).toBe(false);
    fireEvent.click(submit);
    await waitFor(() =>
      expect(request).toHaveBeenCalledWith('/issues/without-project', {
        method: 'POST',
        body: expect.objectContaining({ serviceLineId: 'sl1', clientName: 'mikara_shop', reason: 'CLIENT_MAY_CANCEL' }),
      }),
    );
  });

  it('lists an issue without a project by its client name', async () => {
    wrap(<IssuesView />);
    const row = (await screen.findByText('mikara_shop')).closest('tr') as HTMLElement;
    expect(within(row).getByText('Not in portal')).toBeTruthy();
  });

  it('the Manager assigns a team to an issue without a project', async () => {
    wrap(<IssuesView />);
    fireEvent.click(await screen.findByRole('button', { name: 'Deadline at risk' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Not in portal')).toBeTruthy();
    expect(within(dialog).queryByText('Open order')).toBeNull();
    expect(within(dialog).getByText('No team has this issue yet.')).toBeTruthy();
    fireEvent.change(within(dialog).getByLabelText('Choose a team'), { target: { value: 't1' } });
    expect(within(dialog).getByRole('option', { name: 'Code Crafters (lead: Rafi)' })).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Assign team' }));
    await waitFor(() => expect(request).toHaveBeenCalledWith('/issues/i2/team', { method: 'POST', body: { teamId: 't1' } }));
    await waitFor(() => expect(screen.queryByText('No team has this issue yet.')).toBeNull());
  });

  it('the Leader assigns one or more members', async () => {
    items = [
      {
        ...off,
        team: { id: 't1', name: 'Code Crafters', leadName: 'Rafi' },
        canAssignTeam: false,
        canAssignMembers: true,
        memberChoices: [
          { id: 'a', fullName: 'Asif' },
          { id: 'b', fullName: 'Bina' },
        ],
      },
    ];
    wrap(<IssuesView />);
    fireEvent.click(await screen.findByRole('button', { name: 'Deadline at risk' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).queryByText('No team has this issue yet.')).toBeNull();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Asif' }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Bina' }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Assign 2 members' }));
    await waitFor(() => expect(request).toHaveBeenCalledWith('/issues/i2/members', { method: 'POST', body: { userIds: ['a', 'b'] } }));
  });

  it('keeps a normal project issue popup as before', async () => {
    wrap(<IssuesView />);
    fireEvent.click(await screen.findByRole('button', { name: 'Client unhappy' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Open order')).toBeTruthy();
    expect(within(dialog).getByRole('button', { name: 'Start work' })).toBeTruthy();
    expect(within(dialog).queryByText('Not in portal')).toBeNull();
    expect(within(dialog).queryByRole('button', { name: 'Assign team' })).toBeNull();
  });
});
