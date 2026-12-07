import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// T-284 (ADR 0060 §4-§5): Live profiles table, its dialogs, who sees the menu item, and the Nobody holding line.

const who = vi.hoisted(() => ({ access: { systemRole: 'USER', menu: [], toolPermissions: [], capabilities: {} } as Record<string, unknown> }));

vi.mock('next/navigation', () => ({ useRouter: () => ({ replace: vi.fn(), push: vi.fn() }), usePathname: () => '/live-profiles' }));
vi.mock('next/link', () => ({ default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => <a href={href} {...rest}>{children}</a> }));
vi.mock('../src/lib/api', async () => {
  const { ApiError } = await vi.importActual<typeof import('../src/lib/api/client')>('../src/lib/api/client');
  return { ApiError, api: { request: vi.fn() } };
});
vi.mock('../src/lib/auth/access', () => ({ useAccess: () => ({ data: who.access, isLoading: false }) }));

import { api, ApiError } from '../src/lib/api';
import { LiveProfilesScreen, NobodyHoldingLines } from '../src/components/shifts/live-profiles';
import { Nav } from '../src/components/shell/nav';
import { liveError, maySeeLiveProfiles, type AllowList, type LiveData } from '../src/lib/shifts';
import { useAccess } from '../src/lib/auth/access';

const request = api.request as unknown as ReturnType<typeof vi.fn>;
const wrap = (ui: React.ReactNode) => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{ui}</QueryClientProvider>);

const liveData = (extra: Partial<LiveData> = {}): LiveData => ({
  teams: [
    {
      teamId: 't1',
      members: [
        { userId: 'u2', name: 'Rahim', onShift: true },
        { userId: 'u3', name: 'Karim', onShift: true },
        { userId: 'u4', name: 'Salma', onShift: false },
      ],
    },
  ],
  profiles: [
    { profileId: 'p1', name: 'AppCake', teamId: 't1', holder: { userId: 'u2', name: 'Rahim', isTemporary: false }, since: '2026-12-07T12:02:00.000Z', openProjects: 10, openRequests: 2, openTickets: 3 },
    { profileId: 'p2', name: 'CodeNest', teamId: 't1', holder: null, since: null, openProjects: 4, openRequests: 0, openTickets: 0 },
  ],
  ...extra,
});

type Opts = { method?: string; body?: unknown };
/** Answers the page data with `live` and every other call with `other`. */
const serve = (live: LiveData | Error, other: (path: string, opts?: Opts) => unknown = () => null) =>
  request.mockImplementation(async (path: string, opts?: Opts) => {
    if (path === '/shifts/live') {
      if (live instanceof Error) throw live;
      return live;
    }
    return other(path, opts);
  });
const sent = (method: string) => request.mock.calls.filter(([, o]) => (o as Opts | undefined)?.method === method).map(([p, o]) => [p, (o as Opts).body]);
const refused = () => new ApiError(403, 'You cannot do this. Ask your Lead.', []);

/** The menu as the shell renders it: the Live profiles item follows the canSeeLiveProfiles flag. */
function Menu() {
  return <Nav menu={['my-work', 'team']} live={maySeeLiveProfiles(useAccess().data as never)} />;
}
const LEAD = { systemRole: 'USER', menu: [], toolPermissions: [], capabilities: { canSeeLiveProfiles: true } };
const MEMBER = { systemRole: 'USER', menu: [], toolPermissions: [], capabilities: { canSeeLiveProfiles: false, canHoldProfiles: true } };

afterEach(cleanup);
beforeEach(() => {
  request.mockReset();
  who.access = LEAD;
});

