import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// T-323: My dashboard. The menu and the landing page, the member's own view (counts, orders with their actions,
// tickets), and the Lead's desk with "Your team(s)", "My projects" (T-335) and the backup line.

const nav = vi.hoisted(() => ({ redirect: vi.fn() }));
// T-338: Daily log on (FEATURE_DAILY_LOG), as before the switch; the other switches stay off.
vi.mock('../src/lib/auth/features', () => ({ useFeatures: () => ({ clientUpdates: false, ai: false, dailyLog: true }), featuresOf: () => ({ clientUpdates: false, ai: false, dailyLog: true }) }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ replace: vi.fn(), push: vi.fn() }), usePathname: () => '/ops-desk', useSearchParams: () => null, redirect: nav.redirect }));
vi.mock('next/link', () => ({ default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => <a href={href} {...rest}>{children}</a> }));
vi.mock('../src/lib/api', async () => {
  const { ApiError } = await vi.importActual<typeof import('../src/lib/api/client')>('../src/lib/api/client');
  return { ApiError, api: { request: vi.fn() } };
});
vi.mock('../src/lib/auth/session', () => ({ useSession: () => ({ status: 'authenticated', user: { id: 'me', name: 'Rakib', teamName: 'Code Crafters' } }) }));

import MyTasksPage from '../src/app/(portal)/my-tasks/page';
import { OpsDesk } from '../src/components/ops/ops-desk';
import { MyDashboardScreen, MyProjectsPage } from '../src/components/ops/my-dashboard';
import { Nav } from '../src/components/shell/nav';
import { api, ApiError } from '../src/lib/api';
import { isOperationUser, seesMyDashboard, type Access } from '../src/lib/auth/access';
import { homeItem } from '../src/lib/work/dashboard';
import type { MyProjects, RunningRow } from '../src/lib/work/my-projects';
import { deadlineChip, meetingText, timeLeftText, type MyDesk, type MyDeskTicket, type MyTask } from '../src/lib/work/my-tasks';

const request = api.request as unknown as ReturnType<typeof vi.fn>;
const wrap = (ui: React.ReactNode) => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{ui}</QueryClientProvider>);
const acc = (capabilities: Access['capabilities'], systemRole = 'USER'): Access => ({ systemRole, menu: ['my-work', 'team'], toolPermissions: [], capabilities });
const labels = () => screen.getAllByRole('link').map((a) => a.textContent);
const Menu = ({ a }: { a: Access }) => <Nav menu={a.menu} desk={seesMyDashboard(a)} ops={isOperationUser(a)} home={homeItem(a)} />;

