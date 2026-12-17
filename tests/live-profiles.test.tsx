import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// T-284 (ADR 0060 §4-§5), T-324 (ADR 0067): the Profiles board, its dialogs, who sees what, and the Nobody holding line.

const who = vi.hoisted(() => ({ access: { systemRole: 'USER', menu: [], toolPermissions: [], capabilities: {} } as Record<string, unknown> }));

vi.mock('next/navigation', () => ({ useRouter: () => ({ replace: vi.fn(), push: vi.fn() }), usePathname: () => '/live-profiles', useSearchParams: () => null }));
vi.mock('next/link', () => ({ default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => <a href={href} {...rest}>{children}</a> }));
vi.mock('../src/lib/api', async () => {
  const { ApiError } = await vi.importActual<typeof import('../src/lib/api/client')>('../src/lib/api/client');
  return { ApiError, api: { request: vi.fn() } };
});
vi.mock('../src/lib/auth/access', () => ({ useAccess: () => ({ data: who.access, isLoading: false }) }));

import { api, ApiError } from '../src/lib/api';
import { LiveProfilesScreen, maySeeProfilesBoard, NobodyHoldingLines, type BoardData } from '../src/components/shifts/live-profiles';
import { Nav } from '../src/components/shell/nav';
import { liveError, maySeeLiveProfiles, type AllowList } from '../src/lib/shifts';
import { useAccess } from '../src/lib/auth/access';

const request = api.request as unknown as ReturnType<typeof vi.fn>;
const wrap = (ui: React.ReactNode) => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{ui}</QueryClientProvider>);

const LEAD_CAN = { held: { take: false, release: true, give: true, temporary: false }, free: { take: false, release: false, give: true, temporary: true } };
const NONE = { take: false, release: false, give: false, temporary: false };
const evening = { name: 'Evening', startedAt: '2026-12-07T12:00:00.000Z', plannedEndAt: '2026-12-07T20:00:00.000Z' };

/** The board as a Lead of team t1 gets it: Rahim holds AppCake, CodeNest is free, Salma is off shift. */
const liveData = (extra: Partial<BoardData> = {}): BoardData => ({
  viewer: { userId: 'u1', canHold: true, onShift: false },
  teams: [
    {
      teamId: 't1',
      name: 'Code Crafters',
      leads: true,
      members: [
        { userId: 'u2', name: 'Rahim', position: 'MEMBER', onShift: true, shift: evening },
        { userId: 'u3', name: 'Karim', position: 'MEMBER', onShift: true, shift: evening },
        { userId: 'u4', name: 'Salma', position: 'MEMBER', onShift: false, shift: null },
      ],
    },
  ],
  profiles: [
    { profileId: 'p1', name: 'AppCake', teamId: 't1', holder: { userId: 'u2', name: 'Rahim', isTemporary: false }, since: '2026-12-07T12:02:00.000Z', openProjects: 10, openRequests: 2, openTickets: 3, can: LEAD_CAN.held },
    { profileId: 'p2', name: 'CodeNest', teamId: 't1', holder: null, since: null, openProjects: 4, openRequests: 0, openTickets: 0, can: LEAD_CAN.free },
  ],
  ...extra,
});
/** The same board as Karim, a member, gets it: nothing but what `can` says. */
const memberData = (onShift: boolean, cans: [typeof NONE, typeof NONE]): BoardData => {
  const d = liveData({ viewer: { userId: 'u3', canHold: true, onShift } });
  d.teams[0].leads = false;
  d.profiles[0].can = cans[0];
  d.profiles[1].can = cans[1];
  return d;
};

type Opts = { method?: string; body?: unknown };
/** Answers the page data with `live` and every other call with `other`. */
const serve = (live: BoardData | Error, other: (path: string, opts?: Opts) => unknown = () => null) =>
  request.mockImplementation(async (path: string, opts?: Opts) => {
    if (path === '/shifts/live') {
      if (live instanceof Error) throw live;
      return live;
    }
    return other(path, opts);
  });
