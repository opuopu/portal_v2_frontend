import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// T-332 (ADR 0069 §2, §5): the Profiles board both roles share (Needs someone first, waiting on Sales, the Lead's
// People section) and the Sales Lead's dashboard (T-348: the one Sales design).

vi.mock('next/navigation', () => ({ useRouter: () => ({ replace: vi.fn(), push: vi.fn() }), usePathname: () => '/dashboard', useSearchParams: () => null }));
vi.mock('next/link', () => ({ default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => <a href={href} {...rest}>{children}</a> }));
vi.mock('../src/lib/api', async () => {
  const { ApiError } = await vi.importActual<typeof import('../src/lib/api/client')>('../src/lib/api/client');
  return { ApiError, api: { request: vi.fn() } };
});
vi.mock('../src/lib/auth/access', () => ({ useAccess: () => ({ data: { systemRole: 'USER', menu: [], toolPermissions: [], capabilities: { canSeeLiveProfiles: true, canSeeProfilesBoard: true }, features: { clientUpdates: true, ai: true } }, isLoading: false }) }));
vi.mock('../src/lib/auth/session', () => ({ useSession: () => ({ user: { id: 'u1' } }) }));

import { api } from '../src/lib/api';
import { SalesLeadDashboard } from '../src/components/dashboard/sales-lead-dashboard';
import { freeFor, ProfilesCover, repliesLine, waitPill } from '../src/components/shifts/lead-profiles';
import type { BoardData, BoardRow } from '../src/components/shifts/profiles-board';
import type { SalesBoard } from '../src/lib/work/sales-board';

const request = api.request as unknown as ReturnType<typeof vi.fn>;
const wrap = (ui: React.ReactNode) => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{ui}</QueryClientProvider>);
const HOUR = 3600_000;
const ago = (ms: number) => new Date(Date.now() - ms).toISOString();

const LEAD_HELD = { take: false, release: true, give: true, temporary: false };
const LEAD_FREE = { take: false, release: false, give: true, temporary: true };
const NONE = { take: false, release: false, give: false, temporary: false };
const evening = { name: 'Evening', startedAt: '2026-12-07T12:00:00.000Z', plannedEndAt: '2026-12-07T20:00:00.000Z' };
const profile = (over: Partial<BoardRow>): BoardRow => ({ profileId: 'p', name: 'P', teamId: 't1', holder: null, since: null, openProjects: 0, openRequests: 0, openTickets: 0, waiting: 0, oldestWaitAt: null, can: LEAD_FREE, ...over });
/** Rahim holds AppCake (2 waiting) and Bolt (all clear); CodeNest and Delta are free with waits; Echo is free with nothing. */
const board = (): BoardData => ({
  viewer: { userId: 'u1', canHold: false, onShift: false },
  teams: [
    {
      teamId: 't1',
      name: 'Code Crafters',
      leads: true,
      members: [
        { userId: 'u2', name: 'Rahim', position: 'MEMBER', onShift: true, shift: evening, rostered: 2, workedToday: true },
        { userId: 'u3', name: 'Karim', position: 'MEMBER', onShift: false, shift: null, rostered: 1, workedToday: false },
        { userId: 'u4', name: 'Salma', position: 'MEMBER', onShift: false, shift: null, rostered: 0, workedToday: false },
        { userId: 'u5', name: 'Mitu', position: 'MEMBER', onShift: false, shift: null, rostered: 1, workedToday: true },
      ],
    },
  ],
  profiles: [
    profile({ profileId: 'p1', name: 'AppCake', holder: { userId: 'u2', name: 'Rahim', isTemporary: false }, since: '2026-12-07T12:02:00.000Z', waiting: 2, oldestWaitAt: ago(3 * HOUR), updatesDue: 1, can: LEAD_HELD }),
    profile({ profileId: 'p5', name: 'Bolt', holder: { userId: 'u2', name: 'Rahim', isTemporary: false }, since: '2026-12-07T12:02:00.000Z', can: LEAD_HELD }),
    profile({ profileId: 'p2', name: 'CodeNest', waiting: 1, oldestWaitAt: ago(2 * HOUR), freeSince: ago(40 * 60_000), openProjects: 4 }),
    profile({ profileId: 'p3', name: 'Delta', waiting: 2, oldestWaitAt: ago(15 * HOUR), freeSince: null }),
    profile({ profileId: 'p4', name: 'Echo' }),
  ],
});
const sections = () => [...document.querySelectorAll('[data-section]')].map((e) => e.getAttribute('data-section'));
const boxValue = (key: string) => document.querySelector(`[data-box="${key}"] [data-stat-value]`)?.textContent;
/** The same board as Karim, a member on shift, gets it: no Lead flags, numbers only. */
const memberBoard = (): BoardData => {
  const d = board();
  d.viewer = { userId: 'u3', canHold: true, onShift: true };
  d.teams[0].leads = false;
  d.teams[0].members = d.teams[0].members.map(({ rostered: _r, workedToday: _w, ...m }) => m);
  d.profiles = d.profiles.map((p) => ({ ...p, openProjects: 0, updatesDue: undefined, can: p.holder ? NONE : { ...NONE, take: p.profileId !== 'p3' } }));
  return d;
};

