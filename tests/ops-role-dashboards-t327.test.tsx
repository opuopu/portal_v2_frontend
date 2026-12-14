import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// T-327 (ADR 0068 §8): the three Operation dashboards share one set of parts. The Member's boxes, meetings and stage
// buttons; the Lead's four boxes and the Needs attention actions; the Manager's oversight view; the urgent-only badge.

// T-338: Daily log on (FEATURE_DAILY_LOG), as before the switch; the other switches stay off.
vi.mock('../src/lib/auth/features', () => ({ useFeatures: () => ({ clientUpdates: false, ai: false, dailyLog: true }), featuresOf: () => ({ clientUpdates: false, ai: false, dailyLog: true }) }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ replace: vi.fn(), push: vi.fn() }), usePathname: () => '/ops-desk', redirect: vi.fn() }));
vi.mock('next/link', () => ({ default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => <a href={href} {...rest}>{children}</a> }));
vi.mock('../src/lib/api', async () => {
  const { ApiError } = await vi.importActual<typeof import('../src/lib/api/client')>('../src/lib/api/client');
  return { ApiError, api: { request: vi.fn() } };
});
vi.mock('../src/lib/auth/session', () => ({ useSession: () => ({ status: 'authenticated', user: { id: 'me', name: 'Imran', teamName: 'Code Crafters' } }) }));

import { MyDashboardScreen, memberBoxes } from '../src/components/ops/my-dashboard';
import { managerBoxes } from '../src/components/ops/manager-dashboard';
import { OpsDesk } from '../src/components/ops/ops-desk';
import { UnreadContext, UrgentContext } from '../src/components/notifications/unread';
import { Nav } from '../src/components/shell/nav';
import { api } from '../src/lib/api';
import type { Access } from '../src/lib/auth/access';
import { inFilter } from '../src/lib/notifications/live';
import { delayText, isOpsManagerView, onTimeText, worstFirst, type Oversight, type OversightTeam } from '../src/lib/work/dashboard';
import type { MyProjects, RunningRow } from '../src/lib/work/my-projects';
import { reminderGuide, type MyDesk, type MyTask, type TaskReminder } from '../src/lib/work/my-tasks';

const request = api.request as unknown as ReturnType<typeof vi.fn>;
const wrap = (ui: React.ReactNode) => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{ui}</QueryClientProvider>);
const acc = (capabilities: Access['capabilities'], systemRole = 'USER'): Access => ({ systemRole, menu: ['my-work', 'team'], toolPermissions: [], capabilities });
type Opts = { method?: string; body?: unknown };
const serve = (over: Record<string, unknown>, write: (path: string, opts: Opts) => unknown = () => ({})) =>
  request.mockImplementation(async (path: string, opts?: Opts) => {
    if (opts?.method) return write(path, opts);
    if (path in over) return over[path];
    if (path.startsWith('/work/my-tickets')) return { role: 'MEMBER', filter: 'WAITING_ON_ME', counts: { waitingOnMe: 0, archived: 0 }, teams: [], rows: [] };
    if (path.startsWith('/work/my-projects')) return projects();
    if (path.endsWith('/off-today')) return { teamId: 't1', day: '2026-12-10', userIds: [] };
    return null;
  });
// ADR 0091: the dashboards no longer read /work/my-tickets; the filter stays so a stray read would not hide others.
const reads = () => request.mock.calls.filter(([, o]) => !(o as Opts | undefined)?.method).map(([p]) => p as string).filter((p) => !p.startsWith('/work/my-tickets'));
const writes = () => request.mock.calls.filter(([, o]) => (o as Opts | undefined)?.method).map(([p, o]) => [p, (o as Opts).method]);

