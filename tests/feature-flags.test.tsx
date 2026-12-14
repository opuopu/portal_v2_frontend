import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// T-337: FEATURE_CLIENT_UPDATES and FEATURE_AI come from GET /auth/me/access (`features`). Off (or not sent): no
// Client updates due box or Updates due column, no Sent to client, no AI part, no handover note, and the AI status is
// never asked. On: each comes back.

vi.mock('next/navigation', () => ({ useRouter: () => ({ replace: vi.fn(), push: vi.fn() }), usePathname: () => '/dashboard', useSearchParams: () => null }));
vi.mock('next/link', () => ({ default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => <a href={href} {...rest}>{children}</a> }));
vi.mock('../src/lib/api', async () => {
  const { ApiError } = await vi.importActual<typeof import('../src/lib/api/client')>('../src/lib/api/client');
  return { ApiError, api: { request: vi.fn() } };
});
vi.mock('../src/lib/auth/session', () => ({ useSession: () => ({ user: { id: 'u1' } }) }));

import { api } from '../src/lib/api';
import { SalesLeadDashboard } from '../src/components/dashboard/sales-lead-dashboard';
import { StartShiftForm } from '../src/components/shifts/start-shift-screen';
import { ClientUpdatePanel } from '../src/components/work/client-update-panel';
import { TurnButtons } from '../src/components/work/ops-header';
import { featuresOf } from '../src/lib/auth/features';
import type { StartData } from '../src/lib/shifts';
import type { ThreadTurn } from '../src/lib/work/sales-desk';

const request = api.request as unknown as ReturnType<typeof vi.fn>;
const wrap = (ui: React.ReactNode) => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{ui}</QueryClientProvider>);
type Flags = { clientUpdates: boolean; ai: boolean };

const ticket = { id: 't1', type: 'CLIENT_UPDATE_DUE', name: 'Client update due', ownerSide: 'SALES', openedAt: new Date().toISOString(), ageMinutes: 5, dueAt: null, minutesLeft: null, late: false, projectId: 'p1', orderId: 'o1', itemId: null, orderNumber: '1', client: 'Acme', projectName: 'Site', profileName: 'prof' };
const leadDesk = (updates: number) => ({
  teams: [{ teamId: 't1', name: 'Team' }],
  counts: { freeWithOpenWork: 0, opsRequestsOver12h: 0, clientUpdatesDue: updates, lateOrders: 0, proofPending: 0, deliveredToday: 0 },
  freeWithOpenWork: [], opsRequestsOver12h: [], clientUpdatesDue: updates ? [ticket] : [], lateOrders: [], proofPending: [], deliveredToday: [],
  stations: [{ stationId: 's1', stationName: 'North', profiles: 2, holdersOnShift: 1, updatesDue: updates, opsRequests: 0, opsRequestsOver12h: 0, highRiskClients: 0 }],
});
const salesDesk = { lead: true, heldProfileIds: [], counts: { requestsFromOps: 0, clientUpdatesDue: 0, meetingsToday: 0, readyToDeliver: 0, clientIssues: 0 }, requestsFromOps: [], clientUpdatesDue: [], meetingsToday: [], readyToDeliver: [], clientIssues: [] };

const board = { lead: true, teams: [{ teamId: 't1', name: 'Team' }], counts: { waitingOnMe: 0, waitingOnOps: 0, readyToDeliver: 0, clientIssues: 0, meetingsToday: 0, late: 0, clientUpdatesDue: 0 }, projects: [], meetingsToday: [], clientUpdatesDue: [], members: [] };
/** Answers every route the screens ask for; the access answer carries the switches (or none). */
const route = (flags: Flags | null, updates = 1) =>
  request.mockImplementation(async (path: string) => {
    if (path === '/auth/me/access') return { systemRole: 'USER', menu: [], toolPermissions: [], capabilities: {}, ...(flags ? { features: flags } : {}) };
    if (path.startsWith('/work/sales-lead-desk')) return leadDesk(flags?.clientUpdates ? updates : 0);
    if (path.startsWith('/work/sales-board')) return board;
    if (path.startsWith('/work/sales-desk')) return salesDesk;
    if (path.startsWith('/work/dashboard')) return { scope: 'LEAD', teams: [], totals: {} };
    if (path === '/ai/status') return { available: true, reason: null, message: null };
    throw new Error(`unexpected ${path}`);
  });
const asked = (path: string) => request.mock.calls.some((c) => c[0] === path);

beforeEach(() => {
  request.mockReset();
});
afterEach(cleanup);

