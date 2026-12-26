import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Access } from '../src/lib/auth/access';
import type { FlowRole } from '../src/lib/flow/types';

// T-381 (ADR 0102): the version 2 role, the menu per role, the shell and the old addresses.

const s = vi.hoisted(() => ({ path: '/dashboard', access: undefined as unknown, session: null as unknown, push: vi.fn(), replace: vi.fn(), logout: vi.fn(), inQc: 0 }));
const router = { push: s.push, replace: s.replace };
vi.mock('next/navigation', () => ({
  usePathname: () => s.path,
  useRouter: () => router,
  redirect: (to: string) => {
    throw new Error(`redirect:${to}`);
  },
}));
vi.mock('next/link', () => ({ default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => <a href={href} {...rest}>{children}</a> }));
vi.mock('../src/lib/auth/session', () => ({ useSession: () => ({ status: 'authenticated', user: { id: 'me', name: 'Lina Das' }, logout: s.logout }) }));
vi.mock('../src/components/notifications/push-prompt', () => ({ PushPrompt: () => <div role="region" aria-label="Push notifications" /> }));
vi.mock('../src/components/team/ops-backup', () => ({ BackupBanner: () => <div>Backup banner</div> }));
vi.mock('../src/lib/api', () => ({
  ApiError: class ApiError extends Error {},
  api: {
    request: async (path: string) => {
      if (path === '/auth/me/access') return s.access;
      if (path === '/shifts/session/start') return { shifts: [], currentShiftId: null, limited: false, profiles: [], handover: {}, session: s.session };
      if (path === '/flow/overview') return { counts: { inQc: s.inQc } };
      throw new Error(`unexpected ${path}`);
    },
  },
}));

import { AppShell } from '../src/components/shell/app-shell';
import { ShiftLanding } from '../src/components/shifts/shift-card';
import { Landing } from '../src/components/dashboard/landing';
import { UnreadContext, WorkCountsContext } from '../src/components/notifications/unread';
import { flowRole } from '../src/lib/flow/role';
import { myWorkPath, orderPath } from '../src/lib/flow/old-links';

type Caps = NonNullable<Access['capabilities']>;
const user = (capabilities: Caps, menu: Access['menu'] = ['my-work', 'issues', 'more']): Access => ({ systemRole: 'USER', menu, toolPermissions: [], capabilities });
const LEADS: Access['menu'] = ['my-work', 'projects', 'issues', 'team', 'more'];
const ACCESS: Record<FlowRole, Access> = {
  SUPER_ADMIN: { ...user({ canUseOpsDesk: true, canManageProfiles: true, canSeeLiveProfiles: true }, LEADS), systemRole: 'SUPER_ADMIN' },
  VIEWER: { ...user({}), systemRole: 'VIEWER' },
  OPS_MANAGER: user({ canUseOpsDesk: true, isOpsMember: true, canSeeDashboard: true }, LEADS),
  OPS_LEADER: user({ canUseOpsDesk: true, isOpsMember: true, canSeeDashboard: true, isTeamLead: true }, LEADS),
  OPS_MEMBER: user({ isOpsMember: true }),
  SALES_LEADER: user({ canSeeSalesDesk: true, canSeeLiveProfiles: true, canHoldProfiles: true, canManageProfiles: true, isTeamLead: true }),
  SALES_MEMBER: user({ canSeeSalesDesk: true, canHoldProfiles: true }),
  BDT: user({ canManageProfiles: true }),
  NONE: user({}),
};

const show = (ui: React.ReactNode) => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{ui}</QueryClientProvider>);
const shell = async (role: FlowRole) => {
  s.access = ACCESS[role];
  show(<AppShell>page</AppShell>);
  return within(await screen.findByRole('navigation', { name: 'Main' }));
};

beforeEach(() => {
  s.path = '/dashboard';
  s.session = null;
  s.inQc = 0;
  window.sessionStorage.clear();
  for (const f of [s.push, s.replace, s.logout]) f.mockReset();
});
afterEach(cleanup);

describe('role', () => {
  it.each(Object.keys(ACCESS) as FlowRole[])('reads %s from the access answer', (role) => expect(flowRole(ACCESS[role])).toBe(role));

  it('someone standing in for a Leader today is a Leader, not a Manager', () => {
    expect(flowRole(user({ canUseOpsDesk: true, isOpsMember: true }))).toBe('OPS_LEADER');
  });
  it('an Operation deputy without the desk is a Member, and no answer yet is no role', () => {
    expect(flowRole(user({ isOpsMember: true, canSeeDashboard: true }, LEADS))).toBe('OPS_MEMBER');
    expect(flowRole(undefined)).toBe('NONE');
  });
});

