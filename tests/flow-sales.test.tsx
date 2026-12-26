import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FlowRole, OrderRow, ProfileHit, SalesOverview } from '../src/lib/flow/types';
import type { ShiftSession, StartData } from '../src/lib/shifts';

// T-387 (ADR 0102): the Sales dashboards, My shift and the Profiles page.

const s = vi.hoisted(() => ({ role: 'SALES_MEMBER' as string, replace: vi.fn(), push: vi.fn() }));
const router = { replace: s.replace, push: s.push };
vi.mock('next/navigation', () => ({ useRouter: () => router, usePathname: () => '/dashboard', useSearchParams: () => new URLSearchParams() }));
vi.mock('next/link', () => ({ default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => <a href={href} {...rest}>{children}</a> }));
vi.mock('../src/lib/api', async () => {
  const { ApiError } = await vi.importActual<typeof import('../src/lib/api/client')>('../src/lib/api/client');
  return { ApiError, api: { request: vi.fn() } };
});
vi.mock('../src/lib/auth/session', () => ({ useSession: () => ({ user: { id: 'me', name: 'Lina Das' } }) }));
vi.mock('../src/lib/auth/access', () => ({
  useAccess: () => ({
    data: {
      systemRole: s.role === 'SUPER_ADMIN' ? 'SUPER_ADMIN' : 'USER',
      flowRole: s.role,
      menu: [],
      toolPermissions: [],
      capabilities: { canHoldProfiles: s.role.startsWith('SALES'), canSeeLiveProfiles: s.role === 'SALES_LEADER', canSeeProfilesBoard: s.role === 'SALES_LEADER' },
    },
    isLoading: false,
    isPending: false,
  }),
}));
vi.mock('../src/components/profiles/profiles-page', () => ({ ProfilesPage: ({ tabs }: { tabs?: React.ReactNode }) => <div>{tabs}<p>manage page</p></div> }));
vi.mock('../src/components/shifts/live-profiles', () => ({ LiveProfilesScreen: ({ tabs }: { tabs?: React.ReactNode }) => <div>{tabs}<p>live board</p></div> }));

import { api, ApiError } from '../src/lib/api';
import { MyShiftPage } from '../src/components/flow/my-shift';
import { FlowProfilesPage } from '../src/components/flow/profiles-page';
import { SalesDashboard } from '../src/components/flow/sales-screens';

type Opts = { method?: string; body?: unknown };
const request = api.request as unknown as ReturnType<typeof vi.fn>;
const server: { overview: unknown; start: StartData; hits: ProfileHit[]; startAnswer: unknown; live: unknown } = {} as never;

const row = (o: Partial<OrderRow>): OrderRow => ({
  orderId: 'o1', projectId: 'pr1', orderNumber: 'FO1', client: 'mario22', profile: 'AppCake', service: 'Website', phase: null, serviceLine: null, team: null, assignee: null,
  dueAt: null, overdue: false, step: 'SEND', status: 'readyToSend', stepLabel: 'Send', progress: null, openIssue: false, withPerson: null, nextStep: '', ...o,
});
const overview = (o: Partial<SalesOverview> = {}): SalesOverview => ({
  role: 'SALES_MEMBER', shift: { name: 'Evening', endsAt: '2026-12-18T20:00:00.000Z' }, profilesHeld: 2, openIssues: 3, waitingForMe: 0, readyToSend: 1, meetingsToday: 4,
  readyToSendList: [row({})], waitingList: [], myOrders: [row({ client: 'zoe' })], members: [], freeProfiles: [], ...o,
});
const session: ShiftSession = {
  id: 's1', shiftId: 'sh2', shiftName: 'Evening', startedAt: '2026-12-18T12:00:00.000Z', plannedEndAt: '2026-12-18T20:00:00.000Z', openRequests: 2,
  holds: [{ id: 'h1', profileId: 'p1', profileName: 'AppCake', isTemporary: false, startedAt: '2026-12-18T12:00:00.000Z', openRequests: 2 }],
};
const startData = (o: Partial<StartData> = {}): StartData => ({
  shifts: [
    { id: 'sh1', name: 'Morning', startTime: '06:00', endTime: '14:00', isActive: true, isCurrent: false },
    { id: 'sh2', name: 'Evening', startTime: '18:00', endTime: '02:00', isActive: true, isCurrent: true },
  ],
  currentShiftId: 'sh2', limited: false, profiles: [], handover: { openRequests: 0, meetings: 0, firstMeetingAt: null, text: '' }, session: null, ...o,
});

const show = (ui: React.ReactNode, role: FlowRole = 'SALES_MEMBER') => {
  s.role = role;
  return render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{ui}</QueryClientProvider>);
};
const paths = () => request.mock.calls.map(([p]) => p as string);
const sent = (method: string) => request.mock.calls.filter(([, o]) => (o as Opts | undefined)?.method === method).map(([p, o]) => [p, (o as Opts).body]);
const type = (text: string) => fireEvent.change(screen.getByRole('searchbox', { name: 'Profile name' }), { target: { value: text } });

