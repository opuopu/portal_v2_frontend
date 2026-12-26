import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// ADR 0122: icon actions, the current holder with a live dot, WIP projects, the CSV dialog and profile access.

vi.mock('next/navigation', () => ({ useRouter: () => ({ replace: vi.fn(), push: vi.fn() }), usePathname: () => '/profiles', useSearchParams: () => new URLSearchParams() }));

import { ProfilesPage } from '../src/components/profiles/profiles-page';
import { parseProfileCsv, readyText } from '../src/components/profiles/profile-csv';

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const ok = (data: unknown, meta?: unknown) => json(200, { success: true, data, meta });

type Call = { path: string; method: string; body: unknown };
let calls: Call[] = [];
let role = 'SUPER_ADMIN';
let deleteStatus = 200;
const OPTIONS = { teams: [{ id: 't1', name: 'Alpha' }], moveTeams: [{ id: 't1', name: 'Alpha' }], canAddWithoutTeam: true, canSetOpsTeam: true, canImport: true, unassigned: [] };
const ROWS = [
  {
    id: 'p1',
    name: 'app cake fiverr',
    aliases: [],
    team: { id: 't1', name: 'Alpha' },
    projectCount: 4,
    wipCount: 2,
    holder: { id: 'u1', name: 'Rakib Hasan' },
    createdAt: '2026-11-01T10:00:00Z',
    updatedAt: '2026-11-02T10:00:00Z',
    canDelete: true,
    canMove: true,
  },
  {
    id: 'p2',
    name: 'lonely fiverr',
    aliases: [],
    team: null,
    projectCount: 0,
    wipCount: 0,
    holder: null,
    createdAt: '2026-11-01T10:00:00Z',
    updatedAt: '2026-11-01T10:00:00Z',
    canDelete: true,
    canMove: true,
  },
];
let deleteReasons: string[] = [];
let people = [{ id: 'b1', name: 'Nadia BDT', employeeId: '39003', role: 'Member', profileAccess: false }];

beforeEach(() => {
  calls = [];
  role = 'SUPER_ADMIN';
  deleteStatus = 200;
  deleteReasons = [];
  people = [{ id: 'b1', name: 'Nadia BDT', employeeId: '39003', role: 'Member', profileAccess: false }];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      const path = String(url).replace(/^https?:\/\/[^/]+(\/api\/v1)?/, '');
      const body = init?.body ? JSON.parse(String(init.body)) : undefined;
      const method = init?.method ?? 'GET';
      calls.push({ path, method, body });
      if (path === '/auth/me/access') return ok({ systemRole: role, menu: [], toolPermissions: [], capabilities: { canManageProfiles: true } });
      if (path === '/profiles/options') return ok(OPTIONS);
      if (path.startsWith('/profiles/manage')) return ok(ROWS, { page: 1, limit: 20, total: 2, totalPage: 1 });
      if (path.startsWith('/profiles/log')) return ok([], { limit: 20, nextCursor: null });
      if (path === '/profiles/import')
        return ok({
          dryRun: body.dryRun,
          add: [
            { row: 2, name: 'New One', team: 'Alpha' },
            { row: 3, name: 'New Two', team: null },
          ],
          teamChanges: [{ row: 4, name: 'lonely fiverr', fromTeam: null, toTeam: 'Alpha' }],
          skipped: [{ row: 5, name: 'X', reason: 'Unknown Sales team "Gamma"' }],
        });
      if (path === '/profiles/access') return ok(people);
      if (path.startsWith('/profiles/access/')) return ok({ id: 'b1', profileAccess: body.on });
      if (path.startsWith('/profiles/sheet-name')) {
        const n = decodeURIComponent(path.split('name=')[1] ?? '').toLowerCase();
        return ok({ found: n === 'in sheet one', name: n === 'in sheet one' ? 'In Sheet One' : null, inPortal: n === 'app cake fiverr' ? 'app cake fiverr' : null });
      }
      if (path.endsWith('/delete-check')) return ok({ wipProjects: deleteReasons.length ? 2 : 0, inKamSheet: deleteReasons.length > 1, reasons: deleteReasons });
      if (method === 'PATCH' && path.startsWith('/profiles/'))
        return json(409, { success: false, message: 'new name is not in the KAM sheet. Change the name in the KAM sheet first, then edit it here.', errorSources: [] });
      if (method === 'DELETE' && path.startsWith('/profiles/'))
        return deleteStatus === 200
          ? ok({ id: 'p1', name: 'app cake fiverr', hidden: true })
          : json(deleteStatus, { success: false, message: 'Remove this profile from the KAM sheet first, then delete it here.', errorSources: [] });
      return ok(null);
    }),
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const wrap = (ui: React.ReactNode) =>
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })}>{ui}</QueryClientProvider>);

