import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// T-380: a dashboard is the summary only. Every list is the same route with ?tab= (Operation) or ?box= (Sales), a figure
// links to its list already filtered, and the thread keeps only the few lines that matter between the messages.

vi.mock('../src/lib/auth/features', () => ({ useFeatures: () => ({ clientUpdates: true, ai: false, dailyLog: true }), featuresOf: () => ({ clientUpdates: true, ai: false, dailyLog: true }) }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ replace: vi.fn(), push: vi.fn() }), usePathname: () => '/ops-desk', useSearchParams: () => null, redirect: vi.fn() }));
vi.mock('next/link', () => ({ default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => <a href={href} {...rest}>{children}</a> }));
vi.mock('../src/lib/api', async () => {
  const { ApiError } = await vi.importActual<typeof import('../src/lib/api/client')>('../src/lib/api/client');
  return { ApiError, api: { request: vi.fn() } };
});
vi.mock('../src/lib/auth/session', () => ({ useSession: () => ({ status: 'authenticated', user: { id: 'me', name: 'Imran', teamName: 'Code Crafters' } }) }));

import { OpsDesk } from '../src/components/ops/ops-desk';
import { SalesBoardView } from '../src/components/dashboard/sales-board';
import { api } from '../src/lib/api';
import type { Access } from '../src/lib/auth/access';
import type { MyProjects, RunningRow } from '../src/lib/work/my-projects';
import type { BoardProject, SalesBoard } from '../src/lib/work/sales-board';
import { fullLogText, isChatNote, type WorkEvent } from '../src/lib/work/v2';

const request = api.request as unknown as ReturnType<typeof vi.fn>;
const wrap = (ui: React.ReactNode) => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{ui}</QueryClientProvider>);
const acc = (capabilities: Access['capabilities'], systemRole = 'USER'): Access => ({ systemRole, menu: ['my-work', 'team'], toolPermissions: [], capabilities });
const serve = (over: Record<string, unknown>) =>
  request.mockImplementation(async (path: string) => {
    if (typeof path !== 'string') return null;
    if (path in over) return over[path];
    if (path.endsWith('/off-today')) return { teamId: 't1', day: '2026-12-16', userIds: [] };
    if (path === '/ai/status') return { available: false, reason: 'OFF', message: null };
    return null;
  });
const reads = () => request.mock.calls.map(([p]) => p as string);
const rowIds = () => [...document.querySelectorAll('[data-project-row]')].map((r) => r.getAttribute('data-project-row'));

const NOW = Date.now();
const HOUR = 3_600_000;
const iso = (ms: number) => new Date(NOW + ms).toISOString();
const prow = (extra: Partial<RunningRow> = {}): RunningRow => ({
  projectId: 'p1', client: 'john_doe', profileName: 'dev_profile', projectName: 'AppCake', teamId: 't1', orderId: 'o1', assignee: { id: 'u1', name: 'Rafi' }, mine: false,
  stage: 'IN_PROGRESS', stageLabel: 'In progress', priority: 'MEDIUM', dueAt: iso(72 * HOUR), late: false, lateMinutes: null, progress: 60, noLogToday: false, helper: false, ...extra,
});
const projects = (running: RunningRow[], role: MyProjects['role'] = 'MEMBER'): MyProjects => ({
  role,
  deliveredDays: 30,
  counts: { running: running.length, late: running.filter((r) => r.late).length, maintenance: 0, delivered: 0, atRisk: 0, qcWaiting: 0 },
  teams: [],
  maintenance: [],
  delivered: [],
  running,
});

