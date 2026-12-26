import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// T-225 / ADR 0048: the Profiles page (table, filters, bulk assign, Delete only when allowed) and the No team chip.

vi.mock('next/navigation', () => ({ useRouter: () => ({ replace: vi.fn(), push: vi.fn() }), usePathname: () => '/projects', useSearchParams: () => new URLSearchParams() }));

import { ProfilesPage } from '../src/components/profiles/profiles-page';
import { ProjectList } from '../src/components/projects/project-list';

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const ok = (data: unknown, meta?: unknown) => json(200, { success: true, data, meta });

type Call = { path: string; method: string; body: unknown };
let calls: Call[] = [];
let caps: Record<string, boolean> = {};
const ADMIN_OPTIONS = {
  teams: [{ id: 't1', name: 'Alpha' }, { id: 't2', name: 'Beta' }],
  moveTeams: [{ id: 't1', name: 'Alpha' }, { id: 't2', name: 'Beta' }],
  canAddWithoutTeam: true,
  canSetOpsTeam: true,
  unassigned: [{ id: 'p2', name: 'lonely fiverr', projectCount: 3 }],
};
let refuse = '';
let options: typeof ADMIN_OPTIONS = ADMIN_OPTIONS;
let added = { added: [{ id: 'p9', name: 'x' }], alreadyHere: [] as { id: string; name: string }[], alreadyAssigned: [] as { id: string; name: string; teamName: string }[], linkedProjects: 3 };

const ROWS = [
  { id: 'p1', name: 'app cake fiverr', aliases: ['app_cake'], team: { id: 't1', name: 'Alpha' }, projectCount: 4, createdAt: '2026-11-01T10:00:00Z', updatedAt: '2026-11-02T10:00:00Z', canDelete: false, canMove: true },
  { id: 'p2', name: 'lonely fiverr', aliases: [], team: null, projectCount: 0, createdAt: '2026-11-01T10:00:00Z', updatedAt: '2026-11-01T10:00:00Z', canDelete: true, canMove: true },
];

beforeEach(() => {
  calls = [];
  refuse = '';
  options = ADMIN_OPTIONS;
  added = { added: [{ id: 'p9', name: 'x' }], alreadyHere: [], alreadyAssigned: [], linkedProjects: 3 };
  caps = { canManageProfiles: true, canSeeNoTeamProjects: true };
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      const path = String(url).replace(/^https?:\/\/[^/]+(\/api\/v1)?/, '');
      const body = init?.body ? JSON.parse(String(init.body)) : undefined;
      const method = init?.method ?? 'GET';
      calls.push({ path, method, body });
      if (path === '/auth/me/access') return ok({ systemRole: 'USER', menu: [], toolPermissions: [], capabilities: caps });
      if (path === '/profiles/options') return ok(options);
      if (/^\/teams\/[^/]+\/profiles$/.test(path)) return refuse ? json(400, { success: false, message: refuse, errorSources: [] }) : ok(added);
      if (path.startsWith('/profiles/manage')) return ok(ROWS, { limit: 50, nextCursor: null });
      if (path.startsWith('/profiles/log')) return ok([], { limit: 20, nextCursor: null });
      if (path === '/profiles/assign') return ok({ moved: [{ id: 'p1' }, { id: 'p2' }], alreadyHere: [], linkedProjects: 3 });
      if (path === '/sync/status') return ok({ lastSyncAt: null });
      if (path.startsWith('/projects/counts')) return ok({ NRA: 0, WIP: 0, DELIVERED: 0, REVISION: 0, ISSUES: 0, CANCELLED: 0, MAINTENANCE: 0 });
      if (path.startsWith('/projects')) return ok([], { page: 1, limit: 20, total: 0, totalPage: 0 });
      return ok(null);
    }),
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const wrap = (ui: React.ReactNode) =>
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })}>{ui}</QueryClientProvider>);

/** ADR 0122: the options of a row's Sales team dropdown. */
const teamOptions = (name: string) => Array.from((screen.getByRole('combobox', { name: `Sales team for ${name}` }) as HTMLSelectElement).options).map((o) => o.textContent);

