import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// T-302 (v4 wording 3.4): My tasks rows and marks, Submit for QC, the empty list, who sees the menu item, live refetch.

// T-338: Daily log on (FEATURE_DAILY_LOG), as before the switch; the other switches stay off.
vi.mock('../src/lib/auth/features', () => ({ useFeatures: () => ({ clientUpdates: false, ai: false, dailyLog: true }), featuresOf: () => ({ clientUpdates: false, ai: false, dailyLog: true }) }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ replace: vi.fn(), push: vi.fn() }), usePathname: () => '/my-tasks' }));
vi.mock('next/link', () => ({ default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => <a href={href} {...rest}>{children}</a> }));
vi.mock('../src/lib/api', async () => {
  const { ApiError } = await vi.importActual<typeof import('../src/lib/api/client')>('../src/lib/api/client');
  return { ApiError, api: { request: vi.fn() } };
});
vi.mock('../src/lib/update-sheet/files', () => ({ uploadAttachment: vi.fn(async (f: File) => `work/key-${f.name}`) }));

import { api, ApiError } from '../src/lib/api';
import { uploadAttachment } from '../src/lib/update-sheet/files';
import { MyTasksScreen } from '../src/components/work/my-tasks-screen';
import { Nav } from '../src/components/shell/nav';
import { invalidateStageChange, invalidateTicketChange } from '../src/lib/realtime/holder-events';
import { MY_TASKS_KEY, canSubmitForQc, type MyTask, type MyTasks } from '../src/lib/work/my-tasks';
import { isOperationUser, seesMyDashboard, seesMyTasks, type Access } from '../src/lib/auth/access';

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
type Opts = { method?: string; body?: unknown };
const upload = uploadAttachment as unknown as ReturnType<typeof vi.fn>;
const posts = () => request.mock.calls.filter(([, o]) => (o as Opts | undefined)?.method === 'POST').map(([p]) => p);
const serve = (data: MyTasks | Error, submit: () => unknown = () => ({ orderId: 'o1', stage: 'QC', message: 'Sent to your Lead for QC.' }), post: () => unknown = () => ({})) =>
  request.mockImplementation(async (path: string, opts?: Opts) => {
    if (path === '/work/my-tasks') {
      if (data instanceof Error) throw data;
      return data;
    }
    if (opts?.method === 'POST' && path.endsWith('/submit-qc')) return submit();
    if (opts?.method === 'POST' && path.endsWith('/items')) return post();
    return null;
  });
const row = (key: string) => document.querySelector(`[data-task-row="${key}"]`) as HTMLElement;

