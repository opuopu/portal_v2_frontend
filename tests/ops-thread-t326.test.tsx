import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// T-326 / ADR 0068: the Ops thread header, the composer types and quick replies, the calmer bubbles and the
// My tickets list. One set of components for Member, Lead and Manager.

vi.mock('../src/lib/update-sheet/files', () => ({ uploadAttachment: vi.fn(), openAttachment: vi.fn() }));
vi.mock('../src/lib/api', () => {
  class ApiError extends Error {
    status: number;
    constructor(status: number, message: string) {
      super(message);
      this.status = status;
    }
  }
  return { ApiError, api: { request: vi.fn() } };
});
// T-337: both feature switches on (Sent to client is part of client updates).
const flags = vi.hoisted(() => ({ clientUpdates: true, ai: true, dailyLog: true }));
vi.mock('../src/lib/auth/features', () => ({ useFeatures: () => flags, featuresOf: () => flags }));

import { api } from '../src/lib/api';
import { MyTicketsList } from '../src/components/work/my-tickets-list';
import { OpsThreadHeader, TurnButtons, TurnLine } from '../src/components/work/ops-header';
import { PostPanel, pickerTypes, type QcAction } from '../src/components/work/work-composer';
import { ItemBubble, TurnSlot, seenLineIds } from '../src/components/work/work-history';
import { ageIsRed, ageText, filterShortLabel, groupRows, lateByText, phrasesFor, shortAge, type MyTicketList, type MyTicketRow, type PhraseList } from '../src/lib/work/ops-thread';
import type { ThreadTurn } from '../src/lib/work/sales-desk';
import { threadLine } from '../src/lib/work/tickets';
import { buildTimeline, type Item, type ProjectHead } from '../src/lib/work/v2';

const request = api.request as unknown as ReturnType<typeof vi.fn>;
const wrap = (ui: React.ReactNode) => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{ui}</QueryClientProvider>);
const hoursAgo = (h: number) => new Date(Date.now() - h * 3_600_000).toISOString();

beforeEach(() => {
  request.mockReset();
});
afterEach(cleanup);

const item = (extra: Partial<Item> = {}): Item => ({
  id: 'i1',
  kind: 'WORK_UPDATE',
  fromSide: 'OPERATION',
  body: 'Homepage is ready for review',
  readyToShare: false,
  status: 'NEW',
  statusChangedAt: null,
  openedByReceiver: false,
  createdAt: '2026-12-07T10:00:00.000Z',
  createdBy: { id: 'u-op', fullName: 'Rakib Hasan' },
  owner: null,
  attachments: [],
  mine: true,
  canSetStatus: false,
  canTakeOver: false,
  canCancel: false,
  ...extra,
});

describe('quick replies', () => {
  const list: PhraseList = {
    SALES: ['Any update for the client?'],
    OPERATION: ['Working on it, update soon', 'Done, submitting for QC', 'Need more info from the client'],
    actions: {
      SALES: [{ index: 0, text: 'Any update for the client?', action: 'MESSAGE', stages: null }],
      OPERATION: [
        { index: 0, text: 'Working on it, update soon', action: 'MESSAGE', stages: null },
        { index: 1, text: 'Done, submitting for QC', action: 'SUBMIT_QC', stages: ['IN_PROGRESS', 'QC_FAILED'] },
        { index: 2, text: 'Need more info from the client', action: 'REQUEST_INFO', stages: ['TODO', 'IN_PROGRESS', 'QC'] },
      ],
    },
  };

  it('shows only the phrases that fit the stage, keeping each phrase id', () => {
    expect(phrasesFor(list, 'OPERATION', 'IN_PROGRESS').map((p) => p.index)).toEqual([0, 1, 2]);
    expect(phrasesFor(list, 'OPERATION', 'QC').map((p) => [p.index, p.action])).toEqual([
      [0, 'MESSAGE'],
      [2, 'REQUEST_INFO'],
    ]);
    expect(phrasesFor(list, 'OPERATION', 'DELIVERED').map((p) => p.text)).toEqual(['Working on it, update soon']);
    // While the stage is unknown, a phrase bound to stages stays hidden.
    expect(phrasesFor(list, 'OPERATION', undefined).map((p) => p.index)).toEqual([0]);
    expect(phrasesFor(list, null, 'QC')).toEqual([]);
  });

  it('reads an answer without actions as plain messages', () => {
    expect(phrasesFor({ SALES: ['A', 'B'], OPERATION: [] }, 'SALES', null)).toEqual([
      { index: 0, text: 'A', action: 'MESSAGE', stages: null },
      { index: 1, text: 'B', action: 'MESSAGE', stages: null },
    ]);
  });
});