beforeEach(() => {
  s.replace.mockReset();
  request.mockReset();
  Object.assign(server, {
    overview: overview(),
    start: startData(),
    hits: [
      { id: 'p1', name: 'AppCake', state: 'FREE' },
      { id: 'p2', name: 'AppCakery', state: 'TAKEN' },
    ],
    startAnswer: { ...session, taken: [], failed: [] },
    live: { teams: [], profiles: [] },
  });
  request.mockImplementation(async (path: string, o?: Opts) => {
    if (path === '/flow/sales-overview') {
      if (server.overview instanceof Error) throw server.overview;
      return server.overview;
    }
    if (path === '/shifts/session/start') return server.start;
    if (path.startsWith('/shifts/profile-search')) return server.hits;
    if (path === '/shifts/live') return server.live;
    if (path === '/shifts/session/start-with-profiles') {
      server.start = startData({ session });
      return server.startAnswer;
    }
    if (path === '/shifts/session/end') {
      server.start = startData();
      return { ended: true };
    }
    if (o?.method) return server.start.session;
    throw new Error(`unexpected ${path}`);
  });
});
afterEach(cleanup);

describe('Sales dashboard', () => {
  it('a member who is not on shift sees one empty state and the way to My shift', async () => {
    server.overview = overview({ shift: null });
    show(<SalesDashboard />);
    expect(await screen.findByText('You are not on shift')).toBeTruthy();
    expect(screen.getByText('Add the profiles you are working on today, then start your shift.')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Set up my shift' }).getAttribute('href')).toBe('/my-shift');
    expect(screen.queryByText('My orders')).toBeNull();
  });

  it('a member on shift sees the figures and lists, and never asks for the live board', async () => {
    show(<SalesDashboard />);
    expect(await screen.findByText('Evening shift, 2 profiles')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Manage shift' }).getAttribute('href')).toBe('/my-shift');
    expect(screen.getByRole('link', { name: '3Open issues' }).getAttribute('href')).toBe('/issues');
    expect(within(screen.getByRole('list', { name: 'Ready to send' })).getByRole('link', { name: 'mario22' }).getAttribute('href')).toBe('/orders/pr1');
    expect(screen.getByText('No client is waiting')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'See all' }).getAttribute('href')).toBe('/orders');
    expect(screen.queryByText('Members')).toBeNull();
    expect(paths()).toEqual(['/flow/sales-overview']);
  });

  it('a failed load can be tried again', async () => {
    server.overview = new ApiError(500, 'x');
    show(<SalesDashboard />);
    const retry = await screen.findByRole('button', { name: 'Retry' });
    server.overview = overview();
    fireEvent.click(retry);
    expect(await screen.findByText('Evening shift, 2 profiles')).toBeTruthy();
  });

  it('a Leader sees the members and gives a free profile to someone on shift', async () => {
    server.overview = overview({
      role: 'SALES_LEADER', shift: null,
      members: [{ id: 'u2', name: 'Rahim', onShift: 'Evening', profiles: 1, waiting: 2, readyToSend: 0, openIssues: 5 }],
      freeProfiles: [{ id: 'p8', name: 'QuietOne', waiting: 0 }, { id: 'p9', name: 'CodeNest', waiting: 7 }],
    });
    server.live = { teams: [{ teamId: 't1', members: [{ userId: 'u2', name: 'Rahim', onShift: true }] }], profiles: [{ profileId: 'p9', name: 'CodeNest', teamId: 't1', holder: null }] };
    show(<SalesDashboard />, 'SALES_LEADER');
    expect(within(await screen.findByRole('table', { name: 'Members' })).getByText('Rahim')).toBeTruthy();
    const free = within(screen.getByRole('list', { name: 'Profiles nobody holds' })).getAllByRole('listitem');
    expect(free[0].textContent).toContain('CodeNest7 waiting');
    expect(paths()).not.toContain('/shifts/live');
    fireEvent.click(screen.getByRole('button', { name: 'Give CodeNest to' }));
    fireEvent.click(await screen.findByRole('radio', { name: 'Rahim' }));
    fireEvent.click(screen.getByRole('button', { name: 'Give' }));
    await waitFor(() => expect(sent('POST')).toEqual([['/shifts/holds/p9/give', { userId: 'u2' }]]));
  });
});

