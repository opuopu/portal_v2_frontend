import { pickDate } from './helpers-date';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// T-386: the Operation dashboards and the quality check page.

const s = vi.hoisted(() => ({ calls: [] as { path: string; body?: unknown; method?: string }[], overview: {} as unknown }));
vi.mock('next/navigation', () => ({ usePathname: () => '/dashboard', useRouter: () => ({ push: vi.fn(), replace: vi.fn() }) }));
vi.mock('next/link', () => ({ default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => <a href={href} {...rest}>{children}</a> }));
vi.mock('../src/lib/auth/session', () => ({ useSession: () => ({ user: { id: 'me', name: 'Lina Das' } }) }));
vi.mock('../src/lib/api', () => ({
  ApiError: class ApiError extends Error {
    status = 400;
  },
  api: {
    request: async (path: string, opts?: { body?: unknown; method?: string }) => {
      s.calls.push({ path, body: opts?.body, method: opts?.method });
      if (path === '/flow/overview') return s.overview;
      if (path === '/flow/project-types') return [{ id: 'pt1', name: 'Landing page' }];
      if (path.startsWith('/flow/team-choices')) return [{ id: 't1', name: 'Alpha' }, { id: 't2', name: 'Beta' }];
      if (path === '/ops-teams/t1/backups') return opts?.method ? {} : { items: [{ id: 'b1', backup: { id: 'x', name: 'Existing Backup' }, awayFrom: '2026-12-30', awayTo: '2026-12-31', coversToday: false }] };
      if (path === '/work/qc')
        return {
          checklist: ['matchesRequest', 'linksWork', 'checkedDevices', 'messageClear'].map((key) => ({ key, label: `Check ${key}` })),
          orders: [{ orderId: 'o1', projectId: 'p1', orderNumber: '1001', client: 'Acme', assignee: { id: 'u', name: 'Rafi' }, submittedAt: '2026-12-01T10:00:00Z', message: 'Here is the draft', updateType: 'DRAFT', orderFiles: [{ label: 'Report', url: 'https://example.com/report', key: null, name: null }] }],
        };
      return {};
    },
  },
}));

import { OpsLeaderDashboard, OpsManagerDashboard, OpsMemberDashboard } from '../src/components/flow/ops-screens';
import { QualityCheckPage } from '../src/components/flow/quality-check';

const counts = { needsTeam: 0, needsMember: 0, readyToStart: 0, inProgress: 0, inQc: 0, readyToSend: 0, delivered: 0 };
const order = { orderId: 'o1', projectId: 'p1', orderNumber: '1001', client: 'Acme', profile: 'x', service: 'Web', phase: null, serviceLine: null, team: null, assignee: null, dueAt: null, overdue: false, step: 'TEAM', status: 'needsTeam', stepLabel: '', progress: null, openIssue: false, withPerson: null, nextStep: '' };
const base = { role: 'OPS_MANAGER', scope: ['Web'], counts, overdue: 0, dueSoon: 0, openIssues: 0, whoHasWork: [], openTotal: 0, serviceLines: [], teams: [], members: [], assignTeam: [], assignMember: [], issuesToResolve: [], nextSteps: [], myOrders: [] };
const wrap = (ui: React.ReactElement) => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{ui}</QueryClientProvider>);

beforeEach(() => {
  s.calls = [];
});
afterEach(cleanup);

