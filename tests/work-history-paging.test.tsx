import { act, cleanup, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, describe, expect, it, vi } from 'vitest';
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: () => undefined, replace: (to: string) => window.history.replaceState(null, '', to) }) }));
import { cmpEventId, mergeChanges, mergeItems, mergeOwn, mergePage, mergePosted, newItemCount, replaceWindow, useDebounced, type Changes } from '../src/lib/work/history';
import type { Item, ProjectView, WorkEvent } from '../src/lib/work/v2';
vi.mock('../src/lib/auth/session', async (orig) => ({ ...(await orig<typeof import('../src/lib/auth/session')>()), useSession: () => ({ user: { id: 'me' } }) }));

// T-196 / ADR 0041: history pages, jumps and `changes` merge into one timeline; search waits 300 ms.

const it_ = (id: string, at: string, over: Partial<Item> = {}): Item => ({
  id, kind: 'WORK_UPDATE', fromSide: 'OPERATION', body: id, readyToShare: false, status: null, statusChangedAt: null, openedByReceiver: true,
  createdAt: at, createdBy: { id: 'u', fullName: 'U' }, owner: null, attachments: [], mine: false, canSetStatus: false, canTakeOver: false, canCancel: false, ...over,
});
const ev = (id: string, itemId: string | null = null): WorkEvent => ({ id, itemId, type: 'POSTED', meta: null, at: '2026-11-30T10:00:00.000Z', actor: null });
const view = (items: Item[], events: WorkEvent[] = [], over: Partial<ProjectView> = {}): ProjectView =>
  ({
    project: { id: 'p1', orderNumber: 'O1', clientName: 'Acme', profileName: 'P', status: 'WIP', dueAt: null, operationTeam: 'Ops', salesTeam: 'Sales' },
    mySide: 'SALES', readOnly: false, issueOpen: false, nextMeeting: null, lastEventId: '5', syncedAt: '2026-11-30T10:00:00.000Z', items, events, ...over,
  }) as ProjectView;
const ids = (xs: { id: string }[]) => xs.map((x) => x.id);
const T = (n: number) => `2026-11-30T10:${String(n).padStart(2, '0')}:00.000Z`;