afterEach(cleanup);
beforeEach(() => {
  request.mockReset();
});

describe('T-332 · Live profiles board', () => {
  it('words the wait and the free time', () => {
    const now = Date.parse('2026-12-10T10:00:00.000Z');
    const at = (h: number) => new Date(now - h * HOUR).toISOString();
    expect(repliesLine(profile({ waiting: 2, oldestWaitAt: at(15) }), now)).toBe('2 replies waiting · oldest 15 h');
    expect(repliesLine(profile({ waiting: 1, oldestWaitAt: at(0.5) }), now)).toBe('1 reply waiting · oldest 30 min');
    expect(repliesLine(profile({ waiting: 0 }), now)).toBeNull();
    expect(waitPill(profile({ waiting: 2, oldestWaitAt: at(15) }), now)).toBe('2 waiting · 15 h');
    expect(waitPill(profile({ waiting: 0 }), now)).toBeNull();
    expect(freeFor(at(0.7), now)).toBe('Free for 42 min');
    expect(freeFor(null, now)).toBe('Free');
  });

  it('has the shift line, four summary cards that go to their sections, and Needs someone first', () => {
    const d = board();
    d.viewer = { userId: 'u2', canHold: true, onShift: true };
    wrap(<ProfilesCover data={d} />);
    expect(document.querySelector('[data-board-subtitle]')?.textContent).toBe('Evening shift · 6:00 PM – 2:00 AM · Code Crafters');
    expect(sections()).toEqual(['cover', 'held', 'free', 'people']);
    const cards = [...document.querySelectorAll('[data-box]')];
    expect(cards.map((b) => [b.getAttribute('data-box'), b.getAttribute('href')])).toEqual([['cover', '#board-cover'], ['held', '#board-held'], ['free', '#board-free'], ['people', '#board-people']]);
    expect(cards.every((b) => b.tagName === 'A')).toBe(true);
    expect([boxValue('cover'), boxValue('held'), boxValue('free'), boxValue('people')]).toEqual(['2', '2', '1', '1 / 2']);
    expect(document.querySelector('[data-box="cover"]')?.getAttribute('data-tone')).toBe('danger');
    expect(within(document.querySelector('[data-box="held"]') as HTMLElement).getByText('1 with replies waiting')).toBeTruthy();
    expect(within(document.querySelector('[data-box="people"]') as HTMLElement).getByText('1 rostered, not started')).toBeTruthy();
    expect(document.querySelector('[data-box="people"]')?.getAttribute('data-tone')).toBe('warn');
    for (const id of ['board-cover', 'board-held', 'board-free', 'board-people']) expect(document.getElementById(id)).toBeTruthy();
  });

  it('lists Needs someone oldest wait first, with free time, replies waiting, the notice and the actions', () => {
    const d = board();
    d.profiles[3].notified = true;
    wrap(<ProfilesCover data={d} />);
    const cover = screen.getByRole('list', { name: 'Needs someone' });
    expect([...cover.querySelectorAll('[data-cover]')].map((c) => c.getAttribute('data-cover'))).toEqual(['p3', 'p2']);
    const delta = within(cover).getByRole('listitem', { name: 'Delta, needs someone' });
    expect(delta.className).toContain('bg-paper');
    expect(within(delta).getByText('2 replies waiting · oldest 15 h').className).toContain('text-chip-danger-ink');
    expect(within(delta).getByText('Sales Lead notified')).toBeTruthy();
    const codeNest = within(cover).getByRole('listitem', { name: 'CodeNest, needs someone' });
    expect(within(codeNest).getByText('Free for 40 min')).toBeTruthy();
    expect(within(codeNest).queryByText('Sales Lead notified')).toBeNull();
    // The Lead: Give to… one click away, Temporary access behind the menu. Every button is at least 40 px high.
    const give = within(codeNest).getByRole('button', { name: 'Give CodeNest to…' });
    expect(give.className).toContain('h-10');
    fireEvent.click(within(codeNest).getByRole('button', { name: 'More for CodeNest' }));
    expect(screen.getAllByRole('menuitem').map((m) => m.textContent)).toEqual(['Temporary access']);
  });

  it('hides Needs someone when no free profile has a reply waiting', () => {
    const d = board();
    d.profiles = d.profiles.map((p) => (p.holder ? p : { ...p, waiting: 0, oldestWaitAt: null }));
    wrap(<ProfilesCover data={d} />);
    expect(sections()).toEqual(['held', 'free', 'people']);
    expect(screen.queryByRole('heading', { name: 'Needs someone' })).toBeNull();
    expect(boxValue('cover')).toBe('0');
    expect(document.querySelector('[data-box="cover"]')?.getAttribute('data-tone')).toBeNull();
  });

  it('Held now: longest wait first, an amber waiting pill or a grey All clear, the holder with since and ends', () => {
    wrap(<ProfilesCover data={board()} />);
    const held = screen.getByRole('list', { name: 'Held now' });
    // One list, the same row layout as Needs someone and Free (profile, held by, action).
    expect(held.closest('[data-section="held"]')).toBeTruthy();
    expect([...held.querySelectorAll('[data-held]')].map((c) => c.getAttribute('data-held'))).toEqual(['p1', 'p5']);
    const appCake = within(held).getByRole('listitem', { name: 'AppCake, held' });
    expect(within(appCake).getByText('2 waiting · 3 h').className).toContain('bg-chip-warn-bg');
    expect(within(appCake).getByText('Rahim')).toBeTruthy();
    expect(within(appCake).getByText('since 6:02 PM · ends 2:00 AM · 1 update due')).toBeTruthy();
    // Someone else's card is not a link; it says who holds it.
    expect(appCake.getAttribute('title')).toBe('Held by Rahim');
    expect(within(appCake).queryByRole('link')).toBeNull();
    const clear = within(within(held).getByRole('listitem', { name: 'Bolt, held' })).getByText('All clear');
    expect(clear.className).toContain('bg-surface');
    fireEvent.click(within(appCake).getByRole('button', { name: 'More for AppCake' }));
    expect(screen.getAllByRole('menuitem').map((m) => m.textContent)).toEqual(['Give to…', 'Release']);
  });

  it('the holder gets a You pill and a card that opens My Work on that profile', () => {
    const d = memberBoard();
    d.viewer = { userId: 'u2', canHold: true, onShift: true };
    wrap(<ProfilesCover data={d} />);
    const appCake = screen.getByRole('listitem', { name: 'AppCake, held' });
    expect(within(appCake).getByText('You')).toBeTruthy();
    expect(within(appCake).getByRole('link', { name: 'Open AppCake in My Work' }).getAttribute('href')).toBe('/my-work?profile=p1');
    expect(appCake.getAttribute('title')).toBeNull();
  });

  it('Free, all clear lists the profiles with nothing waiting, or says every profile is held', () => {
    const d = board();
    const { unmount } = wrap(<ProfilesCover data={d} />);
    const free = screen.getByRole('list', { name: 'Free profiles' });
    expect([...free.querySelectorAll('[data-free]')].map((c) => c.getAttribute('data-free'))).toEqual(['p4']);
    unmount();
    wrap(<ProfilesCover data={{ ...d, profiles: d.profiles.filter((p) => p.holder) }} />);
    expect(screen.getByText('Every profile is held.')).toBeTruthy();
  });

  it('a Lead has the People card: on shift, rostered not started (amber), off today', () => {
    wrap(<ProfilesCover data={board()} />);
    const people = screen.getByRole('list', { name: 'People' });
    expect(within(screen.getByRole('region', { name: 'People' })).getByText('Leader view')).toBeTruthy();
    const rahim = within(people).getByRole('listitem', { name: 'Rahim' });
    expect(within(rahim).getByText('On shift · 2 profiles')).toBeTruthy();
    expect(within(rahim).getByText('AppCake')).toBeTruthy();
    expect(within(rahim).getByText('Bolt')).toBeTruthy();
    const karim = within(people).getByRole('listitem', { name: 'Karim' });
    expect(within(karim).getByText('Rostered · not started').className).toContain('text-chip-warn-ink');
    expect(within(within(people).getByRole('listitem', { name: 'Salma' })).getByText('Off today')).toBeTruthy();
    // Mitu is rostered but already worked today: off, with the note.
    const mitu = within(people).getByRole('listitem', { name: 'Mitu' });
    expect(within(mitu).getByText('Off today')).toBeTruthy();
    expect(within(mitu).getByText(/Shift ended/)).toBeTruthy();
    expect(within(karim).getByRole('button', { name: 'More for Karim' })).toBeTruthy();
  });

  it('a member never sees the People card or a Lead tool, and gets Take where the roster allows', () => {
    wrap(<ProfilesCover data={memberBoard()} />);
    expect(sections()).toEqual(['cover', 'held', 'free']);
    expect(screen.queryByRole('heading', { name: 'People' })).toBeNull();
    expect(screen.queryByText('Leader view')).toBeNull();
    expect(document.getElementById('board-people')).toBeNull();
    expect(document.querySelector('[data-box="people"]')?.getAttribute('href')).toBe('#board-held');
    const cover = screen.getByRole('list', { name: 'Needs someone' });
    expect(within(cover).getByRole('button', { name: 'Take CodeNest' }).className).toContain('h-10');
    // Delta is not on this member's roster: the server says no, so there is no Take.
    expect(within(cover).queryByRole('button', { name: 'Take Delta' })).toBeNull();
    expect(within(cover).getByText('2 replies waiting · oldest 15 h')).toBeTruthy();
    expect(within(screen.getByRole('list', { name: 'Free profiles' })).getByRole('button', { name: 'Take Echo' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Give .* to…|Temporary access|^More for/ })).toBeNull();
    expect(within(screen.getByRole('list', { name: 'Held now' })).getByText('2 waiting · 3 h')).toBeTruthy();
  });

  it('filters with the station control and the search: a profile or a person', () => {
    const d = board();
    d.profiles[0] = { ...d.profiles[0], stationId: 's1', stationName: 'Station A' };
    d.profiles[2] = { ...d.profiles[2], stationId: 's2', stationName: 'SEO' };
    wrap(<ProfilesCover data={d} />);
    const control = screen.getByRole('group', { name: 'Station' });
    expect(within(control).getAllByRole('button').map((b) => [b.textContent, b.getAttribute('aria-pressed')])).toEqual([['All stations', 'true'], ['Station A', 'false'], ['SEO', 'false']]);
    fireEvent.click(within(control).getByRole('button', { name: 'SEO' }));
    expect(sections()).toEqual(['cover']);
    expect([...document.querySelectorAll('[data-cover]')].map((c) => c.getAttribute('data-cover'))).toEqual(['p2']);
    fireEvent.click(within(control).getByRole('button', { name: 'All stations' }));
    const box = screen.getByRole('searchbox', { name: 'Search a person or profile' });
    fireEvent.change(box, { target: { value: 'delta' } });
    expect(sections()).toEqual(['cover']);
    fireEvent.change(box, { target: { value: 'rahim' } });
    expect(sections()).toEqual(['held', 'people']);
    expect(screen.getByRole('listitem', { name: 'Bolt, held' })).toBeTruthy();
    fireEvent.change(box, { target: { value: 'zzz' } });
    expect(screen.getByText('Nothing matches. Clear the search or the station filter.')).toBeTruthy();
  });
});

