import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('next/link', () => ({ default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => <a href={href} {...rest}>{children}</a> }));
vi.mock('../src/lib/update-sheet/files', () => ({ uploadAttachment: vi.fn(), openAttachment: vi.fn() }));
vi.mock('../src/lib/api', () => {
  const request = vi.fn();
  return { api: { request, requestFull: async (p: string) => ({ data: await request(p), meta: null }) }  };
});
vi.mock('../src/lib/auth/session', () => ({ useSession: () => ({ user: { id: 'u1' } }) }));
const access = vi.hoisted(() => ({ role: 'USER' }));
vi.mock('../src/lib/auth/access', () => ({ useAccess: () => ({ data: { systemRole: access.role }, isLoading: false }) }));

import { api } from '../src/lib/api';
import { ApiError } from '../src/lib/api/client';
import { MyWorkScreen } from '../src/components/work/my-work-screen';
import { ProjectPane } from '../src/components/work/work-project';
import { KamSyncWarning } from '../src/components/work/kam-parts';

const request = api.request as unknown as ReturnType<typeof vi.fn>;
const wrap = (ui: React.ReactNode) => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{ui}</QueryClientProvider>);

const head = {
  id: 'p1',
  orderNumber: 'ORD-1',
  clientName: 'Harbor Bites',
  profileName: 'X',
  status: 'WIP',
  dueAt: null,
  operationTeam: null,
  salesTeam: 'Sales A',
  name: 'Harbor Bites - Logo - $ —',
  amountMissing: true,
  noTeam: true,
  operationTeamId: null,
};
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
// ADR 0045: the queue has one row per project.
const queueRow = { id: 'p1', project: head, waitingCount: 1, newCount: 1, late: false, oldestWaiting: queueItem, latestWaiting: queueItem };
const view = (extra = {}) => ({
  project: head,
  mySide: 'OPERATION',
  readOnly: false,
  issueOpen: false,
  nextMeeting: null,
  lastEventId: 'e1',
  syncedAt: new Date().toISOString(),
  items: [],
  events: [],
  ...extra,
});

let syncStatus: unknown = { lastSuccessAt: null };
let syncReply: () => Promise<unknown> = async () => ({ ok: true, created: 0, filled: 0, rowsRead: 1, errors: 0, message: 'ok' });
function serve(me: object) {
  request.mockImplementation(async (url: string) => {
    if (url === '/work/me') return { sides: ['OPERATION'], readOnly: false, teams: [], profiles: [], ...me };
    if (url.startsWith('/work/queue')) return [queueRow];
    if (url.startsWith('/work/projects/p1/refresh')) return { ok: true, created: 0, filled: 1, rowsRead: 1, errors: 0, message: 'ok', project: view({ canChangeTeam: true }) };
    if (url.startsWith('/work/projects/p1/team')) return { teamId: 't2', teamName: 'Ops B', project: view({ canChangeTeam: true }) };
    if (url.startsWith('/work/projects/p1')) return view({ canChangeTeam: true });
    if (url === '/work/sync') return syncReply();
    if (url === '/work/sync-status') return syncStatus;
    if (url === '/work/team-choices') return [{ id: 't1', name: 'Ops A' }, { id: 't2', name: 'Ops B' }];
    if (url === '/work/quick-phrases') return { OPERATION: [], SALES: [] };
    return [];
  });
}
const urls = () => request.mock.calls.map((c) => String(c[0]));

beforeEach(() => {
  request.mockReset();
  access.role = 'USER';
  syncStatus = { lastSuccessAt: null };
});
afterEach(cleanup);

describe('names and chips', () => {
  // ADR 0045: Open tab rows are calm: the title and "$ —" for a missing amount; the chips live on the project tabs.
  it('shows "Client | Profile" with "$ —" when the sheet has no amount', async () => {
    serve({ sides: ['SALES'] });
    wrap(<MyWorkScreen side="SALES" />);
    expect(await screen.findByText('Harbor Bites | X')).toBeTruthy();
    expect(screen.getByText('| $ —')).toBeTruthy();
    expect(screen.queryByText('Amount missing in KAM sheet')).toBeNull();
  });

  it('shows the same row to Operation', async () => {
    serve({ sides: ['OPERATION'] });
    wrap(<MyWorkScreen side="OPERATION" />);
    await screen.findByText('Harbor Bites | X');
    expect(screen.getByText('| $ —')).toBeTruthy();
  });
});

