import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, describe, expect, it, vi } from 'vitest';

// T-305: Ticket hours (Settings), the Lead's backup, Off today, the stand-in banner and the Default Ops team field.

const access = vi.hoisted(() => ({ current: { systemRole: 'MEMBER', menu: [], toolPermissions: [], capabilities: {} as Record<string, boolean> } }));
vi.mock('../src/lib/auth/access', () => ({ useAccess: () => ({ data: access.current, isLoading: false, isSuccess: true }) }));

import { SettingsPage } from '../src/components/settings/shift-times';
import { mayEditTicketHours } from '../src/components/settings/ticket-hours';
import { BackupBanner, LeadBackup, OffTodayList, backupProblem } from '../src/components/team/ops-backup';
import { ProfilesPage } from '../src/components/profiles/profiles-page';
import { ApiError, type ApiClient } from '../src/lib/api';
import { opsTeamError, parseHours } from '../src/lib/ops/team';

type Opts = { method?: string; body?: Record<string, unknown> };
type Handler = (path: string, opts?: Opts) => unknown;
const fakeClient = (handler: Handler) => {
  const request = vi.fn(async (path: string, opts?: Opts) => handler(path, opts));
  return { client: { request } as unknown as ApiClient, request };
};
const wrap = (ui: React.ReactNode) => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{ui}</QueryClientProvider>);
const setAccess = (systemRole: string, capabilities: Record<string, boolean> = {}) => {
  access.current = { systemRole, menu: [], toolPermissions: [], capabilities };
};
const forbidden = () => new ApiError(403, 'You cannot do this. Ask your Lead.');
const writes = (request: ReturnType<typeof fakeClient>['request']) => request.mock.calls.filter(([, o]) => o?.method);
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

// ───────────── Ticket hours ─────────────

const hoursData = (over: Record<string, number> = {}) => {
  const h = { 'sla.requestInfo.reminderHours': 3, 'sla.requestInfo.escalation1Hours': 12, 'sla.clientIssue.reminderHours': 4, 'sla.clientIssue.escalation1Hours': 8, 'sla.clientIssue.escalation2Hours': 24, 'sla.qcWaiting.escalation1Hours': 8, ...over };
  const step = (s: string, key: keyof typeof h) => ({ step: s, key, hours: h[key], to: [] });
  return {
    tickets: [
      { type: 'REQUEST_INFO', name: 'Request info', steps: [step('REMINDER', 'sla.requestInfo.reminderHours'), step('ESCALATION_1', 'sla.requestInfo.escalation1Hours')] },
      { type: 'CLIENT_ISSUE', name: 'Client issue', steps: [step('REMINDER', 'sla.clientIssue.reminderHours'), step('ESCALATION_1', 'sla.clientIssue.escalation1Hours'), step('ESCALATION_2', 'sla.clientIssue.escalation2Hours')] },
      { type: 'QC_WAITING', name: 'QC waiting', steps: [step('ESCALATION_1', 'sla.qcWaiting.escalation1Hours')] },
    ],
    hours: h,
  };
};
const hoursClient = (patch?: (body: Record<string, unknown>) => unknown) =>
  fakeClient((path, opts) => {
    if (path === '/tickets/hours' && !opts?.method) return hoursData();
    if (path === '/tickets/hours' && opts?.method === 'PATCH') return patch ? patch(opts.body ?? {}) : hoursData((opts.body as { hours: Record<string, number> }).hours);
    if (path.startsWith('/shifts')) return [];
    return {};
  });