describe('merging history', () => {
  it('compares event ids as numbers, not text', () => {
    expect(cmpEventId('9', '10')).toBeLessThan(0);
    expect(cmpEventId('10', '10')).toBe(0);
  });

  it('adds an older page above, with no duplicates and the time order kept', () => {
    const cur = view([it_('c', T(3)), it_('d', T(4))], [ev('3', 'c'), ev('4', 'd')], { hasOlder: true, olderCursor: 'x' });
    const page = { items: [it_('a', T(1)), it_('b', T(2)), it_('c', T(3), { body: 'again' })], events: [ev('1', 'a'), ev('2', 'b'), ev('3', 'c')], hasOlder: false, olderCursor: null, hasNewer: true, newerCursor: 'n' };
    const out = mergePage(cur, page, 'older');
    expect(ids(out.items)).toEqual(['a', 'b', 'c', 'd']);
    expect(out.items[2].body).toBe('again');
    expect(ids(out.events)).toEqual(['1', '2', '3', '4']);
    expect(out.hasOlder).toBe(false);
    expect(out.hasNewer).toBeUndefined();
  });

  it('a jump replaces the window and a newer page extends it', () => {
    const jumped = replaceWindow(view([it_('z', T(9))]), { items: [it_('m', T(5)), it_('n', T(6))], events: [], hasOlder: true, olderCursor: 'o', hasNewer: true, newerCursor: 'w' });
    expect(ids(jumped.items)).toEqual(['m', 'n']);
    const more = mergePage(jumped, { items: [it_('o', T(7))], events: [], hasOlder: true, olderCursor: 'o', hasNewer: false, newerCursor: null }, 'newer');
    expect(ids(more.items)).toEqual(['m', 'n', 'o']);
    expect(more.hasNewer).toBe(false);
    expect(more.hasOlder).toBe(true);
  });

  const header = { project: view([]).project, mySide: 'SALES', readOnly: false, issueOpen: true, nextMeeting: null, syncedAt: T(30) } as const;
  const changes = (over: Partial<Changes>): Changes => ({ ...header, lastEventId: '8', hasMore: false, items: [], events: [], removedItemIds: [], ...over }) as Changes;

  it('applies changes: replaces touched items, appends new ones, drops cancelled ones, keeps the order', () => {
    const cur = view([it_('a', T(1)), it_('b', T(2), { status: 'NEW' })], [ev('1', 'a'), ev('2', 'b')], { lastEventId: '5' });
    const out = mergeChanges(cur, changes({ items: [it_('b', T(2), { status: 'DONE' }), it_('c', T(8))], events: [ev('6', 'b'), ev('7', 'c'), ev('2', 'b')], removedItemIds: ['a'], lastEventId: '7' }));
    expect(ids(out.items)).toEqual(['b', 'c']);
    expect(out.items[0].status).toBe('DONE');
    expect(ids(out.events)).toEqual(['2', '6', '7']);
    expect(out.lastEventId).toBe('7');
    expect(out.issueOpen).toBe(true);
  });

  it('never moves the last event id back', () => {
    expect(mergeChanges(view([]), changes({ lastEventId: '3' })).lastEventId).toBe('5');
  });

  it('after a jump, new items wait for "Load newer" but known ones still update', () => {
    const cur = view([it_('m', T(5), { status: 'NEW' })], [], { hasNewer: true, newerCursor: 'w' });
    const out = mergeChanges(cur, changes({ items: [it_('m', T(5), { status: 'DONE' }), it_('q', T(20))], events: [ev('9', 'q')] }));
    expect(ids(out.items)).toEqual(['m']);
    expect(out.items[0].status).toBe('DONE');
    expect(out.events).toEqual([]);
  });

  it('counts new items for the "new updates" pill', () => {
    const cur = view([it_('a', T(1))]);
    expect(newItemCount(cur, { items: [it_('a', T(1)), it_('b', T(2)), it_('c', T(3))], events: [] })).toBe(2);
    expect(newItemCount(cur, { items: [it_('a', T(1))], events: [ev('9', 'a')] })).toBe(1);
    expect(newItemCount(cur, { items: [], events: [] })).toBe(0);
  });

  it("an own action's answer keeps the older pages that are already loaded", () => {
    const cur = view([it_('a', T(1)), it_('b', T(2)), it_('c', T(3))], [], { hasOlder: false, olderCursor: null });
    const next = view([it_('c', T(3), { status: 'DONE' }), it_('d', T(4))], [], { hasOlder: true, olderCursor: 'k' });
    const out = mergeOwn(cur, next);
    expect(ids(out.items)).toEqual(['a', 'b', 'c', 'd']);
    expect(out.items[2].status).toBe('DONE');
    expect(out.hasOlder).toBe(false);
  });

  it('an own answer resets a jumped window to the latest page', () => {
    const next = view([it_('d', T(4))], [], { hasOlder: true, olderCursor: 'k' });
    expect(mergeOwn(view([it_('m', T(1))], [], { hasNewer: true }), next)).toBe(next);
  });

  it('a post reply adds the item and its events but keeps the header and the last event id (ADR 0054)', () => {
    const cur = view([it_('a', T(1)), it_('r', T(2), { status: 'NEW', kind: 'CLIENT_WANTS_UPDATE' })], [ev('1', 'a'), ev('2', 'r')], { lastEventId: '5', issueOpen: false });
    const out = mergePosted(cur, { items: [it_('n', T(9), { mine: true }), it_('r', T(2), { status: 'DONE' })], events: [ev('9', 'n'), ev('10', 'r'), ev('11', null)] });
    expect(ids(out.items)).toEqual(['a', 'r', 'n']);
    expect(out.items[1].status).toBe('DONE');
    expect(ids(out.events)).toEqual(['1', '2', '9', '10', '11']);
    expect(out.lastEventId).toBe('5');
    expect(out.issueOpen).toBe(false);
    const jumped = view([it_('m', T(5))], [], { hasNewer: true });
    expect(mergePosted(jumped, { items: [it_('n', T(9))], events: [] })).toBe(jumped);
  });

  it('mergeItems keeps one copy per id', () => {
    expect(ids(mergeItems([it_('a', T(1))], [it_('a', T(1)), it_('a', T(1))]))).toEqual(['a']);
  });
});

describe('debounce', () => {
  afterEach(() => vi.useRealTimers());
  it('follows the value only after it has been still for the pause', () => {
    vi.useFakeTimers();
    const { result, rerender } = renderHook(({ v }) => useDebounced(v, 300), { initialProps: { v: 'a' } });
    rerender({ v: 'ab' });
    act(() => void vi.advanceTimersByTime(200));
    rerender({ v: 'abc' });
    act(() => void vi.advanceTimersByTime(200));
    expect(result.current).toBe('a');
    act(() => void vi.advanceTimersByTime(100));
    expect(result.current).toBe('abc');
  });
});