describe('filters', () => {
  it('sends missingAmount=1 for Sales and offers no No team yet filter', async () => {
    serve({ sides: ['SALES'] });
    wrap(<MyWorkScreen side="SALES" />);
    await screen.findByText('Harbor Bites | X');
    fireEvent.click(screen.getByRole('button', { name: /^Filter/ }));
    expect(screen.queryByRole('checkbox', { name: 'No team assigned' })).toBeNull();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Missing amount' }));
    await waitFor(() => expect(urls().some((u) => u.startsWith('/work/queue') && u.includes('missingAmount=1'))).toBe(true));
  });

  it('sends noTeam=1 for an Operation manager and offers no Missing amount filter', async () => {
    serve({ sides: ['OPERATION'], isManager: true });
    wrap(<MyWorkScreen side="OPERATION" />);
    await screen.findByText('Harbor Bites | X');
    fireEvent.click(await screen.findByRole('button', { name: /^Filter/ }));
    expect(screen.queryByRole('checkbox', { name: 'Missing amount' })).toBeNull();
    fireEvent.click(screen.getByRole('checkbox', { name: 'No team assigned' }));
    await waitFor(() => expect(urls().some((u) => u.startsWith('/work/queue') && u.includes('noTeam=1'))).toBe(true));
  });
});

describe('Refresh all', () => {
  it('shows the unreachable message as a toast', async () => {
    serve({});
    syncReply = async () => ({ ok: false, created: 0, filled: 0, rowsRead: 0, errors: 1, message: "Couldn't reach the KAM sheet. Showing saved data." });
    wrap(<MyWorkScreen side="OPERATION" />);
    await screen.findByText('Harbor Bites | X');
    fireEvent.click(screen.getByRole('button', { name: 'Refresh all' }));
    expect(await screen.findByText("Couldn't reach the KAM sheet. Showing saved data.")).toBeTruthy();
  });

  it('shows the wait message on a 429', async () => {
    serve({});
    syncReply = async () => {
      throw new ApiError(429, 'Please wait 20 seconds before refreshing again');
    };
    wrap(<MyWorkScreen side="OPERATION" />);
    await screen.findByText('Harbor Bites | X');
    fireEvent.click(screen.getByRole('button', { name: 'Refresh all' }));
    expect(await screen.findByText('Please wait 20 seconds before refreshing again')).toBeTruthy();
  });

  it('shows Synced just now from the sync status', async () => {
    serve({});
    syncStatus = { lastSuccessAt: new Date().toISOString() };
    wrap(<MyWorkScreen side="OPERATION" />);
    expect(await screen.findByText('Synced just now')).toBeTruthy();
  });
});

describe('warning bar', () => {
  it('shows for Super Admin while the sync is failing', async () => {
    access.role = 'SUPER_ADMIN';
    syncStatus = { lastSuccessAt: '2026-11-29T09:40:00.000Z', failingSince: '2026-11-29T09:42:00.000Z' };
    serve({});
    wrap(<KamSyncWarning />);
    expect((await screen.findByRole('alert')).textContent).toMatch(/KAM sync failing since .*(AM|PM) · last success .*(AM|PM)/);
  });

  it('shows nothing to anyone else', async () => {
    serve({});
    wrap(<KamSyncWarning />);
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.queryByRole('alert')).toBeNull();
  });
});

describe('project header', () => {
  it('shows the hint, refreshes the one project and changes its team', async () => {
    serve({});
    const notify = vi.fn();
    wrap(<ProjectPane projectId="p1" focusId={null} notify={notify} offline={false} onBack={() => {}} />);
    expect(await screen.findByRole('heading', { name: 'Harbor Bites - Logo - $ —' })).toBeTruthy();
    expect(screen.queryByText('Add Total Project Value in the KAM sheet, then press Refresh.')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: /Refresh this project/ }));
    await waitFor(() => expect(urls()).toContain('/work/projects/p1/refresh'));

    // The assigned team shows at the top, with Change next to it.
    expect(screen.getByText('Not assigned yet')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Change team' }));
    const select = await screen.findByRole('combobox', { name: 'Team' });
    await screen.findByRole('option', { name: 'Ops B' });
    fireEvent.change(select, { target: { value: 't2' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save team' }));
    await waitFor(() => expect(request).toHaveBeenCalledWith('/work/projects/p1/team', { method: 'PATCH', body: { teamId: 't2' } }));
    await waitFor(() => expect(notify).toHaveBeenCalledWith({ text: 'Team changed to Ops B' }));
  });

  it('shows the amount hint to Sales', async () => {
    serve({});
    request.mockImplementation(async (url: string) => (url.startsWith('/work/projects/p1') ? view({ mySide: 'SALES' }) : url === '/work/quick-phrases' ? { OPERATION: [], SALES: [] } : []));
    wrap(<ProjectPane projectId="p1" focusId={null} notify={vi.fn()} offline={false} onBack={() => {}} />);
    expect(await screen.findByText('Add Total Project Value in the KAM sheet, then press Refresh.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Change team' })).toBeNull();
  });
});
