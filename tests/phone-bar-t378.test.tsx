import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// T-378 / ADR 0100: on a phone there is no top bar; a bottom bar shows up to four places and a Menu button.

const s = vi.hoisted(() => ({
  path: '/my-work',
  menu: [] as string[],
  home: null as 'company' | 'mine' | null,
  desk: false,
  ops: false,
  logout: vi.fn(),
}));
vi.mock('next/navigation', () => ({ usePathname: () => s.path, useRouter: () => ({ push: vi.fn(), replace: vi.fn() }) }));
vi.mock('next/link', () => ({ default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => <a href={href} {...rest}>{children}</a> }));
vi.mock('../src/lib/auth/session', () => ({ useSession: () => ({ status: 'authenticated', user: { id: 'me', name: 'Lina' }, logout: s.logout }) }));
vi.mock('../src/lib/auth/access', () => ({
  useAccess: () => ({ data: { menu: s.menu, systemRole: 'USER' } }),
  seesMyDashboard: () => s.desk,
  isOperationUser: () => s.ops,
}));
vi.mock('../src/lib/shifts', () => ({ useShiftStatus: () => 'off' }));
vi.mock('../src/lib/realtime/chat-events', () => ({ useChatUnread: () => 0 }));
vi.mock('../src/components/notifications/push-prompt', () => ({ PushPrompt: () => null }));
vi.mock('../src/components/shifts/shift-card', () => ({ ShiftCard: () => <div>Shift card</div> }));
vi.mock('../src/components/team/ops-backup', () => ({ BackupBanner: () => null }));
vi.mock('../src/components/shifts/live-profiles', () => ({ maySeeProfilesBoard: () => false }));
vi.mock('../src/lib/work/dashboard', () => ({ homeItem: () => s.home }));

import { UrgentContext } from '../src/components/notifications/unread';
import { AppShell } from '../src/components/shell/app-shell';

const shell = (urgent = 0) =>
  render(
    <UrgentContext.Provider value={urgent}>
      <AppShell>page</AppShell>
    </UrgentContext.Provider>,
  );
const bar = () => screen.getByRole('navigation', { name: 'Bottom bar' });
const places = () => within(bar()).getAllByRole('link').map((a) => a.getAttribute('href'));

beforeEach(() => {
  s.path = '/my-work';
  s.menu = [];
  s.home = null;
  s.desk = false;
  s.ops = false;
  s.logout.mockReset();
});
afterEach(cleanup);

describe('phone bottom bar (T-378)', () => {
  it('has no top bar and no bell outside the menu, only the bar and its Menu button', () => {
    shell();
    expect(document.querySelector('header')).toBeNull();
    expect(within(bar()).getByRole('button', { name: 'Menu' })).toBeTruthy();
    expect(within(bar()).getByRole('button', { name: 'Menu' }).getAttribute('aria-expanded')).toBe('false');
  });

  it('shows at most 4 places plus Menu, most used first', () => {
    s.menu = ['my-work', 'issues', 'projects', 'team', 'more'];
    s.home = 'company';
    s.desk = true;
    s.ops = true;
    shell();
    const hrefs = places();
    expect(hrefs).toHaveLength(4);
    expect(hrefs).toEqual(['/dashboard', '/ops-desk', '/my-work', '/issues']);
    expect(within(bar()).getAllByRole('button')).toHaveLength(1);
  });

  it('shows only places the person may use', () => {
    s.menu = ['my-work'];
    shell();
    // Activity is for everyone; Issues, Projects, Team and More are not in this menu.
    expect(places()).toEqual(['/my-work', '/activity']);
    expect(within(bar()).queryByRole('link', { name: /Issues|Projects|Team|More/ })).toBeNull();
  });

  it('marks the current page', () => {
    s.menu = ['my-work', 'issues', 'projects'];
    s.path = '/issues';
    shell();
    const current = within(bar()).getAllByRole('link').filter((a) => a.getAttribute('aria-current') === 'page');
    expect(current.map((a) => a.getAttribute('href'))).toEqual(['/issues']);
  });

  it('shows the urgent count as a badge on Activity', () => {
    s.menu = ['my-work'];
    shell(3);
    const activity = within(bar()).getByRole('link', { name: /Activity/ });
    expect(within(activity).getByLabelText('3 urgent').textContent).toBe('3');
    expect(within(within(bar()).getByRole('link', { name: /Projects|My Work/ })).queryByLabelText(/urgent/)).toBeNull();
  });

  it('shows no badge when the count is zero and 99+ when it is large', () => {
    s.menu = ['my-work'];
    const { unmount } = shell(0);
    expect(within(bar()).queryByLabelText(/urgent/)).toBeNull();
    unmount();
    shell(150);
    expect(within(bar()).getByLabelText('150 urgent').textContent).toBe('99+');
  });

  it('Menu opens the full menu with the shift card, the account link and Log out, and closes again', () => {
    s.menu = ['my-work', 'issues', 'projects', 'team', 'more'];
    shell();
    expect(document.getElementById('mobile-menu')).toBeNull();
    const menuButton = within(bar()).getByRole('button', { name: 'Menu' });
    fireEvent.click(menuButton);
    expect(menuButton.getAttribute('aria-expanded')).toBe('true');
    const menu = document.getElementById('mobile-menu') as HTMLElement;
    const full = within(menu).getByRole('navigation', { name: 'Main' });
    // The full menu has the places the bar leaves out.
    for (const name of ['Team', 'More', 'Meetings', 'Projects', 'Issues']) expect(within(full).getByRole('link', { name })).toBeTruthy();
    expect(within(menu).getByText('Shift card')).toBeTruthy();
    expect(within(menu).getByRole('link', { name: /Lina/ }).getAttribute('href')).toBe('/account');
    fireEvent.click(within(menu).getByRole('button', { name: 'Log out' }));
    expect(s.logout).toHaveBeenCalledTimes(1);
    fireEvent.click(within(bar()).getByRole('button', { name: 'Menu' }));
    expect(document.getElementById('mobile-menu')).toBeNull();
  });

  it('choosing a place in the Menu closes it', () => {
    s.menu = ['my-work', 'team'];
    shell();
    fireEvent.click(within(bar()).getByRole('button', { name: 'Menu' }));
    const menu = document.getElementById('mobile-menu') as HTMLElement;
    fireEvent.click(within(menu).getByRole('link', { name: 'Team' }));
    expect(document.getElementById('mobile-menu')).toBeNull();
  });

  it('the Menu does not offer places the person may not use', () => {
    s.menu = ['my-work'];
    shell();
    fireEvent.click(within(bar()).getByRole('button', { name: 'Menu' }));
    const full = within(document.getElementById('mobile-menu') as HTMLElement).getByRole('navigation', { name: 'Main' });
    for (const name of ['Team', 'More', 'Issues', 'Projects']) expect(within(full).queryByRole('link', { name })).toBeNull();
  });
});