describe('ADR 0098 · Add profile', () => {
  it('offers the free KAM names, adds to the chosen team and reports the linked projects', async () => {
    wrap(<ProfilesPage />);
    await screen.findByText('app cake fiverr');
    fireEvent.click(screen.getByRole('button', { name: 'Add profile' }));
    const dialog = within(screen.getByRole('dialog'));
    fireEvent.click(dialog.getByRole('button', { name: /lonely fiverr/ }));
    // It exists already, so it needs a team.
    expect((dialog.getByRole('button', { name: 'Add profile' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(dialog.getByLabelText('Sales team'), { target: { value: 't2' } });
    fireEvent.click(dialog.getByRole('button', { name: 'Add profile' }));
    await waitFor(() => expect(calls.find((c) => c.method === 'POST')).toEqual({ path: '/teams/t2/profiles', method: 'POST', body: { names: 'lonely fiverr' } }));
    expect(await screen.findByText('lonely fiverr added to Beta. 3 projects linked.')).toBeTruthy();
  });

  it('offers a sheet name that is no profile yet, and shows why a name is refused', async () => {
    options = { ...ADMIN_OPTIONS, newInSheet: [{ name: 'brand_new', orderCount: 2 }] } as typeof ADMIN_OPTIONS;
    refuse = 'typo_fiverr is not in the KAM sheet.';
    wrap(<ProfilesPage />);
    await screen.findByText('app cake fiverr');
    fireEvent.click(screen.getByRole('button', { name: 'Add profile' }));
    const dialog = within(screen.getByRole('dialog'));
    fireEvent.change(dialog.getByLabelText('Profile name'), { target: { value: 'typo_fiverr' } });
    fireEvent.change(dialog.getByLabelText('Sales team'), { target: { value: 't1' } });
    fireEvent.click(dialog.getByRole('button', { name: 'Add profile' }));
    expect(await screen.findByText('typo_fiverr is not in the KAM sheet.')).toBeTruthy();
    refuse = '';
    fireEvent.change(dialog.getByLabelText('Profile name'), { target: { value: 'brand' } });
    fireEvent.click(dialog.getByRole('button', { name: /brand_new.*New, 2 orders/ }));
    fireEvent.click(dialog.getByRole('button', { name: 'Add profile' }));
    await waitFor(() => expect(calls.filter((c) => c.method === 'POST').at(-1)?.body).toEqual({ names: 'brand_new' }));
  });

  it('a Lead gets the own team only: no move, no bulk assign, no Unassigned filter', async () => {
    options = { teams: [{ id: 't1', name: 'Alpha' }], moveTeams: [], canAddWithoutTeam: false, canSetOpsTeam: false, unassigned: [] };
    wrap(<ProfilesPage />);
    await screen.findByText('app cake fiverr');
    await waitFor(() => expect((screen.getByRole('button', { name: 'Add profile' }) as HTMLButtonElement).disabled).toBe(false));
    expect(teamOptions('app cake fiverr')).toEqual(['Alpha', 'Remove from Alpha']);
    expect(screen.getByRole('button', { name: 'Edit app cake fiverr' })).toBeTruthy();
    expect(screen.queryByLabelText('Unassigned')).toBeNull();
    expect(screen.queryByLabelText('Select app cake fiverr')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Add profile' }));
    expect((within(screen.getByRole('dialog')).getByLabelText('Sales team') as HTMLSelectElement).value).toBe('t1');
  });
});

describe('Profiles page', () => {
  it('shows the table with aliases, team, projects and Unassigned', async () => {
    wrap(<ProfilesPage />);
    expect(await screen.findByText('app cake fiverr')).toBeTruthy();
    expect(screen.getByText(/Other KAM name: app_cake/)).toBeTruthy();
    expect(screen.getAllByText('Unassigned').length).toBeGreaterThan(0);
    expect(teamOptions('app cake fiverr')).toEqual(['Alpha', 'Beta', 'Remove from Alpha']);
  });

  it('sends the filters to the server', async () => {
    wrap(<ProfilesPage />);
    await screen.findByText('app cake fiverr');
    fireEvent.click(await screen.findByLabelText('Unassigned'));
    fireEvent.click(screen.getByLabelText('No projects'));
    await waitFor(() => expect(calls.some((c) => c.path.includes('unassigned=1') && c.path.includes('noProjects=1'))).toBe(true));
  });

  it('shows Delete only when the server allows it', async () => {
    wrap(<ProfilesPage />);
    await screen.findByText('app cake fiverr');
    expect(screen.queryByRole('button', { name: 'Delete app cake fiverr' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Delete lonely fiverr' })).toBeTruthy();
    expect(teamOptions('lonely fiverr')).toEqual(['Unassigned', 'Alpha', 'Beta']);
  });

  it('bulk assigns the selected profiles and reports the linked count', async () => {
    wrap(<ProfilesPage />);
    await screen.findByText('app cake fiverr');
    fireEvent.click(await screen.findByLabelText('Select app cake fiverr'));
    fireEvent.click(screen.getByLabelText('Select lonely fiverr'));
    fireEvent.change(screen.getByRole('combobox', { name: 'Assign to team' }), { target: { value: 't2' } });
    await waitFor(() => expect(calls.find((c) => c.path === '/profiles/assign')?.body).toEqual({ teamId: 't2', profileIds: ['p1', 'p2'] }));
    expect(await screen.findByText('Assigned 2, 3 projects linked')).toBeTruthy();
  });

  it('tells others they cannot open it', async () => {
    caps = {};
    wrap(<ProfilesPage />);
    expect(await screen.findByText('Only Super Admin, BDT and Sales Leads can open Profiles.')).toBeTruthy();
    expect(calls.some((c) => c.path.startsWith('/profiles/manage'))).toBe(false);
  });
});

describe('No team filter', () => {
  it('appears for allowed roles and asks for salesTeam=none', async () => {
    wrap(<ProjectList />);
    fireEvent.click(await screen.findByRole('button', { name: 'No team' }));
    await waitFor(() => expect(calls.some((c) => c.path.startsWith('/projects?') && c.path.includes('salesTeam=none'))).toBe(true));
  });

  it('is hidden for others', async () => {
    caps = {};
    wrap(<ProjectList />);
    await waitFor(() => expect(calls.some((c) => c.path === '/auth/me/access')).toBe(true));
    expect(screen.queryByRole('button', { name: 'No team' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'All projects' })).toBeNull();
  });
});