describe('Settings · Ticket hours', () => {
  it('only the Super Admin is an editor', () => {
    expect(mayEditTicketHours(undefined)).toBe(false);
    expect(mayEditTicketHours({ systemRole: 'MEMBER', menu: [], toolPermissions: [], capabilities: { canEditShifts: true, isTeamLead: true } })).toBe(false);
    expect(mayEditTicketHours({ systemRole: 'SUPER_ADMIN', menu: [], toolPermissions: [] })).toBe(true);
  });

  it('Super Admin changes the Request info reminder to 2 h and sees Saved.', async () => {
    setAccess('SUPER_ADMIN', { canEditShifts: true });
    const { client, request } = hoursClient();
    wrap(<SettingsPage client={client} />);
    const box = (await screen.findByLabelText('Request info reminder')) as HTMLInputElement;
    expect(box.value).toBe('3');
    expect(screen.getByText('Changes apply to open tickets from the next minute.')).toBeTruthy();
    expect(screen.getByRole('columnheader', { name: 'Escalation' })).toBeTruthy();
    expect(screen.getByLabelText('Client issue second escalation')).toBeTruthy();
    fireEvent.change(box, { target: { value: '2' } });
    fireEvent.submit(box.closest('form')!);
    await waitFor(() => expect(request).toHaveBeenCalledWith('/tickets/hours', { method: 'PATCH', body: { hours: { 'sla.requestInfo.reminderHours': 2 } } }));
    expect(await screen.findByText('Saved.')).toBeTruthy();
    expect((screen.getByLabelText('Request info reminder') as HTMLInputElement).value).toBe('2');
  });

  it('a bad number shows the wording line and sends nothing', async () => {
    setAccess('SUPER_ADMIN');
    const { client, request } = hoursClient();
    wrap(<SettingsPage client={client} />);
    const box = await screen.findByLabelText('Request info reminder');
    for (const bad of ['0', '721', '2.5', 'abc', '']) {
      fireEvent.change(box, { target: { value: bad } });
      fireEvent.submit(box.closest('form')!);
      expect(within(box.closest('form')!).getByRole('alert').textContent).toBe('Use a whole number from 1 to 720.');
    }
    expect(writes(request)).toHaveLength(0);
    expect(parseHours('720')).toBe(720);
    expect(parseHours(' 1 ')).toBe(1);
    expect(parseHours('1e2')).toBeNull();
  });

  it("shows the server's order rule and keeps what was typed", async () => {
    setAccess('SUPER_ADMIN');
    const { client } = hoursClient(() => {
      throw new ApiError(400, 'Each escalation must come after the step before it.');
    });
    wrap(<SettingsPage client={client} />);
    const box = (await screen.findByLabelText('Request info reminder')) as HTMLInputElement;
    fireEvent.change(box, { target: { value: '40' } });
    fireEvent.submit(box.closest('form')!);
    expect(await screen.findByText('Each escalation must come after the step before it.')).toBeTruthy();
    expect(box.value).toBe('40');
    expect(screen.queryByText('Saved.')).toBeNull();
  });

  it('is read-only for a Lead: numbers, no boxes, no Save', async () => {
    setAccess('MEMBER', { isTeamLead: true });
    const { client, request } = hoursClient();
    wrap(<SettingsPage client={client} />);
    expect(await screen.findByText('Request info')).toBeTruthy();
    expect(screen.getByText('3 h')).toBeTruthy();
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Save' })).toBeNull();
    expect(screen.queryByText('Shift times')).toBeNull();
    expect(writes(request)).toHaveLength(0);
  });

  it('is hidden for someone the server refuses', async () => {
    setAccess('MEMBER');
    const { client } = fakeClient((path) => {
      if (path === '/tickets/hours') throw forbidden();
      return {};
    });
    wrap(<SettingsPage client={client} />);
    expect(await screen.findByText('You cannot do this. Ask your Lead.')).toBeTruthy();
    expect(screen.queryByText('Ticket hours')).toBeNull();
  });
});

// ───────────── Backup ─────────────

const MEMBERS = [
  { userId: 'lead', name: 'Lina Lead', position: 'HEAD' },
  { userId: 'u1', name: 'Asha', position: 'DEPUTY' },
  { userId: 'u2', name: 'Bilal', position: 'MEMBER' },
];
const backups = (items: unknown[] = []) => ({ teamId: 't1', lead: { id: 'lead', name: 'Lina Lead' }, deputy: { id: 'u1', name: 'Asha' }, routingToday: null, backupToday: null, items, line: null });
const ITEM = { id: 'b1', teamId: 't1', lead: { id: 'lead', name: 'Lina Lead' }, backup: { id: 'u2', name: 'Bilal' }, awayFrom: '2026-12-10', awayTo: '2026-12-12', coversToday: false };
const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });

describe('Backup', () => {
  it('checks the form before any call', () => {
    expect(backupProblem({ backupUserId: '', awayFrom: '2026-12-10', awayTo: '2026-12-12' })).toBe('Pick a person first.');
    expect(backupProblem({ backupUserId: 'u1', awayFrom: '', awayTo: '2026-12-12' })).toBe('Pick the "Away from" and "Away to" dates.');
    expect(backupProblem({ backupUserId: 'u1', awayFrom: '2026-12-12', awayTo: '2026-12-10' })).toBe('"Away to" must be on or after "Away from".');
    expect(backupProblem({ backupUserId: 'u1', awayFrom: '2026-12-10', awayTo: '2026-12-10' })).toBeNull();
  });

  it('shows the lines, leaves the Lead out of the picker, validates and saves', async () => {
    const { client, request } = fakeClient((path, opts) => (opts?.method ? {} : backups()));
    wrap(<LeadBackup teamId="t1" members={MEMBERS} client={client} />);
    expect(await screen.findByText('No away dates set. Your Deputy covers by default.')).toBeTruthy();
    expect(screen.getByText('While you are away, new orders and QC go to your backup.')).toBeTruthy();
    const options = within(screen.getByLabelText('Backup person')).getAllByRole('option').map((o) => o.textContent);
    expect(options).toEqual(['Pick a person', 'Asha', 'Bilal']);

    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(screen.getByRole('alert').textContent).toBe('Pick a person first.');
    type('Backup person', 'u2');
    type('Away from', '2026-12-12');
    type('Away to', '2026-12-10');
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(screen.getByRole('alert').textContent).toBe('"Away to" must be on or after "Away from".');
    expect(writes(request)).toHaveLength(0);

    type('Away to', '2026-12-14');
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(request).toHaveBeenCalledWith('/ops-teams/t1/backups', { method: 'POST', body: { backupUserId: 'u2', awayFrom: '2026-12-12', awayTo: '2026-12-14' } }));
    expect(await screen.findByText('Saved.')).toBeTruthy();
  });

  it('lists a backup and removes it', async () => {
    const { client, request } = fakeClient((path, opts) => (opts?.method ? {} : backups([ITEM])));
    wrap(<LeadBackup teamId="t1" members={MEMBERS} client={client} />);
    const row = (await screen.findByRole('button', { name: 'Remove backup Bilal' })).closest('li')!;
    expect(within(row).getByText('Bilal')).toBeTruthy();
    expect(screen.queryByText('No away dates set. Your Deputy covers by default.')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Remove backup Bilal' }));
    await waitFor(() => expect(request).toHaveBeenCalledWith('/ops-teams/t1/backups/b1', { method: 'DELETE' }));
  });

  it('shows a refused save in plain words', async () => {
    const { client } = fakeClient((path, opts) => {
      if (opts?.method) throw new ApiError(409, 'These dates overlap another backup. Remove it first.');
      return backups();
    });
    wrap(<LeadBackup teamId="t1" members={MEMBERS} client={client} />);
    await screen.findByLabelText('Backup person');
    type('Backup person', 'u1');
    type('Away from', '2026-12-10');
    type('Away to', '2026-12-11');
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('These dates overlap another backup. Remove it first.')).toBeTruthy();
    expect(opsTeamError(new ApiError(500, 'PrismaClientKnownRequestError P2002'))).toBe('Something went wrong. Try again. If it keeps happening, tell your Lead.');
    expect(opsTeamError(new TypeError('Failed to fetch'))).toBe('Could not save. Check your connection and try again.');
    expect(opsTeamError(new ApiError(403, 'Forbidden resource'))).toBe('You cannot do this. Ask your Lead.');
  });

  it('is hidden for someone who is not the Lead or a Manager above', async () => {
    const { client, request } = fakeClient(() => {
      throw new ApiError(403, 'Only the Lead of this team can do this.');
    });
    const { container } = wrap(
      <>
        <LeadBackup teamId="t1" members={MEMBERS} client={client} />
        <OffTodayList teamId="t1" members={MEMBERS} client={client} />
      </>,
    );
    await waitFor(() => expect(request).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(container.textContent).toBe(''));
  });
});