describe('ADR 0122 · Profiles table', () => {
  it('shows the new columns, the holder with a live dot, and icon actions', async () => {
    wrap(<ProfilesPage />);
    await screen.findByText('app cake fiverr');
    const heads = screen.getAllByRole('columnheader').map((h) => h.textContent);
    expect(heads).toEqual(expect.arrayContaining(['Profile', 'Sales team', 'Current holder', 'WIP projects']));
    expect(heads).not.toContain('Default Ops team');
    expect(heads).not.toContain('Last change');
    expect(screen.getByText('Rakib Hasan')).toBeTruthy();
    expect(screen.getAllByTestId('holder-dot')).toHaveLength(1);
    expect(screen.getByTestId('holder-dot').innerHTML).toContain('motion-safe:animate-ping');
    expect(screen.getByText('No holder')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Edit app cake fiverr' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Delete app cake fiverr' })).toBeTruthy();
  });

  it('Edit opens the rename box; Delete of a used profile hides it, a sheet refusal shows the message', async () => {
    wrap(<ProfilesPage />);
    await screen.findByText('app cake fiverr');
    fireEvent.click(screen.getByRole('button', { name: 'Edit app cake fiverr' }));
    expect(screen.getByLabelText('New name for app cake fiverr')).toBeTruthy();
    // T-408: a name not in the KAM sheet shows a popup.
    fireEvent.change(screen.getByLabelText('New name for app cake fiverr'), { target: { value: 'new name' } });
    fireEvent.keyDown(screen.getByLabelText('New name for app cake fiverr'), { key: 'Enter' });
    let dialog = within(await screen.findByRole('dialog'));
    expect(dialog.getByText(/not in the KAM sheet/)).toBeTruthy();
    fireEvent.click(dialog.getByRole('button', { name: 'Cancel edit' }));

    // T-408: WIP projects and the KAM sheet both listed, no Delete button.
    deleteReasons = ['It has 2 WIP projects in the portal. Deliver them first.', 'It is still in the KAM sheet. Remove it from the KAM sheet first.'];
    fireEvent.click(screen.getByRole('button', { name: 'Delete app cake fiverr' }));
    dialog = within(await screen.findByRole('dialog', { name: "Can't delete app cake fiverr yet" }));
    expect(dialog.getByText('It has 2 WIP projects in the portal. Deliver them first.')).toBeTruthy();
    expect(dialog.getByText('It is still in the KAM sheet. Remove it from the KAM sheet first.')).toBeTruthy();
    expect(dialog.queryByRole('button', { name: 'Hide' })).toBeNull();
    fireEvent.click(dialog.getByRole('button', { name: 'OK' }));
    deleteReasons = [];

    deleteStatus = 409;
    fireEvent.click(screen.getByRole('button', { name: 'Delete app cake fiverr' }));
    dialog = within(await screen.findByRole('dialog'));
    expect(await dialog.findByText(/will be hidden/)).toBeTruthy();
    fireEvent.click(dialog.getByRole('button', { name: 'Hide' }));
    expect(await dialog.findByText('Remove this profile from the KAM sheet first, then delete it here.')).toBeTruthy();
    fireEvent.click(dialog.getByRole('button', { name: 'Keep' }));

    deleteStatus = 200;
    fireEvent.click(screen.getByRole('button', { name: 'Delete app cake fiverr' }));
    dialog = within(await screen.findByRole('dialog'));
    fireEvent.click(await dialog.findByRole('button', { name: 'Hide' }));
    expect(await screen.findByText('app cake fiverr hidden. Its projects keep it.')).toBeTruthy();
  });
});

