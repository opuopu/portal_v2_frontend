import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// T-335: the "My projects" section. Three tabs with counts, one line per project, and the role scope the server
// sends: a Member's own rows, a Lead's team with the assignee and a Person filter, a Manager's rows grouped by team.

// T-338: Daily log on (FEATURE_DAILY_LOG), as before the switch; the other switches stay off.
vi.mock('../src/lib/auth/features', () => ({ useFeatures: () => ({ clientUpdates: false, ai: false, dailyLog: true }), featuresOf: () => ({ clientUpdates: false, ai: false, dailyLog: true }) }));
vi.mock('next/link', () => ({ default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => <a href={href} {...rest}>{children}</a> }));
vi.mock('../src/lib/api', async () => {
  const { ApiError } = await vi.importActual<typeof import('../src/lib/api/client')>('../src/lib/api/client');
  return { ApiError, api: { request: vi.fn() } };
});

import { MyProjects } from '../src/components/ops/my-projects';
import { api } from '../src/lib/api';
import { canSubmitRow, forPerson, lastWorkText, lateText, peopleOf, type DeliveredRow, type MaintenanceRow, type MyProjects as Data, type RunningRow } from '../src/lib/work/my-projects';

const request = api.request as unknown as ReturnType<typeof vi.fn>;
const wrap = (ui: React.ReactNode) => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{ui}</QueryClientProvider>);
type Opts = { method?: string; body?: unknown };
const NOW = Date.now();
const DAY = 86_400_000;
const iso = (ms: number) => new Date(NOW + ms).toISOString();
const rakib = { id: 'u1', name: 'Rakib' };
const sumon = { id: 'u2', name: 'Sumon' };

const run = (n: number, extra: Partial<RunningRow> = {}): RunningRow => ({
  projectId: `p${n}`, client: `client_${n}`, profileName: 'dev_profile', projectName: `Project ${n}`, teamId: 't1', orderId: `o${n}`, assignee: rakib, mine: false,
  stage: 'IN_PROGRESS', stageLabel: 'In progress', priority: 'MEDIUM', dueAt: '2026-12-07T10:00:00.000Z', late: false, lateMinutes: null, progress: 40, noLogToday: false, helper: false, ...extra,
});
const maint = (n: number, extra: Partial<MaintenanceRow> = {}): MaintenanceRow => ({
  projectId: `m${n}`, client: `care_${n}`, profileName: 'dev_profile', projectName: `Care ${n}`, teamId: 't1', assignees: [rakib], unassigned: false, lastWorkAt: iso(-3 * DAY - 60_000), orderId: null, progress: null,
  canAssign: false, ...extra,
});
const done = (n: number, extra: Partial<DeliveredRow> = {}): DeliveredRow => ({
  projectId: `d${n}`, client: `done_${n}`, profileName: 'dev_profile', projectName: `Done ${n}`, teamId: 't1', orderId: `od${n}`, assignee: rakib, mine: false, deliveredAt: '2026-12-04T10:00:00.000Z', ...extra,
});
const answer = (over: Partial<Data> = {}): Data => {
  const d = { role: 'MEMBER' as const, deliveredDays: 30, teams: [], running: [], maintenance: [], delivered: [], ...over };
  return { ...d, counts: over.counts ?? { running: d.running.length, late: d.running.filter((r) => r.late).length, maintenance: d.maintenance.length, delivered: d.delivered.length } };
};
const serve = (data: Data, more: Record<string, unknown> = {}, write: (path: string, opts: Opts) => unknown = () => ({})) =>
  request.mockImplementation(async (path: string, opts?: Opts) => {
    if (opts?.method) return write(path, opts);
    if (path in more) return more[path];
    if (path.startsWith('/work/my-projects')) return data;
    return null;
  });