describe('My shift', () => {
  it('searches only from 5 letters on, and never asks for the live board', async () => {
    show(<MyShiftPage />);
    await screen.findByRole('searchbox', { name: 'Profile name' });
    type('AppC');
    await act(() => new Promise((r) => setTimeout(r, 500)));
    expect(paths()).toEqual(['/shifts/session/start']);
    type('AppCa');
    expect(await screen.findByRole('button', { name: 'Add AppCake' })).toBeTruthy();
    expect(paths()).toEqual(['/shifts/session/start', '/shifts/profile-search?q=AppCa']);
  });

  it('starts the picked shift with the chosen profiles, a taken one after asking', async () => {
    server.startAnswer = { ...session, taken: [], failed: [{ profileId: 'p2', name: null, message: 'Someone else holds this profile. Pick another, or take over.' }] };
    show(<MyShiftPage />);
    await screen.findByRole('searchbox', { name: 'Profile name' });
    expect((screen.getByRole('radio', { name: /Evening/ }) as HTMLInputElement).checked).toBe(true);
    type('AppCake');
    fireEvent.click(await screen.findByRole('button', { name: 'Add AppCake' }));
    fireEvent.click(screen.getByRole('button', { name: 'Take over AppCakery' }));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Take over' }));
    expect(within(screen.getByRole('list', { name: 'On my shift' })).getAllByRole('listitem')).toHaveLength(2);
    expect(sent('POST')).toEqual([]);
    fireEvent.click(screen.getByRole('radio', { name: /Morning/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Start shift' }));
    expect(await screen.findByRole('button', { name: 'End shift' })).toBeTruthy();
    expect(sent('POST')).toEqual([['/shifts/session/start-with-profiles', { shiftId: 'sh1', profileIds: ['p1', 'p2'] }]]);
    expect(screen.getByRole('alert').textContent).toContain('AppCakery was not added. Someone else holds this profile.');
  });

  it('on shift, Add, Take over and Remove count at once', async () => {
    server.start = startData({ session });
    server.hits = [{ id: 'p3', name: 'PixelHive', state: 'FREE' }, { id: 'p4', name: 'PixelHut', state: 'TAKEN' }];
    show(<MyShiftPage />);
    await screen.findByRole('button', { name: 'End shift' });
    type('Pixel');
    fireEvent.click(await screen.findByRole('button', { name: 'Add PixelHive' }));
    await waitFor(() => expect(sent('POST')).toEqual([['/shifts/session/holds', { profileId: 'p3' }]]));
    fireEvent.click(await screen.findByRole('button', { name: 'Take over PixelHut' }));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Take over' }));
    await waitFor(() => expect(sent('POST')[1]?.[0]).toBe('/shifts/holds/p4/take-over'));
    await waitFor(() => expect((screen.getByRole('button', { name: 'Remove AppCake' }) as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(screen.getByRole('button', { name: 'Remove AppCake' }));
    await waitFor(() => expect(sent('DELETE').map(([p]) => p)).toEqual(['/shifts/session/holds/p1']));
  });

  it('ends the shift after asking what happens to the open tickets', async () => {
    server.start = startData({ session });
    show(<MyShiftPage />);
    fireEvent.click(await screen.findByRole('button', { name: 'End shift' }));
    const dialog = within(screen.getByRole('dialog'));
    expect(dialog.getByText('2 open tickets will move to the next holder or your Lead')).toBeTruthy();
    fireEvent.click(dialog.getByRole('button', { name: 'End shift' }));
    expect(await screen.findByRole('button', { name: 'Start shift' })).toBeTruthy();
    expect(sent('POST').map(([p]) => p)).toEqual(['/shifts/session/end']);
    expect(screen.getByText('No profiles yet')).toBeTruthy();
  });

  it('sends a person outside Sales home', async () => {
    show(<MyShiftPage />, 'OPS_MEMBER');
    await waitFor(() => expect(s.replace).toHaveBeenCalledWith('/dashboard'));
    expect(request).not.toHaveBeenCalled();
  });
});

describe('Profiles', () => {
  it('BDT without profile access has no Profiles page (ADR 0104, 0122, 0123)', async () => {
    show(<FlowProfilesPage />, 'BDT');
    await waitFor(() => expect(s.replace).toHaveBeenCalledWith('/send-update'));
  });

  it('the Super Admin gets the manage page without tabs', () => {
    show(<FlowProfilesPage />, 'SUPER_ADMIN');
    expect(screen.getByText('manage page')).toBeTruthy();
    expect(screen.queryByRole('tab')).toBeNull();
  });

  it('a Sales Leader gets Board and Manage', () => {
    show(<FlowProfilesPage />, 'SALES_LEADER');
    expect(screen.getAllByRole('tab').map((t) => t.textContent)).toEqual(['Board', 'Manage']);
    expect(screen.getByText('live board')).toBeTruthy();
    fireEvent.click(screen.getByRole('tab', { name: 'Manage' }));
    expect(screen.getByText('manage page')).toBeTruthy();
  });

  it('anyone else is sent home', async () => {
    show(<FlowProfilesPage />, 'SALES_MEMBER');
    await waitFor(() => expect(s.replace).toHaveBeenCalledWith('/dashboard'));
    expect(screen.queryByText('live board')).toBeNull();
    expect(screen.queryByText('manage page')).toBeNull();
  });
});