const sent = (method: string) => request.mock.calls.filter(([, o]) => (o as Opts | undefined)?.method === method).map(([p, o]) => [p, (o as Opts).body]);
const refused = () => new ApiError(403, 'You cannot do this. Ask your Lead.', []);
const card = (name: string) => screen.getByRole('listitem', { name });
const freeList = () => screen.getByRole('list', { name: 'Free profiles' });

/** The menu as the shell renders it: the Live profiles item follows the canSeeLiveProfiles flag. */
function Menu() {
  return <Nav menu={['my-work', 'team']} live={maySeeLiveProfiles(useAccess().data as never)} />;
}
const LEAD = { systemRole: 'USER', menu: [], toolPermissions: [], capabilities: { canSeeLiveProfiles: true, canSeeProfilesBoard: true } };
const MEMBER = { systemRole: 'USER', menu: [], toolPermissions: [], capabilities: { canSeeLiveProfiles: false, canSeeProfilesBoard: true, canHoldProfiles: true } };
const OPS = { systemRole: 'USER', menu: [], toolPermissions: [], capabilities: { canSeeLiveProfiles: false, canSeeProfilesBoard: false, isOpsMember: true } };

afterEach(cleanup);
beforeEach(() => {
  request.mockReset();
  who.access = LEAD;
});

describe('Profiles board', () => {
  it('shows the counts, one card per person on shift, the free profiles and who is off shift', async () => {
    serve(liveData());
    wrap(<LiveProfilesScreen />);
    expect(await screen.findByRole('heading', { name: 'Live profiles' })).toBeTruthy();
    expect(document.querySelector('[data-board-subtitle]')?.textContent).toBe('Code Crafters');
    const rahim = card('Rahim');
    expect(within(rahim).getByText('Code Crafters · Evening · 6:00 PM to 2:00 AM')).toBeTruthy();
    expect(within(rahim).getByText('On shift · 1 profile')).toBeTruthy();
    expect(within(rahim).getByText('AppCake')).toBeTruthy();
    expect(within(screen.getByRole('listitem', { name: 'AppCake, held' })).getByText('since 6:02 PM · ends 2:00 AM')).toBeTruthy();
    expect(within(card('Karim')).getByText('On shift · no profile')).toBeTruthy();
    // Nothing waits on CodeNest, so it is in Free, all clear; the danger colour is only for a free profile with replies waiting.
    expect(within(freeList()).getByText('CodeNest')).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'Needs someone' })).toBeNull();
    expect(within(rahim).queryByText('CodeNest')).toBeNull();
    expect(within(card('Salma')).getByText('Off today')).toBeTruthy();
    // No stations in the data: no Station filter.
    expect(screen.queryByRole('group', { name: 'Station' })).toBeNull();
  });

  it('a Lead gets Release and Give to… on a held profile, Give to… and Temporary access on a free one, and no Take', async () => {
    serve(liveData());
    wrap(<LiveProfilesScreen />);
    fireEvent.click(await screen.findByRole('button', { name: 'More for AppCake' }));
    expect(screen.getAllByRole('menuitem').map((m) => m.textContent)).toEqual(['Give to…', 'Release']);
    fireEvent.click(screen.getByRole('button', { name: 'More for AppCake' }));
    expect(within(freeList()).getByRole('button', { name: 'Give CodeNest to…' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'More for CodeNest' }));
    expect(screen.getAllByRole('menuitem').map((m) => m.textContent)).toEqual(['Temporary access']);
    expect(screen.queryByRole('button', { name: /^Take/ })).toBeNull();
  });

  it('shows the empty line when the team has no profiles', async () => {
    serve(liveData({ profiles: [] }));
    wrap(<LiveProfilesScreen />);
    expect(await screen.findByText('Your team has no profiles yet. The Super Admin adds them on the Team page.')).toBeTruthy();
    expect(document.querySelector('[data-box="held"] [data-stat-value]')?.textContent).toBe('0');
  });

  it('shows the Station filter only when rows carry stations, and filters by it', async () => {
    const d = liveData();
    d.profiles[0] = { ...d.profiles[0], stationId: 's1', stationName: 'Station A' };
    d.profiles[1] = { ...d.profiles[1], stationId: 's2', stationName: 'Station B' };
    serve(d);
    wrap(<LiveProfilesScreen />);
    const control = await screen.findByRole('group', { name: 'Station' });
    expect(within(control).getByRole('button', { name: 'All stations' }).getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(within(control).getByRole('button', { name: 'Station B' }));
    expect(screen.queryByText('AppCake')).toBeNull();
    expect(screen.queryByRole('listitem', { name: 'Rahim' })).toBeNull();
    expect(screen.getByText('CodeNest')).toBeTruthy();
    fireEvent.click(within(control).getByRole('button', { name: 'Station A' }));
    expect(within(card('Rahim')).getByText('AppCake')).toBeTruthy();
    expect(screen.queryByText('CodeNest')).toBeNull();
  });

  it('searches people and profiles', async () => {
    serve(liveData());
    wrap(<LiveProfilesScreen />);
    const box = await screen.findByRole('searchbox', { name: 'Search a person or profile' });
    fireEvent.change(box, { target: { value: 'code' } });
    expect(screen.getByText('CodeNest')).toBeTruthy();
    expect(screen.queryByRole('listitem', { name: 'Rahim' })).toBeNull();
    fireEvent.change(box, { target: { value: 'rahim' } });
    expect(within(card('Rahim')).getByText('AppCake')).toBeTruthy();
    expect(screen.queryByText('CodeNest')).toBeNull();
    expect(screen.queryByText('Salma')).toBeNull();
    fireEvent.change(box, { target: { value: 'appc' } });
    expect(within(card('Rahim')).getByText('AppCake')).toBeTruthy();
    expect(screen.queryByRole('listitem', { name: 'Karim' })).toBeNull();
    fireEvent.change(box, { target: { value: 'zzz' } });
    expect(screen.getByText('Nothing matches. Clear the search or the station filter.')).toBeTruthy();
    // The summary cards are for the whole board, not the search.
    expect(document.querySelector('[data-box="held"] [data-stat-value]')?.textContent).toBe('1');
  });

  it('shows a load error with Retry when the server does not answer', async () => {
    serve(new Error('network'));
    wrap(<LiveProfilesScreen />);
    expect(await screen.findByText('Could not load this page. Reload to try again.', undefined, { timeout: 4000 })).toBeTruthy();
  });
});

