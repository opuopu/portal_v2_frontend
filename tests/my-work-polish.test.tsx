import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// T-185 / T-186 / T-187 (ADR 0039): sync timer, Show menu, update bar, search suggestions.

vi.mock('next/link', () => ({ default: ({ href, children }: { href: string; children: React.ReactNode }) => <a href={href}>{children}</a> }));
vi.mock('../src/lib/update-sheet/files', () => ({ uploadAttachment: vi.fn(), openAttachment: vi.fn() }));
vi.mock('../src/lib/api', () => {
  const request = vi.fn();
  return { api: { request, requestFull: async (p: string) => ({ data: await request(p), meta: { limit: 30, nextCursor: null, at: '2026-11-30T00:00:00.000Z', changedIds: [] } }) }  };
});
vi.mock('../src/lib/auth/session', () => ({ useSession: () => ({ user: { id: 'u1' } }) }));
vi.mock('../src/lib/auth/access', () => ({ useAccess: () => ({ data: { systemRole: 'USER' }, isLoading: false }) }));
vi.mock('../src/components/work/work-project', () => ({ ProjectPane: ({ projectId }: { projectId: string }) => <p>open:{projectId}</p>, projectKey: (id: string) => ['work', 'project', id] }));

import { api } from '../src/lib/api';
import { MyWorkScreen } from '../src/components/work/my-work-screen';
import { useCooldown } from '../src/lib/work/cooldown';
import { rankProjects, readRecent, recordRecent } from '../src/lib/work/recent';
import { emitWorkNotice } from '../src/lib/realtime/work-notice';

const request = api.request as unknown as ReturnType<typeof vi.fn>;
const wrap = (ui: React.ReactNode) => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{ui}</QueryClientProvider>);
const mk = (id: string, name: string) => ({
  id, orderNumber: `ORD-${id}`, clientName: name, profileName: 'wx', status: 'WIP', dueAt: null, operationTeam: 'Code Crafters', salesTeam: 'Sales A', name,
});
const projects = [mk('p1', 'Harbor Bites'), mk('p2', 'Northwind Traders'), mk('p3', 'Harbour Lights Studio')];
const open = projects.map((p) => ({ ...p, lastLine: null, activityAt: null, canClose: false }));
const urls = () => request.mock.calls.map((c) => String(c[0]));
const ids = (l: { id: string }[]) => l.map((p) => p.id);

function serve(me: object = {}) {
  request.mockImplementation(async (url: string) => {
    if (url === '/work/me') return { sides: ['SALES'], readOnly: false, teams: [], profiles: [], ...me };
    if (url.startsWith('/work/open-projects')) return open;
    if (url === '/work/sync-status') return { lastSuccessAt: null };
    if (url.startsWith('/work/search/groups')) {
      const q = (new URL(url, 'http://x').searchParams.get('q') ?? '').toLowerCase();
      return { q, groups: [{ key: 'mine', label: 'My projects', rows: projects.filter((p) => p.name.toLowerCase().includes(q)), nextCursor: null, hasMore: false }] };
    }
    if (url.startsWith('/work/search')) {
      const q = decodeURIComponent(new URL(url, 'http://x').searchParams.get('q') ?? '').toLowerCase();
      return projects.filter((p) => p.name.toLowerCase().includes(q));
    }
    return [];
  });
}

beforeEach(() => {
  request.mockReset();
  window.localStorage.clear();
  globalThis.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
  Element.prototype.scrollIntoView = () => {};
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('sync timer', () => {
  function Probe() {
    const c = useCooldown(30);
    return (
      <button type="button" onClick={c.start}>
        {c.left > 0 ? `Sync again in ${c.left}s` : 'Refresh'}
      </button>
    );
  }
  it('counts down from 30 and returns', () => {
    vi.useFakeTimers();
    render(<Probe />);
    fireEvent.click(screen.getByRole('button'));
    expect(screen.getByRole('button').textContent).toBe('Sync again in 30s');
    act(() => void vi.advanceTimersByTime(10_000));
    expect(screen.getByRole('button').textContent).toBe('Sync again in 20s');
    act(() => void vi.advanceTimersByTime(20_000));
    expect(screen.getByRole('button').textContent).toBe('Refresh');
  });

  // ADR 0058: Refresh all only reloads the saved lists, so it has no 30-second wait.
  it('My tickets has no Refresh button (it updates live) and no 30s cooldown; the other lists keep Refresh all', async () => {
    serve();
    wrap(<MyWorkScreen side="SALES" />);
    await screen.findByRole('button', { name: 'More list actions' });
    expect(screen.queryByRole('button', { name: 'Refresh all' })).toBeNull();
    expect(screen.queryByText('Sync again in 30s')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'More list actions' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Show WIP' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Refresh all' }));
    expect(screen.getByRole('button', { name: 'Refresh all' })).toBeTruthy();
  });
});