// T-348 / ADR 0087: the Lead's dashboard is the one Sales design (cards, then one row per member); the full checks
// are in sales-desk.test.tsx. Here: the page is wide and left-aligned, and a link's box opens its rows.
const leadBoard: SalesBoard = {
  lead: true,
  teams: [{ teamId: 't1', name: 'Code Crafters' }],
  counts: { waitingOnMe: 0, waitingOnOps: 0, readyToDeliver: 0, clientIssues: 0, meetingsToday: 0, late: 1, clientUpdatesDue: 0 },
  projects: [
    {
      projectId: 'p10', projectName: 'Harbor', client: 'harbor_co', profileId: 'p1', profileName: 'AppCake', orderId: 'o1', orderNumber: 'FO1', stage: 'IN_PROGRESS', stageLabel: 'In progress',
      waitingOn: null, waitingSince: null, itemId: null, deadlineAt: ago(30 * HOUR), late: true, lateMinutes: 30 * 60, readyToDeliver: false, clientIssue: false, holderId: 'u2', holderName: 'Rahim',
    },
  ],
  meetingsToday: [],
  clientUpdatesDue: [],
  members: [{ userId: 'u2', name: 'Rahim', onShift: true, profiles: [{ id: 'p1', name: 'AppCake' }], projects: 1, waitingOnMe: 0, readyToDeliver: 0, clientIssues: 0, late: 1 }],
};