const NOW = Date.now();
const HOUR = 3_600_000;
const iso = (ms: number) => new Date(NOW + ms).toISOString();
const task = (extra: Partial<MyTask> = {}): MyTask => ({
  projectId: 'p1', projectName: 'AppCake', profileName: 'dev_profile', client: 'john_doe', orderId: 'o1', orderNumber: 'FO123', stage: 'IN_PROGRESS', stageLabel: 'In progress',
  priority: 'HIGH', deadlineAt: iso(72 * HOUR), lateMinutes: null, deadlineText: 'Due 12 Dec', internalDeadlineAt: null, progress: 60, progressText: '60%', helper: false,
  noLogToday: false, marks: [], openTickets: 0, reminders: [], meetingAt: null, ...extra,
});
const prow = (extra: Partial<RunningRow> = {}): RunningRow => ({
  projectId: 'p1', client: 'john_doe', profileName: 'dev_profile', projectName: 'AppCake', teamId: 't1', orderId: 'o1', assignee: { id: 'me', name: 'Imran' }, mine: true,
  stage: 'IN_PROGRESS', stageLabel: 'In progress', priority: 'MEDIUM', dueAt: iso(72 * HOUR), late: false, lateMinutes: null, progress: 60, noLogToday: false, helper: false, ...extra,
});
const projects = (over: Partial<MyProjects> = {}): MyProjects => ({ role: 'MEMBER', deliveredDays: 30, counts: { running: over.running?.length ?? 0, late: 0, maintenance: 0, delivered: 0 }, teams: [], running: [], maintenance: [], delivered: [], ...over });
const reminder = (extra: Partial<TaskReminder> = {}): TaskReminder => ({ id: 'r1', type: 'NO_DAILY_LOG', name: 'No daily log', ownerSide: 'OPERATION', openedAt: iso(-HOUR), ageMinutes: 60, dueAt: null, minutesLeft: null, late: false, ...extra });
const week = (extra: Partial<OversightTeam['week']> = {}) => ({ delivered: 0, onTimePct: null, revisions: 0, avgDelayHours: null, ...extra });
const team = (teamId: string, extra: Partial<OversightTeam> = {}): OversightTeam => ({
  teamId, teamName: teamId, parentName: 'Web line', leader: { id: 'l', name: 'Imran' }, leaderAway: false, backup: { id: 'b', name: 'Bina' }, backupOff: false, warning: null,
  activeOrders: 4, late: 0, atRisk: 0, qcWaiting: 0, qcOver8h: 0, unassignedOver3h: 0, escalations: 0, waitingOnOps: 0, waitingOnSales: 0, people: 5, peopleIn: 5, week: week(), lastWeek: week(), ...extra,
});
const oversight = (): Oversight => ({
  totals: { activeOrders: 12, late: 3, atRisk: 2, qcWaiting: 4, qcOver8h: 1, unassignedOver3h: 2, escalations: 1, waitingOnOps: 6, waitingOnSales: 2 },
  teams: [
    team('Calm', { week: week({ delivered: 4, onTimePct: 100 }), lastWeek: week({ delivered: 2, onTimePct: 50 }) }),
    team('Burning', { late: 3, escalations: 1, waitingOnOps: 6, waitingOnSales: 2, warning: 'Leader away, no backup', leaderAway: true, backup: null, peopleIn: 3, week: week({ delivered: 5, onTimePct: 60, revisions: 2, avgDelayHours: 30 }) }),
    team('Risky', { atRisk: 2, qcWaiting: 4, qcOver8h: 1, unassignedOver3h: 2 }),
  ],
  escalations: [{ id: 'e1', projectId: 'p9', orderId: 'o9', orderNumber: '77', client: 'late_client', projectName: 'Late site', teamId: 'Burning', teamName: 'Burning', openedAt: iso(-3 * HOUR), ageMinutes: 180, openedBy: 'Imran', canAnswer: true }],
});
const dashRow = (teamId: string) => ({ teamId, teamName: teamId, side: 'OPERATION', parentName: 'Web line', openProjects: 1, runningIssues: 0, manpower: 5, unassigned: 0 });
const managerAnswer = () => ({ scope: 'MANAGER', teams: ['Calm', 'Burning', 'Risky'].map(dashRow), totals: dashRow('x'), oversight: oversight() });