describe('Filter popover quick filters', () => {
  const boxes = () => screen.getAllByRole('checkbox').map((c) => (c.closest('label') as HTMLElement).textContent);
  it('offers only the allowed quick filters', async () => {
    serve();
    wrap(<MyWorkScreen side="SALES" />);
    // T-333: the Sales Open tab is My tickets; the project filters live on the other lists (the ... menu).
    fireEvent.click(await screen.findByRole('button', { name: 'More list actions' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Show WIP' }));
    fireEvent.click(await screen.findByRole('button', { name: /^Filter/ }));
    expect(boxes()).toEqual(['Unread', 'Missing amount', 'Muted']);
  });
  it('offers only Unread to someone with no KAM filter', async () => {
    serve({ sides: ['OPERATION'] });
    wrap(<MyWorkScreen side={null} />);
    fireEvent.click(await screen.findByRole('button', { name: /^Filter/ }));
    expect(boxes()).toEqual(['Unread', 'Muted']);
  });
});

describe('update bar', () => {
  it('counts distinct projects updated, and Refresh refetches the lists and clears', async () => {
    serve();
    wrap(<MyWorkScreen side={null} />);
    await screen.findByText('Harbor Bites | wx');
    expect(screen.queryByText(/projects? updated/)).toBeNull();
    act(() => emitWorkNotice('p1'));
    expect(await screen.findByText('1 project updated')).toBeTruthy();
    // The same project again does not count twice.
    act(() => emitWorkNotice('p1'));
    expect(screen.getByText('1 project updated')).toBeTruthy();
    act(() => emitWorkNotice('p2'));
    expect(await screen.findByText('2 projects updated')).toBeTruthy();
    const before = urls().filter((u) => u.startsWith('/work/open-projects')).length;
    fireEvent.click(screen.getByRole('button', { name: /2 projects updated/ }));
    // Refresh invalidates the open tab and lists, so they are fetched again; no since= merge.
    await waitFor(() => expect(urls().filter((u) => u.startsWith('/work/open-projects')).length).toBeGreaterThan(before));
    expect(urls().some((u) => u.includes('/work/open-projects?since'))).toBe(false);
    expect(screen.queryByText(/projects? updated/)).toBeNull();
  });
});

describe('search suggestions', () => {
  it('ranks partial matches best first', () => {
    expect(ids(rankProjects(projects, 'harb'))).toEqual(['p1', 'p3']);
    expect(ids(rankProjects(projects, 'ORD-p2'))[0]).toBe('p2');
  });
  it('keeps the last five per user', () => {
    for (let i = 1; i <= 7; i++) recordRecent('u1', { id: `p${i}`, name: `P${i}` });
    recordRecent('u1', { id: 'p5', name: 'P5' });
    expect(readRecent('u1').map((r) => r.id)).toEqual(['p5', 'p7', 'p6', 'p4', 'p3']);
    expect(readRecent('u2')).toEqual([]);
  });
  // T-285: the box suggests only recent projects while empty; typed text shows grouped results in place of the tab list.
  it('shows recent when empty, grouped results while typing, and picking opens and records', async () => {
    recordRecent('u1', { id: 'p2', name: 'Northwind Traders' });
    serve();
    wrap(<MyWorkScreen side={null} />);
    await screen.findByText('Harbor Bites | wx');
    const box = screen.getByRole('combobox', { name: 'Search projects' });
    fireEvent.focus(box);
    expect((await screen.findAllByRole('option')).map((o) => o.textContent)).toEqual(['Northwind Traders']);
    fireEvent.change(box, { target: { value: 'harb' } });
    // No typed-suggestion dropdown any more.
    expect(screen.queryAllByRole('option')).toHaveLength(0);
    const group = await screen.findByRole('region', { name: 'My projects' });
    expect(within(group).getAllByRole('button').map((r) => r.querySelector('span')?.textContent)).toEqual(['Harbor Bites | wx', 'Harbour Lights Studio | wx']);
    expect(screen.queryByText('Northwind Traders | wx')).toBeNull();
    expect(urls().some((u) => u.startsWith('/work/search/groups?q=harb'))).toBe(true);
    expect(urls().some((u) => u.startsWith('/work/search?'))).toBe(false);
    fireEvent.click(within(group).getByText('Harbour Lights Studio | wx'));
    expect(await screen.findByText('open:p3')).toBeTruthy();
    expect(readRecent('u1')[0]?.id).toBe('p3');
  });
  it('picking a recent project opens it', async () => {
    recordRecent('u1', { id: 'p2', name: 'Northwind Traders' });
    serve();
    wrap(<MyWorkScreen side={null} />);
    await screen.findByText('Harbor Bites | wx');
    const box = screen.getByRole('combobox', { name: 'Search projects' });
    fireEvent.focus(box);
    await screen.findAllByRole('option');
    fireEvent.keyDown(box, { key: 'Enter' });
    expect(await screen.findByText('open:p2')).toBeTruthy();
  });
  it('Escape closes the recent list', async () => {
    recordRecent('u1', { id: 'p2', name: 'Northwind Traders' });
    serve();
    wrap(<MyWorkScreen side={null} />);
    await screen.findByText('Harbor Bites | wx');
    const box = screen.getByRole('combobox', { name: 'Search projects' });
    fireEvent.focus(box);
    await screen.findAllByRole('option');
    fireEvent.keyDown(box, { key: 'Escape' });
    expect(screen.queryAllByRole('option')).toHaveLength(0);
  });
});
