import { act, cleanup, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// T-204 / ADR 0044: sidebar width, row line 1 and amount, avatar letter, one-line tabs, Filter popover and chips.

vi.mock('next/link', () => ({ default: ({ href, children }: { href: string; children: React.ReactNode }) => <a href={href}>{children}</a> }));
vi.mock('../src/lib/update-sheet/files', () => ({ uploadAttachment: vi.fn(), openAttachment: vi.fn() }));
vi.mock('../src/lib/api', () => {
  const request = vi.fn();
  return { api: { request, requestFull: async (p: string) => ({ data: await request(p), meta: { limit: 30, nextCursor: null, at: '2026-11-30T00:00:00.000Z', changedIds: [] } }) } };
});
vi.mock('../src/lib/auth/session', () => ({ useSession: () => ({ user: { id: 'u1' } }) }));
vi.mock('../src/lib/auth/access', () => ({ useAccess: () => ({ data: { systemRole: 'USER' }, isLoading: false }) }));
vi.mock('../src/components/work/work-project', () => ({ ProjectPane: ({ projectId }: { projectId: string }) => <p>open:{projectId}</p>, projectKey: (id: string) => ['work', 'project', id] }));

import { api } from '../src/lib/api';
import { MyWorkScreen } from '../src/components/work/my-work-screen';
import { ProjectList } from '../src/components/work/work-list';
import { buildChips, readQuick, useQuickFilters } from '../src/lib/work/quick-filters';
import { SIDEBAR_DEFAULT, SIDEBAR_MAX, SIDEBAR_MIN, clampWidth, formatAmount, readWidth, rowLetter, rowTitle, writeWidth } from '../src/lib/work/sidebar';
import type { ListRow } from '../src/lib/work/v2';

const request = api.request as unknown as ReturnType<typeof vi.fn>;
const wrap = (ui: React.ReactNode) => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{ui}</QueryClientProvider>);
const urls = () => request.mock.calls.map((c) => String(c[0]));

const head = (over: Partial<ListRow> = {}): ListRow => ({
  id: 'p1', orderNumber: 'ORD-1', clientName: 'Maria99', profileName: 'Logo Pro', status: 'WIP', dueAt: null, operationTeam: 'Ops A', salesTeam: 'Sales A',
  name: 'Maria99 | Logo Pro | $5,000', amountMissing: false, amountCents: 500000, lastLine: { text: 'Draft ready', byId: 'x', byName: 'Rakib Hasan', at: new Date().toISOString() },
  newCount: 0, late: false, unread: false, ...over,
});

beforeEach(() => {
  request.mockReset();
  window.localStorage.clear();
  globalThis.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
});
afterEach(cleanup);

describe('row words', () => {
  it('formats the amount and shows a dash when the sheet has none', () => {
    expect(formatAmount(500000)).toBe('$5,000');
    expect(formatAmount(125050)).toBe('$1,250.50');
    expect(formatAmount(null)).toBe('$ —');
    expect(formatAmount(undefined)).toBe('$ —');
  });
  it('line 1 is Client User ID | Profile, and the avatar is one letter without the bar', () => {
    expect(rowTitle(head())).toBe('Maria99 | Logo Pro');
    expect(rowLetter(head())).toBe('M');
    expect(rowLetter(head({ clientName: '|x' }))).toBe('X');
    expect(rowTitle(head({ profileName: null }))).toBe('Maria99');
  });
});

describe('project rows', () => {
  it('shows title, amount, team and preview, time with the dot inside the row, and bold when unread', () => {
    render(<ProjectList rows={[head({ unread: true }), head({ id: 'p2', amountCents: null, lastLine: null, amountMissing: true })]} selected={null} meId="me" side="SALES" onOpen={() => {}} />);
    const line1 = screen.getAllByText('Maria99 | Logo Pro')[0];
    expect(line1.parentElement!.className).toContain('font-bold');
    expect(line1.parentElement!.getAttribute('title')).toBe('Maria99 | Logo Pro | $5,000');
    expect(line1.className).toContain('truncate');
    expect(screen.getByText('| $5,000').className).toContain('shrink-0');
    expect(screen.getByText('| $ —')).toBeTruthy();
    expect(screen.getAllByText('Ops A')).toHaveLength(2);
    expect(screen.queryByText(/Sales A/)).toBeNull();
    expect(screen.getByText('Rakib: Draft ready')).toBeTruthy();
    expect(screen.getByText('No updates yet')).toBeTruthy();
    const dot = screen.getAllByLabelText('New activity');
    expect(dot).toHaveLength(1);
    expect(dot[0].closest('button')).toBeTruthy();
    expect(screen.getAllByText('M')[0]).toBeTruthy();
  });
});