describe('T-348 · Sales Lead dashboard', () => {
  it('is wide and left-aligned, and opens the rows a link names', async () => {
    request.mockImplementation(async (path: string) => {
      if (path === '/work/sales-board') return leadBoard;
      throw new Error(`unexpected ${path}`);
    });
    wrap(<SalesLeadDashboard box="late" />);
    // T-380: ?box=late is the Late list on its own page: a title, the tab row, a way back; no cards.
    expect(await screen.findByRole('heading', { level: 1, name: 'Late' })).toBeTruthy();
    expect(screen.getByRole('tab', { name: /^Late/ }).getAttribute('aria-selected')).toBe('true');
    expect(screen.getByRole('link', { name: 'Back to My dashboard' }).getAttribute('href')).toBe('/dashboard');
    expect(document.querySelector('[data-box]')).toBeNull();
    expect(within(screen.getByRole('table', { name: 'Projects' })).getByText('Late by 30 h')).toBeTruthy();
    const root = document.querySelector('[data-desk-scope]') as HTMLElement;
    expect(root.className).toContain('w-full');
    expect(root.className).not.toMatch(/mx-auto|max-w-/);
  });
});
describe('Sales board · Waiting on me over 12 h', () => {
  it('notes how many requests from Operation have waited more than 12 hours', async () => {
    const row = leadBoard.projects[0];
    const board: SalesBoard = {
      ...leadBoard,
      counts: { ...leadBoard.counts, waitingOnMe: 2 },
      projects: [
        { ...row, projectId: 'a', waitingOn: 'SALES', waitingSince: ago(13 * HOUR) },
        { ...row, projectId: 'b', waitingOn: 'SALES', waitingSince: ago(2 * HOUR) },
      ],
    };
    request.mockImplementation(async (path: string) => {
      if (path === '/work/sales-board') return board;
      throw new Error(`unexpected ${path}`);
    });
    wrap(<SalesLeadDashboard />);
    await waitFor(() => expect(document.querySelector('[data-box="waitingOnMe"]')?.textContent).toContain('1 over 12 h'));
  });
});

describe('Sales board · projects 20 a page', () => {
  it('shows 20 projects, then the rest on page 2 (a member sees the projects straight away)', async () => {
    const row = leadBoard.projects[0];
    const board: SalesBoard = { ...leadBoard, lead: false, members: [], projects: Array.from({ length: 25 }, (_, i) => ({ ...row, projectId: `p${i + 1}` })) };
    request.mockImplementation(async (path: string) => {
      if (path === '/work/sales-board') return board;
      throw new Error(`unexpected ${path}`);
    });
    wrap(<SalesLeadDashboard box="all" />);
    await waitFor(() => expect(document.querySelectorAll('[data-project]')).toHaveLength(20));
    expect(screen.getByText('Page 1 of 2')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(document.querySelectorAll('[data-project]')).toHaveLength(5);
    expect(document.querySelector('[data-project]')?.getAttribute('data-project')).toBe('p21');
  });
});
