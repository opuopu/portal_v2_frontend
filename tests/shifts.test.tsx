import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// T-283 (ADR 0060 §5): Start shift page, shift card, landing rule and who sees them.

const nav = vi.hoisted(() => ({ replace: vi.fn(), push: vi.fn(), path: '/my-work' }));
// T-337: the feature switches stay on whatever the test sets as access.
const who = vi.hoisted(() => ({ access: { systemRole: 'USER', menu: [], toolPermissions: [], capabilities: {} } as Record<string, unknown> }));

vi.mock('next/navigation', () => ({ useRouter: () => ({ replace: nav.replace, push: nav.push }), usePathname: () => nav.path }));
vi.mock('next/link', () => ({ default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => <a href={href} {...rest}>{children}</a> }));
vi.mock('../src/lib/api', async () => {
  const { ApiError } = await vi.importActual<typeof import('../src/lib/api/client')>('../src/lib/api/client');
  return { ApiError, api: { request: vi.fn() } };
});
vi.mock('../src/lib/auth/session', () => ({ useSession: () => ({ user: { id: 'u1' } }) }));
vi.mock('../src/lib/auth/access', () => ({ useAccess: () => ({ data: { features: { clientUpdates: true, ai: true }, ...who.access }, isLoading: false }) }));

import { api, ApiError } from '../src/lib/api';
import { ShiftCard, ShiftLanding } from '../src/components/shifts/shift-card';
import { StartShiftScreen } from '../src/components/shifts/start-shift-screen';
import { mayHoldProfiles, shiftError, shouldLandOnStartShift, showShiftNotice, type ShiftSession, type StartData } from '../src/lib/shifts';

const request = api.request as unknown as ReturnType<typeof vi.fn>;
const wrap = (ui: React.ReactNode) => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{ui}</QueryClientProvider>);

const session = (extra: Partial<ShiftSession> = {}): ShiftSession => ({
  id: 's1',
  shiftId: 'sh2',
  shiftName: 'Evening',
  startedAt: '2026-12-07T12:02:00.000Z', // 6:02 PM in Dhaka
  plannedEndAt: '2026-12-07T20:00:00.000Z',
  holds: [
    { id: 'h1', profileId: 'p1', profileName: 'AppCake', isTemporary: false, startedAt: '2026-12-07T12:02:00.000Z', openRequests: 2 },
    { id: 'h3', profileId: 'p3', profileName: 'PixelHive', isTemporary: true, startedAt: '2026-12-07T12:30:00.000Z', openRequests: 0 },
  ],
  openRequests: 2,
  ...extra,
});

const startData = (extra: Partial<StartData> = {}): StartData => ({
  shifts: [
    { id: 'sh1', name: 'Morning', startTime: '06:00', endTime: '14:00', isActive: true, isCurrent: false },
    { id: 'sh2', name: 'Evening', startTime: '18:00', endTime: '02:00', isActive: true, isCurrent: true },
    { id: 'sh3', name: 'Night', startTime: '22:00', endTime: '06:00', isActive: true, isCurrent: false },
  ],
  currentShiftId: 'sh2',
  limited: false,
  profiles: [
    { id: 'p1', name: 'AppCake', teamId: 't1', openProjects: 10, openRequests: 2, meetings: 1, firstMeetingAt: null, holder: null },
    { id: 'p2', name: 'CodeNest', teamId: 't1', openProjects: 1, openRequests: 0, meetings: 0, firstMeetingAt: null, holder: { userId: 'u2', name: 'Rahim', since: '2026-12-07T04:02:00.000Z', isMe: false, isTemporary: false } },
  ],
  handover: { openRequests: 2, meetings: 1, firstMeetingAt: null, text: '2 open requests · 1 meeting 10 PM' },
  session: null,
  ...extra,
});

