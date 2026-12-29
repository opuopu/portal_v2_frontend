import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// Direct Clients > Access: team and role filters in the URL, unsaved ticks across pages, header ticks for everyone matching.

const nav = vi.hoisted(() => ({ params: new URLSearchParams(), replace: vi.fn() }));
const { request, requestFull } = vi.hoisted(() => ({ request: vi.fn(), requestFull: vi.fn() }));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: nav.replace }),
  usePathname: () => '/direct-clients/access',
  useSearchParams: () => nav.params,
}));
vi.mock('../src/lib/api', async () => {
  const { ApiError } = await vi.importActual<typeof import('../src/lib/api/client')>('../src/lib/api/client');
  return { ApiError, api: { request, requestFull } };
});

import { AccessPage } from '../src/components/direct-clients/access-page';

const me = {
  roles: ['SUPER_ADMIN'],
  access: { useChats: true, manageClients: true, automation: true },
  nav: { chats: true, clients: true, automation: true, access: true, settings: true, topLevelTab: false },
  unread: 0,
};
const off = { useChats: false, manageClients: false, automation: false };
const person = (userId: string, name: string, flags = off) => ({ kind: 'person', userId, name, role: 'Sales member', ...flags });
const salesFilters = {
  tab: 'sales',
  teams: [
    { id: 's1', name: 'Custom Sales Team' },
    { id: 's2', name: 'BDT Team' },
  ],
  groups: [],
  roles: [
    { value: 'SALES_LEADER', label: 'Sales Leader' },
    { value: 'SALES_MEMBER', label: 'Sales member' },
  ],
};
const opsFilters = {
  tab: 'operations',
  teams: [],
  groups: [
    { label: 'Opu', teams: [{ id: 'o1', name: 'Code Crafters' }] },
    { label: 'Fahim', teams: [{ id: 'o2', name: 'Pixel Works' }] },
  ],
  roles: [
    { value: 'OPS_MANAGER', label: 'Ops Manager' },
    { value: 'TEAM_LEADER', label: 'Team Leader' },
    { value: 'OPS_MEMBER', label: 'Member' },
  ],
};

const queryOf = (url: string) => Object.fromEntries(new URL(url, 'http://x').searchParams);
const lastList = () => queryOf(requestFull.mock.calls.at(-1)![0]);
const puts = () => request.mock.calls.filter((c) => c[1]?.method === 'PUT').map((c) => c[1].body.changes);

beforeEach(() => {
  nav.params = new URLSearchParams();
  nav.replace.mockReset();
  request.mockReset().mockImplementation(async (url: string, opts?: { method?: string; body?: { changes: unknown[] } }) => {
    if (url === '/direct-clients/me') return me;
    if (url === '/direct-clients/access/filters?tab=sales') return salesFilters;
    if (url === '/direct-clients/access/filters?tab=operations') return opsFilters;
    if (url.startsWith('/direct-clients/access/all')) {
      return {
        total: 3,
        truncated: false,
        items: [
          { userId: 'p1', name: 'Lina Begum', ...off },
          { userId: 'p2', name: 'Mitu Akter', ...off, useChats: true },
          { userId: 'p3', name: 'Shakil Khan', ...off },
        ],
      };
    }
    if (opts?.method === 'PUT') return { saved: opts.body!.changes.length };
    throw new Error(`unexpected ${url}`);
  });
  requestFull.mockReset().mockImplementation(async (url: string) => {
    const q = queryOf(url);
    const page = Number(q.page);
    const data =
      page === 2
        ? [{ kind: 'group', teamId: 's1', teamName: 'Custom Sales Team' }, person('p3', 'Shakil Khan')]
        : [{ kind: 'group', teamId: 's1', teamName: 'Custom Sales Team' }, person('p1', 'Lina Begum'), person('p2', 'Mitu Akter', { ...off, useChats: true })];
    return { data, meta: { page, limit: 25, total: 27, totalPage: 2 } };
  });
});
afterEach(cleanup);

const wrap = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <a href="/direct-clients/chats">Chats</a>
      <AccessPage />
    </QueryClientProvider>,
  );