describe('T-337 · featuresOf', () => {
  it('is off until the server says on', () => {
    expect(featuresOf(undefined)).toEqual({ clientUpdates: false, ai: false, dailyLog: false });
    expect(featuresOf({ systemRole: 'USER', menu: [], toolPermissions: [] })).toEqual({ clientUpdates: false, ai: false, dailyLog: false });
    expect(featuresOf({ systemRole: 'USER', menu: [], toolPermissions: [], features: { clientUpdates: true, ai: true } })).toEqual({ clientUpdates: true, ai: true, dailyLog: false });
  });
});

// T-348 / ADR 0087: the Lead's dashboard is the one Sales board; the Client updates due card shows only when on.
describe('T-337 · Sales Lead dashboard', () => {
  it('off: no Client updates due card', async () => {
    route({ clientUpdates: false, ai: false });
    wrap(<SalesLeadDashboard />);
    await waitFor(() => expect(document.querySelector('[data-box="late"]')).not.toBeNull());
    await waitFor(() => expect(asked('/auth/me/access')).toBe(true));
    expect(document.querySelector('[data-box="clientUpdatesDue"]')).toBeNull();
    expect(screen.queryByText('Client updates due')).toBeNull();
  });

  it('on: the card comes back', async () => {
    route({ clientUpdates: true, ai: false });
    wrap(<SalesLeadDashboard />);
    await screen.findByText('Client updates due');
  });
});

describe('T-337 · Sent to client', () => {
  const turn: ThreadTurn = {
    side: 'SALES', since: new Date().toISOString(), ageMinutes: 3, preview: null, latestItemId: 'i1', cleared: null, clientIssue: null,
    line: 'Waiting on Sales · 3m', canAct: true, canClear: true, canSendToClient: true, canResolveIssue: false, reopenable: null,
  };

  it('is hidden while client updates are off, and shown when on', async () => {
    route({ clientUpdates: false, ai: false });
    wrap(<TurnButtons projectId="p1" turn={turn} />);
    await screen.findByRole('button', { name: 'Done' });
    await waitFor(() => expect(asked('/auth/me/access')).toBe(true));
    expect(screen.queryByRole('button', { name: 'Sent to client' })).toBeNull();
    cleanup();
    request.mockReset();
    route({ clientUpdates: true, ai: false });
    wrap(<TurnButtons projectId="p1" turn={turn} />);
    expect(await screen.findByRole('button', { name: 'Sent to client' })).toBeTruthy();
  });
});

describe('T-337 · AI', () => {
  it('off: the AI client update stays hidden and the AI status is never asked', async () => {
    route({ clientUpdates: true, ai: false });
    const { container } = wrap(<ClientUpdatePanel projectId="p1" />);
    await waitFor(() => expect(asked('/auth/me/access')).toBe(true));
    expect(container.innerHTML).toBe('');
    expect(asked('/ai/status')).toBe(false);
  });

  it('with no switches sent: hidden as well', async () => {
    route(null);
    const { container } = wrap(<ClientUpdatePanel projectId="p1" />);
    await waitFor(() => expect(asked('/auth/me/access')).toBe(true));
    expect(container.innerHTML).toBe('');
    expect(asked('/ai/status')).toBe(false);
  });

  it('on (and client updates on): Write client update shows', async () => {
    route({ clientUpdates: true, ai: true });
    wrap(<ClientUpdatePanel projectId="p1" />);
    expect(await screen.findByRole('button', { name: 'Write client update' })).toBeTruthy();
  });

  it('AI on but client updates off: the client update panel stays hidden', async () => {
    route({ clientUpdates: false, ai: true });
    const { container } = wrap(<ClientUpdatePanel projectId="p1" />);
    await waitFor(() => expect(asked('/auth/me/access')).toBe(true));
    expect(container.innerHTML).toBe('');
  });

  const start: StartData = {
    shifts: [{ id: 's1', name: 'Day', startTime: '09:00', endTime: '17:00' } as StartData['shifts'][number]],
    currentShiftId: 's1',
    limited: false,
    profiles: [],
    handover: { openRequests: 0, meetings: 0, firstMeetingAt: null, text: 'Nothing open on these profiles.' },
    session: null,
  };

  it('off: no Handover note on the start shift card; on: it shows', async () => {
    route({ clientUpdates: false, ai: false });
    wrap(<StartShiftForm data={start} onStarted={() => undefined} />);
    await waitFor(() => expect(asked('/auth/me/access')).toBe(true));
    expect(screen.queryByText('Handover note')).toBeNull();
    cleanup();
    request.mockReset();
    route({ clientUpdates: false, ai: true });
    wrap(<StartShiftForm data={start} onStarted={() => undefined} />);
    expect(await screen.findByText('Handover note')).toBeTruthy();
  });
});