const reads = () => request.mock.calls.filter(([, o]) => !(o as Opts | undefined)?.method).map(([p]) => p as string);
const writes = () => request.mock.calls.filter(([, o]) => (o as Opts | undefined)?.method).map(([p, o]) => [p, (o as Opts).method, (o as Opts).body]);
const tabs = () => screen.getAllByRole('tab').map((t) => t.textContent);
const rowKeys = () => [...document.querySelectorAll('[data-project-row]')].map((r) => r.getAttribute('data-project-row'));

beforeEach(() => {
  request.mockReset();
});
afterEach(cleanup);

describe('row words', () => {
  it('words Late, the last work and the 90% rule', () => {
    expect(lateText(2 * 1440 + 30)).toBe('Late 2d');
    expect(lateText(190)).toBe('Late 3h');
    expect(lateText(5)).toBe('Late 1h');
    expect(lastWorkText(iso(-3 * DAY - 1000), NOW)).toBe('Last work 3d ago');
    expect(lastWorkText(iso(-1000), NOW)).toBe('Last work today');
    expect(lastWorkText(null, NOW)).toBe('No work yet');
    expect(canSubmitRow({ mine: true, stage: 'IN_PROGRESS', progress: 90 })).toBe(true);
    expect(canSubmitRow({ mine: true, stage: 'IN_PROGRESS', progress: 80 })).toBe(false);
    expect(canSubmitRow({ mine: false, stage: 'IN_PROGRESS', progress: 100 })).toBe(false);
    expect(canSubmitRow({ mine: true, stage: 'QC', progress: 100 })).toBe(false);
  });

  it('filters by person and keeps unassigned Maintenance projects', () => {
    const d = answer({ running: [run(1), run(2, { assignee: sumon }), run(3, { assignee: null })], maintenance: [maint(1), maint(2, { assignees: [], unassigned: true }), maint(3, { assignees: [sumon] })], delivered: [done(1)] });
    expect(peopleOf(d)).toEqual([rakib, sumon]);
    const s = forPerson(d, 'u2');
    expect([s.running.map((r) => r.orderId), s.maintenance.map((r) => r.projectId), s.delivered.length]).toEqual([['o2'], ['m2', 'm3'], 0]);
    expect(forPerson(d, null)).toBe(d);
  });
});