/** Answers the page-data call with `data` and every other call with `other`. */
const serve = (data: StartData | Error, other: (path: string, opts?: { method?: string; body?: unknown }) => unknown = () => null) =>
  request.mockImplementation(async (path: string, opts?: { method?: string; body?: unknown }) => {
    if (path === '/shifts/session/start') {
      if (data instanceof Error) throw data;
      return data;
    }
    return other(path, opts);
  });
const calls = (method: string) => request.mock.calls.filter(([, o]) => (o as { method?: string } | undefined)?.method === method);

afterEach(cleanup);
beforeEach(() => {
  request.mockReset();
  nav.replace.mockReset();
  nav.push.mockReset();
  nav.path = '/my-work';
  who.access = { systemRole: 'USER', menu: [], toolPermissions: [], capabilities: { canHoldProfiles: true } };
  window.sessionStorage.clear();
  showShiftNotice(null);
});

describe('landing rule', () => {
  it('sends a Sales member with no open shift to Start shift, once', () => {
    const base = { eligible: true, onShift: false, path: '/my-work', asked: false };
    expect(shouldLandOnStartShift(base)).toBe(true);
    expect(shouldLandOnStartShift({ ...base, onShift: true })).toBe(false);
    expect(shouldLandOnStartShift({ ...base, eligible: false })).toBe(false);
    expect(shouldLandOnStartShift({ ...base, asked: true })).toBe(false);
    expect(shouldLandOnStartShift({ ...base, path: '/start-shift' })).toBe(false);
  });

  it('redirects after login and not again once the page was left', async () => {
    serve(startData());
    const first = wrap(<ShiftLanding />);
    await waitFor(() => expect(nav.replace).toHaveBeenCalledWith('/start-shift'));
    first.unmount();
    // Same login, page left without starting: a reload (unmount, mount) keeps the answer; only logout forgets it.
    expect(window.sessionStorage.getItem('portal-shift-asked:u1')).toBe('1');
    nav.replace.mockReset();
    wrap(<ShiftLanding />);
    await waitFor(() => expect(request).toHaveBeenCalledTimes(2));
    expect(nav.replace).not.toHaveBeenCalled();
  });

  it('does not redirect a person who is on shift', async () => {
    serve(startData({ session: session() }));
    wrap(<ShiftLanding />);
    await waitFor(() => expect(request).toHaveBeenCalled());
    await Promise.resolve();
    expect(nav.replace).not.toHaveBeenCalled();
  });
});

describe('who sees Start shift', () => {
  it('follows only the server flag canHoldProfiles', () => {
    const base = { systemRole: 'USER', menu: [], toolPermissions: [] };
    expect(mayHoldProfiles({ ...base, capabilities: { canHoldProfiles: true } })).toBe(true);
    // A Lead who is a direct member of the team may start a shift.
    expect(mayHoldProfiles({ ...base, capabilities: { canHoldProfiles: true, canManageProfiles: true, isTeamLead: true } })).toBe(true);
    expect(mayHoldProfiles({ ...base, capabilities: { canHoldProfiles: false } })).toBe(false);
    // No flag means no: a missing flag never falls back to a role guess.
    expect(mayHoldProfiles({ ...base, capabilities: {} })).toBe(false);
    expect(mayHoldProfiles({ systemRole: 'SUPER_ADMIN', menu: [], toolPermissions: [] })).toBe(false);
    expect(mayHoldProfiles(undefined)).toBe(false);
  });

  it('a person without canHoldProfiles (Manager, Ops, Super Admin, Viewer) gets no card, no redirect and no request', async () => {
    who.access = { systemRole: 'USER', menu: [], toolPermissions: [], capabilities: { canHoldProfiles: false, canManageProfiles: true } };
    serve(startData());
    const { container } = wrap(
      <>
        <ShiftCard />
        <ShiftLanding />
      </>,
    );
    await Promise.resolve();
    expect(request).not.toHaveBeenCalled();
    expect(nav.replace).not.toHaveBeenCalled();
    expect(container.textContent).toBe('');
  });

  it('an Operation person or a Manager (server says 403) gets no card and no redirect, and the page sends them away', async () => {
    serve(new ApiError(403, 'Forbidden'));
    const { container } = wrap(
      <>
        <ShiftCard />
        <ShiftLanding />
      </>,
    );
    await waitFor(() => expect(request).toHaveBeenCalled());
    await Promise.resolve();
    expect(container.textContent).toBe('');
    expect(nav.replace).not.toHaveBeenCalled();
    cleanup();
    wrap(<StartShiftScreen />);
    await waitFor(() => expect(nav.replace).toHaveBeenCalledWith('/my-work'));
    expect(screen.queryByText('Start shift')).toBeNull();
  });
});