const NOW = Date.now();
const iso = (ms: number) => new Date(NOW + ms).toISOString();
const HOUR = 3_600_000;
const task = (extra: Partial<MyTask> = {}): MyTask => ({
  projectId: 'p1', projectName: 'AppCake', profileName: 'dev_profile', client: 'john_doe', orderId: 'o1', orderNumber: 'FO123', stage: 'IN_PROGRESS', stageLabel: 'In progress',
  priority: 'HIGH', deadlineAt: iso(72 * HOUR), lateMinutes: null, deadlineText: 'Due 12 Dec', internalDeadlineAt: null, progress: 60, progressText: '60%', helper: false,
  noLogToday: false, marks: [], openTickets: 0, reminders: [], meetingAt: null, ...extra,
});
const ticket = (extra: Partial<MyDeskTicket> = {}): MyDeskTicket => ({
  id: 'k1', type: 'NO_DAILY_LOG', name: 'No daily log', ownerSide: 'OPERATION', openedAt: iso(-2 * HOUR), ageMinutes: 120, dueAt: null, minutesLeft: null, late: false,
  projectId: 'p1', orderId: 'o1', orderNumber: 'FO123', client: 'john_doe', projectName: 'AppCake', canResolve: false, ...extra,
});
const desk = (over: Partial<MyDesk> = {}): MyDesk => ({
  counts: { openOrders: 2, late: 1, dueSoon: 1, waitingOnUs: 2, waitingOnSales: 0, runningIssues: 0 },
  orders: [task({ noLogToday: true, marks: ['No log today'], meetingAt: iso(26 * HOUR) }), task({ projectId: 'p2', orderId: 'o2', orderNumber: 'FO200', client: 'mary', lateMinutes: 120, deadlineText: 'Late by 2 h', deadlineAt: iso(-2 * HOUR) })],
  tickets: [ticket(), ticket({ id: 'k2', type: 'CLIENT_ISSUE', name: 'Client issue', canResolve: true })],
  ...over,
});
const prow = (extra: Partial<RunningRow> = {}): RunningRow => ({
  projectId: 'p1', client: 'john_doe', profileName: 'dev_profile', projectName: 'AppCake', teamId: 't1', orderId: 'o1', assignee: { id: 'me', name: 'Rakib' }, mine: true,
  stage: 'IN_PROGRESS', stageLabel: 'In progress', priority: 'HIGH', dueAt: iso(72 * HOUR), late: false, lateMinutes: null, progress: 60, noLogToday: false, helper: false, ...extra,
});
const projects = (over: Partial<MyProjects> = {}): MyProjects => {
  const running = over.running ?? [prow({ noLogToday: true }), prow({ projectId: 'p2', orderId: 'o2', client: 'mary', priority: 'MEDIUM', late: true, lateMinutes: 120, dueAt: iso(-2 * HOUR), progress: 90 })];
  return { role: 'MEMBER', deliveredDays: 30, counts: { running: running.length, late: running.filter((r) => r.late).length, maintenance: 0, delivered: 0 }, teams: [], maintenance: [], delivered: [], ...over, running };
};
const trow = (id: string, extra: Record<string, unknown> = {}) => ({
  id, type: 'NO_DAILY_LOG', name: 'No daily log', bucket: 'WAITING_ON_US', waitingOn: 'OPERATION', qc: false, openedAt: iso(-2 * HOUR), ageMinutes: 120, dueAt: null, projectId: 'p1', orderId: 'o1', itemId: null,
  orderNumber: 'FO123', client: 'john_doe', projectName: 'AppCake', profileName: 'dev_profile', stage: 'IN_PROGRESS', stageLabel: 'In progress', progress: 60, deadlineAt: null, late: false, assignee: null, team: null, lastMessage: null, ...extra,
});
const ticketList = (rows: unknown[] = [trow('k1'), trow('k2', { type: 'CLIENT_ISSUE', name: 'Client issue', itemId: 'i9' })], role = 'MEMBER') => ({
  role, filter: 'WAITING_ON_ME', counts: { waitingOnMe: rows.length, archived: 0 }, teams: [], rows,
});
type Opts = { method?: string; body?: unknown };
const leadDesk = { teams: ['t1'], backupFor: [], counts: { newOrders: 0, qcWaiting: 0, atRisk: 0 }, newOrders: [], members: [{ teamId: 't1', members: [] }] };
const serve = (over: Record<string, unknown> = {}, write: (path: string, opts: Opts) => unknown = () => ({})) =>
  request.mockImplementation(async (path: string, opts?: Opts) => {
    if (opts?.method) return write(path, opts);
    if (path in over) {
      const v = over[path];
      if (v instanceof Error) throw v;
      return v;
    }
    if (path === '/work/my-desk') return desk();
    if (path === '/work/my-projects') return projects();
    if (path.startsWith('/work/my-tickets')) return ticketList();
    if (path.endsWith('/off-today')) return { teamId: 't1', day: '2026-12-09', userIds: [] };
    return null;
  });
const reads = () => request.mock.calls.filter(([, o]) => !(o as Opts | undefined)?.method).map(([p]) => p as string);
const writes = () => request.mock.calls.filter(([, o]) => (o as Opts | undefined)?.method).map(([p, o]) => [p, (o as Opts).body]);

beforeEach(() => {
  request.mockReset();
  nav.redirect.mockReset();
});
afterEach(cleanup);

