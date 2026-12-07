import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// T-302 (v4 wording 3.4): My tasks rows and marks, Submit for QC, the empty list, who sees the menu item, live refetch.

vi.mock('next/navigation', () => ({ useRouter: () => ({ replace: vi.fn(), push: vi.fn() }), usePathname: () => '/my-tasks' }));
vi.mock('next/link', () => ({ default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => <a href={href} {...rest}>{children}</a> }));
vi.mock('../src/lib/api', async () => {
  const { ApiError } = await vi.importActual<typeof import('../src/lib/api/client')>('../src/lib/api/client');
  return { ApiError, api: { request: vi.fn() } };
});

import { api, ApiError } from '../src/lib/api';
import { MyTasksScreen } from '../src/components/work/my-tasks-screen';
import { Nav } from '../src/components/shell/nav';
import { invalidateStageChange, invalidateTicketChange } from '../src/lib/realtime/holder-events';
import { MY_TASKS_KEY, canSubmitForQc, type MyTask, type MyTasks } from '../src/lib/work/my-tasks';
import { seesMyTasks, type Access } from '../src/lib/auth/access';

const request = api.request as unknown as ReturnType<typeof vi.fn>;
const client = () => new QueryClient({ defaultOptions: { queries: { retry: false } } });
const wrap = (ui: React.ReactNode, qc = client()) => render(<QueryClientProvider client={qc}>{ui}</QueryClientProvider>);

const task = (extra: Partial<MyTask> = {}): MyTask => ({
  projectId: 'p1',
  projectName: 'AppCake',
  client: 'john_doe',
  orderId: 'o1',
  orderNumber: 'FO123',
  stage: 'IN_PROGRESS',
  stageLabel: 'In progress',
  priority: 'HIGH',
  deadlineAt: '2026-12-10T10:00:00.000Z',
  lateMinutes: null,
  deadlineText: 'Due 10 Dec',
  internalDeadlineAt: '2026-12-09T10:00:00.000Z',
  progress: 60,
  progressText: '60%',
  helper: false,
  noLogToday: false,
  marks: [],
  openTickets: 0,
  reminders: [],
  ...extra,
});

const list = (tasks: MyTask[]): MyTasks => ({ count: tasks.length, tasks });
type Opts = { method?: string };
const serve = (data: MyTasks | Error, submit: () => unknown = () => ({ orderId: 'o1', stage: 'QC', message: 'Sent to your Lead for QC.' })) =>
  request.mockImplementation(async (path: string, opts?: Opts) => {
    if (path === '/work/my-tasks') {
      if (data instanceof Error) throw data;
      return data;
    }
    if (opts?.method === 'POST' && path.endsWith('/submit-qc')) return submit();
    return null;
  });
const row = (key: string) => document.querySelector(`[data-task-row="${key}"]`) as HTMLElement;

beforeEach(() => request.mockReset());
afterEach(cleanup);