describe('Start shift page', () => {
  it('pre-selects the running shift and shows free and held rows with nothing ticked', async () => {
    serve(startData());
    wrap(<StartShiftScreen />);
    expect(await screen.findByRole('heading', { name: 'Start shift' })).toBeTruthy();
    expect((screen.getByRole('radio', { name: /Evening/ }) as HTMLInputElement).checked).toBe(true);
    expect((screen.getByRole('radio', { name: /Morning/ }) as HTMLInputElement).checked).toBe(false);
    expect(screen.getByText('6:00 PM to 2:00 AM')).toBeTruthy();
    expect(screen.getByText('Tick the profiles you will run in this shift.')).toBeTruthy();

    expect(screen.getByText('AppCake · 10 open projects')).toBeTruthy();
    expect(screen.getByText('Free')).toBeTruthy();
    const free = screen.getByRole('checkbox', { name: 'AppCake' }) as HTMLInputElement;
    expect(free.checked).toBe(false);
    expect(free.disabled).toBe(false);

    expect(screen.getByText('CodeNest · 1 open project')).toBeTruthy();
    expect(screen.getByText('Held by Rahim since 10:02 AM')).toBeTruthy();
    expect((screen.getByRole('checkbox', { name: 'CodeNest' }) as HTMLInputElement).disabled).toBe(true);
    // One Take over button, on the held row only.
    expect(screen.getAllByRole('button', { name: 'Take over' })).toHaveLength(1);

    expect(screen.getByText('Handover note')).toBeTruthy();
    expect(screen.getByText('2 open requests · 1 meeting 10 PM')).toBeTruthy();
    expect(screen.queryByText('Your Lead has limited you to these profiles.')).toBeNull();
  });

  it('shows the allow-list note and the no-profiles line', async () => {
    serve(startData({ limited: true, profiles: [], handover: { openRequests: 0, meetings: 0, firstMeetingAt: null, text: 'Nothing open on these profiles.' } }));
    wrap(<StartShiftScreen />);
    expect(await screen.findByText('Your Lead has limited you to these profiles.')).toBeTruthy();
    expect(screen.getByText('Your team has no profiles yet. The Super Admin adds them on the Team page.')).toBeTruthy();
    expect(screen.getByText('Nothing open on these profiles.')).toBeTruthy();
  });

  it('refuses Start with nothing ticked and sends no request', async () => {
    serve(startData());
    wrap(<StartShiftScreen />);
    fireEvent.click(await screen.findByRole('button', { name: 'Start shift' }));
    expect(screen.getByRole('alert').textContent).toBe('Tick at least one profile.');
    expect(calls('POST')).toHaveLength(0);
  });

  it('starts the shift with the ticked profiles, then goes to My Work', async () => {
    serve(startData(), () => session({ holds: [session().holds[0]] }));
    wrap(
      <>
        <StartShiftScreen />
        <ShiftLanding />
      </>,
    );
    fireEvent.click(await screen.findByRole('checkbox', { name: 'AppCake' }));
    fireEvent.click(screen.getByRole('button', { name: 'Start shift' }));
    await waitFor(() => expect(nav.push).toHaveBeenCalledWith('/my-work'));
    expect(calls('POST')[0]).toEqual(['/shifts/session', { method: 'POST', body: { shiftId: 'sh2', profileIds: ['p1'] } }]);
    expect(await screen.findByText('Shift started. You hold 1 profile.')).toBeTruthy();
  });

  it('shows the friendly line when someone took the profile a moment ago, never technical text', async () => {
    serve(startData(), () => {
      throw new ApiError(409, 'Rahim just took AppCake. Pick another, or take over.');
    });
    wrap(<StartShiftScreen />);
    fireEvent.click(await screen.findByRole('checkbox', { name: 'AppCake' }));
    fireEvent.click(screen.getByRole('button', { name: 'Start shift' }));
    expect((await screen.findByRole('alert')).textContent).toBe('Rahim just took AppCake. Pick another, or take over.');
    expect(nav.push).not.toHaveBeenCalled();

    expect(shiftError(new ApiError(500, 'PrismaClientKnownRequestError: P2002'))).toBe('Something went wrong. Try again. If it keeps happening, tell your Lead.');
    expect(shiftError(new ApiError(403, 'Forbidden resource'))).toBe('You cannot do this. Ask your Lead.');
    expect(shiftError(new ApiError(429, 'rate'))).toBe('Too many tries. Wait a minute and try again.');
    expect(shiftError(new TypeError('Failed to fetch'))).toBe('Could not save. Check your connection and try again.');
  });
});