describe('Live profiles table', () => {
  it('shows the columns, a held row and Nobody in the danger colour', async () => {
    serve(liveData());
    wrap(<LiveProfilesScreen />);
    expect(await screen.findByRole('heading', { name: 'Live profiles' })).toBeTruthy();
    expect(screen.getAllByRole('columnheader').map((h) => h.textContent).slice(0, 5)).toEqual(['Profile', 'Holder', 'Since', 'Open projects', 'Open tickets']);
    const held = screen.getByText('AppCake').closest('tr') as HTMLElement;
    expect(within(held).getByText('Rahim')).toBeTruthy();
    expect(within(held).getByText('6:02 PM')).toBeTruthy();
    expect(within(held).getByText('10')).toBeTruthy();
    expect(within(held).getByText('3')).toBeTruthy();
    const free = screen.getByText('CodeNest').closest('tr') as HTMLElement;
    const nobody = within(free).getByText('Nobody');
    expect(nobody.className).toContain('text-chip-danger-ink');
    expect((within(free).getByRole('button', { name: 'Release CodeNest' }) as HTMLButtonElement).disabled).toBe(true);
    // No stations in the data: no Station filter.
    expect(screen.queryByText('Station')).toBeNull();
  });

  it('shows the empty line when the team has no profiles', async () => {
    serve(liveData({ profiles: [] }));
    wrap(<LiveProfilesScreen />);
    expect(await screen.findByText('Your team has no profiles yet. Ask your Manager to assign one.')).toBeTruthy();
    expect(screen.queryByRole('table')).toBeNull();
  });

  it('shows the Station filter only when rows carry stations, and filters by it', async () => {
    const d = liveData();
    d.profiles[0] = { ...d.profiles[0], stationId: 's1', stationName: 'Station A' };
    d.profiles[1] = { ...d.profiles[1], stationId: 's2', stationName: 'Station B' };
    serve(d);
    wrap(<LiveProfilesScreen />);
    const select = (await screen.findByLabelText('Station')) as HTMLSelectElement;
    expect(within(select).getByText('All stations')).toBeTruthy();
    fireEvent.change(select, { target: { value: 's2' } });
    expect(screen.queryByText('AppCake')).toBeNull();
    expect(screen.getByText('CodeNest')).toBeTruthy();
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
    fireEvent.click(await screen.findByRole('button', { name: 'Release AppCake' }));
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
    fireEvent.click(await screen.findByRole('button', { name: 'Give AppCake to…' }));
    const dialog = screen.getByRole('dialog', { name: 'Give AppCake to' });
    expect(within(dialog).getAllByRole('radio')).toHaveLength(1);
    expect(within(dialog).queryByText('Salma')).toBeNull();
    const give = within(dialog).getByRole('button', { name: 'Give' }) as HTMLButtonElement;
    expect(give.disabled).toBe(true);
    fireEvent.click(within(dialog).getByLabelText('Karim'));
    fireEvent.click(give);
    await waitFor(() => expect(sent('POST')).toEqual([['/shifts/holds/p1/give', { userId: 'u3' }]]));
  });

  it('Temporary access shows the sentence for the picked member and posts to the temporary route', async () => {
    serve(liveData());
    wrap(<LiveProfilesScreen />);
    fireEvent.click(await screen.findByRole('button', { name: 'Temporary access to CodeNest' }));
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
    fireEvent.click(await screen.findByRole('button', { name: 'Give AppCake to…' }));
    const dialog = screen.getByRole('dialog');
    fireEvent.click(within(dialog).getByLabelText('Karim'));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Give' }));
    expect(await within(dialog).findByRole('alert')).toBeTruthy();
    expect(within(dialog).getByRole('alert').textContent).toBe('Karim is not on shift. They need to start a shift first.');
    expect(liveError(new ApiError(500, 'PrismaClientKnownRequestError P2002', []))).toBe('Something went wrong. Try again. If it keeps happening, tell your Lead.');
    expect(liveError(new Error('fetch failed'))).toBe('Could not save. Check your connection and try again.');
    expect(liveError(refused())).toBe('You cannot do this. Ask your Lead.');
  });

  it('allow list: loads the member list, a tick posts the profile and an untick deletes it', async () => {
    let list: AllowList = { userId: 'u3', limited: true, profiles: [{ profileId: 'p1', name: 'AppCake', teamId: 't1' }] };
    serve(liveData(), (path, opts) => {
      if (path === '/shifts/allows/u3' && opts?.method === 'POST') list = { ...list, profiles: [...list.profiles, { profileId: 'p2', name: 'CodeNest', teamId: 't1' }] };
      if (path === '/shifts/allows/u3/p1') list = { ...list, profiles: list.profiles.filter((p) => p.profileId !== 'p1') };
      return path.startsWith('/shifts/allows/') ? list : null;
    });
    wrap(<LiveProfilesScreen />);
    fireEvent.click(await screen.findByRole('button', { name: 'Profiles for Karim' }));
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
  });
});

describe('who sees Live profiles', () => {
  it('shows the menu item from the flag, without asking the server', async () => {
    serve(liveData());
    wrap(<Menu />);
    expect(await screen.findByRole('link', { name: 'Live profiles' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Live profiles' }).getAttribute('href')).toBe('/live-profiles');
    expect(request).not.toHaveBeenCalled();
  });

  it('hides the menu item from a member, shows the no-access line and never asks the server', async () => {
    who.access = MEMBER;
    serve(liveData());
    wrap(
      <>
        <Menu />
        <LiveProfilesScreen />
      </>,
    );
    expect(await screen.findByText('You cannot do this. Ask your Lead.')).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'Live profiles' })).toBeNull();
    expect(screen.queryByRole('table')).toBeNull();
    expect(request).not.toHaveBeenCalled();
  });

  it('a flagged Lead the server still refuses (403) sees the no-access line', async () => {
    serve(refused());
    wrap(<LiveProfilesScreen />);
    expect(await screen.findByText('You cannot do this. Ask your Lead.')).toBeTruthy();
    expect(screen.queryByRole('table')).toBeNull();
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