describe('menu', () => {
  it('puts My dashboard first for an Operation member, Lead and Manager, and calls My Work "My tickets"', () => {
    for (const caps of [{ isOpsMember: true }, { isOpsMember: true, canUseOpsDesk: true, canSeeDashboard: true }, { canUseOpsDesk: true, canSeeDashboard: true }]) {
      render(<Menu a={acc(caps)} />);
      expect(labels()).toEqual(['My dashboard', 'Activity', 'Projects', 'Meetings', 'Team']);
      expect(screen.getByRole('link', { name: 'My dashboard' }).getAttribute('href')).toBe('/ops-desk');
      expect(screen.getByRole('link', { name: 'Projects' }).getAttribute('href')).toBe('/my-work');
      expect(labels()).not.toContain('My tasks');
      cleanup();
    }
  });

  it('gives the Super Admin the Dashboard first (ADR 0098); Sales reads "Projects"', () => {
    render(<Menu a={acc({ canUseOpsDesk: true, canSeeDashboard: true }, 'SUPER_ADMIN')} />);
    expect(labels()).toEqual(['Dashboard', 'Activity', 'My Work', 'Meetings', 'Ops desk', 'Team']);
    cleanup();
    render(<Menu a={acc({ canSeeDashboard: true, canSeeSalesDesk: true })} />);
    expect(labels()).toEqual(['My dashboard', 'Activity', 'Projects', 'Meetings', 'Team']);
    cleanup();
    render(<Menu a={acc({})} />);
    expect(labels()).toEqual(['Activity', 'My Work', 'Meetings', 'Team']);
  });

  it('sends /my-tasks to My dashboard', () => {
    MyTasksPage();
    expect(nav.redirect).toHaveBeenCalledWith('/ops-desk?tab=mine');
  });
});

describe('row words', () => {
  it('marks Late and Due today, counts the time left and names the meeting', () => {
    expect(deadlineChip({ deadlineAt: iso(-HOUR), lateMinutes: 60 }, NOW)).toEqual({ label: 'Late', tone: 'danger' });
    expect(deadlineChip({ deadlineAt: new Date(NOW).toISOString(), lateMinutes: null }, NOW)).toEqual({ label: 'Due today', tone: 'warn' });
    expect(deadlineChip({ deadlineAt: iso(72 * HOUR), lateMinutes: null }, NOW)).toBeNull();
    expect(timeLeftText(iso(72 * HOUR + 60_000), NOW)).toBe('3 d left');
    expect(timeLeftText(iso(5 * HOUR + 60_000), NOW)).toBe('5 h left');
    expect(timeLeftText(iso(-HOUR), NOW)).toBeNull();
    // 16:00 UTC is 10 PM in the office.
    expect(meetingText('2026-12-09T16:00:00.000Z', Date.parse('2026-12-09T05:00:00.000Z'))).toBe('Meeting 10 PM');
    expect(meetingText('2026-12-12T10:30:00.000Z', Date.parse('2026-12-09T05:00:00.000Z'))).toBe('Meeting 12 Dec, 4:30 PM');
    expect(meetingText(null)).toBeNull();
  });
});