describe('Operation Lead: the dashboard is the summary', () => {
  const rafi = { id: 'u1', name: 'Rafi' };
  const leadProjects = {
    ...projects([prow({ orderId: 'o1', late: true, lateMinutes: 120 }), prow({ projectId: 'p2', orderId: 'o2' })], 'LEAD'),
    counts: { running: 2, late: 1, maintenance: 0, delivered: 0, atRisk: 1, qcWaiting: 0 },
    members: [{ person: rafi, teamId: 't1', activeOrders: 2, maintenance: 0, late: 1, atRisk: 1, qcWaiting: 0 }],
  };
  const attention = {
    teams: ['t1'],
    orders: [{ orderId: 'o7', projectId: 'p7', orderNumber: '3', client: 'late_client', projectName: 'Late site', stage: 'IN_PROGRESS', assignee: rafi, deadlineAt: null, reasons: [{ code: 'LATE', label: 'Late' }] }],
  };
  const answers = {
    '/auth/me/access': acc({ isOpsMember: true, canUseOpsDesk: true, canSeeDashboard: true }),
    '/work/ops-desk': { teams: ['t1'], backupFor: [], counts: { newOrders: 0, qcWaiting: 1, atRisk: 1, late: 1, waitingOnUs: 0 }, newOrders: [], members: [{ teamId: 't1', members: [] }] },
    '/work/needs-attention': attention,
    '/work/my-projects': leadProjects,
  };

  beforeEach(() => request.mockReset());
  afterEach(cleanup);

  it('shows no order list, and each figure links to its list with the filter set', async () => {
    serve({ ...answers, '/work/dashboard': { scope: 'LEAD', teams: [], totals: {}, oversight: undefined } });
    wrap(<OpsDesk />);
    const summary = within(await screen.findByRole('region', { name: 'Summary' }));
    await waitFor(() => expect(summary.getByRole('link', { name: 'Late: 1' })).toBeTruthy());
    expect(summary.getAllByRole('link').map((a) => [a.getAttribute('aria-label'), a.getAttribute('href')])).toEqual([
      ['Late: 1', '/ops-desk?tab=mine&only=late'],
      ['At risk: 1', '/ops-desk?tab=mine&only=atRisk'],
      ['Unassigned: 0', '/ops-desk?tab=new'],
      ['QC waiting: 1', '/ops-desk?tab=qc'],
    ]);
    const table = await screen.findByRole('table', { name: 'Team members' });
    expect(within(table).getByRole('link', { name: 'Late: 1, Rafi' }).getAttribute('href')).toBe('/ops-desk?tab=mine&only=late&person=u1');
    expect(within(table).getByRole('link', { name: 'QC waiting: 0, Rafi' }).getAttribute('href')).toBe('/ops-desk?tab=mine&only=qc&person=u1');
    // No order list, no list tab row; the lists are one link away.
    expect(rowIds()).toEqual([]);
    expect(screen.queryByRole('tablist', { name: 'Ops desk lists' })).toBeNull();
    expect(screen.queryByRole('link', { name: 'late_client · #3' })).toBeNull();
    expect(reads()).not.toContain('/work/needs-attention');
    expect(within(screen.getByRole('navigation', { name: 'More lists' })).getAllByRole('link').map((a) => a.getAttribute('href'))).toEqual(['/ops-desk?tab=mine', '/ops-desk?tab=attention', '/ops-desk?tab=board']);
  });
});

describe('Operation member: ?tab=mine&only=late', () => {
  beforeEach(() => request.mockReset());
  afterEach(cleanup);

  it('shows only the late rows, with a link back to My dashboard', async () => {
    serve({
      '/auth/me/access': acc({ isOpsMember: true }),
      '/work/my-projects': projects([prow({ orderId: 'o1', mine: true, late: true, lateMinutes: 90 }), prow({ projectId: 'p2', orderId: 'o2', mine: true }), prow({ projectId: 'p3', orderId: 'o3', mine: true })]),
    });
    wrap(<OpsDesk tab="mine" only="late" />);
    await waitFor(() => expect(rowIds()).toEqual(['running:o1']));
    expect(document.querySelector('[data-only="late"]')).not.toBeNull();
    expect(screen.getByRole('link', { name: 'Back to My dashboard' }).getAttribute('href')).toBe('/ops-desk');
    fireEvent.click(screen.getByRole('button', { name: 'Show all' }));
    await waitFor(() => expect(rowIds()).toEqual(['running:o1', 'running:o2', 'running:o3']));
  });
});