describe('Access filters', () => {
  it('filters the Sales tab by team and role, on the server and in the URL', async () => {
    wrap();
    await screen.findByText('Lina Begum');
    const team = screen.getByRole('combobox', { name: 'Team' }) as HTMLSelectElement;
    await screen.findByRole('option', { name: 'Custom Sales Team' });
    expect(within(team).queryByRole('option', { name: 'Ops Managers only' })).toBeNull();
    fireEvent.change(team, { target: { value: 's1' } });
    await waitFor(() => expect(lastList()).toMatchObject({ tab: 'sales', team: 's1', page: '1' }));
    fireEvent.change(screen.getByRole('combobox', { name: 'Role' }), { target: { value: 'SALES_MEMBER' } });
    await waitFor(() => expect(lastList()).toMatchObject({ team: 's1', role: 'SALES_MEMBER' }));
    expect(nav.replace).toHaveBeenLastCalledWith('/direct-clients/access?team=s1&role=SALES_MEMBER', { scroll: false });
  });

  it('groups Operation teams by Ops Manager and resets the team when the side changes', async () => {
    wrap();
    await screen.findByText('Lina Begum');
    await screen.findByRole('option', { name: 'Custom Sales Team' });
    fireEvent.change(screen.getByRole('combobox', { name: 'Team' }), { target: { value: 's1' } });
    await waitFor(() => expect(lastList().team).toBe('s1'));
    fireEvent.click(screen.getByRole('tab', { name: 'Operations' }));
    await waitFor(() => expect(lastList()).toMatchObject({ tab: 'operations' }));
    expect(lastList().team).toBeUndefined();
    const team = screen.getByRole('combobox', { name: 'Team' }) as HTMLSelectElement;
    expect(team.value).toBe('');
    await screen.findByRole('option', { name: 'Code Crafters' });
    expect(within(team).getByRole('group', { name: 'Opu' })).toBeTruthy();
    expect(within(team).getByRole('option', { name: 'Ops Managers only' })).toBeTruthy();
    expect(within(team).getByRole('option', { name: 'No team' })).toBeTruthy();
    fireEvent.change(team, { target: { value: 'o1' } });
    fireEvent.change(screen.getByRole('combobox', { name: 'Role' }), { target: { value: 'TEAM_LEADER' } });
    await waitFor(() => expect(lastList()).toMatchObject({ tab: 'operations', team: 'o1', role: 'TEAM_LEADER' }));
    expect(nav.replace).toHaveBeenLastCalledWith('/direct-clients/access?side=ops&team=o1&role=TEAM_LEADER', { scroll: false });
  });

  it('reads the filters, search and page from the URL, and search resets the page', async () => {
    nav.params = new URLSearchParams('side=ops&team=o1&role=TEAM_LEADER&q=raju&page=2');
    wrap();
    await screen.findByText('Shakil Khan');
    expect(queryOf(requestFull.mock.calls[0][0])).toMatchObject({ tab: 'operations', team: 'o1', role: 'TEAM_LEADER', search: 'raju', page: '2' });
    expect((screen.getByRole('searchbox', { name: 'Search people' }) as HTMLInputElement).value).toBe('raju');
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search people' }), { target: { value: 'tanvir' } });
    await waitFor(() => expect(lastList()).toMatchObject({ search: 'tanvir', team: 'o1', role: 'TEAM_LEADER', page: '1' }));
  });
});

describe('Unsaved ticks and header ticks', () => {
  it('keeps unsaved ticks across pages and saves them all at once', async () => {
    wrap();
    fireEvent.click(await screen.findByRole('checkbox', { name: 'Manage clients for Lina Begum' }));
    expect(screen.getByRole('button', { name: 'Save access (1 change)' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    fireEvent.click(await screen.findByRole('checkbox', { name: 'Use chats for Shakil Khan' }));
    expect(screen.getByRole('button', { name: 'Save access (2 changes)' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Previous' }));
    expect(((await screen.findByRole('checkbox', { name: 'Manage clients for Lina Begum' })) as HTMLInputElement).checked).toBe(true);

    // Leaving by a link asks first.
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    fireEvent.click(screen.getByRole('link', { name: 'Chats' }));
    expect(confirm).toHaveBeenCalled();
    confirm.mockRestore();

    fireEvent.click(screen.getByRole('button', { name: 'Save access (2 changes)' }));
    await waitFor(() => expect(puts()).toHaveLength(1));
    expect(puts()[0]).toEqual([
      { userId: 'p1', useChats: false, manageClients: true, automation: false },
      { userId: 'p3', useChats: true, manageClients: false, automation: false },
    ]);
    expect(await screen.findByText('Access saved.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Save access' })).toBeTruthy();
  });

  it('ticks a column for everyone matching the filter after a confirm', async () => {
    wrap();
    await screen.findByText('Lina Begum');
    fireEvent.click(screen.getAllByRole('checkbox', { name: 'Use chats for everyone matching' })[0]);
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText(/Use chats for 3 people matching the current filter/)).toBeTruthy();
    expect(request).toHaveBeenCalledWith('/direct-clients/access/all?tab=sales');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Tick all' }));
    // p2 already uses chats, so two people change, one of them on the next page.
    expect(screen.getByRole('button', { name: 'Save access (2 changes)' })).toBeTruthy();
    expect((screen.getByRole('checkbox', { name: 'Use chats for Lina Begum' }) as HTMLInputElement).checked).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Save access (2 changes)' }));
    await waitFor(() => expect(puts()).toHaveLength(1));
    expect(puts()[0].map((c: { userId: string }) => c.userId)).toEqual(['p1', 'p3']);
  });
});
