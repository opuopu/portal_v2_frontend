import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// T-379: the sub-pages after the layout redesign. One date style, plain audit wording with details,
// Stations paging and a delete that asks first, Update Sheet filters that apply at once, no Announcements.

vi.mock('next/navigation', () => ({ useRouter: () => ({ replace: vi.fn(), push: vi.fn() }), usePathname: () => '/more', useSearchParams: () => new URLSearchParams() }));
vi.mock('../src/lib/auth/session', () => ({ useSession: () => ({ status: 'authenticated', user: { id: 'u1', name: 'Admin' } }) }));

import MorePage from '../src/app/(portal)/more/page';
import { AuditLog, auditLine } from '../src/components/audit/audit-log';
import { StationsPage } from '../src/components/stations/stations-page';
import { EntryList } from '../src/components/update-sheet/entry-list';
import { ToolPermissions } from '../src/components/users/tool-permissions';
import { niceDay, niceWhen } from '../src/lib/when';
import { SHOW_ANNOUNCEMENTS } from '../src/lib/ops/types';

const json = (data: unknown, meta?: unknown) => new Response(JSON.stringify({ success: true, data, meta }), { status: 200, headers: { 'Content-Type': 'application/json' } });
let calls: { path: string; method: string }[] = [];
let route: (path: string, method: string) => Response | undefined = () => undefined;
let access: Record<string, unknown> = {};

beforeEach(() => {
  calls = [];
  route = () => undefined;
  access = { systemRole: 'USER', menu: ['more'], toolPermissions: [], capabilities: {} };
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: { method?: string }) => {
      const path = String(url).replace(/^https?:\/\/[^/]+(\/api\/v1)?/, '');
      const method = init?.method ?? 'GET';
      calls.push({ path, method });
      if (path === '/auth/me/access') return json(access);
      return route(path, method) ?? json(null);
    }),
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
const wrap = (ui: React.ReactNode) => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{ui}</QueryClientProvider>);
const flat = (s: string) => s.replace(/[  ]/g, ' ');

describe('niceWhen', () => {
  const now = new Date(2026, 11, 16, 18, 0);
  const at = (y: number, m: number, d: number, h: number, min: number) => new Date(y, m, d, h, min).toISOString();
  it('says Today and Yesterday, then the weekday and date', () => {
    expect(flat(niceWhen(at(2026, 11, 16, 15, 41), now))).toBe('Today, 3:41 PM');
    expect(flat(niceWhen(at(2026, 11, 15, 9, 5), now))).toBe('Yesterday, 9:05 AM');
    expect(flat(niceWhen(at(2026, 11, 14, 17, 30), now))).toBe('Mon 14 Dec, 5:30 PM');
  });
  it('adds the year only when it is not this year', () => {
    expect(niceDay(at(2026, 11, 14, 12, 0), new Date(2027, 0, 10))).toBe('Mon 14 Dec 2026');
    expect(niceDay(at(2026, 11, 14, 12, 0), now)).toBe('Mon 14 Dec');
  });
});

describe('audit log', () => {
  it('writes a plain line for the action and the thing', () => {
    expect(auditLine('CREATE', 'DESIGNATION')).toBe('Created designation');
    expect(auditLine('STATUS_CHANGE', 'PROJECT')).toBe('Changed the status of project');
    expect(auditLine('PROFILE_RENAME', 'PROFILE')).toBe('Profile rename, profile');
  });

  it('opens before and after as one line per field, and says when nothing was saved', async () => {
    access = { systemRole: 'SUPER_ADMIN', menu: ['more'], toolPermissions: [], capabilities: { canReadAuditLog: true } };
    const base = { actor: { fullName: 'Rafi' }, entityId: 'abcdef1234567890' };
    route = (path) =>
      path.startsWith('/audit-logs')
        ? json(
            [
              { ...base, id: 'a1', action: 'CREATE', entity: 'DESIGNATION', createdAt: '2026-12-10T10:00:00Z', changes: { before: { name: 'Old name', level: 1 }, after: { name: 'New name', level: 1 } } },
              { ...base, id: 'a2', action: 'DELETE', entity: 'STATION', createdAt: '2026-12-10T11:00:00Z', changes: null },
            ],
            { nextCursor: null },
          )
        : undefined;
    wrap(<AuditLog />);
    const first = await screen.findByRole('button', { name: 'Details of Created designation' });
    expect(screen.getAllByText('Created designation').length).toBe(1);
    fireEvent.click(first);
    expect(screen.getByText('name')).toBeTruthy();
    expect(screen.getByText('Old name to New name')).toBeTruthy();
    expect(screen.getByText('1 to 1')).toBeTruthy();
    expect(first.textContent).toBe('Hide');
    fireEvent.click(screen.getByRole('button', { name: 'Details of Deleted station' }));
    expect(screen.getByText('No field changes were saved for this entry.')).toBeTruthy();
    fireEvent.click(first);
    expect(screen.queryByText('Old name to New name')).toBeNull();
  });
});