describe('project pane paging', () => {
  afterEach(() => cleanup());

  const mount = async (v: ProjectView, history: (url: string) => unknown, focusId: string | null = null) => {
    vi.resetModules();
    vi.doMock('../src/lib/update-sheet/files', () => ({ uploadAttachment: vi.fn(), openAttachment: vi.fn() }));
    const request = vi.fn(async (path: string) => {
      if (path.includes('/history')) return history(path);
      if (path === '/work/quick-phrases') return { SALES: [], OPERATION: [] };
      if (path.includes('/changes')) return { ...v, items: [], events: [], removedItemIds: [], hasMore: false };
      if (path === '/notifications/read-item') return { count: 0 };
      return v;
    });
    vi.doMock('../src/lib/api', () => ({ api: { request, requestFull: async (p: string) => ({ data: await request(p), meta: { nextCursor: null } }) } }));
    const { ProjectPane } = await import('../src/components/work/work-project');
    Element.prototype.scrollIntoView = () => {};
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <ProjectPane projectId="p1" focusId={focusId} notify={vi.fn()} offline={false} onBack={() => {}} />
      </QueryClientProvider>,
    );
    return request;
  };

  it('hides "Load earlier messages" when nothing is older', async () => {
    await mount(view([it_('a', T(1), { body: 'Newest one' })], [], { hasOlder: false, olderCursor: null }), () => ({}));
    await screen.findByText('Newest one');
    expect(screen.queryByRole('button', { name: 'Load earlier messages' })).toBeNull();
  });

  it('loads the earlier page above and hides the button at the start', async () => {
    const request = await mount(
      view([it_('b', T(2), { body: 'Second' })], [], { hasOlder: true, olderCursor: 'cur1' }),
      () => ({ items: [it_('a', T(1), { body: 'First' })], events: [], hasOlder: false, olderCursor: null, hasNewer: true, newerCursor: 'n' }),
    );
    fireEvent.click(await screen.findByRole('button', { name: 'Load earlier messages' }));
    await screen.findByText('First');
    expect(request).toHaveBeenCalledWith('/work/projects/p1/history?before=cur1');
    expect(screen.queryByRole('button', { name: 'Load earlier messages' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Load newer messages' })).toBeNull();
  });

  it('jumps around a linked item that is not loaded and offers "Load newer"', async () => {
    const request = await mount(
      view([it_('z', T(9), { body: 'Latest' })]),
      () => ({ items: [it_('m', T(5), { body: 'Linked' })], events: [], hasOlder: true, olderCursor: 'o', hasNewer: true, newerCursor: 'w' }),
      'm',
    );
    await screen.findByText('Linked');
    expect(request).toHaveBeenCalledWith('/work/projects/p1/history?around=m');
    expect(screen.getByRole('button', { name: 'Load newer messages' })).toBeTruthy();
    expect(screen.queryByText('Latest')).toBeNull();
  });

  it('keeps the loaded page and shows the failure in place when a page cannot load', async () => {
    await mount(view([it_('b', T(2), { body: 'Second' })], [], { hasOlder: true, olderCursor: 'cur1' }), () => {
      throw new Error('down');
    });
    fireEvent.click(await screen.findByRole('button', { name: 'Load earlier messages' }));
    await waitFor(() => expect(screen.getByRole('button', { name: /Retry/ })).toBeTruthy());
    expect(screen.getByText('Second')).toBeTruthy();
  });

  it('asks for changes since the last event on a live notice, not the whole project', async () => {
    const request = await mount(view([it_('a', T(1), { body: 'Hello there' })]), () => ({}));
    await screen.findByText('Hello there');
    const { emitWorkNotice } = await import('../src/lib/realtime/work-notice');
    act(() => emitWorkNotice('p1'));
    // Asked for the changes since the last event (&read=1 is added while at the bottom with the tab visible).
    await waitFor(() => expect(request.mock.calls.some((c) => String(c[0]).startsWith('/work/projects/p1/changes?sinceEventId=5'))).toBe(true));
    expect(request.mock.calls.some((c) => String(c[0]).includes('peek'))).toBe(false);
    // No "new messages" pill: the changes are merged into the history at once.
    expect(screen.queryByRole('button', { name: /new messages?/ })).toBeNull();
  });
});