beforeEach(() => {
  request.mockReset();
});
afterEach(cleanup);

describe('shared rules', () => {
  it('orders teams worst first and words the weekly figures', () => {
    expect(worstFirst(oversight().teams).map((t) => t.teamId)).toEqual(['Burning', 'Risky', 'Calm']);
    expect(onTimeText(week({ onTimePct: 92 }))).toBe('92%');
    expect(onTimeText(week())).toBe('–');
    expect(delayText(week({ avgDelayHours: 5 }))).toBe('5 h');
    expect(delayText(week({ avgDelayHours: 60 }))).toBe('2.5 d');
    expect(delayText(week())).toBe('None');
  });

  it('gives the Manager view only to someone above the teams', () => {
    const d = managerAnswer() as never;
    expect(isOpsManagerView(d)).toBe(true);
    expect(isOpsManagerView({ ...(d as object), scope: 'LEAD' } as never)).toBe(false);
    expect(isOpsManagerView({ ...(d as object), oversight: undefined } as never)).toBe(false);
    expect(isOpsManagerView(undefined)).toBe(false);
  });

  it('T-347: keeps one card order for a member and a Manager; a member has no Unassigned or Escalations card', () => {
    const counts = { running: 3, late: 1, maintenance: 0, delivered: 0, atRisk: 2, qcWaiting: 1 };
    expect(memberBoxes(counts, 0, () => undefined).map((b) => [b.label, b.value])).toEqual([['Late', 1], ['At risk', 2], ['QC waiting', 1], ['Client issues', 0]]);
    expect(managerBoxes(oversight()).map((b) => [b.label, b.value])).toEqual([['Late', 3], ['At risk', 2], ['Unassigned > 3 h', 2], ['QC waiting', 4], ['Escalations', 1]]);
  });

  it('tells the member what to do in one sentence with one timer', () => {
    const due = reminder({ type: 'CLIENT_UPDATE_DUE', name: 'Client update due', ownerSide: 'SALES', dueAt: iso(9 * HOUR + 60_000) });
    expect(reminderGuide({ reminders: [reminder(), due], stage: 'IN_PROGRESS', noLogToday: true }, NOW)).toEqual({ text: "Sales sends the client update in 9 h. Add today's log so it is accurate.", timed: true });
    expect(reminderGuide({ reminders: [reminder()], stage: 'IN_PROGRESS', noLogToday: true }, NOW)).toEqual({ text: "No daily log yet. Add today's log now.", timed: false });
    expect(reminderGuide({ reminders: [], stage: 'QC_FAILED', noLogToday: false }, NOW)?.text).toBe('QC failed. Read the QC notes, fix it and submit again.');
    expect(reminderGuide({ reminders: [], stage: 'TODO', noLogToday: false }, NOW)?.text).toBe('Not started yet. Start work to move it to In progress.');
    expect(reminderGuide({ reminders: [], stage: 'IN_PROGRESS', noLogToday: false }, NOW)).toBeNull();
  });

  it('lists urgent notices apart and counts only them on the Activity badge', () => {
    expect(inFilter('urgent', { type: 'TICKET_ESCALATED', readAt: null })).toBe(true);
    expect(inFilter('urgent', { type: 'WORK_QUICK_UPDATE', readAt: null })).toBe(false);
    render(
      <UnreadContext.Provider value={9}>
        <UrgentContext.Provider value={2}>
          <Nav menu={['my-work', 'team']} />
        </UrgentContext.Provider>
      </UnreadContext.Provider>,
    );
    expect(screen.getByLabelText('2 urgent').textContent).toBe('2');
    expect(screen.queryByLabelText('9 unread')).toBeNull();
  });
});