describe('Member', () => {
  it('shows three tabs with counts and one line per project, with nothing of the old card', async () => {
    const running = [
      run(1, { mine: true, priority: 'HIGH', noLogToday: true }),
      run(2, { mine: true, late: true, lateMinutes: 2 * 1440 + 5, progress: 90 }),
      ...[3, 4, 5, 6, 7, 8, 9].map((n) => run(n, { mine: true })),
    ];
    serve(answer({ running, maintenance: [maint(1, { orderId: null })], delivered: [done(1), done(2)] }));
    wrap(<MyProjects />);
    await screen.findByRole('tab', { name: /^Running/ });
    expect(tabs()).toEqual(['Running9', 'Maintenance1', 'Delivered2']);
    expect(reads()).toEqual(['/work/my-projects']);
    // Nine projects, nine lines; each is a single compact row.
    expect(rowKeys()).toHaveLength(9);
    const firstRow = document.querySelector('[data-project-row="running:o1"]') as HTMLElement;
    expect(firstRow.className).toContain('min-h-10');
    expect(firstRow.className).not.toMatch(/shadow|gradient/);
    const first = within(firstRow);
    expect(first.getByRole('link').textContent).toBe('client_1 · dev_profile');
    expect(first.getByRole('link').getAttribute('href')).toBe('/thread/p1?from=%2Fdashboard');
    expect(first.getByText('High')).toBeTruthy();
    expect(first.getByText('No log today')).toBeTruthy();
    expect(first.getByText('Due 7 Dec')).toBeTruthy();
    expect(first.getByRole('progressbar').getAttribute('aria-valuenow')).toBe('40');
    expect(first.getByRole('button', { name: 'Add log: client_1' })).toBeTruthy();
    expect(first.queryByRole('button', { name: /^Submit for QC/ })).toBeNull();
    const second = within(document.querySelector('[data-project-row="running:o2"]') as HTMLElement);
    expect(second.getByText('Late 2d').getAttribute('data-due')).toBe('late');
    expect(second.getByRole('button', { name: 'Submit for QC: client_2' })).toBeTruthy();
    // Medium priority, the order ID, the internal deadline, reminders and the turn state are gone; a member has no assignee column.
    const section = document.querySelector('[data-my-projects]') as HTMLElement;
    for (const gone of ['Medium', 'Priority', 'Internal deadline', 'Reminders', 'Sales sends the client update', 'Waiting on Sales', '#', 'Open thread']) expect(section.textContent).not.toContain(gone);
    // T-347 / ADR 0086: the stage is named on every row.
    expect(first.getByText('In progress')).toBeTruthy();
    expect(document.querySelector('[data-assignee]')).toBeNull();
    expect(screen.queryByLabelText('Person')).toBeNull();
  });

  it('lists Maintenance with the last work and Add log, and Delivered read-only', async () => {
    serve(answer({ running: [run(1)], maintenance: [maint(1), maint(2, { lastWorkAt: null, orderId: 'om2', progress: 50 })], delivered: [done(1)] }));
    wrap(<MyProjects />);
    fireEvent.click(await screen.findByRole('tab', { name: /^Maintenance/ }));
    expect(rowKeys()).toEqual(['maintenance:m1', 'maintenance:m2']);
    const first = within(document.querySelector('[data-project-row="maintenance:m1"]') as HTMLElement);
    expect(first.getByText('Last work 3d ago')).toBeTruthy();
    expect(first.queryByRole('button', { name: /^Assign/ })).toBeNull();
    expect(within(document.querySelector('[data-project-row="maintenance:m2"]') as HTMLElement).getByText('No work yet')).toBeTruthy();
    expect(document.body.textContent).not.toContain('Next check');
    // A project Sales added by hand has no order: the log has a note and no progress.
    fireEvent.click(first.getByRole('button', { name: 'Add log: care_1' }));
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).queryByRole('slider')).toBeNull();
    fireEvent.change(within(dialog).getByRole('textbox'), { target: { value: 'Checked the backups' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Add daily log' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(writes()).toEqual([['/work/projects/m1/items', 'POST', { kind: 'DAILY_LOG', body: 'Checked the backups', progress: 0, readyToShare: false, attachments: [] }]]);
    expect(screen.getByText('Daily log added.')).toBeTruthy();

    fireEvent.click(screen.getByRole('tab', { name: /^Delivered/ }));
    const row = document.querySelector('[data-project-row="delivered:od1"]') as HTMLElement;
    expect(within(row).getByText('Delivered 4 Dec')).toBeTruthy();
    expect(within(row).queryAllByRole('button')).toEqual([]);
    expect(within(row).getByRole('link').getAttribute('href')).toBe('/thread/d1?from=%2Fdashboard');
  });

  it('says an empty tab in one line', async () => {
    serve(answer());
    wrap(<MyProjects />);
    expect(await screen.findByText('No running projects. Your Lead assigns new orders.')).toBeTruthy();
    fireEvent.click(screen.getByRole('tab', { name: /^Maintenance/ }));
    expect(screen.getByText('No maintenance projects assigned to you.')).toBeTruthy();
    fireEvent.click(screen.getByRole('tab', { name: /^Delivered/ }));
    expect(screen.getByText('Nothing delivered in the last 30 days.')).toBeTruthy();
  });
});

describe('Lead', () => {
  const lead = () =>
    answer({
      role: 'LEAD',
      teams: [{ teamId: 't1', teamName: 'Code Crafters', running: 3, late: 0, maintenance: 2, delivered: 0 }],
      running: [run(1), run(2, { assignee: sumon }), run(3, { assignee: null, stage: 'TODO', stageLabel: 'To do' })],
      maintenance: [maint(1, { assignees: [], unassigned: true, canAssign: true, lastWorkAt: null }), maint(2, { assignees: [sumon], canAssign: true })],
    });

  it('shows the assignee on each row and filters by person', async () => {
    serve(lead());
    wrap(<MyProjects heading={false} />);
    await screen.findByRole('tab', { name: /^Running/ });
    expect([...document.querySelectorAll('[data-assignee]')].map((e) => e.textContent)).toEqual(['Rakib', 'Sumon', 'Unassigned']);
    const person = screen.getByLabelText('Person') as HTMLSelectElement;
    expect([...person.options].map((o) => o.textContent)).toEqual(['Everyone', 'Rakib', 'Sumon']);
    fireEvent.change(person, { target: { value: 'u2' } });
    expect(rowKeys()).toEqual(['running:o2']);
    expect(tabs()).toEqual(['Running1', 'Maintenance2', 'Delivered0']);
  });

  it('puts unassigned Maintenance first with Assign, which adds the person through the helper route', async () => {
    serve(lead(), { '/work/projects/m1/helpers': { projectId: 'm1', teamId: 't1', helpers: [], members: [rakib, sumon] } }, () => ({ message: 'Sumon can now see this project.' }));
    wrap(<MyProjects />);
    fireEvent.click(await screen.findByRole('tab', { name: /^Maintenance/ }));
    expect(rowKeys()).toEqual(['maintenance:m1', 'maintenance:m2']);
    const first = within(document.querySelector('[data-project-row="maintenance:m1"]') as HTMLElement);
    expect(first.getByText('Unassigned')).toBeTruthy();
    expect(within(document.querySelector('[data-project-row="maintenance:m2"]') as HTMLElement).getByRole('button', { name: 'Change: care_2' })).toBeTruthy();
    fireEvent.click(first.getByRole('button', { name: 'Assign: care_1' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByRole('heading').textContent).toBe('Assign care_1');
    fireEvent.change(await within(dialog).findByLabelText('Person'), { target: { value: 'u2' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Add' }));
    expect(await within(dialog).findByText('Sumon can now see this project.')).toBeTruthy();
    expect(writes()).toEqual([['/work/projects/m1/helpers', 'POST', { userId: 'u2' }]]);
    // Closing reads the list again.
    const before = reads().filter((p) => p === '/work/my-projects').length;
    fireEvent.click(within(dialog).getByText('Close'));
    await waitFor(() => expect(reads().filter((p) => p === '/work/my-projects').length).toBeGreaterThan(before));
  });

  it('asks for one team only on a Manager’s team view', async () => {
    serve(answer({ role: 'MANAGER', teams: [{ teamId: 't2', teamName: 'Team two', running: 1, late: 0, maintenance: 0, delivered: 0 }], running: [run(1, { teamId: 't2' })] }));
    wrap(<MyProjects teamId="t2" heading={false} />);
    await screen.findByRole('tab', { name: /^Running/ });
    expect(reads()).toEqual(['/work/my-projects?teamId=t2']);
    // One team: a plain list with the Person filter, not team groups.
    expect(document.querySelector('[data-project-team]')).toBeNull();
    expect(screen.getByLabelText('Person')).toBeTruthy();
  });
});

describe('Manager', () => {
  const manager = () =>
    answer({
      role: 'MANAGER',
      teams: [
        { teamId: 't1', teamName: 'Code Crafters', running: 2, late: 1, maintenance: 1, delivered: 0 },
        { teamId: 't2', teamName: 'Pixel Team', running: 1, late: 0, maintenance: 0, delivered: 1 },
      ],
      running: [run(1, { late: true, lateMinutes: 1500 }), run(2), run(3, { teamId: 't2', assignee: sumon })],
      maintenance: [maint(1)],
      delivered: [done(1, { teamId: 't2' })],
    });

  it('groups the rows by team under a header with the three counts, and folds a team', async () => {
    serve(manager());
    wrap(<MyProjects />);
    await screen.findByRole('tab', { name: /^Running/ });
    expect(tabs()).toEqual(['Running3', 'Maintenance1', 'Delivered1']);
    const groups = [...document.querySelectorAll('[data-project-team]')] as HTMLElement[];
    expect(groups.map((g) => g.getAttribute('data-project-team'))).toEqual(['t1', 't2']);
    expect(groups.map((g) => g.querySelector('[data-team-counts]')?.textContent)).toEqual(['Running 2 · Late 1 · Maintenance 1', 'Running 1 · Late 0 · Maintenance 0']);
    expect([...groups[0].querySelectorAll('[data-project-row]')].map((r) => r.getAttribute('data-project-row'))).toEqual(['running:o1', 'running:o2']);
    expect([...groups[1].querySelectorAll('[data-project-row]')].map((r) => r.getAttribute('data-project-row'))).toEqual(['running:o3']);
    expect(within(groups[1]).getByText('Sumon')).toBeTruthy();
    expect(screen.queryByLabelText('Person')).toBeNull();
    // Fold the first team: its header and counts stay, its rows go.
    const header = within(groups[0]).getByRole('button', { name: /^Code Crafters/ });
    expect(header.getAttribute('aria-expanded')).toBe('true');
    fireEvent.click(header);
    expect(header.getAttribute('aria-expanded')).toBe('false');
    expect(rowKeys()).toEqual(['running:o3']);
    expect(groups[0].querySelector('[data-team-counts]')?.textContent).toBe('Running 2 · Late 1 · Maintenance 1');
    // The same grouping on the other tabs.
    fireEvent.click(screen.getByRole('tab', { name: /^Delivered/ }));
    expect(rowKeys()).toEqual(['delivered:od1']);
    expect(document.querySelector('[data-project-team="t2"] [data-project-row]')).toBeTruthy();
  });
});

describe('paging (20 a page)', () => {
  it('shows 20 rows, pages with Next and Previous, and starts again on page 1 for another tab', async () => {
    const many = Array.from({ length: 45 }, (_, i) => run(i + 1));
    serve(answer({ running: many, delivered: [done(1)] }));
    wrap(<MyProjects />);
    await waitFor(() => expect(rowKeys()).toHaveLength(20));
    expect(rowKeys()[0]).toBe('running:o1');
    expect(screen.getByText('Page 1 of 3')).toBeTruthy();
    // The tab still counts every row, not one page.
    expect(screen.getByRole('tab', { name: /^Running/ }).textContent).toContain('45');
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(rowKeys()[0]).toBe('running:o21');
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(rowKeys()).toHaveLength(5);
    expect(screen.getByText('Page 3 of 3')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Previous' }));
    expect(rowKeys()[0]).toBe('running:o21');
    fireEvent.click(screen.getByRole('tab', { name: /^Delivered/ }));
    expect(rowKeys()).toEqual(['delivered:od1']);
    expect(document.querySelector('[data-projects-pager]')).toBeNull();
    fireEvent.click(screen.getByRole('tab', { name: /^Running/ }));
    expect(screen.getByText('Page 1 of 3')).toBeTruthy();
  });

  it('pages each team on its own in the Manager view', async () => {
    const t1 = Array.from({ length: 25 }, (_, i) => run(i + 1));
    serve(answer({ role: 'MANAGER', teams: [{ teamId: 't1', teamName: 'Code Crafters', running: 25, late: 0, maintenance: 0, delivered: 0 }, { teamId: 't2', teamName: 'Pixel Team', running: 1, late: 0, maintenance: 0, delivered: 0 }], running: [...t1, run(99, { teamId: 't2' })] }));
    wrap(<MyProjects />);
    await waitFor(() => expect(document.querySelectorAll('[data-project-team="t1"] [data-project-row]')).toHaveLength(20));
    expect(document.querySelectorAll('[data-project-team="t2"] [data-project-row]')).toHaveLength(1);
    expect(document.querySelectorAll('[data-projects-pager]')).toHaveLength(1);
  });
});