describe('sidebar width', () => {
  it('stays between 320 and 520 and is remembered per user', () => {
    expect(clampWidth(100)).toBe(SIDEBAR_MIN);
    expect(clampWidth(900)).toBe(SIDEBAR_MAX);
    expect(readWidth('u1')).toBe(SIDEBAR_DEFAULT);
    writeWidth('u1', 450);
    expect(readWidth('u1')).toBe(450);
    expect(readWidth('u2')).toBe(SIDEBAR_DEFAULT);
    writeWidth('u1', 9999);
    expect(readWidth('u1')).toBe(SIDEBAR_MAX);
  });
});

describe('quick filters', () => {
  it('toggle, remove and clear, remembered per user', () => {
    const { result, rerender } = renderHook(({ id }) => useQuickFilters(id), { initialProps: { id: 'u1' } });
    act(() => result.current.toggle('noTeam'));
    act(() => result.current.toggle('unread'));
    expect(result.current.list).toEqual(['unread', 'noTeam']);
    expect(readQuick('u1')).toEqual(['unread', 'noTeam']);
    act(() => result.current.remove('unread'));
    expect(result.current.list).toEqual(['noTeam']);
    rerender({ id: 'u2' });
    expect(result.current.list).toEqual([]);
    rerender({ id: 'u1' });
    expect(result.current.list).toEqual(['noTeam']);
    act(() => result.current.clear());
    expect(readQuick('u1')).toEqual([]);
  });
  it('builds one chip per active filter, in order, each able to remove itself', () => {
    const calls: string[] = [];
    const chips = buildChips({
      quick: ['unread'],
      onQuick: (q) => calls.push(`q:${q}`),
      teams: [{ id: 't1', name: 'Ops A', side: 'OPERATION', waiting: 1 }, { id: 't2', name: 'Ops B', side: 'OPERATION', waiting: 1 }],
      teamIds: ['t2'],
      onTeams: (ids) => calls.push(`t:${ids.join(',')}`),
      profiles: [{ id: 'pr1', name: 'Logo Pro', teamId: 't1', waiting: 1 }],
      profileIds: ['pr1'],
      onProfiles: (ids) => calls.push(`p:${ids.length}`),
    });
    expect(chips.map((c) => c.label)).toEqual(['Unread', 'Ops B', 'Logo Pro']);
    chips.forEach((c) => c.remove());
    expect(calls).toEqual(['q:unread', 't:', 'p:0']);
  });
});

function serve(me: object = {}) {
  request.mockImplementation(async (url: string) => {
    if (url === '/work/me') return { sides: ['SALES'], readOnly: false, teams: [], profiles: [], ...me };
    if (url.startsWith('/work/queue')) return [];
    if (url.startsWith('/work/open-projects')) return [];
    if (url.startsWith('/work/tab-counts')) return { open: 3, wip: 0, maintenance: 0, delivered: 0 };
    if (url === '/work/sync-status') return { lastSuccessAt: null };
    return [];
  });
}