describe('ADR 0122 · Upload CSV', () => {
  it('T-410: Add profile says when a name is not in the KAM sheet but still allows it, and blocks a name the portal has', async () => {
    wrap(<ProfilesPage />);
    await screen.findByText('app cake fiverr');
    fireEvent.click(screen.getByRole('button', { name: /Add profile/ }));
    const dialog = within(await screen.findByRole('dialog'));
    const addBtn = () => dialog.getByRole('button', { name: 'Add profile' }) as HTMLButtonElement;
    const box = dialog.getByLabelText('Profile name');
    fireEvent.change(box, { target: { value: 'brand new fiverr' } });
    expect(await screen.findByText('This profile is not in the KAM sheet. You can still add it.', {}, { timeout: 2000 })).toBeTruthy();
    expect(addBtn().disabled).toBe(false);
    fireEvent.change(box, { target: { value: 'In Sheet One' } });
    expect(await screen.findByText('Found in the KAM sheet.', {}, { timeout: 2000 })).toBeTruthy();
    fireEvent.change(box, { target: { value: 'APP cake fiverr' } });
    expect(await screen.findByText('app cake fiverr is already in the portal. Find it in the list instead.', {}, { timeout: 2000 })).toBeTruthy();
    expect(addBtn().disabled).toBe(true);
  });

  it('reads the file, shows the dry-run line and skipped rows, then adds', async () => {
    wrap(<ProfilesPage />);
    await screen.findByText('app cake fiverr');
    fireEvent.click(await screen.findByRole('button', { name: 'Upload CSV' }));
    const dialog = within(screen.getByRole('dialog'));
    expect(dialog.getByRole('button', { name: 'Download format' })).toBeTruthy();
    const file = new File(['profile_name,sales_team,kam_names\nNew One,Alpha,new_one|newone\nNew Two,,\n'], 'p.csv', { type: 'text/csv' });
    fireEvent.change(dialog.getByLabelText('CSV file'), { target: { files: [file] } });
    expect(await dialog.findByText('2 profiles ready to add, 1 will change team')).toBeTruthy();
    expect(dialog.getByText('Unknown Sales team "Gamma"')).toBeTruthy();
    const dry = calls.find((c) => c.path === '/profiles/import');
    expect(dry?.body).toEqual({
      dryRun: true,
      rows: [
        { profileName: 'New One', salesTeam: 'Alpha', kamNames: ['new_one', 'newone'] },
        { profileName: 'New Two', salesTeam: '', kamNames: [] },
      ],
    });
    fireEvent.click(dialog.getByRole('button', { name: 'Add' }));
    await waitFor(() => expect(calls.filter((c) => c.path === '/profiles/import').at(-1)?.body).toMatchObject({ dryRun: false }));
    expect(await screen.findByText('Added 2 profiles, 1 changed team.')).toBeTruthy();
  });

  it('parses quotes and a file without a header, and words the line', () => {
    expect(parseProfileCsv('"Cake, Fiverr",Alpha,"a|b"\r\nPlain,,')).toEqual([
      { profileName: 'Cake, Fiverr', salesTeam: 'Alpha', kamNames: ['a', 'b'] },
      { profileName: 'Plain', salesTeam: '', kamNames: [] },
    ]);
    expect(readyText({ add: [{ row: 2, name: 'a', team: null }], teamChanges: [] })).toBe('1 profile ready to add');
  });
});

describe('ADR 0122 · Profile access', () => {
  it('the Super Admin opens it with the key icon and switches a BDT person on', async () => {
    wrap(<ProfilesPage />);
    await screen.findByText('app cake fiverr');
    fireEvent.click(await screen.findByRole('button', { name: 'Profile access' }));
    const box = (await screen.findByLabelText('Profile access for Nadia BDT')) as HTMLInputElement;
    expect(screen.getByText('No access')).toBeTruthy();
    fireEvent.click(box);
    await waitFor(() => expect(calls.find((c) => c.method === 'PUT')).toEqual({ path: '/profiles/access/b1', method: 'PUT', body: { on: true } }));
    expect(await screen.findByText('Has access')).toBeTruthy();
  });

  it('others do not see the key icon', async () => {
    role = 'USER';
    wrap(<ProfilesPage />);
    await screen.findByText('app cake fiverr');
    expect(screen.queryByRole('button', { name: 'Profile access' })).toBeNull();
  });
});