describe('stations', () => {
  const people = (n: number, prefix: string) => Array.from({ length: n }, (_, i) => ({ id: `${prefix}${i}`, name: `${prefix} ${String(i).padStart(2, '0')}` }));
  const board = {
    teamId: 't1',
    canManage: true,
    stations: [{ id: 's1', name: 'Mobile station', category: 'Apps', leader: null, members: [], profiles: [] }],
    profiles: [],
    unassigned: people(25, 'Loose'),
    teamMembers: [],
  };
  beforeEach(() => {
    route = (path, method) => {
      if (path === '/profile-stations/teams') return json({ teams: [{ id: 't1', name: 'Alpha', canManage: true }], allTeams: [{ id: 't1', name: 'Alpha' }], canSeeUnassigned: true });
      if (path.startsWith('/profile-stations?')) return json(board);
      if (path === '/profile-stations/s1' && method === 'DELETE') return json(null);
      return undefined;
    };
  });

  it('lists 20 unassigned profiles, then 20 more on Show more', async () => {
    wrap(<StationsPage />);
    await screen.findByText('Unassigned profiles');
    expect(screen.getAllByRole('button', { name: /^Claim / }).length).toBe(20);
    expect(screen.getByText('1 to 20 of 25 profiles')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Show more' }));
    expect(screen.getAllByRole('button', { name: /^Claim / }).length).toBe(25);
    expect(screen.queryByRole('button', { name: 'Show more' })).toBeNull();
  });

  it('asks before deleting a station, and sends nothing on Keep it', async () => {
    wrap(<StationsPage />);
    fireEvent.click(await screen.findByRole('button', { name: 'Delete' }));
    expect(screen.getByText(/Delete Mobile station\?/)).toBeTruthy();
    expect(calls.some((c) => c.method === 'DELETE')).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: 'Keep it' }));
    expect(screen.queryByRole('button', { name: 'Delete station' })).toBeNull();
    expect(calls.some((c) => c.method === 'DELETE')).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    fireEvent.click(screen.getByRole('button', { name: 'Delete station' }));
    await waitFor(() => expect(calls.some((c) => c.method === 'DELETE' && c.path === '/profile-stations/s1')).toBe(true));
  });
});

describe('update sheet filters', () => {
  const lastList = () => [...calls].reverse().find((c) => c.path.startsWith('/update-sheet?'))?.path ?? '';
  beforeEach(() => {
    access = { systemRole: 'USER', menu: ['more'], toolPermissions: [], capabilities: {} };
    route = (path) => {
      if (path.startsWith('/update-sheet?')) return json([], { page: 1, limit: 20, total: 0, totalPage: 0 });
      if (path === '/profiles') return json([]);
      return undefined;
    };
  });

  it('has no Apply button, sends a picked list at once and typed text after a pause', async () => {
    wrap(<EntryList />);
    await waitFor(() => expect(lastList()).not.toBe(''));
    expect(screen.queryByRole('button', { name: /Apply/ })).toBeNull();
    fireEvent.change(screen.getByLabelText('Status'), { target: { value: 'notDone' } });
    await waitFor(() => expect(lastList()).toContain('done=notDone'));
    fireEvent.change(screen.getByLabelText('TL check'), { target: { value: 'tlChecked' } });
    await waitFor(() => expect(lastList()).toContain('tl=tlChecked'));
    expect(lastList()).toContain('done=notDone');
    fireEvent.change(screen.getByLabelText('Client name'), { target: { value: ' Acme ' } });
    expect(lastList()).not.toContain('clientName');
    await waitFor(() => expect(lastList()).toContain('clientName=Acme'));
    expect(lastList()).toContain('page=1');
  });

  it('Clear puts every filter back', async () => {
    wrap(<EntryList />);
    fireEvent.change(await screen.findByLabelText('Status'), { target: { value: 'done' } });
    fireEvent.change(screen.getByLabelText('Order number'), { target: { value: '42' } });
    await waitFor(() => expect(lastList()).toContain('orderNumber=42'));
    expect(lastList()).toContain('done=done');
    fireEvent.click(screen.getByRole('button', { name: 'Clear' }));
    await waitFor(() => expect(lastList()).not.toContain('done='));
    expect(lastList()).not.toContain('orderNumber');
    expect((screen.getByLabelText('Order number') as HTMLInputElement).value).toBe('');
    expect(screen.queryByRole('button', { name: 'Clear' })).toBeNull();
  });
});

describe('announcements are hidden', () => {
  it('the switch is off', () => {
    expect(SHOW_ANNOUNCEMENTS).toBe(false);
  });

  it('More has no Announcements card, even for the Super Admin', async () => {
    access = { systemRole: 'SUPER_ADMIN', menu: ['more'], toolPermissions: [], capabilities: { canOpenStations: true, canManageProfiles: true, canRegisterSheet: true, canReadAuditLog: true } };
    wrap(<MorePage />);
    await screen.findByText('Profiles');
    const hrefs = screen.getAllByRole('link').map((a) => a.getAttribute('href'));
    expect(hrefs).not.toContain('/more/announcements');
    expect(screen.queryByText('Announcements')).toBeNull();
  });

  it('the tool permissions list has no Post announcements switch but keeps the others', async () => {
    route = (path) => (path.startsWith('/tool-permissions/') ? json([]) : undefined);
    wrap(<ToolPermissions userId="u9" name="Sam" />);
    expect(await within(document.body).findByText('Create issues')).toBeTruthy();
    expect(screen.queryByText('Post announcements')).toBeNull();
    expect(within(document.body).getByText('Mark entries as Done')).toBeTruthy();
  });
});