describe('member view', () => {
  it('T-347 / T-380: shows the shared cards as links and no projects table, and none of the Lead’s tools (ADR 0091: no tickets block)', async () => {
    serve();
    wrap(<MyDashboardScreen teamName="Code Crafters" />);
    expect(screen.getByRole('heading', { level: 1 }).textContent).toMatch(/^Good (morning|afternoon|evening), Rakib$/);
    const summary = within(await screen.findByRole('region', { name: 'Summary' }));
    // Late, At risk and QC waiting open My projects on that filter. A member has no Unassigned and no Escalations card.
    await waitFor(() => expect(summary.getAllByRole('link').map((a) => a.getAttribute('aria-label'))).toEqual(['Late: 1', 'At risk: 0', 'QC waiting: 0', 'Client issues: 0']));
    expect(summary.queryAllByRole('button')).toHaveLength(0);
    expect(summary.getAllByRole('link').map((a) => a.getAttribute('href'))).toEqual(['/ops-desk?tab=mine&only=late', '/ops-desk?tab=mine&only=atRisk', '/ops-desk?tab=mine&only=qc', '/issues']);
    expect(summary.getByRole('link', { name: 'Late: 1' }).getAttribute('data-tone')).toBe('danger');
    expect(summary.getByRole('link', { name: 'Client issues: 0' }).getAttribute('data-tone')).toBeNull();
    expect(summary.queryByRole('link', { name: /^Unassigned/ })).toBeNull();
    expect(summary.queryByRole('link', { name: /^Escalations/ })).toBeNull();
    expect(screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent)).toEqual(['Needs you now']);
    // The projects are not on the dashboard any more; a link opens them.
    expect(document.querySelector('[data-project-row]')).toBeNull();
    expect(screen.getByRole('link', { name: /^All my projects/ }).getAttribute('href')).toBe('/ops-desk?tab=mine');

    // A member's page asks only for their own desk, and has no assign, QC pass, board or team lists.
    expect(reads().sort()).toEqual(['/work/my-desk', '/work/my-projects']);
    for (const name of [/^Assign/, /^QC pass/, /^Reassign/, /^Move/, /^Send back/]) expect(screen.queryByRole('button', { name })).toBeNull();
    expect(screen.queryByRole('tab', { name: /Board/ })).toBeNull();
  });

  it('T-335 / T-380: the projects page has one line per project, and the Late card’s list shows only the late rows', async () => {
    serve();
    wrap(<MyProjectsPage focus={{ tab: 'running' }} />);
    await screen.findByRole('tab', { name: /^Running/ });
    expect(screen.getByRole('link', { name: 'Back to My dashboard' }).getAttribute('href')).toBe('/ops-desk');
    // T-335: one line per project. The title opens the thread; the order ID and the turn state are not on the row.
    const firstRow = document.querySelector('[data-project-row="running:o1"]') as HTMLElement;
    const first = within(firstRow);
    expect(first.getByRole('link').textContent).toBe('john_doe · dev_profile');
    expect(first.getByRole('link').getAttribute('href')).toBe('/thread/p1?from=%2Fops-desk');
    expect(first.getByText('No log today')).toBeTruthy();
    expect(first.getByText('High')).toBeTruthy();
    expect(first.getByText(/^Due \d+ \w+$/)).toBeTruthy();
    expect(first.getByRole('button', { name: 'Add log: john_doe' })).toBeTruthy();
    // Submit for QC only from 90%.
    expect(first.queryByRole('button', { name: /^Submit for QC/ })).toBeNull();
    // T-347: the stage is named on every row.
    expect(first.getByText('In progress')).toBeTruthy();
    for (const gone of ['FO123', 'Waiting on Sales']) expect(firstRow.textContent).not.toContain(gone);
    const second = within(document.querySelector('[data-project-row="running:o2"]') as HTMLElement);
    expect(second.getByText('Late 2h')).toBeTruthy();
    expect(second.getByRole('button', { name: 'Submit for QC: mary' })).toBeTruthy();
    cleanup();

    // ?tab=mine&only=late (the Late card): only the late rows, and Show all brings the rest back.
    wrap(<MyProjectsPage focus={{ tab: 'running', only: 'late' }} />);
    await waitFor(() => expect([...document.querySelectorAll('[data-project-row]')].map((r) => r.getAttribute('data-project-row'))).toEqual(['running:o2']));
    expect(document.querySelector('[data-only="late"]')).not.toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Show all' }));
    await waitFor(() => expect(document.querySelectorAll('[data-project-row]')).toHaveLength(2));
  });

  it('adds a daily log from the row: one line and the progress, posted to the project thread', async () => {
    serve();
    wrap(<MyProjectsPage focus={{ tab: 'running' }} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Add log: john_doe' }));
    const dialog = screen.getByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Add daily log' }));
    expect(within(dialog).getByRole('alert').textContent).toBe("Write a short note about today's work.");
    expect(writes()).toEqual([]);
    fireEvent.change(within(dialog).getByRole('textbox'), { target: { value: ' Header done ' } });
    fireEvent.change(within(dialog).getByRole('slider'), { target: { value: '70' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Add daily log' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(writes()).toEqual([['/work/projects/p1/items', { kind: 'DAILY_LOG', body: 'Header done', progress: 70, readyToShare: false, attachments: [], orderId: 'o1' }]]);
    expect(screen.getByText('Daily log added.')).toBeTruthy();
    // The projects are read again (T-380: the dashboard is another page, so its desk is not on screen).
    await waitFor(() => expect(reads().filter((p) => p === '/work/my-projects').length).toBeGreaterThan(1));
  });

  it('says the empty lists plainly, and the server’s sentence to someone outside the Operation team', async () => {
    serve({ '/work/my-desk': desk({ counts: { openOrders: 0, dueSoon: 0, runningIssues: 0 }, orders: [], tickets: [] }), '/work/my-projects': projects({ running: [] }), '/work/my-tickets?filter=WAITING_ON_ME': ticketList([]) });
    wrap(<MyProjectsPage focus={{ tab: 'running' }} />);
    expect(await screen.findByText('No running projects. Your Lead assigns new orders.')).toBeTruthy();
    cleanup();
    request.mockReset();
    serve({ '/work/my-desk': new ApiError(403, 'My tasks is for the Operation team.', []) });
    wrap(<MyDashboardScreen />);
    expect((await screen.findByRole('alert')).textContent).toContain('My tasks is for the Operation team.');
    expect(document.querySelector('[data-project-row]')).toBeNull();
  });
});

describe('which view the page opens', () => {
  it('gives a plain member their own dashboard and never asks the Lead’s desk', async () => {
    serve({ '/auth/me/access': acc({ isOpsMember: true }) });
    wrap(<OpsDesk />);
    await screen.findByRole('heading', { level: 2, name: 'Needs you now' });
    expect(reads()).not.toContain('/work/ops-desk');
    expect(reads()).not.toContain('/work/dashboard');
    expect(screen.queryByRole('tablist', { name: 'Ops desk lists' })).toBeNull();
    // ?tab=mine is the member's projects page.
    cleanup();
    serve({ '/auth/me/access': acc({ isOpsMember: true }) });
    wrap(<OpsDesk tab="mine" />);
    expect(await screen.findByRole('tab', { name: /^Running/ })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Back to My dashboard' })).toBeTruthy();
    expect(reads()).not.toContain('/work/ops-desk');
  });

  it('shows a Lead the summary when the link names no list, and New / Unassigned on ?tab=new', async () => {
    serve({ '/auth/me/access': acc({ canUseOpsDesk: true }), '/work/ops-desk': leadDesk });
    wrap(<OpsDesk />);
    await screen.findByRole('region', { name: 'Summary' });
    expect(screen.queryByRole('tablist', { name: 'Ops desk lists' })).toBeNull();
    cleanup();
    serve({ '/auth/me/access': acc({ canUseOpsDesk: true }), '/work/ops-desk': leadDesk });
    wrap(<OpsDesk tab="new" />);
    const pills = await screen.findByRole('tablist', { name: 'Ops desk lists' });
    expect(within(pills).getAllByRole('tab')[0].textContent).toMatch(/^New \/ Unassigned/);
    expect(within(pills).getByRole('tab', { name: /^New \/ Unassigned/ }).getAttribute('aria-selected')).toBe('true');
    expect(within(pills).queryByRole('tab', { name: /Waiting on us/ })).toBeNull();
  });

  it('gives a Lead the desk with their team on top, the team’s projects as a list, and the backup line', async () => {
    const team = { teamId: 't1', teamName: 'Code Crafters', side: 'OPERATION', parentName: 'Web line', openProjects: 3, runningIssues: 0, manpower: 5, unassigned: 0 };
    serve({
      '/auth/me/access': acc({ isOpsMember: true, canUseOpsDesk: true, canSeeDashboard: true }),
      '/work/ops-desk': leadDesk,
      '/work/dashboard': { scope: 'LEAD', teams: [team], totals: team },
      '/work/my-projects': projects({ role: 'LEAD', running: [prow({ progress: 90 })] }),
      '/ops-teams/t1/backups': { teamId: 't1', lead: null, deputy: null, routingToday: null, backupToday: null, line: null, items: [{ id: 'b1', teamId: 't1', lead: { id: 'u0', name: 'Imran' }, backup: { id: 'u1', name: 'Bina' }, awayFrom: '2026-12-10', awayTo: '2026-12-12', coversToday: false }] },
    });
    wrap(<OpsDesk />);
    // T-327: the Lead's cards replace the team block: the team name is in the subtitle, and there is no Manpower box.
    const boxes = within(await screen.findByRole('region', { name: 'Summary' }));
    expect(screen.getByRole('heading', { level: 1 }).textContent).toMatch(/^Good (morning|afternoon|evening), Rakib$/);
    expect(screen.queryByRole('heading', { level: 2, name: 'Your team' })).toBeNull();
    expect(screen.getByText('Code Crafters')).toBeTruthy();
    // T-347: the shared cards, all links (T-380); no Escalations card without the team's escalations.
    await waitFor(() => expect(boxes.getAllByRole('link').map((b) => b.getAttribute('aria-label'))).toEqual(['Late: 0', 'At risk: 0', 'Unassigned: 0', 'QC waiting: 0']));
    expect(boxes.queryAllByRole('button')).toHaveLength(0);
    expect(screen.queryByText('Manpower')).toBeNull();
    expect(screen.queryByText('Tap to see the list')).toBeNull();
    expect(screen.queryByRole('link', { name: /^Open projects/ })).toBeNull();
    // T-380: no list on the summary; "More lists" links to them.
    expect(screen.queryByRole('tablist', { name: 'Ops desk lists' })).toBeNull();
    expect(document.querySelector('[data-project-row]')).toBeNull();
    expect(within(screen.getByRole('navigation', { name: 'More lists' })).getAllByRole('link').map((a) => a.getAttribute('href'))).toEqual(['/ops-desk?tab=mine', '/ops-desk?tab=attention', '/ops-desk?tab=board']);
    cleanup();

    // ?tab=mine (where /my-tasks now goes) opens the team's projects as its own list, with the assignee and the same actions.
    wrap(<OpsDesk tab="mine" />);
    const pills = await screen.findByRole('tablist', { name: 'Ops desk lists' });
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Projects');
    expect(screen.getByRole('link', { name: 'Back to My dashboard' }).getAttribute('href')).toBe('/ops-desk');
    expect(within(pills).getAllByRole('tab').map((t) => t.textContent?.replace(/\d+$/, ''))).toEqual(['New / Unassigned', 'Needs attention', 'QC waiting', 'Board', 'Projects']);
    expect(await screen.findByRole('button', { name: 'Submit for QC: john_doe' })).toBeTruthy();
    expect(document.querySelector('[data-project-row="running:o1"] [data-assignee]')?.textContent).toBe('Rakib');
    expect(reads()).not.toContain('/work/my-tasks');
    expect(reads()).not.toContain('/work/my-desk');
    cleanup();

    // The backup line is on the New orders list.
    wrap(<OpsDesk tab="new" />);
    const line = await waitFor(() => {
      const el = document.querySelector('[data-backup-line]') as HTMLElement | null;
      expect(el).not.toBeNull();
      return el as HTMLElement;
    });
    expect(line.textContent).toContain('Backup: Bina');
    expect(line.textContent).toContain('Away:');
    expect(within(line).getByRole('link', { name: 'Change' }).getAttribute('href')).toBe('/team?unit=t1');
  });

  it('calls it "Ops desk" for the Super Admin, with no team table (the Dashboard has it, ADR 0098) and no "My projects"', async () => {
    const t = (id: string) => ({ teamId: id, teamName: id, side: 'OPERATION', parentName: null, openProjects: 1, runningIssues: 0, manpower: 2, unassigned: 0 });
    serve({
      '/auth/me/access': acc({ canUseOpsDesk: true, canSeeDashboard: true }, 'SUPER_ADMIN'),
      '/work/ops-desk': { ...leadDesk, teams: ['t1', 't2'], members: [] },
      '/work/dashboard': { scope: 'ALL', teams: [t('t1'), t('t2')], totals: t('x') },
    });
    wrap(<OpsDesk />);
    const pills = await screen.findByRole('tablist', { name: 'Ops desk lists' });
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Ops desk');
    expect(within(pills).queryByRole('tab', { name: /My projects/ })).toBeNull();
    expect(screen.queryByRole('heading', { level: 2, name: /^Your teams/ })).toBeNull();
    expect(reads()).not.toContain('/work/my-projects');
    expect(document.querySelector('[data-backup-line]')).toBeNull();
  });
});