describe('menu', () => {
  const D = ['Dashboard', '/dashboard'];
  const rest = [['Orders', '/orders'], ['Messages', '/messages'], ['Issues', '/issues'], ['Meetings', '/meetings']];
  const P = ['Profiles', '/profiles'];
  const shift = ['My shift', '/my-shift'];
  const B = ['BDT updates', '/bdt'];
  const [O, M, ...late] = rest;
  const MENUS: [FlowRole, string[][]][] = [
    ['SUPER_ADMIN', [D, ...rest, B, P, ['Settings', '/settings']]],
    ['VIEWER', [D, ...rest]],
    ['OPS_MANAGER', [D, ...rest]],
    ['OPS_LEADER', [['My team', '/dashboard'], ['Quality check', '/quality-check'], ...rest]],
    ['OPS_MEMBER', [['My work', '/dashboard'], ...rest]],
    ['SALES_MEMBER', [D, shift, O, M, B, ...late]],
    ['SALES_LEADER', [D, shift, O, M, B, ...late, P]],
    // ADR 0122, 0125: this BDT member has profile access, so Profiles follows BDT updates.
    ['BDT', [B, P]],
  ];
  it.each(MENUS)('%s', async (role, items) => {
    const nav = await shell(role);
    expect(nav.getAllByRole('link').map((a) => [a.textContent, a.getAttribute('href')])).toEqual(items);
  });

  it('a BDT member without profile access has only BDT updates', async () => {
    s.access = { ...user({}), flowRole: 'BDT' };
    show(<AppShell>page</AppShell>);
    const nav = within(await screen.findByRole('navigation', { name: 'Main' }));
    expect(nav.getAllByRole('link').map((a) => [a.textContent, a.getAttribute('href')])).toEqual([['BDT updates', '/bdt']]);
  });

  it('marks the current page, also on an order inside Orders', async () => {
    s.path = '/orders/p1';
    const nav = await shell('VIEWER');
    expect(nav.getAllByRole('link').filter((a) => a.getAttribute('aria-current') === 'page').map((a) => a.textContent)).toEqual(['Orders']);
  });

  it('shows what waits in an amber pill', async () => {
    s.inQc = 4;
    s.access = ACCESS.OPS_LEADER;
    show(
      <WorkCountsContext.Provider value={{ myWork: 0, issues: 0, meetings: 5, openIssues: 2, meetingsToday: 3, unreadMessages: 6 }}>
        <AppShell>page</AppShell>
      </WorkCountsContext.Provider>,
    );
    expect((await screen.findByLabelText('4 waiting for you')).textContent).toBe('4');
    expect(screen.getByLabelText('2 open').textContent).toBe('2');
    expect(screen.getByLabelText('6 unread').textContent).toBe('6');
    expect(screen.getByLabelText('3 today').textContent).toBe('3');
  });

  it('ADR 0125: Sales see their WIP BDT updates on the BDT updates entry, not on Messages', async () => {
    s.access = ACCESS.SALES_MEMBER;
    show(
      <WorkCountsContext.Provider value={{ myWork: 0, issues: 0, meetings: 0, openIssues: 0, meetingsToday: 0, unreadMessages: 6, bdtToSend: 2 }}>
        <AppShell>page</AppShell>
      </WorkCountsContext.Provider>,
    );
    const nav = within(await screen.findByRole('navigation', { name: 'Main' }));
    expect(nav.getByRole('link', { name: /BDT updates/ }).textContent).toBe('BDT updates2');
    expect(nav.getByRole('link', { name: /Messages/ }).textContent).toBe('Messages6');
  });
});