describe('Operation Manager: ?tab=attention&only=unassigned', () => {
  beforeEach(() => request.mockReset());
  afterEach(cleanup);

  const team = (teamId: string) => ({
    teamId, teamName: teamId, parentName: 'Web line', leader: { id: 'l', name: 'Imran' }, leaderAway: false, backup: { id: 'b', name: 'Bina' }, backupOff: false, warning: null,
    activeOrders: 4, late: 1, atRisk: 0, qcWaiting: 0, qcOver8h: 0, unassignedOver3h: 1, escalations: 0, waitingOnOps: 0, waitingOnSales: 0, people: 5, peopleIn: 5,
    week: { delivered: 0, onTimePct: null, revisions: 0, avgDelayHours: null }, lastWeek: { delivered: 0, onTimePct: null, revisions: 0, avgDelayHours: null },
  });
  const order = (n: string, code: string, label: string) => ({ orderId: `o${n}`, projectId: `p${n}`, orderNumber: n, client: `client${n}`, projectName: `Site ${n}`, stage: 'TODO', assignee: null, deadlineAt: null, reasons: [{ code, label }] });

  it('lists only the orders unassigned for 3 hours, and Show all brings the rest', async () => {
    const dash = {
      scope: 'MANAGER',
      teams: [],
      totals: {},
      oversight: {
        totals: { activeOrders: 8, late: 2, atRisk: 0, qcWaiting: 0, qcOver8h: 0, unassignedOver3h: 1, escalations: 0, waitingOnOps: 0, waitingOnSales: 0 },
        teams: [team('Alpha'), team('Beta')],
        escalations: [],
      },
    };
    serve({
      '/auth/me/access': acc({ canUseOpsDesk: true, canSeeDashboard: true }),
      '/work/dashboard': dash,
      '/work/ops-desk': { teams: ['Alpha', 'Beta'], backupFor: [], counts: { newOrders: 0, qcWaiting: 0, atRisk: 0, late: 2 }, newOrders: [], members: [] },
      '/work/needs-attention': { teams: ['Alpha', 'Beta'], orders: [order('1', 'LATE', 'Late'), order('2', 'UNASSIGNED_3H', 'Unassigned for 3 h'), order('3', 'LATE', 'Late')] },
    });
    wrap(<OpsDesk tab="attention" only="unassigned" />);
    expect(await screen.findByRole('link', { name: 'client2 · #2' })).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'client1 · #1' })).toBeNull();
    expect(screen.queryByRole('link', { name: 'client3 · #3' })).toBeNull();
    expect(document.querySelector('[data-only="unassigned"]')).not.toBeNull();
    expect(screen.getByRole('link', { name: 'Back to My dashboard' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Show all' }));
    expect(await screen.findByRole('link', { name: 'client1 · #1' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'client2 · #2' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'client3 · #3' })).toBeTruthy();
  });
});