describe('My tasks list', () => {
  it('shows the rows in the order the server sent, with stage, deadline, progress and marks', async () => {
    const now = Date.now();
    serve(
      list([
        task({ reminders: [{ id: 'k1', type: 'REQUEST_INFO', name: 'Request info', ownerSide: 'OPERATION', openedAt: new Date(now - 12 * 60_000).toISOString(), ageMinutes: 12, dueAt: new Date(now + 180 * 60_000).toISOString(), minutesLeft: 180, late: false }], openTickets: 1, noLogToday: true, marks: ['No log today'] }),
        task({ projectId: 'p2', projectName: 'CodeNest', client: 'mary', orderId: 'o2', orderNumber: 'FO200', stage: 'TODO', stageLabel: 'To do', priority: 'MEDIUM', lateMinutes: 2880, deadlineText: 'Late by 2 d', progress: 0, progressText: '0%', internalDeadlineAt: null }),
        task({ projectId: 'p3', projectName: 'PixelHub', client: 'sam', orderId: 'o3', orderNumber: 'FO300', helper: true, marks: ['Helper'], priority: 'LOW' }),
      ]),
    );
    wrap(<MyTasksScreen />);
    await screen.findByText('john_doe | AppCake');
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('My tasks');
    expect([...document.querySelectorAll('[data-task-row]')].map((r) => r.getAttribute('data-task-row'))).toEqual(['p1:o1', 'p2:o2', 'p3:o3']);

    const first = within(row('p1:o1'));
    expect(first.getByRole('link').getAttribute('href')).toBe('/my-work?project=p1');
    expect(first.getByText('#FO123')).toBeTruthy();
    expect(first.getByText('In progress')).toBeTruthy();
    expect(first.getByText('No log today')).toBeTruthy();
    expect(first.queryByText('Helper')).toBeNull();
    const due = first.getByText('Due 10 Dec');
    expect(due.getAttribute('data-deadline')).toBe('due');
    expect(due.className).not.toContain('danger');
    expect(first.getByRole('progressbar').getAttribute('aria-valuenow')).toBe('60');
    expect(first.getByText('60%')).toBeTruthy();
    expect(first.getByText('Priority').nextElementSibling?.textContent).toBe('High');
    expect(first.getByText('Internal deadline').nextElementSibling?.textContent).toBe('9 Dec');
    expect(first.getByText(/^Reminders/)).toBeTruthy();
    expect(first.getByText('Request info')).toBeTruthy();
    expect(first.getByText('Open · 12 min · 3 h left')).toBeTruthy();

    const late = within(row('p2:o2')).getByText('Late by 2 d');
    expect(late.getAttribute('data-deadline')).toBe('late');
    expect(late.className).toContain('text-chip-danger-ink');
    expect(within(row('p2:o2')).getByText('To do')).toBeTruthy();
    expect(within(row('p2:o2')).queryByText('Internal deadline')).toBeNull();

    expect(within(row('p3:o3')).getByText('Helper')).toBeTruthy();
  });

  it('shows the empty list text', async () => {
    serve(list([]));
    wrap(<MyTasksScreen />);
    expect(await screen.findByText('No orders assigned to you yet. Your Lead assigns new orders.')).toBeTruthy();
    expect(document.querySelector('[data-task-row]')).toBeNull();
  });

  it('says a plain line with Retry when the list cannot be read', async () => {
    serve(new Error('socket hang up'));
    wrap(<MyTasksScreen />);
    expect((await screen.findByRole('alert')).textContent).toContain("Couldn't load your tasks. Try again.");
    expect(screen.queryByText(/socket/)).toBeNull();
  });
});