// ───────────── Off today ─────────────

describe('Off today', () => {
  it('shows a toggle per member with the hint, and sets and clears the mark', async () => {
    const { client, request } = fakeClient((path, opts) => (opts?.method ? {} : { teamId: 't1', day: '2026-12-07', userIds: ['u2'] }));
    wrap(<OffTodayList teamId="t1" members={MEMBERS} client={client} />);
    const asha = (await screen.findByLabelText('Off today Asha')) as HTMLInputElement;
    const bilal = screen.getByLabelText('Off today Bilal') as HTMLInputElement;
    expect(screen.getByText('Shows in the assign list. Turns off by itself tomorrow.')).toBeTruthy();
    expect(screen.queryByLabelText('Off today Lina Lead')).toBeNull();
    expect(asha.checked).toBe(false);
    expect(bilal.checked).toBe(true);

    fireEvent.click(asha);
    await waitFor(() => expect(request).toHaveBeenCalledWith('/ops-teams/t1/off-today/u1', { method: 'PUT', body: { off: true } }));
    await waitFor(() => expect((screen.getByLabelText('Off today Asha') as HTMLInputElement).checked).toBe(true));
    fireEvent.click(screen.getByLabelText('Off today Bilal'));
    await waitFor(() => expect(request).toHaveBeenCalledWith('/ops-teams/t1/off-today/u2', { method: 'PUT', body: { off: false } }));
    await waitFor(() => expect((screen.getByLabelText('Off today Bilal') as HTMLInputElement).checked).toBe(false));
  });

  it('a Manager who may only look gets a plain line and the mark stays', async () => {
    const { client } = fakeClient((path, opts) => {
      if (opts?.method) throw new ApiError(403, 'Only the Lead of this team can do this.');
      return { teamId: 't1', day: '2026-12-07', userIds: [] };
    });
    wrap(<OffTodayList teamId="t1" members={MEMBERS} client={client} />);
    fireEvent.click(await screen.findByLabelText('Off today Asha'));
    expect(await screen.findByText('Only the Lead of this team can do this.')).toBeTruthy();
    expect((screen.getByLabelText('Off today Asha') as HTMLInputElement).checked).toBe(false);
  });
});

// ───────────── Banner ─────────────

describe('Stand-in banner', () => {
  it('names the person and the Lead for today', async () => {
    const { client, request } = fakeClient(() => ({ isBackup: true, teams: [{ teamId: 't1', teamName: 'Code Crafters', leadName: 'Lina Lead', awayTo: '2026-12-09' }] }));
    wrap(<BackupBanner name="Bilal" client={client} />);
    expect((await screen.findByRole('status')).textContent).toBe('Bilal is standing in for Lina Lead today');
    expect(request).toHaveBeenCalledWith('/ops-teams/backup/today');
  });

  it('shows nothing when the person is not a backup, or the call fails', async () => {
    const no = fakeClient(() => ({ isBackup: false, teams: [] }));
    const { container } = wrap(<BackupBanner name="Bilal" client={no.client} />);
    await waitFor(() => expect(no.request).toHaveBeenCalled());
    expect(container.textContent).toBe('');
    cleanup();
    const bad = fakeClient(() => {
      throw new ApiError(500, 'boom');
    });
    const second = wrap(<BackupBanner name="Bilal" client={bad.client} />);
    await waitFor(() => expect(bad.request).toHaveBeenCalled());
    expect(second.container.textContent).toBe('');
  });
});

// ───────────── Default Ops team ─────────────