describe('Sales: ?box=late', () => {
  beforeEach(() => request.mockReset());
  afterEach(cleanup);

  const proj = (over: Partial<BoardProject>): BoardProject => ({
    projectId: 'p1', projectName: 'Harbor', client: 'harbor_co', profileId: 'pr1', profileName: 'AppCake', orderId: 'o1', orderNumber: 'FO1', stage: 'IN_PROGRESS', stageLabel: 'In progress',
    waitingOn: null, waitingSince: null, itemId: null, deadlineAt: null, late: false, lateMinutes: 0, readyToDeliver: false, clientIssue: false, holderId: 'u2', holderName: 'Rahim', ...over,
  });
  const data: SalesBoard = {
    lead: false,
    teams: [],
    members: [],
    projects: [proj({ projectId: 'p1' }), proj({ projectId: 'p2', client: 'late_co', late: true, lateMinutes: 3000 }), proj({ projectId: 'p3', client: 'fine_co' })],
    meetingsToday: [],
    clientUpdatesDue: [],
    counts: { waitingOnMe: 0, waitingOnOps: 0, readyToDeliver: 0, clientIssues: 0, meetingsToday: 0, late: 1, clientUpdatesDue: 0 },
  };

  it('shows only the late rows, with a way back; no box means the summary with link cards', () => {
    serve({});
    wrap(<SalesBoardView data={data} box="late" />);
    const table = screen.getByRole('table', { name: 'Projects' });
    expect([...table.querySelectorAll('[data-project]')].map((r) => r.getAttribute('data-project'))).toEqual(['p2']);
    expect(within(table).getByText('Late by 2 d')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Back to My dashboard' }).getAttribute('href')).toBe('/dashboard');
    cleanup();
    wrap(<SalesBoardView data={data} />);
    expect(screen.queryByRole('table', { name: 'Projects' })).toBeNull();
    expect(document.querySelector('[data-box="late"]')?.getAttribute('href')).toBe('/dashboard?box=late');
  });
});

describe('Conversation lines', () => {
  const ev = (type: string, meta: Record<string, unknown> = {}, actor: WorkEvent['actor'] = { id: 'u1', fullName: 'Nadia Rahman', side: 'OPERATION' }): WorkEvent =>
    ({ id: '1', itemId: null, type, meta, at: '2026-12-16T10:30:00.000Z', actor }) as unknown as WorkEvent;

  it('isChatNote keeps exactly three kinds between the messages: issue raised, new order, ticket closed', () => {
    const kept = [ev('ISSUE_RAISED', { reason: 'CLIENT_UNHAPPY' }), ev('ORDER_ADDED'), ev('TURN_CLEARED', { how: 'CLEARED' })];
    for (const e of kept) expect(isChatNote(e)).toBe(true);
    const dropped = [
      ev('TURN_CLEARED', { how: 'ACKNOWLEDGED' }),
      ev('TURN_CLEARED', { how: 'DONE' }),
      ev('TURN_CLEARED', { how: 'SENT_TO_CLIENT' }),
      ev('TURN_CLEARED', { how: 'NOTED' }),
      ev('TICKET_OPENED', { type: 'THREAD' }),
      ev('TICKET_CLOSED', { how: 'RESOLVE' }),
      ev('THREAD_LEFT'),
      ev('REOPENED'),
      ev('CLOSED'),
      ev('QC_PASSED'),
      ev('STAGE_CHANGED', { to: 'QC', line: 'Submitted for QC' }),
      ev('ISSUE_STATUS', { to: 'RESOLVED' }),
      ev('MEETING_SCHEDULED'),
      ev('KAM_STATUS', { to: 'WIP' }),
      ev('PROJECT_CREATED'),
    ];
    for (const e of dropped) expect(isChatNote(e), `${e.type} ${JSON.stringify(e.meta)}`).toBe(false);
  });

  it('the Full log words every event: never empty, and no trailing clock', () => {
    const events = [
      ev('HOLD_STARTED'),
      ev('HOLD_ENDED'),
      ev('HOLD_ENDED', { reason: 'TAKEN_OVER' }),
      ev('ASSIGNED'),
      ev('ASSIGNED', {}, null),
      ev('TEAM_CHANGED'),
      ev('QC_SENT_BACK'),
      ev('TURN_CLEARED', { how: 'ACKNOWLEDGED', by: 'Sumon' }),
      ev('TURN_CLEARED', { how: 'DONE', by: 'Mita' }),
    ];
    for (const e of events) {
      const text = fullLogText(e, undefined);
      expect(text.trim().length, `${e.type} ${JSON.stringify(e.meta)}`).toBeGreaterThan(0);
      expect(text).not.toMatch(/\d{1,2}:\d{2} [AP]M$/);
    }
  });
});
