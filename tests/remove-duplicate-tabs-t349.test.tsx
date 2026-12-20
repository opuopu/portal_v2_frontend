import { cleanup, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// T-349 / ADR 0088: each list has one entry point; old entry points lead to the kept one.

const nav = vi.hoisted(() => ({ redirect: vi.fn() }));
vi.mock('next/navigation', () => ({ redirect: nav.redirect, useRouter: () => ({ replace: vi.fn(), push: vi.fn() }), useSearchParams: () => null, usePathname: () => '/' }));
vi.mock('../src/lib/api', () => ({ api: { request: vi.fn(), requestFull: vi.fn() }, ApiError: class extends Error {} }));
vi.mock('../src/lib/auth/access', () => ({ useAccess: vi.fn() }));
vi.mock('../src/lib/org/org', () => ({ errorText: () => '', useOrgTree: () => ({ data: { units: [] } }) }));
vi.mock('../src/lib/work/dashboard', () => ({ useTeamDashboard: () => ({ data: undefined }) }));

import MyTasksPage from '../src/app/(portal)/my-tasks/page';
import { SyncPage } from '../src/components/sync/sync-page';
import { ProjectList } from '../src/components/projects/project-list';
import { api } from '../src/lib/api';
import { useAccess } from '../src/lib/auth/access';

const request = api.request as unknown as ReturnType<typeof vi.fn>;
const requestFull = api.requestFull as unknown as ReturnType<typeof vi.fn>;
const access = useAccess as unknown as ReturnType<typeof vi.fn>;

const wrap = (ui: React.ReactNode) => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{ui}</QueryClientProvider>);

beforeEach(() => {
  nav.redirect.mockReset();
  request.mockReset();
  requestFull.mockReset();
  request.mockImplementation(async (url: string) => (url.startsWith('/projects/counts') ? { NRA: 0, WIP: 0, DELIVERED: 0, REVISION: 0, ISSUES: 0, CANCELLED: 0, MAINTENANCE: 0 } : url.startsWith('/sheet-sources') || url.startsWith('/sync-issues/unmapped') ? [] : {}));
  requestFull.mockImplementation(async (url: string) => ({ data: [], meta: { page: 1, limit: 20, total: url.startsWith('/sync-issues') ? 3 : 0, totalPage: 1 } }));
});
afterEach(cleanup);

describe('old routes redirect to the kept page', () => {
  it('/my-tasks goes to the dashboard', () => {
    MyTasksPage();
    expect(nav.redirect).toHaveBeenCalledWith('/dashboard');
  });
});

describe('Sheet sync', () => {
  it('says the sheet was not read yet instead of that all is well, and has no Sheet problems', async () => {
    access.mockReturnValue({ isLoading: false, data: { capabilities: { canRegisterSheet: true } } });
    wrap(<SyncPage />);
    expect(await screen.findByText(/has not been read yet/)).toBeTruthy();
    expect(screen.queryByText(/Every team name/)).toBeNull();
    expect(screen.queryByRole('link', { name: /Sheet problems/ })).toBeNull();
    expect(screen.queryByLabelText('Reason')).toBeNull();
    expect(requestFull.mock.calls.map(([u]) => u).filter((u: string) => u.startsWith('/sync-issues?page='))).toEqual([]);
  });
});

describe('Projects page', () => {
  it('has no My projects switch (that list is My Work > Projects) and asks for no mine filter', async () => {
    access.mockReturnValue({ data: { capabilities: {} } });
    wrap(<ProjectList />);
    await screen.findByRole('tab', { name: /^Maintenance/ });
    expect(screen.queryByRole('button', { name: 'My projects' })).toBeNull();
    expect(screen.queryByRole('group', { name: 'Show' })).toBeNull();
    expect(requestFull.mock.calls.map(([u]) => u).some((u: string) => u.includes('mine='))).toBe(false);
  });

  it('keeps All projects and No team for people who fix projects with no team', async () => {
    access.mockReturnValue({ data: { capabilities: { canSeeNoTeamProjects: true } } });
    wrap(<ProjectList />);
    const group = await screen.findByRole('group', { name: 'Show' });
    expect(Array.from(group.querySelectorAll('button')).map((b) => b.textContent)).toEqual(['All projects', 'No team']);
  });
});