describe('Lead actions', () => {
  it('Release asks first, then posts to the release route and reloads', async () => {
    serve(liveData());
    wrap(<LiveProfilesScreen />);
    fireEvent.click(await screen.findByRole('button', { name: 'More for AppCake' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Release' }));
    const dialog = screen.getByRole('dialog', { name: 'Release AppCake?' });
    expect(within(dialog).getByText('Rahim will stop holding it. Open tickets come to you until someone takes it.')).toBeTruthy();
    expect(sent('POST')).toEqual([]);
    const before = request.mock.calls.filter(([p]) => p === '/shifts/live').length;
    fireEvent.click(within(dialog).getByRole('button', { name: 'Release' }));
    await waitFor(() => expect(sent('POST')).toEqual([['/shifts/holds/p1/release', undefined]]));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await waitFor(() => expect(request.mock.calls.filter(([p]) => p === '/shifts/live').length).toBeGreaterThan(before));
  });

  it('Give to… lists only members on shift, without the holder, and posts the picked member', async () => {
    serve(liveData());
    wrap(<LiveProfilesScreen />);
    fireEvent.click(await screen.findByRole('button', { name: 'More for AppCake' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Give to…' }));
    const dialog = screen.getByRole('dialog', { name: 'Give AppCake to' });
    expect(within(dialog).getAllByRole('radio')).toHaveLength(1);
    expect(within(dialog).queryByText('Salma')).toBeNull();
    const give = within(dialog).getByRole('button', { name: 'Give' }) as HTMLButtonElement;
    expect(give.disabled).toBe(true);
    fireEvent.click(within(dialog).getByLabelText('Karim'));
    fireEvent.click(give);
    await waitFor(() => expect(sent('POST')).toEqual([['/shifts/holds/p1/give', { userId: 'u3' }]]));
  });

  it('Give to… on a free profile is one click away', async () => {
    serve(liveData());
    wrap(<LiveProfilesScreen />);
    fireEvent.click(await screen.findByRole('button', { name: 'Give CodeNest to…' }));
    const dialog = screen.getByRole('dialog', { name: 'Give CodeNest to' });
    fireEvent.click(within(dialog).getByLabelText('Karim'));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Give' }));
    await waitFor(() => expect(sent('POST')).toEqual([['/shifts/holds/p2/give', { userId: 'u3' }]]));
  });

  it('Temporary access shows the sentence for the picked member and posts to the temporary route', async () => {
    serve(liveData());
    wrap(<LiveProfilesScreen />);
    fireEvent.click(await screen.findByRole('button', { name: 'More for CodeNest' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Temporary access' }));
    const dialog = screen.getByRole('dialog', { name: 'Temporary access to CodeNest' });
    fireEvent.click(within(dialog).getByLabelText('Rahim'));
    expect(within(dialog).getByText('Rahim can hold this profile until the end of this shift.')).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Give access' }));
    await waitFor(() => expect(sent('POST')).toEqual([['/shifts/holds/p2/temporary', { userId: 'u2' }]]));
  });

  it('keeps the dialog open with the server sentence when the action is refused, and never shows technical text', async () => {
    serve(liveData(), (path) => {
      if (path.endsWith('/give')) throw new ApiError(409, 'Karim is not on shift. They need to start a shift first.', []);
      return null;
    });
    wrap(<LiveProfilesScreen />);
    fireEvent.click(await screen.findByRole('button', { name: 'Give CodeNest to…' }));
    const dialog = screen.getByRole('dialog');
    fireEvent.click(within(dialog).getByLabelText('Karim'));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Give' }));
    expect(await within(dialog).findByRole('alert')).toBeTruthy();
    expect(within(dialog).getByRole('alert').textContent).toBe('Karim is not on shift. They need to start a shift first.');
    expect(liveError(new ApiError(500, 'PrismaClientKnownRequestError P2002', []))).toBe('Something went wrong. Try again. If it keeps happening, tell your Lead.');
    expect(liveError(new Error('fetch failed'))).toBe('Could not save. Check your connection and try again.');
    expect(liveError(refused())).toBe('You cannot do this. Ask your Lead.');
  });

  it('allow list: opens from the person, a tick posts the profile and an untick deletes it', async () => {
    let list: AllowList = { userId: 'u3', limited: true, profiles: [{ profileId: 'p1', name: 'AppCake', teamId: 't1' }] };
    serve(liveData(), (path, opts) => {
      if (path === '/shifts/allows/u3' && opts?.method === 'POST') list = { ...list, profiles: [...list.profiles, { profileId: 'p2', name: 'CodeNest', teamId: 't1' }] };
      if (path === '/shifts/allows/u3/p1') list = { ...list, profiles: list.profiles.filter((p) => p.profileId !== 'p1') };
      return path.startsWith('/shifts/allows/') ? list : null;
    });
    wrap(<LiveProfilesScreen />);
    fireEvent.click(await screen.findByRole('button', { name: 'More for Karim' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Allowed profiles' }));
    const dialog = screen.getByRole('dialog', { name: 'Profiles for Karim' });
    expect(within(dialog).getByText('Nothing ticked means all team profiles.')).toBeTruthy();
    const appCake = (await within(dialog).findByLabelText('AppCake')) as HTMLInputElement;
    expect(appCake.checked).toBe(true);
    expect(request.mock.calls.some(([p, o]) => p === '/shifts/allows/u3' && !(o as Opts | undefined)?.method)).toBe(true);
    fireEvent.click(within(dialog).getByLabelText('CodeNest'));
    await waitFor(() => expect(sent('POST')).toEqual([['/shifts/allows/u3', { profileId: 'p2' }]]));
    await waitFor(() => expect((within(dialog).getByLabelText('CodeNest') as HTMLInputElement).disabled).toBe(false));
    fireEvent.click(within(dialog).getByLabelText('AppCake'));
    await waitFor(() => expect(sent('DELETE')).toEqual([['/shifts/allows/u3/p1', undefined]]));
    // A person who is off shift has the same entry.
    expect(screen.getByRole('button', { name: 'More for Salma' })).toBeTruthy();
  });
});

describe('a Sales member on the board', () => {
  beforeEach(() => {
    who.access = MEMBER;
  });
  const TAKE = { ...NONE, take: true };

  // Client change 2026-12-10 (T-331): a member gets the same team board as the Lead; the `can` flags hide Lead actions.
  it('sees the whole board, with no Lead action anywhere', async () => {
    serve(memberData(true, [TAKE, TAKE]));
    wrap(<LiveProfilesScreen />);
    expect((await screen.findAllByText('AppCake')).length).toBeGreaterThan(0);
    expect(screen.getAllByText('CodeNest').length).toBeGreaterThan(0);
    expect(screen.queryByRole('button', { name: /^Give/ })).toBeNull();
    expect(screen.queryByText('Release')).toBeNull();
    expect(screen.queryByText('Temporary access')).toBeNull();
    expect(screen.queryByText('Allowed profiles')).toBeNull();
  });

  it('Take on a free profile posts at once; Take over asks first', async () => {
    serve(memberData(true, [TAKE, TAKE]));
    wrap(<LiveProfilesScreen />);
    fireEvent.click(await screen.findByRole('button', { name: 'Take CodeNest' }));
    await waitFor(() => expect(sent('POST')).toEqual([['/shifts/holds/p2/take-over', undefined]]));
    fireEvent.click(screen.getByRole('button', { name: 'Take over AppCake' }));
    const dialog = screen.getByRole('dialog', { name: 'Take over AppCake?' });
    expect(within(dialog).getByText('Rahim holds it since 6:02 PM. Their open tickets on it move to you.')).toBeTruthy();
    expect(sent('POST')).toHaveLength(1);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Take over' }));
    await waitFor(() => expect(sent('POST')[1]).toEqual(['/shifts/holds/p1/take-over', undefined]));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('shows the server sentence when a Take is refused', async () => {
    serve(memberData(true, [NONE, TAKE]), (path) => {
      if (path.endsWith('/take-over')) throw new ApiError(403, 'Your Lead has not given you CodeNest. Ask your Lead.', []);
      return null;
    });
    wrap(<LiveProfilesScreen />);
    fireEvent.click(await screen.findByRole('button', { name: 'Take CodeNest' }));
    expect((await screen.findByRole('alert')).textContent).toBe('Your Lead has not given you CodeNest. Ask your Lead.');
  });

  it('has no Take where the server says no (allow list)', async () => {
    serve(memberData(true, [NONE, TAKE]));
    wrap(<LiveProfilesScreen />);
    expect(await screen.findByRole('button', { name: 'Take CodeNest' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Take over AppCake' })).toBeNull();
  });

  it('off shift: no Take at all, and a line that leads to Start shift', async () => {
    serve(memberData(false, [NONE, NONE]));
    wrap(<LiveProfilesScreen />);
    expect(await screen.findByText('You are not on shift. Start your shift to take a profile.')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Start shift' }).getAttribute('href')).toBe('/start-shift');
    expect(screen.queryByRole('button', { name: /^Take/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /^More for/ })).toBeNull();
  });

  it('may release only their own profile, through their own route', async () => {
    const d = memberData(true, [{ ...NONE, release: true }, TAKE]);
    d.profiles[0].holder = { userId: 'u3', name: 'Karim', isTemporary: false };
    serve(d);
    wrap(<LiveProfilesScreen />);
    fireEvent.click(await screen.findByRole('button', { name: 'More for AppCake' }));
    expect(screen.getAllByRole('menuitem').map((m) => m.textContent)).toEqual(['Release']);
    fireEvent.click(screen.getByRole('menuitem', { name: 'Release' }));
    const dialog = screen.getByRole('dialog', { name: 'Release AppCake?' });
    expect(within(dialog).getByText('You will stop holding it. Open tickets move to the next holder or your Lead.')).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Release' }));
    await waitFor(() => expect(sent('DELETE')).toEqual([['/shifts/session/holds/p1', undefined]]));
    expect(sent('POST')).toEqual([]);
  });
});

describe('who sees the board', () => {
  it('shows the menu item from the flag, without asking the server', async () => {
    serve(liveData());
    wrap(<Menu />);
    expect(await screen.findByRole('link', { name: 'Live profiles' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Live profiles' }).getAttribute('href')).toBe('/live-profiles');
    expect(request).not.toHaveBeenCalled();
  });

  it('reads the flag the server sends', () => {
    expect(maySeeProfilesBoard(MEMBER as never)).toBe(true);
    expect(maySeeProfilesBoard(LEAD as never)).toBe(true);
    expect(maySeeProfilesBoard(OPS as never)).toBe(false);
    expect(maySeeProfilesBoard(undefined)).toBe(false);
  });

  it('an Operation member sees the no-access line and the server is never asked', async () => {
    who.access = OPS;
    serve(liveData());
    wrap(<LiveProfilesScreen />);
    expect(await screen.findByText('You cannot do this. Ask your Lead.')).toBeTruthy();
    expect(screen.queryByText('AppCake')).toBeNull();
    expect(request).not.toHaveBeenCalled();
  });

  it('a flagged person the server still refuses (403) sees the no-access line', async () => {
    serve(refused());
    wrap(<LiveProfilesScreen />);
    expect(await screen.findByText('You cannot do this. Ask your Lead.')).toBeTruthy();
    expect(screen.queryByText('AppCake')).toBeNull();
  });

  it('never asks the server for a Viewer', async () => {
    who.access = { systemRole: 'VIEWER', menu: [], toolPermissions: [], capabilities: {} };
    serve(liveData());
    wrap(
      <>
        <Menu />
        <LiveProfilesScreen />
      </>,
    );
    expect(await screen.findByText('You cannot do this. Ask your Lead.')).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'Live profiles' })).toBeNull();
    expect(request).not.toHaveBeenCalled();
  });
});

describe('Nobody holding line', () => {
  const nobody = { profiles: [{ profileId: 'p2', name: 'CodeNest', teamId: 't1', openProjects: 4 }] };

  it('shows one red line per profile with Give to…, which posts to the give route', async () => {
    serve(liveData(), (path) => (path === '/shifts/nobody-holding' ? nobody : null));
    wrap(<NobodyHoldingLines />);
    const line = await screen.findByText('Nobody holding: CodeNest');
    expect(line.className).toContain('text-chip-danger-ink');
    fireEvent.click(screen.getByRole('button', { name: 'Give CodeNest to…' }));
    const dialog = screen.getByRole('dialog', { name: 'Give CodeNest to' });
    fireEvent.click(within(dialog).getByLabelText('Rahim'));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Give' }));
    await waitFor(() => expect(sent('POST')).toEqual([['/shifts/holds/p2/give', { userId: 'u2' }]]));
  });

  it('shows nothing when every profile is held', async () => {
    serve(liveData(), (path) => (path === '/shifts/nobody-holding' ? { profiles: [] } : null));
    const { container } = wrap(<NobodyHoldingLines />);
    await waitFor(() => expect(request.mock.calls.some(([p]) => p === '/shifts/nobody-holding')).toBe(true));
    expect(container.textContent).toBe('');
  });

  it('shows nothing, and does not ask, for a member', async () => {
    who.access = MEMBER;
    serve(liveData(), (path) => (path === '/shifts/nobody-holding' ? nobody : null));
    const { container } = wrap(<NobodyHoldingLines />);
    await new Promise((r) => setTimeout(r, 20));
    expect(container.textContent).toBe('');
    expect(request).not.toHaveBeenCalled();
  });
});