describe('Submit for QC', () => {
  it('is for the assignee of an order in progress only', async () => {
    expect(canSubmitForQc(task())).toBe(true);
    expect(canSubmitForQc(task({ helper: true }))).toBe(false);
    expect(canSubmitForQc(task({ stage: 'TODO' }))).toBe(false);
    expect(canSubmitForQc(task({ stage: 'QC' }))).toBe(false);
    serve(list([task(), task({ projectId: 'p3', orderId: 'o3', helper: true, marks: ['Helper'] }), task({ projectId: 'p4', orderId: 'o4', stage: 'QC', stageLabel: 'QC' })]));
    wrap(<MyTasksScreen />);
    await screen.findAllByText('john_doe | AppCake');
    expect(within(row('p1:o1')).getByRole('button', { name: 'Submit for QC' })).toBeTruthy();
    expect(within(row('p3:o3')).queryByRole('button', { name: 'Submit for QC' })).toBeNull();
    expect(within(row('p4:o4')).queryByRole('button', { name: 'Submit for QC' })).toBeNull();
  });

  it('asks first, posts, moves the chip to QC and says it was sent', async () => {
    serve(list([task()]));
    wrap(<MyTasksScreen />);
    fireEvent.click(await screen.findByRole('button', { name: 'Submit for QC' }));
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText('Submit this order for QC? Your Lead will check it.')).toBeTruthy();
    expect(request.mock.calls.some(([, o]) => (o as Opts | undefined)?.method === 'POST')).toBe(false);
    // The list the server sends after the submit.
    serve(list([task({ stage: 'QC', stageLabel: 'QC' })]));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Submit for QC' }));
    await waitFor(() => expect(screen.getByRole('status').textContent).toBe('Sent to your Lead for QC.'));
    expect(request.mock.calls.filter(([, o]) => (o as Opts | undefined)?.method === 'POST').map(([p]) => p)).toEqual(['/work/orders/o1/submit-qc']);
    expect(screen.queryByRole('dialog')).toBeNull();
    await waitFor(() => expect(within(row('p1:o1')).getByText('QC')).toBeTruthy());
    expect(within(row('p1:o1')).queryByRole('button', { name: 'Submit for QC' })).toBeNull();
  });

  it("shows the server's words when it refuses, and a plain line for any other failure", async () => {
    serve(list([task()]), () => {
      throw new ApiError(409, 'This order is already in QC.', []);
    });
    wrap(<MyTasksScreen />);
    fireEvent.click(await screen.findByRole('button', { name: 'Submit for QC' }));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Submit for QC' }));
    expect((await within(screen.getByRole('dialog')).findByRole('alert')).textContent).toBe('This order is already in QC.');

    serve(list([task()]), () => {
      throw new Error('ECONNRESET');
    });
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Submit for QC' }));
    await waitFor(() => expect(within(screen.getByRole('dialog')).getByRole('alert').textContent).toBe("Couldn't submit for QC. Try again."));
  });
});

describe('My tasks menu item', () => {
  const labels = () => screen.getAllByRole('link').map((a) => a.textContent);
  const access = (capabilities: Access['capabilities']): Access => ({ systemRole: 'USER', menu: ['my-work', 'team'], toolPermissions: [], capabilities });
  /** The menu as the shell renders it, from the access payload alone. */
  const Menu = ({ a }: { a: Access }) => <Nav menu={a.menu} tasks={seesMyTasks(a)} />;

  it('is shown to an Ops member (isOpsMember), under My Work, without asking /work/my-tasks', () => {
    wrap(<Menu a={access({ isOpsMember: true })} />);
    expect(labels()).toEqual(['Activity', 'My Work', 'My tasks', 'Meetings', 'Team']);
    expect(screen.getByRole('link', { name: 'My tasks' }).getAttribute('href')).toBe('/my-tasks');
    expect(request).not.toHaveBeenCalledWith('/work/my-tasks');
  });

  it('is left out when the flag is false or missing', () => {
    expect(seesMyTasks(access({ isOpsMember: false }))).toBe(false);
    expect(seesMyTasks(access({}))).toBe(false);
    expect(seesMyTasks(undefined)).toBe(false);
    wrap(<Menu a={access({ isOpsMember: false })} />);
    expect(labels()).toEqual(['Activity', 'My Work', 'Meetings', 'Team']);
  });

  it('is hidden without the flag', () => {
    wrap(<Nav menu={['my-work', 'team']} />);
    expect(labels()).not.toContain('My tasks');
  });
});

describe('My tasks live', () => {
  it('reads the list again after assignment.changed, ticket.* and stage.changed, so a reassigned order leaves', async () => {
    serve(list([task()]));
    const qc = client();
    wrap(<MyTasksScreen />, qc);
    await screen.findByText('john_doe | AppCake');

    serve(list([]));
    invalidateTicketChange(qc);
    expect(await screen.findByText('No orders assigned to you yet. Your Lead assigns new orders.')).toBeTruthy();

    serve(list([task({ stage: 'QC', stageLabel: 'QC' })]));
    invalidateStageChange(qc);
    await waitFor(() => expect(within(row('p1:o1')).getByText('QC')).toBeTruthy());
  });
});