describe('Member', () => {
  const memberDesk = (over: Partial<MyDesk> = {}): MyDesk => ({
    counts: { openOrders: 3, late: 0, dueSoon: 2, waitingOnUs: 0, waitingOnSales: 0, runningIssues: 0 },
    meetingsToday: [{ id: 'm1', projectId: 'p1', orderId: 'o1', scheduledAt: '2026-12-10T10:30:00.000Z', link: 'https://meet.example.com/x', client: 'john_doe', projectName: 'AppCake' }],
    orders: [
      task({ projectId: 'p1', orderId: 'o1', stage: 'TODO', stageLabel: 'To do', progress: null }),
      task({ projectId: 'p2', orderId: 'o2', stage: 'QC_FAILED', stageLabel: 'QC failed' }),
      task({ projectId: 'p3', orderId: 'o3', noLogToday: true, marks: ['No log today'] }),
    ],
    tickets: [],
    ...over,
  });

  it('shows the meetings banner, one empty line that points on, and no Lead tools', async () => {
    serve({ '/work/my-desk': memberDesk() });
    wrap(<MyDashboardScreen teamName="Code Crafters" />);
    const banner = within(await screen.findByRole('region', { name: 'Meetings today' }));
    expect(banner.getByText('4:30 PM')).toBeTruthy();
    expect(banner.getByText('john_doe · AppCake')).toBeTruthy();
    expect(banner.getByRole('link', { name: 'Join' }).getAttribute('href')).toBe('https://meet.example.com/x');
    expect(screen.getByText(/^Code Crafters · /)).toBeTruthy();
    for (const gone of ['Manpower', 'Unassigned', 'Board', 'Tap to see the list', 'Your team']) expect(screen.queryByText(gone)).toBeNull();
    expect(reads()).toEqual(['/work/my-desk', '/work/my-projects']);
  });

  it('T-354 / ADR 0091: no Open tickets card or tickets block on the Member dashboard', async () => {
    serve({ '/work/my-desk': memberDesk() });
    wrap(<MyDashboardScreen teamName="Code Crafters" />);
    await screen.findByRole('region', { name: 'Summary' });
    await screen.findByRole('heading', { level: 2, name: /^My projects/ });
    expect(document.body.textContent).not.toMatch(/Open tickets/i);
    expect(document.getElementById('my-tickets')).toBeNull();
  });

  it('gives each order one main button for its stage', async () => {
    const running = [
      prow({ stage: 'TODO', stageLabel: 'To do', progress: null }),
      prow({ projectId: 'p2', orderId: 'o2', stage: 'QC_FAILED', stageLabel: 'QC failed', progress: 90 }),
      prow({ projectId: 'p3', orderId: 'o3', noLogToday: true }),
      prow({ projectId: 'p4', orderId: 'o4', progress: 100 }),
    ];
    serve({ '/work/my-desk': memberDesk({ meetingsToday: [] }), '/work/my-projects': projects({ running }) });
    wrap(<MyDashboardScreen />);
    await screen.findByRole('tab', { name: /^Running/ });
    expect(screen.queryByRole('region', { name: 'Meetings today' })).toBeNull();
    const row = (key: string) => within(document.querySelector(`[data-project-row="running:${key}"]`) as HTMLElement);
    const actions = (key: string) => row(key).getAllByRole('button').concat(row(key).queryAllByRole('link', { name: /^See QC notes/ })).map((b) => b.textContent).sort();
    // To do: Start work, and nothing to submit yet.
    expect(actions('o1')).toEqual(['Start work']);
    expect(row('o1').getByText('To do')).toBeTruthy();
    // QC failed: See QC notes leads to the thread; the log and the submit stay.
    expect(actions('o2')).toEqual(['Add log', 'See QC notes', 'Submit for QC']);
    expect(row('o2').getByRole('link', { name: /^See QC notes/ }).getAttribute('href')).toBe('/thread/p2?from=%2Fops-desk');
    // In progress: Add log; Submit for QC only from 90%.
    expect(actions('o3')).toEqual(['Add log']);
    expect(actions('o4')).toEqual(['Add log', 'Submit for QC']);
  });
});