describe('composer types for Operation', () => {
  const choices = () => screen.getAllByRole('radio').map((r) => r.textContent);
  const panel = (props: Partial<Parameters<typeof PostPanel>[0]> = {}) =>
    render(<PostPanel side="OPERATION" order="ORD-1" onClose={() => {}} onPost={async () => {}} onAction={async () => {}} {...props} />);

  // T-338 / ADR 0072: Draft and Delivery are back for Operation and replace the separate Submit for QC choice.
  it('offers Message, Request info, Daily log, Draft, Delivery and Meeting', () => {
    flags.dailyLog = true;
    panel();
    expect(choices()).toEqual(['Message', 'Request info', 'Daily log', 'Draft', 'Delivery', 'Meeting']);
    expect(pickerTypes('OPERATION')).not.toContain('SUBMIT_QC');
    expect(pickerTypes('SALES', { lead: true })).toEqual(['MESSAGE', 'CLIENT_MESSAGE', 'CLIENT_ISSUE', 'MEETING']);
  });

  it('2026-12-14: sends only when the text has at least 2 words', () => {
    panel();
    const send = () => screen.getByRole('button', { name: 'Post update' }) as HTMLButtonElement;
    fireEvent.change(screen.getByLabelText('Work update text'), { target: { value: 'Checked' } });
    expect(send().disabled).toBe(true);
    expect(screen.getByText('Write at least 2 words')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Work update text'), { target: { value: 'Checked it' } });
    expect(send().disabled).toBe(false);
    expect(screen.queryByText('Write at least 2 words')).toBeNull();
  });

  it('hides Daily log while the switch is off and shows it again when on', () => {
    flags.dailyLog = false;
    const { unmount } = panel();
    expect(choices()).toEqual(['Message', 'Request info', 'Draft', 'Delivery', 'Meeting']);
    unmount();
    flags.dailyLog = true;
    panel();
    expect(choices()).toContain('Daily log');
  });

  it('adds QC pass and QC fail for the Lead only while the order is in QC', () => {
    flags.dailyLog = true;
    const { unmount } = panel({ lead: true, qcWaiting: true });
    expect(choices()).toEqual(['Message', 'Request info', 'Daily log', 'Draft', 'Delivery', 'Meeting', 'QC pass', 'QC fail']);
    unmount();
    // Nothing waiting for QC: the Lead sees the normal choices only.
    panel({ lead: true });
    expect(choices()).toEqual(['Message', 'Request info', 'Daily log', 'Draft', 'Delivery', 'Meeting']);
    expect(pickerTypes('OPERATION', { lead: true })).not.toContain('QC_PASS');
    expect(pickerTypes('OPERATION', { qcWaiting: true })).not.toContain('QC_PASS');
  });

  it('posts a Draft straight to Sales, and a member Delivery goes to QC first while a Lead posts it straight', async () => {
    const onPost = vi.fn(async (_input: unknown) => {});
    const { unmount } = panel({ onPost });
    fireEvent.click(screen.getByRole('radio', { name: 'Draft' }));
    expect(screen.getByText(/Goes straight to/)).toBeTruthy();
    expect(screen.queryByText(/Your Lead checks it first/)).toBeNull();
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'First draft of the homepage' } });
    fireEvent.click(screen.getByRole('button', { name: 'Post update' }));
    await waitFor(() => expect(onPost).toHaveBeenCalledWith(expect.objectContaining({ kind: 'WORK_UPDATE', updateType: 'DRAFT' })));
    fireEvent.click(screen.getByRole('radio', { name: 'Delivery' }));
    expect(screen.getByText(/Your Lead checks it first/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Send to QC' })).toBeTruthy();
    unmount();
    panel({ lead: true });
    fireEvent.click(screen.getByRole('radio', { name: 'Delivery' }));
    expect(screen.getByText(/Goes straight to Sales/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Post update' })).toBeTruthy();
  });

  it('passes QC only with all four ticks, and sends back only with notes', async () => {
    const onAction = vi.fn<(a: QcAction) => Promise<void>>(async () => {});
    panel({ lead: true, qcWaiting: true, onAction });
    fireEvent.click(screen.getByRole('radio', { name: 'QC pass' }));
    const pass = screen.getByRole('button', { name: 'QC pass' }) as HTMLButtonElement;
    expect(pass.disabled).toBe(true);
    for (const box of screen.getAllByRole('checkbox')) fireEvent.click(box);
    expect(pass.disabled).toBe(false);
    fireEvent.click(pass);
    await waitFor(() =>
      expect(onAction).toHaveBeenCalledWith({ type: 'QC_PASS', checklist: { matchesRequest: true, linksWork: true, checkedDevices: true, messageClear: true } }),
    );
    cleanup();

    const onFail = vi.fn<(a: QcAction) => Promise<void>>(async () => {});
    panel({ lead: true, qcWaiting: true, onAction: onFail });
    fireEvent.click(screen.getByRole('radio', { name: 'QC fail' }));
    const back = screen.getByRole('button', { name: 'Send back' }) as HTMLButtonElement;
    expect(back.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText('Work update text'), { target: { value: 'The footer links are broken' } });
    fireEvent.click(back);
    await waitFor(() => expect(onFail).toHaveBeenCalledWith({ type: 'QC_FAIL', notes: 'The footer links are broken' }));
  });

  it('opens on Request info with the quick reply text', async () => {
    const onPost = vi.fn(async () => {});
    panel({ onPost, initialType: 'REQUEST_INFO', initialText: 'Need more info from the client' });
    expect(screen.getByRole('radio', { name: 'Request info' }).getAttribute('aria-checked')).toBe('true');
    fireEvent.click(screen.getByRole('button', { name: 'Post update' }));
    await waitFor(() => expect(onPost).toHaveBeenCalledWith(expect.objectContaining({ kind: 'ASK_FEEDBACK', body: 'Need more info from the client' })));
  });
});

describe('calmer bubbles', () => {
  it('keeps Delete in the bubble menu (ADR 0079)', () => {
    const onCancel = vi.fn();
    render(<ItemBubble item={item({ canCancel: true })} events={[]} mySide="OPERATION" first actions={{ onStatus: vi.fn(), onTakeOver: vi.fn(), onCancel }} />);
    expect(screen.queryByRole('button', { name: 'Delete' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Message actions' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Delete' }));
    expect(onCancel).toHaveBeenCalledTimes(1);
  });

  it('gives a Daily log Edit and no Cancel', () => {
    const onEdit = vi.fn();
    const log = item({ kind: 'DAILY_LOG', progress: 40, canEdit: true, canCancel: false });
    render(<ItemBubble item={log} events={[]} mySide="OPERATION" first actions={{ onStatus: vi.fn(), onTakeOver: vi.fn(), onCancel: vi.fn(), onEdit }} />);
    fireEvent.click(screen.getByRole('button', { name: 'Message actions' }));
    expect(screen.queryByRole('menuitem', { name: 'Delete' })).toBeNull();
    fireEvent.click(screen.getByRole('menuitem', { name: 'Edit' }));
    expect(onEdit).toHaveBeenCalledWith(log);
  });

  it('has no menu when there is nothing to do', () => {
    render(<ItemBubble item={item()} events={[]} mySide="OPERATION" first actions={{ onStatus: vi.fn(), onTakeOver: vi.fn(), onCancel: vi.fn() }} />);
    expect(screen.queryByRole('button', { name: 'Message actions' })).toBeNull();
  });

  it('shows seen or not opened only where asked', () => {
    const actions = { onStatus: vi.fn(), onTakeOver: vi.fn(), onCancel: vi.fn() };
    const { rerender } = render(<ItemBubble item={item()} events={[]} mySide="OPERATION" first actions={actions} showSeen={false} />);
    expect(screen.queryByText('Not opened by Sales yet')).toBeNull();
    rerender(<ItemBubble item={item()} events={[]} mySide="OPERATION" first actions={actions} showSeen />);
    expect(screen.getByText('Not opened by Sales yet')).toBeTruthy();
    rerender(<ItemBubble item={item({ openedByReceiver: true })} events={[]} mySide="OPERATION" first actions={actions} showSeen />);
    expect(screen.getByText('Seen by Sales')).toBeTruthy();
  });

  it('keeps the seen line on the latest message of each side and on every ticket bubble', () => {
    const items = [
      item({ id: 'a', createdAt: '2026-12-07T10:00:00.000Z' }),
      item({ id: 'b', createdAt: '2026-12-07T11:00:00.000Z' }),
      item({ id: 't', kind: 'ASK_FEEDBACK', createdAt: '2026-12-07T09:00:00.000Z' }),
      item({ id: 's', fromSide: 'SALES', kind: 'CLIENT_MESSAGE', createdAt: '2026-12-07T08:00:00.000Z' }),
      item({ id: 'q', kind: 'QUICK_UPDATE', status: null, createdAt: '2026-12-07T12:00:00.000Z' }),
    ];
    expect([...seenLineIds(items)].sort()).toEqual(['b', 's', 't']);
  });

  it('shows a ticket bubble as Answered when the reply closed it, and Closed after Resolve', () => {
    const actions = { onStatus: vi.fn(), onTakeOver: vi.fn(), onCancel: vi.fn() };
    const ask = item({ kind: 'ASK_FEEDBACK', body: 'Which logo?' });
    const ev = (type: string, meta: Record<string, unknown>, id: string) => ({ id, itemId: 'i1', type, meta, at: '2026-12-07T10:30:00.000Z', actor: null }) as never;
    const { container, rerender } = render(
      <ItemBubble
        item={ask}
        events={[ev('TICKET_OPENED', {}, '1'), ev('TICKET_CLOSED', { afterMinutes: 30, replyItemId: 'i2', by: 'Nadia' }, '2')]}
        mySide="OPERATION"
        first
        actions={actions}
      />,
    );
    expect(container.querySelector('[data-ticket-chip]')?.textContent).toBe('Answered');
    rerender(
      <ItemBubble item={ask} events={[ev('TICKET_OPENED', {}, '1'), ev('TICKET_CLOSED', { afterMinutes: 30, by: 'Nadia' }, '2')]} mySide="OPERATION" first actions={actions} />,
    );
    expect(container.querySelector('[data-ticket-chip]')?.textContent).toBe('Closed');
    rerender(<ItemBubble item={ask} events={[ev('TICKET_OPENED', {}, '1')]} mySide="OPERATION" first actions={actions} />);
    expect(container.querySelector('[data-ticket-chip="open"]')?.textContent).toMatch(/^Open · /);
  });
});

describe('thread header', () => {
  const project: ProjectHead = {
    id: 'p1',
    orderNumber: 'FO100',
    clientName: 'Maria99',
    profileName: 'Logo',
    status: 'WIP',
    dueAt: null,
    operationTeam: 'Code Crafters',
    salesTeam: 'Sales A',
  };
  const stage = (over: Record<string, unknown> = {}, top: Record<string, unknown> = {}) => ({
    projectId: 'p1',
    workStage: {
      orderId: 'o1',
      orderNumber: 'FO123',
      stage: 'QC_FAILED',
      stageLabel: 'QC failed',
      progress: 60,
      deadlineAt: '2026-12-01T10:00:00.000Z',
      internalDeadlineAt: '2026-12-01T10:00:00.000Z',
      late: true,
      lateDays: 3,
      assignee: { id: 'u-op', name: 'Rakib Hasan' },
      lead: { id: 'u-l', name: 'Imran Khan' },
      ...over,
    },
    openTickets: 3,
    waitingOnUs: 2,
    waitingOnSales: 1,
    orderId: 'o1',
    firstTicketItem: { waitingOnUs: 'i7', waitingOnSales: null },
    ...top,
  });
  const holding = (holder: { id: string; name: string } | null) => ({ profileId: 'pr', profileName: 'Logo', holder, youHold: false, canTakeOver: false, canTakeProfile: false });

  it('shows one line: progress, deadline, Late by X d, the people, the counts and the holder', async () => {
    request.mockImplementation(async (path: string) => (path.endsWith('/work-stage') ? stage() : { holding: holding({ id: 's1', name: 'Rina' }) }));
    const { container } = wrap(<OpsThreadHeader projectId="p1" project={project} holding={holding({ id: 's1', name: 'Rina' })} onJump={() => {}} />);
    await waitFor(() => expect(container.querySelector('[data-people]')).toBeTruthy());
    const order = container.querySelector('[data-ops-order]') as HTMLElement;
    expect(within(order).getByText('60%')).toBeTruthy();
    expect(order.textContent).toContain('Internal ');
    expect(order.textContent).not.toContain('Maria99 | Logo | FO123');
    expect(container.querySelector('[data-late]')?.textContent).toBe('Late by 3 d');
    expect(container.querySelector('[data-late]')?.className).toContain('text-chip-danger-ink');
    expect(container.querySelector('[data-holder]')?.textContent).toBe('Sales: Rina');
    expect(container.querySelector('[data-people]')?.textContent).toBe('Rakib Hasan (Lead: Imran Khan)');
    expect(screen.getByRole('button', { name: 'Waiting on us 2' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Waiting on Sales 1' })).toBeTruthy();
  });

  it('turns the holder red when nobody holds, and has no Late on time', async () => {
    request.mockImplementation(async (path: string) =>
      path.endsWith('/work-stage') ? stage({ late: false, lateDays: 0, stage: 'DONE', stageLabel: 'Done' }) : { holding: holding(null) },
    );
    const { container } = wrap(<OpsThreadHeader projectId="p1" project={project} holding={holding(null)} onJump={() => {}} />);
    await waitFor(() => expect(container.querySelector('[data-holder]')).toBeTruthy());
    const h = container.querySelector('[data-holder]') as HTMLElement;
    expect(h.textContent).toBe('No Sales holder');
    expect(h.getAttribute('title')).toBe('Sales: nobody holding — Sales Lead notified');
    expect(h.className).toContain('text-chip-danger-ink');
    expect(container.querySelector('[data-late]')).toBeNull();
  });

  it('jumps to the first ticket of the pressed count, and a zero count does nothing', async () => {
    request.mockImplementation(async (path: string) => (path.endsWith('/work-stage') ? stage({}, { waitingOnSales: 0 }) : { holding: null }));
    const onJump = vi.fn();
    wrap(<OpsThreadHeader projectId="p1" project={project} holding={null} onJump={onJump} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Waiting on us 2' }));
    expect(onJump).toHaveBeenCalledWith('i7');
    expect((screen.getByRole('button', { name: 'Waiting on Sales 0' }) as HTMLButtonElement).disabled).toBe(true);
  });
});

describe('My tickets list (T-333: one list of threads)', () => {
  const row = (over: Partial<MyTicketRow> = {}): MyTicketRow => ({
    id: 'p1',
    type: 'THREAD',
    name: 'Thread',
    group: 'WAITING_ON_ME',
    bucket: 'WAITING_ON_US',
    waitingOn: 'OPERATION',
    openedAt: hoursAgo(2),
    ageMinutes: 120,
    lastActivityAt: hoursAgo(2),
    projectId: 'p1',
    orderId: 'o1',
    itemId: 'i7',
    orderNumber: 'FO123',
    client: 'Maria99',
    projectName: 'Maria99 | Logo | $250',
    profileName: 'Logo',
    stage: 'IN_PROGRESS',
    stageLabel: 'In progress',
    progress: 40,
    deadlineAt: null,
    late: false,
    assignee: { id: 'u-op', name: 'Rakib Hasan' },
    team: { id: 'team1', name: 'Code Crafters' },
    lastMessage: { text: 'Any update for the client?', byId: 'n', byName: 'Nadia Rahman', at: hoursAgo(2), fromSide: 'SALES' },
    clientIssue: null,
    turn: { side: 'OPERATION', since: hoursAgo(2) },
    ...over,
  });
  const answer = (over: Partial<MyTicketList> = {}): MyTicketList => ({
    role: 'MEMBER',
    side: 'OPERATION',
    filter: 'WAITING_ON_ME',
    counts: { projects: 5, waitingOnMe: 3, waitingOnThem: 0, archived: 1 },
    teams: [],
    remindersToday: 2,
    rows: [
      row({ late: true }),
      row({ id: 'p2', projectId: 'p2', client: 'sokoexpress', clientIssue: { ticketId: 'tk1', text: 'Wants a darker header', openedAt: hoursAgo(1) } }),
      row({ id: 'p3', projectId: 'p3', client: 'coord-client', lastMessage: { text: 'Need client logo files', byId: 'u-op', byName: 'Rakib Hasan', at: hoursAgo(1) } }),
    ],
    ...over,
  });
  const urls = () => request.mock.calls.map((c) => c[0] as string);

  it('ADR 0085: starts on Projects, has three tabs, and Waiting on me shows You:, Client issue, the age and LATE', async () => {
    // Built before the first render, so the ages read against the list's clock.
    const waiting = answer();
    request.mockResolvedValue(answer({ filter: 'PROJECTS' }));
    const onOpen = vi.fn();
    const { container } = wrap(<MyTicketsList selected={null} meId="u-op" onOpen={onOpen} />);
    await screen.findByText('Maria99');
    expect(urls()[0]).toBe('/work/my-tickets?filter=PROJECTS');
    expect(screen.getAllByRole('radio').map((r) => r.getAttribute('aria-label'))).toEqual(['Projects 5', 'Waiting on me 3', 'Waiting on Sales 0']);
    expect(screen.getByRole('radio', { name: /^Projects/ }).getAttribute('aria-checked')).toBe('true');
    expect(screen.getAllByRole('heading', { level: 3 }).map((h) => h.textContent)).toEqual(['Projects · 3']);
    // Projects rows carry the Archive button, outside the row button.
    expect(container.querySelectorAll('[data-ticket-row] [data-archive]')).toHaveLength(3);
    expect(container.querySelector('[data-ticket-row="p1"] button [data-archive]')).toBeNull();
    request.mockResolvedValue(waiting);
    fireEvent.click(screen.getByRole('radio', { name: /^Waiting on me/ }));
    await waitFor(() => expect(urls()).toContain('/work/my-tickets?filter=WAITING_ON_ME'));
    await screen.findByRole('heading', { level: 3, name: 'Waiting on me · 3' });
    expect(container.querySelector('[data-archive]')).toBeNull();
    const first = container.querySelector('[data-ticket-row="p1"]') as HTMLElement;
    expect(first.querySelector('[data-preview]')?.textContent).toBe('Any update for the client?');
    expect(first.querySelector('[data-age]')?.textContent).toBe('2h');
    expect(first.querySelector('[data-age]')?.className).toContain('text-chip-danger-ink');
    expect(first.querySelector('[data-late]')?.textContent).toBe('Late');
    expect(container.querySelector('[data-ticket-row="p2"] [data-preview]')?.textContent).toBe('Client issue · Wants a darker header');
    const theirs = container.querySelector('[data-ticket-row="p3"]') as HTMLElement;
    expect(theirs.querySelector('[data-preview]')?.textContent).toBe('You: Need client logo files');
    // A Member's rows name no assignee and no team.
    expect(first.querySelector('[data-assignee]')).toBeNull();
    expect(container.querySelector('[data-reminders]')?.textContent).toBe('2 reminders due today.');
    fireEvent.click(within(first).getByRole('button'));
    expect(onOpen).toHaveBeenCalledWith(expect.objectContaining({ projectId: 'p1', itemId: 'i7' }));
  });

  it('ADR 0085: the Archived tab asks with filter=ARCHIVED and the search; Unarchive calls DELETE and asks again', async () => {
    request.mockResolvedValue(answer({ side: 'SALES', remindersToday: 1, filter: 'PROJECTS' }));
    const { container } = wrap(<MyTicketsList selected={null} side="SALES" q="maria" onOpen={() => {}} />);
    await screen.findByText('Maria99');
    expect(urls()[0]).toBe('/work/my-tickets?filter=PROJECTS&q=maria');
    expect(container.querySelector('[data-reminders]')?.textContent).toContain('1 client update due today.');
    request.mockImplementation(async (path: string) =>
      path.includes('/archive')
        ? { archived: false }
        : answer({
            side: 'SALES',
            filter: 'ARCHIVED',
            rows: [row({ id: 'a1', projectId: 'a1', client: 'hidden-client', group: 'ALL_CLEAR', name: 'Project', openedAt: hoursAgo(3.5), archived: true })],
          }),
    );
    fireEvent.click(screen.getByRole('button', { name: /^Archived/ }));
    await waitFor(() => expect(urls()).toContain('/work/my-tickets?filter=ARCHIVED&q=maria'));
    await screen.findByText('hidden-client');
    expect(screen.getByRole('heading', { level: 3, name: 'Archived · 1' })).toBeTruthy();
    expect(container.querySelector('[data-ticket-row="a1"] [data-age]')?.textContent).toBe('3h');
    expect(container.querySelector('[data-cleared]')).toBeNull();
    const asks = urls().filter((u) => u.includes('filter=ARCHIVED')).length;
    fireEvent.click(screen.getByRole('button', { name: /^Unarchive / }));
    await waitFor(() => expect(request).toHaveBeenCalledWith('/work/projects/a1/archive', { method: 'DELETE' }));
    await waitFor(() => expect(urls().filter((u) => u.includes('filter=ARCHIVED')).length).toBeGreaterThan(asks));
  });

  it('ADR 0085: Archive on a Projects row calls PUT and asks the list again, without opening the thread', async () => {
    request.mockImplementation(async (path: string) => (path.includes('/archive') ? { archived: true } : answer({ filter: 'PROJECTS' })));
    const onOpen = vi.fn();
    wrap(<MyTicketsList selected={null} onOpen={onOpen} />);
    await screen.findByText('Maria99');
    const asks = urls().filter((u) => u.startsWith('/work/my-tickets')).length;
    fireEvent.click(screen.getByRole('button', { name: 'Archive Maria99 | Logo' }));
    await waitFor(() => expect(request).toHaveBeenCalledWith('/work/projects/p1/archive', { method: 'PUT' }));
    await waitFor(() => expect(urls().filter((u) => u.startsWith('/work/my-tickets')).length).toBeGreaterThan(asks));
    expect(onOpen).not.toHaveBeenCalled();
  });

  it('ADR 0089: Archived is a small link under the row, not a tab; it reads Back to projects while open', async () => {
    request.mockImplementation(async (path: string) => answer({ filter: path.includes('filter=ARCHIVED') ? 'ARCHIVED' : 'PROJECTS' }));
    wrap(<MyTicketsList selected={null} onOpen={() => {}} />);
    await screen.findByText('Maria99');
    expect(screen.queryByRole('radio', { name: /^Archived/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /^Archived/ }));
    await waitFor(() => expect(urls()).toContain('/work/my-tickets?filter=ARCHIVED'));
    fireEvent.click(await screen.findByRole('button', { name: 'Back to projects' }));
    await waitFor(() => expect(urls().filter((u) => u === '/work/my-tickets?filter=PROJECTS').length).toBeGreaterThan(0));
    await screen.findByRole('button', { name: /^Archived/ });
  });

  it('keeps the filters in one row that never wraps, with short labels for a narrow row', async () => {
    request.mockResolvedValue(answer({ side: 'SALES' }));
    const { container } = wrap(<MyTicketsList selected={null} side="SALES" onOpen={() => {}} />);
    await screen.findByText('Maria99');
    const rowEl = container.querySelector('[data-filter-row]') as HTMLElement;
    expect(rowEl.className).toContain('flex-nowrap');
    expect(rowEl.className).toContain('overflow-hidden');
    expect(rowEl.className).not.toMatch(/(^|\s)flex-wrap(\s|$)/);
    expect((rowEl.parentElement as HTMLElement).className).toContain('@container');
    expect([...rowEl.querySelectorAll('[data-short]')].map((e) => e.textContent)).toEqual(['Projects', 'On me', 'On Ops']);
    expect([...rowEl.querySelectorAll('[data-full]')].map((e) => e.textContent)).toEqual(['Projects', 'Waiting on me', 'Waiting on Ops']);
    // The full words show only from 340px of row width; below that the short ones do.
    expect(rowEl.querySelector('[data-short]')?.className).toContain('@min-[400px]:hidden');
    expect(rowEl.querySelector('[data-full]')?.className).toContain('hidden');
    expect(rowEl.querySelectorAll('[data-count]')[1]?.className).toContain('bg-sun');
    expect(rowEl.querySelectorAll('[data-count]')[0]?.className).not.toContain('bg-sun');
    expect(filterShortLabel('ARCHIVED')).toBe('Archived');
  });

  it('gives a Lead one Mine | Team toggle, Mine first: Ops Mine sends mine=1, Sales Team sends team=1', async () => {
    request.mockResolvedValue(answer({ role: 'LEAD' }));
    const lead = wrap(<MyTicketsList selected={null} onOpen={() => {}} />);
    await screen.findByText('Maria99');
    expect((lead.container.querySelector('[data-ticket-row="p1"] [data-assignee]') as HTMLElement).textContent).toBe('Rakib Hasan');
    expect(screen.getAllByRole('radiogroup', { name: 'Threads shown' })).toHaveLength(1);
    const mine = screen.getByRole('radio', { name: 'Mine' });
    expect(mine.getAttribute('aria-checked')).toBe('true');
    expect(mine.getAttribute('title')).toBe('Mine: threads on your orders, plus orders not assigned yet');
    expect(screen.getByRole('radio', { name: 'Team' }).getAttribute('title')).toBe('Team: every thread waiting on the team');
    await waitFor(() => expect(urls()).toContain('/work/my-tickets?filter=PROJECTS&mine=1'));
    fireEvent.click(screen.getByRole('radio', { name: 'Team' }));
    // Team is the answer without mine=1 (already cached from the first ask).
    expect(screen.getByRole('radio', { name: 'Team' }).getAttribute('aria-checked')).toBe('true');
    cleanup();

    request.mockReset();
    request.mockResolvedValue(answer({ role: 'LEAD', side: 'SALES' }));
    wrap(<MyTicketsList selected={null} side="SALES" onOpen={() => {}} />);
    await screen.findByText('Maria99');
    expect(screen.getByRole('radio', { name: 'Mine' }).getAttribute('aria-checked')).toBe('true');
    expect(screen.getByRole('radio', { name: 'Mine' }).getAttribute('title')).toBe('Mine: threads on the profiles you hold, plus profiles nobody holds');
    fireEvent.click(screen.getByRole('radio', { name: 'Team' }));
    await waitFor(() => expect(urls()).toContain('/work/my-tickets?filter=PROJECTS&team=1'));
    cleanup();

    request.mockReset();
    request.mockResolvedValue(
      answer({
        role: 'MANAGER',
        teams: [
          { id: 'team1', name: 'Code Crafters' },
          { id: 'team2', name: 'Pixel' },
        ],
      }),
    );
    const mgr = wrap(<MyTicketsList selected={null} onOpen={() => {}} />);
    await screen.findByText('Maria99');
    // T-339: an Ops Manager has Mine | Team too, starting on Team (the whole line); Mine sends mine=1.
    expect(screen.getByRole('radio', { name: 'Team' }).getAttribute('aria-checked')).toBe('true');
    expect(screen.getByRole('radio', { name: 'Mine' }).getAttribute('title')).toBe('Mine: threads on orders assigned to you');
    fireEvent.click(screen.getByRole('radio', { name: 'Mine' }));
    await waitFor(() => expect(urls()).toContain('/work/my-tickets?filter=PROJECTS&mine=1'));
    fireEvent.click(screen.getByRole('radio', { name: 'Team' }));
    expect((mgr.container.querySelector('[data-ticket-row="p1"] [data-team]') as HTMLElement).textContent).toBe(' · Code Crafters');
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'team2' } });
    await waitFor(() => expect(urls()).toContain('/work/my-tickets?filter=PROJECTS&teamId=team2'));
  });

  it('groups by tab, words the age and the late line', () => {
    expect(groupRows([row({ id: 'c', group: 'ALL_CLEAR' }), row({ id: 'm' })]).map((g) => [g.group, g.rows.map((r) => r.id)])).toEqual([['WAITING_ON_ME', ['m']]]);
    expect(groupRows([row({ id: 'c', group: 'ALL_CLEAR' }), row({ id: 'm' })], 'PROJECTS').map((g) => [g.group, g.rows.map((r) => r.id)])).toEqual([['PROJECTS', ['c', 'm']]]);
    expect(groupRows([row({ id: 'a', group: 'ALL_CLEAR', archived: true })], 'ARCHIVED').map((g) => [g.group, g.rows.map((r) => r.id)])).toEqual([['ARCHIVED', ['a']]]);
    expect(groupRows([], 'ARCHIVED')).toEqual([]);
    const now = Date.parse('2026-12-10T12:00:00.000Z');
    expect(shortAge('2026-12-10T11:29:00.000Z', now)).toBe('31m');
    expect(shortAge('2026-12-10T10:00:00.000Z', now)).toBe('2h');
    expect(ageText('2026-12-10T11:35:00.000Z', now)).toBe('25 min');
    expect(ageText('2026-12-10T09:00:00.000Z', now)).toBe('3 h');
    expect(ageText('2026-12-08T09:00:00.000Z', now)).toBe('2 d');
    expect(ageIsRed('2026-12-10T00:01:00.000Z', now)).toBe(false);
    expect(ageIsRed('2026-12-09T23:59:00.000Z', now)).toBe(true);
    expect(lateByText(3)).toBe('Late by 3 d');
  });
});

describe('whose turn (T-333)', () => {
  const turn = (over: Partial<ThreadTurn> = {}): ThreadTurn => ({
    side: 'OPERATION',
    since: hoursAgo(1),
    ageMinutes: 6,
    preview: 'Need the logo',
    latestItemId: 'i1',
    cleared: null,
    clientIssue: null,
    line: 'Waiting on Ops · 6m — Need the logo',
    canAct: true,
    canClear: true,
    canSendToClient: false,
    canResolveIssue: false,
    reopenable: null,
    ...over,
  });
  const project: ProjectHead = {
    id: 'p1',
    orderNumber: 'FO100',
    clientName: 'Maria99',
    profileName: 'Logo',
    status: 'WIP',
    dueAt: null,
    operationTeam: 'Code Crafters',
    salesTeam: 'Sales A',
  };

  it('shows the turn line in the header only for a Client issue, in place of the counts, and resolves it', async () => {
    const t = turn({
      clientIssue: { ticketId: 'tk9', itemId: 'i5', text: 'Wrong colour', openedAt: hoursAgo(2), ageMinutes: 120 },
      line: 'Client issue open · 2h — Wrong colour',
      canResolveIssue: true,
    });
    request.mockImplementation(async (path: string) =>
      path.endsWith('/work-stage')
        ? { projectId: 'p1', workStage: null, openTickets: 1, waitingOnUs: 1, waitingOnSales: 0, turn: t }
        : path === '/tickets/tk9/resolve'
          ? {}
          : { holding: null },
    );
    const onJump = vi.fn();
    const { container } = wrap(
      <OpsThreadHeader
        projectId="p1"
        project={project}
        holding={{ profileId: 'pr', profileName: 'Logo', holder: { id: 's1', name: 'Rina' }, youHold: false, canTakeOver: false, canTakeProfile: false }}
        onJump={onJump}
      />,
    );
    const line = await screen.findByRole('button', { name: 'Client issue open · 2h — Wrong colour' });
    expect(container.querySelector('[data-ticket-counts]')).toBeNull();
    fireEvent.click(line);
    expect(onJump).toHaveBeenCalledWith('i5');
    fireEvent.click(screen.getByRole('button', { name: 'Resolve' }));
    await waitFor(() => expect(request.mock.calls.map((c) => c[0])).toContain('/tickets/tk9/resolve'));
  });

  it('lets Sales reopen a closed Client issue with a reason', async () => {
    request.mockResolvedValue({});
    wrap(<TurnLine projectId="p1" turn={turn({ side: null, line: 'All clear', canAct: false, canClear: false, reopenable: { ticketId: 'tk9', closedAt: hoursAgo(3) } })} />);
    fireEvent.click(screen.getByRole('button', { name: 'Reopen' }));
    const save = screen.getAllByRole('button', { name: 'Reopen' }).at(-1) as HTMLButtonElement;
    expect(save.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText('Reason'), { target: { value: 'Still the old colour' } });
    fireEvent.click(save);
    await waitFor(() => expect(request).toHaveBeenCalledWith('/tickets/tk9/reopen', { method: 'POST', body: { reason: 'Still the old colour' } }));
  });

  it('shows Acknowledged · Done under the latest message for the receiver and Sent to client for Sales; Close is in the ⋯ menu, never here', async () => {
    request.mockResolvedValue({ turn: turn({ side: null, canAct: false }) });
    const actions = { onStatus: vi.fn(), onTakeOver: vi.fn(), onCancel: vi.fn() };
    const slot = (t: ThreadTurn) => ({ itemId: 'i1', node: <TurnButtons projectId="p1" turn={t} /> });
    const { rerender } = wrap(
      <TurnSlot.Provider value={slot(turn())}>
        <ItemBubble item={item({ mine: false, fromSide: 'SALES' })} events={[]} mySide="OPERATION" first actions={actions} />
        <ItemBubble item={item({ id: 'i0', mine: false, fromSide: 'SALES' })} events={[]} mySide="OPERATION" first actions={actions} />
      </TurnSlot.Provider>,
    );
    expect(screen.getAllByRole('group', { name: 'Reply to this message' })).toHaveLength(1);
    expect(screen.queryByRole('button', { name: 'Sent' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'On it' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Noted' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Acknowledged' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Close' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Clear' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    await waitFor(() => expect(request).toHaveBeenCalledWith('/work/projects/p1/turn', { method: 'POST', body: { action: 'DONE' } }));
    rerender(
      <QueryClientProvider client={new QueryClient()}>
        <TurnSlot.Provider value={slot(turn({ canSendToClient: true }))}>
          <ItemBubble item={item({ mine: false })} events={[]} mySide="SALES" first actions={actions} />
        </TurnSlot.Provider>
      </QueryClientProvider>,
    );
    expect(screen.getByRole('button', { name: 'Sent' })).toBeTruthy();
    // The sender: the thread waits on the other side, so nothing shows under the message.
    rerender(
      <QueryClientProvider client={new QueryClient()}>
        <TurnSlot.Provider value={slot(turn({ canAct: false, canClear: true }))}>
          <ItemBubble item={item({ mine: true })} events={[]} mySide="OPERATION" first actions={actions} />
        </TurnSlot.Provider>
      </QueryClientProvider>,
    );
    expect(screen.queryByRole('group', { name: 'Reply to this message' })).toBeNull();
  });

  it('has no status control, and keeps only the turn, Sent to client and Resolved grey lines', () => {
    const actions = { onStatus: vi.fn(), onTakeOver: vi.fn(), onCancel: vi.fn() };
    const ev = (type: string, meta: Record<string, unknown>, id: string) =>
      ({ id, itemId: 'i1', type, meta, at: '2026-12-07T10:30:00.000Z', actor: { id: 'a', fullName: 'Nadia Rahman', side: 'SALES' } }) as never;
    render(
      <ItemBubble
        item={item({ mine: false, fromSide: 'SALES', canSetStatus: true })}
        events={[
          ev('STATUS_CHANGED', { to: 'DONE' }, '1'),
          ev('TOOK_OVER', {}, '2'),
          ev('TICKET_OPENED', { type: 'REQUEST_INFO' }, '3'),
          ev('TICKET_CLOSED', { how: 'REPLY', by: 'Nadia' }, '4'),
          ev('TURN_CLEARED', { how: 'NOTED', by: 'Rafi', line: 'Noted by Rafi' }, '5'),
          ev('TURN_CLEARED', { how: 'SENT_TO_CLIENT', by: 'Rina' }, '6'),
          ev('TICKET_CLOSED', { how: 'RESOLVE', type: 'CLIENT_ISSUE', line: 'Resolved by Rafi' }, '7'),
        ]}
        mySide="OPERATION"
        first
        actions={actions}
      />,
    );
    expect(screen.queryByRole('button', { name: /Change status/ })).toBeNull();
    // T-380: Noted, Resolved and Sent to client leave no grey line under the bubble; they are in the Full log.
    expect(screen.queryByText('Noted by Rafi')).toBeNull();
    expect(document.querySelector('[data-mark]')).toBeNull();
    // ADR 0103: Sent is a log line under the message, and also the chip in the corner; with no proof there is nothing to open.
    const line = document.querySelector('div[data-reply="SENT_TO_CLIENT"]');
    expect(line?.textContent).toMatch(/^Sent by Rina, /);
    expect(document.querySelector('span[data-reply="SENT_TO_CLIENT"]')?.textContent).toBe('Sent · Rina');
    expect(screen.queryByRole('button', { name: 'View proof' })).toBeNull();
    expect(screen.queryByText('Resolved by Rafi')).toBeNull();
    expect(screen.queryByText(/marked it|took over|ticket opened|Ticket closed/)).toBeNull();
    expect(threadLine({ type: 'TICKET_CLOSED', meta: { how: 'REPLY' }, actor: null } as never)).toBeNull();
    // T-339 / ADR 0073: the new marks, from the server's line or from how.
    expect(threadLine({ type: 'TURN_CLEARED', meta: { how: 'ACKNOWLEDGED', line: '✓ Acknowledged by Sumon' }, actor: null } as never)).toBe('✓ Acknowledged by Sumon');
    expect(threadLine({ type: 'TURN_CLEARED', meta: { how: 'DONE', by: 'Mita' }, actor: null } as never)).toBe('✓ Done by Mita');
    expect(threadLine({ type: 'TURN_CLEARED', meta: { how: 'CLEARED', by: 'Rafi' }, actor: null } as never)).toBe('✓ Ticket closed by Rafi');
  });

  it('ADR 0103: the proof of Sent to client is on the message for everyone, closed until clicked', () => {
    const actions = { onStatus: vi.fn(), onTakeOver: vi.fn(), onCancel: vi.fn() };
    const sent = (contentType: string, name: string) =>
      [{ id: '6', itemId: 'i1', type: 'TURN_CLEARED', meta: { how: 'SENT_TO_CLIENT', by: 'Rina', proof: { key: `SENT_PROOF/a/${name}`, name, contentType, size: 2048 } }, at: '2026-12-07T10:30:00.000Z', actor: null }] as never;
    const show = (events: never) =>
      render(
        <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
          <ItemBubble item={item({ mine: true, fromSide: 'OPERATION' })} events={events} mySide="OPERATION" first actions={actions} />
        </QueryClientProvider>,
      );
    show(sent('image/png', 'sent.png'));
    expect(screen.queryByText('sent.png')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'View proof' }));
    expect(screen.getByText('sent.png')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Hide proof' }));
    expect(screen.queryByText('sent.png')).toBeNull();
    cleanup();
    show(sent('application/pdf', 'sent.pdf'));
    expect(screen.getByRole('button', { name: 'Open proof (PDF)' })).toBeTruthy();
    cleanup();
    // ADR 0105: a proof deleted after its days says so at once, with nothing to open.
    const old = sent('image/png', 'sent.png') as unknown as { meta: { proof: object } }[];
    old[0].meta.proof = { ...old[0].meta.proof, removed: true };
    show(old as never);
    expect(document.querySelector('div[data-reply="SENT_TO_CLIENT"]')?.textContent).toMatch(/ · No longer kept$/);
    expect(screen.queryByRole('button', { name: 'View proof' })).toBeNull();
  });

  it('shows Acknowledged and Done as coloured chips, the latest answer winning; Close stays a grey line', () => {
    const actions = { onStatus: vi.fn(), onTakeOver: vi.fn(), onCancel: vi.fn() };
    const ev = (how: string, id: string) => ({ id, itemId: 'i1', type: 'TURN_CLEARED', meta: { how, by: 'Sabbir Khan' }, at: '2026-12-07T10:30:00.000Z', actor: null }) as never;
    const { rerender } = render(<ItemBubble item={item({ mine: true, fromSide: 'SALES' })} events={[ev('ACKNOWLEDGED', '1')]} mySide="SALES" first actions={actions} />);
    expect(document.querySelector('[data-reply="ACKNOWLEDGED"]')?.textContent).toBe('Acknowledged · Sabbir Khan');
    rerender(
      <ItemBubble item={item({ mine: true, fromSide: 'SALES' })} events={[ev('ACKNOWLEDGED', '1'), ev('DONE', '2'), ev('CLEARED', '3')]} mySide="SALES" first actions={actions} />,
    );
    expect(document.querySelector('[data-reply="DONE"]')?.textContent).toBe('Done · Sabbir Khan');
    expect(document.querySelector('[data-reply="ACKNOWLEDGED"]')).toBeNull();
    // 2026-12-14: every press also stays as a log line under the message, with an icon, in order.
    // T-380: no grey lines under the bubble for an answer; the chip shows the furthest one.
    expect(document.querySelectorAll('[data-mark]')).toHaveLength(0);
    // 2026-12-14: Close is a centred note in the thread now, not a line under the message.
    expect(screen.queryByText(/Ticket closed by/)).toBeNull();
  });

  it('2026-12-14: the ticket opening and closing are centred notes in the thread, like "closed it" and "Reopened"', () => {
    const at = '2026-12-07T10:30:00.000Z';
    const msg = item({ id: 'i1', mine: false, fromSide: 'SALES', createdAt: at });
    const events = [
      { id: 'o1', itemId: 'i1', type: 'TICKET_OPENED', meta: { type: 'THREAD', side: 'OPERATION', line: 'Ticket opened · waiting on Operation' }, at, actor: null },
      { id: 'c1', itemId: 'i1', type: 'TURN_CLEARED', meta: { how: 'CLEARED', by: 'Sabbir Khan' }, at: '2026-12-07T11:00:00.000Z', actor: { id: 'a', fullName: 'Sabbir Khan', side: 'OPERATION' } },
      { id: 'd1', itemId: 'i1', type: 'TURN_CLEARED', meta: { how: 'DONE', by: 'Sabbir Khan' }, at, actor: null },
    ];
    const notes = buildTimeline({ items: [msg], events } as never).filter((t) => t.kind === 'note').map((t) => (t as { text: string }).text);
    // T-380: only "closed the ticket" stays between the messages; the opening is in the Full log.
    expect(notes).toHaveLength(1);
    expect(notes[0]).toMatch(/^Sabbir \(Operation\) closed the ticket · /);
  });

  it('2026-12-14: hides an answer already pressed on the latest message; the others stay', () => {
    const actions = { onStatus: vi.fn(), onTakeOver: vi.fn(), onCancel: vi.fn() };
    const slot = (t: ThreadTurn) => ({ itemId: 'i1', node: <TurnButtons projectId="p1" turn={t} /> });
    const { rerender } = wrap(
      <TurnSlot.Provider value={slot(turn({ marked: ['ACKNOWLEDGED'] }))}>
        <ItemBubble item={item({ mine: false, fromSide: 'SALES' })} events={[]} mySide="OPERATION" first actions={actions} />
      </TurnSlot.Provider>,
    );
    expect(screen.queryByRole('button', { name: 'Acknowledged' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Done' })).toBeTruthy();
    rerender(
      <QueryClientProvider client={new QueryClient()}>
        <TurnSlot.Provider value={slot(turn({ marked: ['ACKNOWLEDGED', 'DONE'] }))}>
          <ItemBubble item={item({ mine: false, fromSide: 'SALES' })} events={[]} mySide="OPERATION" first actions={actions} />
        </TurnSlot.Provider>
      </QueryClientProvider>,
    );
    expect(screen.queryByRole('group', { name: 'Reply to this message' })).toBeNull();
  });
});