beforeEach(() => {
  request.mockReset();
  upload.mockClear();
});
/** Opens the dialog of the only row and fills the note. */
const openSubmit = async (note = 'Final build and report') => {
  fireEvent.click(await screen.findByRole('button', { name: 'Submit for QC' }));
  const dialog = screen.getByRole('dialog');
  if (note) fireEvent.change(within(dialog).getByLabelText('Delivery note'), { target: { value: note } });
  return dialog;
};
const pressSubmit = () => fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Submit for QC' }));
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
    expect(first.getAllByRole('link')[0].getAttribute('href')).toBe('/my-work?project=p1');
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

  it('posts a Delivery with the files and the note, then submits, moves the chip to QC and says it was sent', async () => {
    serve(list([task()]));
    wrap(<MyTasksScreen />);
    const dialog = await openSubmit();
    const pdf = new File(['x'], 'report.pdf', { type: 'application/pdf' });
    const png = new File(['y'], 'home.png', { type: 'image/png' });
    fireEvent.change(within(dialog).getByLabelText('Delivery files'), { target: { files: [pdf, png] } });
    expect(within(dialog).getByText('report.pdf')).toBeTruthy();
    expect(posts()).toEqual([]);
    // The list the server sends after the submit.
    serve(list([task({ stage: 'QC', stageLabel: 'QC' })]));
    pressSubmit();
    await waitFor(() => expect(screen.getByRole('status').textContent).toBe('Sent to your Lead for QC.'));
    expect(upload.mock.calls.map(([f, purpose]) => [(f as File).name, purpose])).toEqual([
      ['report.pdf', 'WORK_ATTACHMENT'],
      ['home.png', 'WORK_ATTACHMENT'],
    ]);
    // The Delivery goes to the thread first, the submit second.
    expect(posts()).toEqual(['/work/projects/p1/items', '/work/orders/o1/submit-qc']);
    const sent = request.mock.calls.find(([p]) => p === '/work/projects/p1/items')?.[1] as Opts;
    expect(sent.body).toEqual({
      kind: 'WORK_UPDATE',
      // T-325: a plain update on the card's order; Operation no longer sends the Delivery type.
      updateType: 'UPDATE',
      body: 'Final build and report',
      readyToShare: false,
      attachments: [
        { key: 'work/key-report.pdf', name: 'report.pdf', contentType: 'application/pdf', size: 1 },
        { key: 'work/key-home.png', name: 'home.png', contentType: 'image/png', size: 1 },
      ],
      orderId: 'o1',
    });
    expect(screen.queryByRole('dialog')).toBeNull();
    await waitFor(() => expect(within(row('p1:o1')).getByText('QC')).toBeTruthy());
    expect(within(row('p1:o1')).queryByRole('button', { name: 'Submit for QC' })).toBeNull();
  });

  it('needs a note: nothing is posted or submitted without one', async () => {
    serve(list([task()]));
    wrap(<MyTasksScreen />);
    await openSubmit('');
    pressSubmit();
    expect((await within(screen.getByRole('dialog')).findByRole('alert')).textContent).toBe('Write a short delivery note.');
    expect(posts()).toEqual([]);
  });

  it('does not submit when the Delivery post fails', async () => {
    serve(list([task()]), undefined, () => {
      throw new Error('ECONNRESET');
    });
    wrap(<MyTasksScreen />);
    await openSubmit();
    pressSubmit();
    expect((await within(screen.getByRole('dialog')).findByRole('alert')).textContent).toBe("Couldn't post the delivery. Nothing was submitted. Try again.");
    expect(posts()).toEqual(['/work/projects/p1/items']);

    // A failed upload stops it before the post too.
    request.mockClear();
    upload.mockRejectedValueOnce(new Error('S3 down'));
    fireEvent.change(within(screen.getByRole('dialog')).getByLabelText('Delivery files'), { target: { files: [new File(['x'], 'a.pdf', { type: 'application/pdf' })] } });
    pressSubmit();
    await waitFor(() => expect(within(screen.getByRole('dialog')).getByRole('alert').textContent).toBe("Couldn't post the delivery. Nothing was submitted. Try again."));
    expect(posts()).toEqual([]);
  });

  it("shows the server's words when the submit is refused after the post, and retries the submit only", async () => {
    serve(list([task()]), () => {
      throw new ApiError(409, 'This order is already in QC.', []);
    });
    wrap(<MyTasksScreen />);
    await openSubmit();
    pressSubmit();
    expect((await within(screen.getByRole('dialog')).findByRole('alert')).textContent).toBe('This order is already in QC.');
    expect(within(screen.getByRole('dialog')).getByText('Your delivery is posted in the thread. Only the submit is left.')).toBeTruthy();
    expect(within(screen.getByRole('dialog')).queryByLabelText('Delivery note')).toBeNull();

    serve(list([task()]), () => {
      throw new Error('ECONNRESET');
    });
    pressSubmit();
    await waitFor(() => expect(within(screen.getByRole('dialog')).getByRole('alert').textContent).toBe("Couldn't submit for QC. Try again."));

    serve(list([task({ stage: 'QC', stageLabel: 'QC' })]));
    pressSubmit();
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    // One Delivery post in all; the submit was tried three times.
    expect(posts()).toEqual(['/work/projects/p1/items', '/work/orders/o1/submit-qc', '/work/orders/o1/submit-qc', '/work/orders/o1/submit-qc']);
  });
});

describe('My tasks menu item (T-323: it moved into My dashboard)', () => {
  const labels = () => screen.getAllByRole('link').map((a) => a.textContent);
  const access = (capabilities: Access['capabilities']): Access => ({ systemRole: 'USER', menu: ['my-work', 'team'], toolPermissions: [], capabilities });
  /** The menu as the shell renders it, from the access payload alone. */
  const Menu = ({ a }: { a: Access }) => <Nav menu={a.menu} desk={seesMyDashboard(a)} ops={isOperationUser(a)} />;

  it('is gone: an Ops member gets My dashboard first and My tickets, without asking /work/my-tasks', () => {
    wrap(<Menu a={access({ isOpsMember: true })} />);
    expect(labels()).toEqual(['My dashboard', 'Activity', 'My tickets', 'Meetings', 'Team']);
    expect(screen.getByRole('link', { name: 'My dashboard' }).getAttribute('href')).toBe('/ops-desk');
    expect(screen.getByRole('link', { name: 'My tickets' }).getAttribute('href')).toBe('/my-work');
    expect(request).not.toHaveBeenCalledWith('/work/my-tasks');
  });

  it('leaves the menu as it was when the flag is false or missing', () => {
    expect(seesMyTasks(access({ isOpsMember: false }))).toBe(false);
    expect(seesMyTasks(access({}))).toBe(false);
    expect(seesMyTasks(undefined)).toBe(false);
    wrap(<Menu a={access({ isOpsMember: false })} />);
    expect(labels()).toEqual(['Activity', 'My Work', 'Meetings', 'Team']);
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