describe('Lead', () => {
  const attention = {
    teams: ['t1'],
    orders: [
      { orderId: 'o7', projectId: 'p7', orderNumber: '3', client: 'late_client', projectName: 'Late site', stage: 'IN_PROGRESS', assignee: { id: 'u1', name: 'Rafi' }, deadlineAt: null, reasons: [{ code: 'LATE', label: 'Late' }] },
      { orderId: 'o8', projectId: 'p8', orderNumber: '4', client: 'new_client', projectName: 'New site', stage: 'TODO', assignee: null, deadlineAt: null, reasons: [{ code: 'UNASSIGNED_3H', label: 'Unassigned for 3 h' }] },
    ],
  };
  const rafi = { id: 'u1', name: 'Rafi' };
  const bina = { id: 'u2', name: 'Bina' };
  const leadProjects = projects({
    role: 'LEAD',
    counts: { running: 2, late: 1, maintenance: 0, delivered: 0, atRisk: 1, qcWaiting: 0 },
    teams: [{ teamId: 't1', teamName: 't1', running: 2, late: 1, maintenance: 0, delivered: 0 }],
    members: [
      { person: rafi, teamId: 't1', activeOrders: 2, maintenance: 0, late: 1, atRisk: 1, qcWaiting: 0 },
      { person: bina, teamId: 't1', activeOrders: 1, maintenance: 0, late: 1, atRisk: 0, qcWaiting: 0 },
    ],
    running: [
      prow({ orderId: 'o1', assignee: rafi, mine: false, late: true, lateMinutes: 120, people: [rafi, bina] }),
      prow({ projectId: 'p2', orderId: 'o2', assignee: rafi, mine: false, atRisk: true, people: [rafi] }),
    ],
  });
  const leadDesk = { teams: ['t1'], backupFor: [], counts: { newOrders: 0, qcWaiting: 1, atRisk: 2, late: 1, waitingOnUs: 0 }, newOrders: [], members: [{ teamId: 't1', members: [] }] };
  const serveLead = (write?: (path: string, opts: Opts) => unknown) =>
    serve(
      {
        '/auth/me/access': acc({ isOpsMember: true, canUseOpsDesk: true, canSeeDashboard: true }),
        '/work/dashboard': { scope: 'LEAD', teams: [dashRow('t1')], totals: dashRow('x'), oversight: { ...oversight(), teams: [team('t1')], escalations: oversight().escalations.map((e) => ({ ...e, canAnswer: false })) } },
        '/work/ops-desk': leadDesk,
        '/work/needs-attention': attention,
        '/work/my-projects': leadProjects,
        '/ops-teams/t1/backups': { teamId: 't1', lead: null, deputy: null, routingToday: null, backupToday: null, line: null, items: [] },
      },
      write,
    );

  it('T-347: the six cards in the shared order, then one row per member; a row opens that person’s projects', async () => {
    serveLead();
    wrap(<OpsDesk />);
    const boxes = within(await screen.findByRole('region', { name: 'Summary' }));
    await waitFor(() => expect(boxes.getByRole('button', { name: 'Late: 1' })).toBeTruthy());
    expect([...boxes.getAllByRole('button'), ...boxes.getAllByRole('link')].map((b) => b.getAttribute('aria-label'))).toEqual(['Late: 1', 'At risk: 1', 'Unassigned: 0', 'QC waiting: 1', 'Escalations: 1']);
    expect(boxes.getByRole('link', { name: 'Escalations: 1' }).getAttribute('href')).toBe('#escalations');
    const table = screen.getByRole('table', { name: 'Team members' });
    expect(within(table).getAllByRole('columnheader').map((h) => h.textContent)).toEqual(['Member', 'Active orders', 'Maintenance', 'Late', 'At risk', 'QC waiting']);
    expect([...table.querySelectorAll('[data-member-row]')].map((r) => r.getAttribute('data-member-row'))).toEqual(['u1', 'u2']);
    // Bina helps on Rafi's late order: the row counts for both of them, and her Late figure opens exactly that row.
    fireEvent.click(within(table).getByRole('button', { name: 'Late: 1, Bina' }));
    await waitFor(() => expect(document.querySelector('[data-only="late"]')).not.toBeNull());
    expect(screen.getByRole('tab', { name: /^My projects/ }).getAttribute('aria-selected')).toBe('true');
    expect([...document.querySelectorAll('[data-project-row]')].map((r) => r.getAttribute('data-project-row'))).toEqual(['running:o1']);
    // The Late card opens the team's late rows.
    fireEvent.click(boxes.getByRole('button', { name: 'Late: 1' }));
    await waitFor(() => expect([...document.querySelectorAll('[data-project-row]')].map((r) => r.getAttribute('data-project-row'))).toEqual(['running:o1']));
    // The escalations of the team, read-only for a Lead.
    expect(within(document.getElementById('escalations') as HTMLElement).queryByRole('button', { name: /^Mark answered/ })).toBeNull();
  });

  it('T-354 / ADR 0091: no Open tickets card, column, tab or tickets block on the Lead dashboard', async () => {
    serveLead();
    wrap(<OpsDesk />);
    await screen.findByRole('table', { name: 'Team members' });
    await screen.findByRole('tablist', { name: 'Ops desk lists' });
    expect(document.body.textContent).not.toMatch(/Open tickets/i);
    expect(screen.queryByRole('tab', { name: /tickets/i })).toBeNull();
    expect(document.getElementById('my-tickets')).toBeNull();
  });

  it('opens Needs attention from its list and warns in amber when no backup is set', async () => {
    serveLead();
    wrap(<OpsDesk />);
    await screen.findByRole('tablist', { name: 'Ops desk lists' });
    // T-335: the team's My projects is one of the Lead's lists; a Lead is not shown the Manager's table.
    expect(screen.getByRole('tab', { name: /^My projects/ })).toBeTruthy();
    expect(screen.queryByRole('table', { name: 'Teams' })).toBeNull();
    fireEvent.click(screen.getByRole('tab', { name: /^Needs attention/ }));
    expect(await screen.findByRole('link', { name: 'late_client · #3' })).toBeTruthy();
    expect(screen.getByRole('tab', { name: /^Needs attention/ }).getAttribute('aria-selected')).toBe('true');
    const line = await waitFor(() => {
      const el = document.querySelector('[data-backup-line]') as HTMLElement | null;
      expect(el).not.toBeNull();
      return el as HTMLElement;
    });
    expect(line.getAttribute('data-tone')).toBe('warn');
    expect(line.textContent).toContain('Backup: not set');
    expect(line.className).toContain('bg-chip-warn-bg');
    expect(within(line).getByRole('link', { name: 'Set backup' }).getAttribute('href')).toBe('/team?unit=t1');
  });

  it('offers Assign or Reassign, Escalate and Open thread on each Needs attention row', async () => {
    serveLead((path) => (path.endsWith('/escalate') ? { message: 'Escalated to the Operation Manager.' } : {}));
    wrap(<OpsDesk tab="attention" />);
    expect(await screen.findByRole('button', { name: 'Reassign late_client · #3' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Assign late_client · #3' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Assign new_client · #4' })).toBeTruthy();
    expect(screen.getByText('Unassigned for 3 h')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Open thread late_client · #3' }).getAttribute('href')).toBe('/thread/p7?from=%2Fops-desk%3Ftab%3Dattention');
    fireEvent.click(screen.getByRole('button', { name: 'Escalate late_client · #3' }));
    expect(await screen.findByText('Escalated to the Operation Manager.')).toBeTruthy();
    expect(writes()).toEqual([['/work/orders/o7/escalate', 'POST']]);
    // The older actions are still there.
    fireEvent.click(screen.getByRole('button', { name: 'More actions late_client · #3' }));
    expect(screen.getAllByRole('menuitem').map((m) => m.textContent)).toEqual(['Escalate to Sales Lead', 'Ask Sales']);
  });
});

describe('Manager', () => {
  const serveManager = (write?: (path: string, opts: Opts) => unknown) =>
    serve({ '/auth/me/access': acc({ canUseOpsDesk: true, canSeeDashboard: true }), '/work/dashboard': managerAnswer(), '/work/ops-desk?teamId=Burning': { teams: ['Burning'], backupFor: [], counts: { newOrders: 0, qcWaiting: 0, atRisk: 3, late: 3 }, newOrders: [], members: [] }, '/work/needs-attention?teamId=Burning': { teams: ['Burning'], orders: [] } }, write);

  it('ADR 0094: an Open tickets card (waiting on Ops, with the Sales count) and two waiting columns per team; no tickets block', async () => {
    serveManager();
    wrap(<OpsDesk />);
    const table = await screen.findByRole('table', { name: 'Teams' });
    const boxes = within(screen.getByRole('region', { name: 'Summary' }));
    expect(boxes.getByRole('link', { name: 'Open tickets: 6' }).getAttribute('href')).toBe('#teams');
    expect(boxes.getByText('Waiting on Ops · 2 on Sales')).toBeTruthy();
    const burning = within(table.querySelector('[data-team-row="Burning"]') as HTMLElement);
    expect(burning.getByRole('link', { name: 'Waiting on Ops: 6, Burning' }).getAttribute('data-tone')).toBe('warn');
    expect(burning.getByRole('link', { name: 'Waiting on Sales: 2, Burning' }).getAttribute('href')).toBe('/ops-desk?team=Burning');
    expect(document.getElementById('my-tickets')).toBeNull();
  });

  it('shows oversight: the six shared cards, the team table worst first, escalations and the weekly comparison', async () => {
    serveManager();
    wrap(<OpsDesk />);
    const boxes = within(await screen.findByRole('region', { name: 'Summary' }));
    expect(boxes.getAllByRole('link').map((a) => a.getAttribute('aria-label'))).toEqual(['Late: 3', 'At risk: 2', 'Unassigned > 3 h: 2', 'QC waiting: 4', 'Escalations: 1', 'Open tickets: 6']);
    expect(boxes.getByRole('link', { name: 'Escalations: 1' }).getAttribute('href')).toBe('#escalations');
    expect(boxes.getByRole('link', { name: 'Unassigned > 3 h: 2' }).getAttribute('href')).toBe('/ops-desk?team=Risky&tab=attention');
    expect(boxes.getByRole('link', { name: 'QC waiting: 4' }).getAttribute('href')).toBe('/ops-desk?team=Risky&tab=qc');
    // ADR 0091: no tickets block.
    expect(document.getElementById('my-tickets')).toBeNull();
    expect(boxes.getByRole('link', { name: 'Late: 3' }).getAttribute('href')).toBe('/ops-desk?team=Burning&tab=attention');
    expect(screen.getByText(/Watch the teams and step in on escalations/)).toBeTruthy();
    const table = screen.getByRole('table', { name: 'Teams' });
    expect([...table.querySelectorAll('[data-team-row]')].map((r) => r.getAttribute('data-team-row'))).toEqual(['Burning', 'Risky', 'Calm']);
    expect(within(table).getAllByRole('columnheader').map((h) => h.textContent)).toEqual(['Team', 'Leader / Backup', 'Active orders', 'Late', 'Unassigned > 3 h', 'At risk', 'QC waiting', 'Waiting on Ops', 'Waiting on Sales', 'People in today', 'Actions']);
    // E2E finding: Unassigned > 3 h opens a list. One team has them, so the box opens its Needs attention; each row's number does too.
    expect(within(table.querySelector('[data-team-row="Risky"]') as HTMLElement).getByRole('link', { name: 'Unassigned over 3 hours: 2, Risky' }).getAttribute('href')).toBe('/ops-desk?team=Risky&tab=attention');
    const worst = within(table.querySelector('[data-team-row="Burning"]') as HTMLElement);
    // A row opens that team's Lead view; a missing backup is called out; people in today over the total.
    expect(worst.getByRole('link', { name: 'Burning' }).getAttribute('href')).toBe('/ops-desk?team=Burning');
    expect(worst.getByText('Leader away, no backup')).toBeTruthy();
    expect(worst.getByText('3 / 5')).toBeTruthy();
    expect(worst.getByRole('link', { name: 'Late: 3, Burning' }).getAttribute('data-tone')).toBe('danger');
    const weekly = within(screen.getByRole('table', { name: 'This week by team' }));
    expect(within(weekly.getByRole('row', { name: /^Burning/ })).getAllByRole('cell').map((c) => c.textContent)).toEqual(['5', '60%', '–', '2', '30 h']);
    // Oversight only: no My orders, no Manpower, no Lead lists, and the Lead's desk is never asked.
    for (const gone of ['My orders', 'Manpower', 'Tap to see the list']) expect(screen.queryByText(gone)).toBeNull();
    expect(screen.queryByRole('tablist', { name: 'Ops desk lists' })).toBeNull();
    expect(reads().filter((p) => p.startsWith('/work/')).sort()).toEqual(['/work/dashboard', '/work/my-projects']);
  });

  it('answers an escalation, and moves people or the backup through the pages that own them', async () => {
    serveManager();
    wrap(<OpsDesk />);
    const row = within((await screen.findByText('late_client · #77')).closest('[data-escalation]') as HTMLElement);
    expect(row.getByText(/Burning · Escalated by Imran · 3 h ago/)).toBeTruthy();
    expect(row.getByRole('link', { name: /^Answer in thread/ }).getAttribute('href')).toBe('/thread/p9?from=%2Fops-desk');
    fireEvent.click(row.getByRole('button', { name: /^Mark answered/ }));
    expect(await screen.findByText('Escalation closed.')).toBeTruthy();
    expect(writes()).toEqual([['/tickets/e1/resolve', 'POST']]);
    fireEvent.click(screen.getByRole('button', { name: 'Actions for Burning' }));
    expect(screen.getAllByRole('menuitem').map((m) => m.textContent)).toEqual(['Open team view', 'Set backup', 'Move a person to another team', 'Move an order to another team']);
  });

  it("opens one team's Lead view, asked for that team only; an unknown team falls back to the overview", async () => {
    serveManager();
    wrap(<OpsDesk team="Burning" />);
    expect(await screen.findByRole('tablist', { name: 'Ops desk lists' })).toBeTruthy();
    expect(screen.getByText(/^Burning · assign/)).toBeTruthy();
    expect(document.querySelector('[data-back-to-teams]')?.getAttribute('href')).toBe('/ops-desk');
    await waitFor(() => expect(reads()).toContain('/work/needs-attention?teamId=Burning'));
    expect(reads()).toContain('/work/ops-desk?teamId=Burning');
    expect(reads()).not.toContain('/work/ops-desk');
    // T-335: that team's projects, asked for that team only.
    expect(screen.getByRole('tab', { name: /^My projects/ })).toBeTruthy();
    await waitFor(() => expect(reads()).toContain('/work/my-projects?teamId=Burning'));
    cleanup();
    request.mockReset();
    serveManager();
    wrap(<OpsDesk team="Elsewhere" />);
    expect(await screen.findByRole('table', { name: 'Teams' })).toBeTruthy();
    expect(reads().some((p) => p.includes('Elsewhere'))).toBe(false);
  });
});