describe('Operation screens', () => {
  it('assign team sends the chosen ids', async () => {
    s.overview = { ...base, assignTeam: [{ ...order, salesPerson: 'Sam', sheetStatus: 'New', remarks: null, projectTypeId: 'pt1' }] };
    wrap(<OpsManagerDashboard />);
    const team = await screen.findByLabelText('Team');
    await waitFor(() => expect(screen.getByRole('option', { name: 'Beta' })).toBeTruthy());
    fireEvent.change(team, { target: { value: 't2' } });
    fireEvent.click(screen.getByRole('button', { name: 'Assign team' }));
    await waitFor(() => expect(s.calls.find((c) => c.path === '/flow/orders/o1/team')?.body).toEqual({ teamId: 't2', projectTypeId: 'pt1' }));
    expect(await screen.findByText('Team assigned')).toBeTruthy();
  });

  it('assign button names the chosen member', async () => {
    s.overview = { ...base, role: 'OPS_LEADER', teams: [{ id: 't1', name: 'Alpha', lead: null, open: 0, inProgress: 0, issues: 0, overdue: 0, inQc: 0, delivered: 0 }], assignMember: [{ ...order, salesPerson: null, sheetStatus: 'New', remarks: null, members: [{ id: 'm1', name: 'Rafi Khan', inProgress: 2 }] }] };
    wrap(<OpsLeaderDashboard />);
    const btn = await screen.findByRole('button', { name: 'Assign' });
    expect((btn as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole('radio'));
    expect(screen.getByRole('button', { name: 'Assign to Rafi Khan' })).toBeTruthy();
  });

  it('saving an away row sends the person and dates and deletes nothing', async () => {
    s.overview = { ...base, role: 'OPS_LEADER', teams: [{ id: 't1', name: 'Alpha', lead: null, open: 0, inProgress: 0, issues: 0, overdue: 0, inQc: 0, delivered: 0 }], members: [{ id: 'm1', name: 'Rafi Khan', isLead: false, signIn: 'ACTIVE', open: 0, inProgress: 0, issues: 0, overdue: 0, inQc: 0, delivered: 0 }] };
    wrap(<OpsLeaderDashboard />);
    await screen.findByText('Existing Backup');
    fireEvent.change(screen.getByLabelText('Who'), { target: { value: 'm1' } });
    const next = new Date(new Date().getFullYear(), new Date().getMonth() + 1, 1);
    const month = `${next.getFullYear()}-${String(next.getMonth() + 1).padStart(2, '0')}`;
    pickDate('From', 20, { next: 1 });
    pickDate('To', 22);
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(s.calls.find((c) => c.path === '/ops-teams/t1/backups' && c.method === 'POST')?.body).toEqual({ backupUserId: 'm1', awayFrom: `${month}-20`, awayTo: `${month}-22` }));
    expect(s.calls.some((c) => c.method === 'DELETE')).toBe(false);
  });

  it('member page hides an empty issues box', async () => {
    s.overview = { ...base, role: 'OPS_MEMBER' };
    wrap(<OpsMemberDashboard />);
    await screen.findByText('Your next steps');
    expect(screen.queryByText('Open issues')).toBeNull();
    cleanup();
    s.overview = { ...base, role: 'OPS_MEMBER', issuesToResolve: [{ issueId: 'i1', projectId: 'p1', title: 'Wrong logo', client: 'Acme', orderNumber: '1001', at: '2026-12-01' }] };
    wrap(<OpsMemberDashboard />);
    expect(await screen.findByText('Open issues')).toBeTruthy();
    expect(screen.queryByText('Issues to resolve')).toBeNull();
  });
});

describe('Quality check', () => {
  it('Approve unlocks at 4 checks', async () => {
    wrap(<QualityCheckPage />);
    await screen.findByText('Here is the draft');
    const approve = () => screen.getByRole('button', { name: /^Approve/ }) as HTMLButtonElement;
    expect(approve().textContent).toBe('Approve (0 of 4 checked)');
    const boxes = screen.getAllByRole('checkbox');
    boxes.slice(0, 3).forEach((b) => fireEvent.click(b));
    expect(approve().disabled).toBe(true);
    fireEvent.click(boxes[3]);
    expect(approve().disabled).toBe(false);
    fireEvent.click(approve());
    await waitFor(() => expect(s.calls.find((c) => c.path === '/work/orders/o1/qc-pass')?.body).toEqual({ checklist: { matchesRequest: true, linksWork: true, checkedDevices: true, messageClear: true } }));
    expect(await screen.findByText('Approved and passed to Sales')).toBeTruthy();
  });

  it('Send back needs a reason', async () => {
    wrap(<QualityCheckPage />);
    await screen.findByText('Here is the draft');
    fireEvent.click(screen.getByRole('button', { name: /Send back/ }));
    const send = screen.getByRole('button', { name: 'Send back' }) as HTMLButtonElement;
    expect(send.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText('What needs fixing?'), { target: { value: 'Logo is wrong' } });
    expect(send.disabled).toBe(false);
  });

  it('the quality check card links the files the order needs', async () => {
    wrap(<QualityCheckPage />);
    const link = await screen.findByRole('link', { name: 'Report' });
    expect(link.getAttribute('href')).toBe('https://example.com/report');
  });
});