describe('Take over', () => {
  it('asks first, then starts the shift with the ticked profiles and takes the held one', async () => {
    serve(startData(), () => session());
    wrap(
      <>
        <StartShiftScreen />
        <ShiftLanding />
      </>,
    );
    fireEvent.click(await screen.findByRole('checkbox', { name: 'AppCake' }));
    fireEvent.click(screen.getByRole('button', { name: 'Take over' }));
    const dialog = screen.getByRole('dialog', { name: 'Take over CodeNest?' });
    expect(within(dialog).getByText('Rahim will be told. Their open tickets on this profile move to you.')).toBeTruthy();
    expect(calls('POST')).toHaveLength(0);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Take over' }));
    await waitFor(() => expect(nav.push).toHaveBeenCalledWith('/my-work'));
    expect(calls('POST').map(([path]) => path)).toEqual(['/shifts/session', '/shifts/holds/p2/take-over']);
    expect(await screen.findByText('You now hold CodeNest.')).toBeTruthy();
  });

  it('changeover: nothing ticked, the take over opens the shift itself', async () => {
    serve(startData(), () => session());
    wrap(
      <>
        <StartShiftScreen />
        <ShiftLanding />
      </>,
    );
    fireEvent.click(await screen.findByRole('button', { name: 'Take over' }));
    fireEvent.click(within(screen.getByRole('dialog', { name: 'Take over CodeNest?' })).getByRole('button', { name: 'Take over' }));
    await waitFor(() => expect(nav.push).toHaveBeenCalledWith('/my-work'));
    const posts = calls('POST');
    expect(posts.map(([path]) => path)).toEqual(['/shifts/holds/p2/take-over']);
    expect(posts[0][1]).toEqual({ method: 'POST', body: { shiftId: expect.any(String) } });
  });

  it('Cancel sends nothing', async () => {
    serve(startData());
    wrap(<StartShiftScreen />);
    fireEvent.click(await screen.findByRole('button', { name: 'Take over' }));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(calls('POST')).toHaveLength(0);
  });

  it('shows the friendly line for a 409 and for too many tries', async () => {
    let answer = new ApiError(409, 'You are not on shift. Start a shift first.');
    serve(startData(), () => {
      throw answer;
    });
    wrap(<StartShiftScreen />);
    fireEvent.click(await screen.findByRole('button', { name: 'Take over' }));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Take over' }));
    expect((await screen.findByRole('alert')).textContent).toBe('You are not on shift. Start a shift first.');
    expect(screen.queryByRole('dialog')).toBeNull();

    answer = new ApiError(429, 'Too Many Requests');
    fireEvent.click(screen.getByRole('button', { name: 'Take over' }));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Take over' }));
    await waitFor(() => expect(screen.getByRole('alert').textContent).toBe('Too many tries. Wait a minute and try again.'));
    expect(shiftError(new ApiError(409, 'You already hold AppCake.'))).toBe('You already hold AppCake.');
    expect(shiftError(new ApiError(409, 'CodeNest is free now. Tick it to take it.'))).toBe('CodeNest is free now. Tick it to take it.');
  });

  it('on shift, the card takes over a held profile after the confirm', async () => {
    serve(startData({ session: session() }), () => session());
    wrap(
      <>
        <ShiftCard />
        <ShiftLanding />
      </>,
    );
    fireEvent.click(await screen.findByRole('button', { name: 'Add profile' }));
    expect(screen.getByText('Held by Rahim since 10:02 AM')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Take over CodeNest' }));
    fireEvent.click(within(screen.getByRole('dialog', { name: 'Take over CodeNest?' })).getByRole('button', { name: 'Take over' }));
    await waitFor(() => expect(calls('POST')[0]).toEqual(['/shifts/holds/p2/take-over', { method: 'POST' }]));
    expect(await screen.findByText('You now hold CodeNest.')).toBeTruthy();
  });
});

describe('shift card', () => {
  it('off shift: "Not on shift" and a Start shift link', async () => {
    serve(startData());
    wrap(<ShiftCard />);
    expect(await screen.findByText('Not on shift')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Start shift' }).getAttribute('href')).toBe('/start-shift');
  });

  it('on shift: heading, held profiles, the temporary mark, release and add', async () => {
    serve(startData({ session: session(), profiles: [...startData().profiles, { id: 'p4', name: 'DevDock', teamId: 't1', openProjects: 0, openRequests: 0, meetings: 0, firstMeetingAt: null, holder: null }] }), () => session());
    wrap(
      <>
        <ShiftCard />
        <ShiftLanding />
      </>,
    );
    expect(await screen.findByText('On shift · Evening · since 6:02 PM')).toBeTruthy();
    expect(screen.getByText('PixelHive')).toBeTruthy();
    expect(screen.getAllByText('Until end of shift')).toHaveLength(1);

    fireEvent.click(screen.getByRole('button', { name: 'Release AppCake' }));
    await waitFor(() => expect(calls('DELETE')[0]?.[0]).toBe('/shifts/session/holds/p1'));
    expect(await screen.findByText('AppCake released.')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Add profile' }));
    fireEvent.click(within(screen.getByRole('list', { name: 'Profiles to add' })).getByRole('button', { name: 'DevDock' }));
    await waitFor(() => expect(calls('POST')[0]).toEqual(['/shifts/session/holds', { method: 'POST', body: { profileId: 'p4' } }]));
  });

  it('End shift asks once, with the open-ticket line, and ends on confirm', async () => {
    serve(startData({ session: session() }), () => ({ ended: true }));
    wrap(<ShiftCard />);
    fireEvent.click(await screen.findByRole('button', { name: 'End shift' }));
    const dialog = screen.getByRole('dialog', { name: 'End shift?' });
    expect(within(dialog).getByText('2 open tickets will move to the next holder or your Lead')).toBeTruthy();
    expect(calls('POST')).toHaveLength(0);

    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(calls('POST')).toHaveLength(0);

    fireEvent.click(screen.getByRole('button', { name: 'End shift' }));
    fireEvent.click(within(screen.getByRole('dialog', { name: 'End shift?' })).getByRole('button', { name: 'End shift' }));
    await waitFor(() => expect(calls('POST')[0]?.[0]).toBe('/shifts/session/end'));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('End shift with no open tickets says the profiles will be released', async () => {
    serve(startData({ session: session({ openRequests: 0 }) }));
    wrap(<ShiftCard />);
    fireEvent.click(await screen.findByRole('button', { name: 'End shift' }));
    expect(within(screen.getByRole('dialog', { name: 'End shift?' })).getByText('Your profiles will be released.')).toBeTruthy();
  });
});
