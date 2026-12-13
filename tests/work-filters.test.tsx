import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('next/link', () => ({ default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => <a href={href} {...rest}>{children}</a> }));
vi.mock('../src/lib/update-sheet/files', () => ({ uploadAttachment: vi.fn(), openAttachment: vi.fn() }));
vi.mock('../src/lib/api', () => {
  const request = vi.fn();
  return { api: { request, requestFull: async (p: string) => ({ data: await request(p), meta: null }) }, ApiError: class extends Error {}  };
});
vi.mock('../src/lib/auth/session', () => ({ useSession: () => ({ user: { id: 'u1' } }) }));

import { api } from '../src/lib/api';
import { MyWorkScreen } from '../src/components/work/my-work-screen';
import { MeetingsView } from '../src/components/work/meetings-page';
import type { WorkMe } from '../src/lib/work/v2';

const request = api.request as unknown as ReturnType<typeof vi.fn>;
const wrap = (ui: React.ReactNode) => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{ui}</QueryClientProvider>);

const team = (id: string, name: string, side: 'OPERATION' | 'SALES' = 'OPERATION') => ({ id, name, side, waiting: 3 });
const head = { id: 'p1', orderNumber: 'ORD-1', clientName: 'Harbor Bites', profileName: 'X', status: 'WIP', dueAt: null, operationTeam: 'Ops A', salesTeam: 'Sales A' };
const queueItem = {
  id: 'i1',
  kind: 'WORK_UPDATE',
  fromSide: 'OPERATION',
  body: 'Ready',
  readyToShare: false,
  status: 'NEW',
  statusChangedAt: null,
  openedByReceiver: false,
  createdAt: new Date().toISOString(),
  createdBy: { id: 'o', fullName: 'Rakib Hasan' },
  owner: null,
  attachments: [],
};
// ADR 0056: the Open tab lists every open project.
const queueRow = { ...head, lastLine: { text: queueItem.body, byId: 'o', byName: 'Rakib Hasan', at: queueItem.createdAt }, newCount: 1, late: false, unread: false, activityAt: queueItem.createdAt, canClose: false };

function serve(me: Partial<WorkMe>) {
  request.mockImplementation(async (url: string) => {
    if (url === '/work/me') return { sides: ['OPERATION'], readOnly: false, teams: [], profiles: [], ...me };
    if (url.startsWith('/work/open-projects')) return [queueRow];
    if (url.startsWith('/work/meetings')) return { counts: { upcoming: 0, past: 0 }, items: [] };
    return [];
  });
}
const calls = (prefix: string) => request.mock.calls.map((c) => c[0] as string).filter((u) => u.startsWith(prefix));

beforeEach(() => {
  request.mockReset();
  window.localStorage.clear();
});
afterEach(cleanup);

describe('work filters', () => {
  it('hides both filters for members and leaders (no teams, no profiles)', async () => {
    serve({});
    wrap(<MyWorkScreen side={null} />);
    await screen.findByText('Harbor Bites | X');
    fireEvent.click(screen.getByRole('button', { name: /^Filter/ }));
    expect(screen.queryByText('Teams')).toBeNull();
    expect(screen.queryByText('Profiles')).toBeNull();
    expect(calls('/work/open-projects')[0]).toBe('/work/open-projects');
  });

  it('hides Profiles for Operation even if profiles came back, and shows it for Sales', async () => {
    const profiles = [{ id: 'pr1', name: 'Profile One', teamId: 't1', waiting: 2 }];
    serve({ sides: ['OPERATION'], teams: [team('t1', 'Ops A'), team('t2', 'Ops B')], profiles });
    wrap(<MyWorkScreen side={null} />);
    fireEvent.click(await screen.findByRole('button', { name: /^Filter/ }));
    expect(await screen.findByText('Teams')).toBeTruthy();
    expect(screen.queryByText('Profiles')).toBeNull();
    cleanup();
    serve({ sides: ['SALES'], teams: [], profiles });
    wrap(<MyWorkScreen side="SALES" />);
    // T-333: the Sales Open tab is My tickets; the project filters live on the other lists (the ... menu).
    fireEvent.click(await screen.findByRole('button', { name: 'More list actions' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Show WIP' }));
    fireEvent.click(await screen.findByRole('button', { name: /^Filter/ }));
    expect(await screen.findByText('Profiles')).toBeTruthy();
    expect(screen.queryByText('Teams')).toBeNull();
  });

  it('sends the restored team selection on the first request, with no unfiltered request before it', async () => {
    window.localStorage.setItem('mywork.teamFilter.u1.mywork', JSON.stringify(['t2']));
    serve({ teams: [team('t1', 'Ops A'), team('t2', 'Ops B')] });
    wrap(<MyWorkScreen side={null} />);
    await screen.findByText('Harbor Bites | X');
    expect(calls('/work/open-projects')).toEqual(['/work/open-projects?teamIds=t2']);
    expect(screen.getByRole('button', { name: 'Remove Ops B' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Filter · 1' })).toBeTruthy();
  });

  it('drops IDs that are no longer in /work/me, and falls back to All when none are left', async () => {
    window.localStorage.setItem('mywork.teamFilter.u1.mywork', JSON.stringify(['t1', 'gone']));
    serve({ teams: [team('t1', 'Ops A'), team('t2', 'Ops B')] });
    wrap(<MyWorkScreen side={null} />);
    await screen.findByText('Harbor Bites | X');
    expect(calls('/work/open-projects')).toEqual(['/work/open-projects?teamIds=t1']);
    cleanup();
    request.mockReset();
    window.localStorage.setItem('mywork.teamFilter.u1.meetings', JSON.stringify(['gone']));
    serve({ teams: [team('t1', 'Ops A'), team('t2', 'Ops B')] });
    wrap(<MeetingsView />);
    await waitFor(() => expect(calls('/work/meetings')).toHaveLength(1));
    expect(calls('/work/meetings')[0]).toBe('/work/meetings?when=upcoming&page=1&limit=20');
  });

  it('shows the Operation team on every row and the Sort menu only when more than one team is in view', async () => {
    serve({ teams: [team('t1', 'Ops A'), team('t2', 'Ops B')] });
    wrap(<MyWorkScreen side={null} />);
    await screen.findByText('Harbor Bites | X');
    expect(screen.getByText('Ops A')).toBeTruthy();
    expect(screen.queryByText('Sales A')).toBeNull();
    expect(screen.getByRole('button', { name: 'Sort' })).toBeTruthy();
    cleanup();
    window.localStorage.setItem('mywork.teamFilter.u1.mywork', JSON.stringify(['t1']));
    serve({ teams: [team('t1', 'Ops A'), team('t2', 'Ops B')] });
    wrap(<MyWorkScreen side={null} />);
    await screen.findByText('Harbor Bites | X');
    expect(screen.queryByRole('button', { name: 'Sort' })).toBeNull();
  });
});