describe('Profiles · Default Ops team', () => {
  const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
  const ok = (data: unknown, meta?: unknown) => json(200, { success: true, data, meta });
  const ROWS = [
    { id: 'p1', name: 'app cake', aliases: [], team: { id: 's1', name: 'Alpha' }, defaultOpsTeamId: 'o1', projectCount: 1, createdAt: '2026-11-01T10:00:00Z', updatedAt: '2026-11-01T10:00:00Z', canDelete: false },
    { id: 'p2', name: 'lonely', aliases: [], team: null, defaultOpsTeamId: null, projectCount: 0, createdAt: '2026-11-01T10:00:00Z', updatedAt: '2026-11-01T10:00:00Z', canDelete: true },
  ];
  const unit = (id: string, name: string, type: string, departmentKind: string | null, isActive = true) => ({ id, name, type, departmentKind, parentId: null, isActive, canManage: false, members: [] });
  const stub = (patchStatus = 200) => {
    const calls: { path: string; method: string; body: unknown }[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init?: RequestInit) => {
        const path = String(url).replace(/^https?:\/\/[^/]+(\/api\/v1)?/, '');
        const method = init?.method ?? 'GET';
        calls.push({ path, method, body: init?.body ? JSON.parse(String(init.body)) : undefined });
        if (path === '/profiles/options') return ok({ teams: [{ id: 's1', name: 'Alpha' }], moveTeams: [{ id: 's1', name: 'Alpha' }], canAddWithoutTeam: true, canSetOpsTeam: true, unassigned: [] });
        if (path.startsWith('/profiles/manage')) return ok(ROWS, { limit: 50, nextCursor: null });
        if (path.startsWith('/profiles/log')) return ok([], { limit: 20, nextCursor: null });
        if (path === '/org-units/tree')
          return ok({ me: {}, units: [unit('o1', 'Code Crafters', 'TEAM', 'OPERATION'), unit('o2', 'Pixel Ops', 'TEAM', 'OPERATION'), unit('o3', 'Closed Ops', 'TEAM', 'OPERATION', false), unit('s1', 'Alpha', 'TEAM', 'SALES'), unit('d1', 'Operation', 'DEPARTMENT', 'OPERATION')] });
        if (/^\/profiles\/[^/]+\/default-ops-team$/.test(path))
          return patchStatus === 200 ? ok({ profileId: 'p2', defaultOpsTeamId: 'o2' }) : json(patchStatus, { success: false, message: 'Only Super Admin or a Manager can set the default Ops team.' });
        return ok(null);
      }),
    );
    return calls;
  };

  it('lists only active Operation teams, shows the current one, and saves a pick or None', async () => {
    setAccess('SUPER_ADMIN', { canManageProfiles: true });
    const calls = stub();
    wrap(<ProfilesPage />);
    const first = (await screen.findByLabelText('Default Ops team for app cake')) as HTMLSelectElement;
    await waitFor(() => expect(within(first).getAllByRole('option').map((o) => o.textContent)).toEqual(['None', 'Code Crafters', 'Pixel Ops']));
    expect(first.value).toBe('o1');
    expect(screen.getByRole('columnheader', { name: 'Default Ops team' })).toBeTruthy();

    fireEvent.change(screen.getByLabelText('Default Ops team for lonely'), { target: { value: 'o2' } });
    await waitFor(() => expect(calls.find((c) => c.method === 'PATCH')).toEqual({ path: '/profiles/p2/default-ops-team', method: 'PATCH', body: { teamId: 'o2' } }));
    expect(await screen.findByText('Saved.')).toBeTruthy();

    fireEvent.change(screen.getByLabelText('Default Ops team for app cake'), { target: { value: '' } });
    await waitFor(() => expect(calls.filter((c) => c.method === 'PATCH')[1]).toEqual({ path: '/profiles/p1/default-ops-team', method: 'PATCH', body: { teamId: null } }));
  });

  it('shows a refused save in plain words', async () => {
    setAccess('MEMBER', { canManageProfiles: true });
    stub(403);
    wrap(<ProfilesPage />);
    fireEvent.change(await screen.findByLabelText('Default Ops team for lonely'), { target: { value: 'o2' } });
    expect(await screen.findByText('Only Super Admin or a Manager can set the default Ops team.')).toBeTruthy();
  });

  it('the page stays closed without the server flag', async () => {
    setAccess('MEMBER', { isTeamLead: true });
    const calls = stub();
    wrap(<ProfilesPage />);
    expect(await screen.findByText('Only Super Admin, BDT and Sales Leads can open Profiles.')).toBeTruthy();
    expect(calls.some((c) => c.path.startsWith('/profiles/manage'))).toBe(false);
  });
});