describe('the screen', () => {
  it('tabs are one segmented row with the Open count', async () => {
    serve();
    wrap(<MyWorkScreen side="SALES" />);
    const tabs = await screen.findByRole('tablist', { name: 'Projects' });
    const names = () => Array.from(tabs.querySelectorAll('[role="tab"]')).map((t) => t.textContent);
    await waitFor(() => expect(names()).toEqual(['Open3', 'WIP', 'Maintenance', 'Delivered']));
    expect(tabs.className).not.toContain('flex-wrap');
  });

  it('Filter sends unread=1, shows a chip and the count, and Clear all removes it', async () => {
    serve();
    wrap(<MyWorkScreen side="SALES" />);
    fireEvent.click(await screen.findByRole('button', { name: 'Filter' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Unread' }));
    await waitFor(() => expect(urls().some((u) => u.startsWith('/work/queue') && u.includes('unread=1'))).toBe(true));
    await waitFor(() => expect(urls().some((u) => u.startsWith('/work/tab-counts') && u.includes('unread=1'))).toBe(true));
    expect(screen.getByRole('button', { name: 'Filter · 1' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Remove Unread' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Clear all' }));
    expect(screen.queryByRole('button', { name: 'Remove Unread' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Filter' })).toBeTruthy();
  });

  it('remembers the quick filter for the next visit', async () => {
    window.localStorage.setItem('mywork.quickFilters.u1', JSON.stringify(['unread']));
    serve();
    wrap(<MyWorkScreen side="SALES" />);
    expect(await screen.findByRole('button', { name: 'Remove Unread' })).toBeTruthy();
    await waitFor(() => expect(urls().some((u) => u.startsWith('/work/queue'))).toBe(true));
    expect(urls().filter((u) => u.startsWith('/work/queue')).every((u) => u.includes('unread=1'))).toBe(true);
  });

  it('Muted sends muted=1 on the lists and counts, shows a chip and is remembered', async () => {
    serve();
    wrap(<MyWorkScreen side="SALES" />);
    fireEvent.click(await screen.findByRole('button', { name: 'Filter' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Muted' }));
    await waitFor(() => expect(urls().some((u) => u.startsWith('/work/queue') && u.includes('muted=1'))).toBe(true));
    await waitFor(() => expect(urls().some((u) => u.startsWith('/work/tab-counts') && u.includes('muted=1'))).toBe(true));
    expect(screen.getByRole('button', { name: 'Remove Muted' })).toBeTruthy();
    expect(readQuick('u1')).toEqual(['muted']);
  });

  it('the resize handle moves with the arrow keys and remembers the width', async () => {
    serve();
    wrap(<MyWorkScreen side="SALES" />);
    const bar = await screen.findByRole('separator', { name: 'Resize the project list' });
    expect(bar.getAttribute('aria-valuenow')).toBe('380');
    fireEvent.keyDown(bar, { key: 'ArrowRight' });
    expect(bar.getAttribute('aria-valuenow')).toBe('396');
    expect(readWidth('u1')).toBe(396);
    for (let i = 0; i < 20; i++) fireEvent.keyDown(bar, { key: 'ArrowLeft' });
    expect(bar.getAttribute('aria-valuenow')).toBe('320');
  });
});

describe('rows and header fix (T-215)', () => {
  it('keeps " | $amount" visible: only the client and profile part truncates', () => {
    render(<ProjectList rows={[head({ clientName: 'a'.repeat(80), amountCents: 55000 })]} selected={null} meId="me" onOpen={() => {}} />);
    const amount = screen.getByText('| $550');
    expect(amount.className).toContain('shrink-0');
    expect(amount.className).toContain('whitespace-nowrap');
    expect(amount.previousElementSibling!.className).toContain('truncate');
  });

  it('shows "No team yet" when there is no Operation team, and a New chip when something is new', () => {
    render(<ProjectList rows={[head({ operationTeam: null, newCount: 2 })]} selected={null} meId="me" onOpen={() => {}} />);
    expect(screen.getByText('No team yet')).toBeTruthy();
    expect(screen.getByText('New')).toBeTruthy();
    expect(screen.queryByText('Sales A')).toBeNull();
  });

  it('no avatar carries a bar', () => {
    render(<ProjectList rows={[head({ clientName: 'A|b' }), head({ id: 'p9', clientName: 'zed' })]} selected={null} meId="me" onOpen={() => {}} />);
    const letters = Array.from(document.querySelectorAll('[aria-hidden="true"]')).map((e) => e.textContent).filter((t) => t && t.length <= 2);
    expect(letters).toContain('A');
    expect(letters.some((t) => t!.includes('|'))).toBe(false);
  });
});