describe('top bar and account area', () => {
  it('searches orders, and the bell opens Activity with the unread count', async () => {
    s.access = ACCESS.OPS_MEMBER;
    show(
      <UnreadContext.Provider value={3}>
        <AppShell>page</AppShell>
      </UnreadContext.Provider>,
    );
    const box = await screen.findByRole('searchbox', { name: 'Search orders' });
    fireEvent.change(box, { target: { value: ' FO 12&3 ' } });
    fireEvent.submit(box);
    expect(s.push).toHaveBeenCalledWith('/orders?q=FO%2012%263');
    expect(screen.getByRole('link', { name: 'Notifications, 3 unread' }).getAttribute('href')).toBe('/activity');
    expect(screen.queryByText('Not on shift')).toBeNull();
  });

  it('shows the shift to Sales only', async () => {
    s.session = { id: 'x', shiftName: 'Evening', plannedEndAt: '2026-12-18T16:00:00.000Z', holds: [] };
    await shell('SALES_MEMBER');
    expect((await screen.findByRole('link', { name: 'Evening until 10:00 PM' })).getAttribute('href')).toBe('/my-shift');
  });

  it('has the name, the role, Change password and Log out, and keeps the banners', async () => {
    await shell('OPS_MANAGER');
    expect(screen.getByText('Lina Das')).toBeTruthy();
    expect(screen.getByText('Operations Manager')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Change password' }).getAttribute('href')).toBe('/account');
    expect(screen.getByRole('region', { name: 'Push notifications' })).toBeTruthy();
    expect(screen.getByText('Backup banner')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Log out' }));
    expect(s.logout).toHaveBeenCalledTimes(1);
  });

  it('the phone menu opens, and closes with Escape or a choice', async () => {
    const nav = await shell('VIEWER');
    const button = screen.getByRole('button', { name: 'Menu' });
    const expanded = () => button.getAttribute('aria-expanded');
    expect(expanded()).toBe('false');
    fireEvent.click(button);
    expect(expanded()).toBe('true');
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(expanded()).toBe('false');
    fireEvent.click(button);
    fireEvent.click(nav.getByRole('link', { name: 'Issues' }));
    expect(expanded()).toBe('false');
  });
});

describe('shift', () => {
  it('asks before a logout that ends the shift', async () => {
    s.access = ACCESS.SALES_MEMBER;
    s.session = { id: 'x', shiftName: 'Evening', plannedEndAt: '2026-12-18T16:00:00.000Z', holds: [] };
    show(
      <AppShell>
        <ShiftLanding />
      </AppShell>,
    );
    await screen.findByText(/^Evening until/);
    fireEvent.click(screen.getByRole('button', { name: 'Log out' }));
    expect(s.logout).not.toHaveBeenCalled();
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Stay logged in' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(s.logout).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Log out' }));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Log out' }));
    expect(s.logout).toHaveBeenCalledTimes(1);
  });

  it('a Sales member with no shift lands on My shift once', async () => {
    s.access = ACCESS.SALES_MEMBER;
    show(<ShiftLanding />);
    await waitFor(() => expect(s.replace).toHaveBeenCalledWith('/my-shift'));
    expect(s.replace).toHaveBeenCalledTimes(1);
  });
});

describe('addresses', () => {
  it.each([['SUPER_ADMIN', '/dashboard'], ['OPS_MEMBER', '/dashboard'], ['SALES_LEADER', '/dashboard'], ['BDT', '/bdt']] as [FlowRole, string][])('%s lands on %s after login', async (role, to) => {
    s.access = ACCESS[role];
    show(<Landing />);
    await waitFor(() => expect(s.replace).toHaveBeenCalledWith(to));
  });

  const PAGES: [string, string, () => Promise<{ default: () => void }>][] = [
    ['/ops-desk', '/dashboard', () => import('../src/app/(portal)/ops-desk/page')],
    ['/my-tasks', '/dashboard', () => import('../src/app/(portal)/my-tasks/page')],
    ['/projects', '/orders', () => import('../src/app/(portal)/projects/page')],
    ['/live-profiles', '/profiles', () => import('../src/app/(portal)/live-profiles/page')],
    ['/start-shift', '/my-shift', () => import('../src/app/(portal)/start-shift/page')],
  ];
  it.each(PAGES)('%s goes to %s', async (_from, to, load) => {
    const page = await load();
    expect(() => page.default()).toThrow(`redirect:${to}`);
  });

  it('/my-work opens Orders, or the order in ?project= with the rest of the query', async () => {
    const { default: MyWork } = await import('../src/app/(portal)/my-work/page');
    await expect(MyWork({ searchParams: Promise.resolve({}) })).rejects.toThrow(/^redirect:\/orders$/);
    await expect(MyWork({ searchParams: Promise.resolve({ project: 'p1', item: 'i1' }) })).rejects.toThrow(/^redirect:\/messages\?project=p1&item=i1$/);
  });

  it('/thread/ID with a message opens it in Messages', async () => {
    const { default: Thread } = await import('../src/app/(portal)/thread/[id]/page');
    await expect(Thread({ params: Promise.resolve({ id: 'p1' }), searchParams: Promise.resolve({ item: 'i1' }) })).rejects.toThrow(/^redirect:\/messages\?project=p1&item=i1$/);
  });

  it('a project id can never lead out of /orders', () => {
    expect(orderPath('//evil.example')).toBe('/orders/%2F%2Fevil.example');
    expect(myWorkPath({ project: ['a', 'b'], tag: ['1', '2'] })).toBe('/orders/a?tag=1&tag=2');
  });
});
