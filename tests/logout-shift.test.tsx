import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// E2E finding: logging out ends a Sales member's shift (ADR 0060), so the shell asks first while they are on shift.

const s = vi.hoisted(() => ({ logout: vi.fn(), shift: null as 'on' | 'off' | null }));
vi.mock('next/navigation', () => ({ usePathname: () => '/my-work', useRouter: () => ({ push: vi.fn(), replace: vi.fn() }) }));
vi.mock('next/link', () => ({ default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => <a href={href} {...rest}>{children}</a> }));
vi.mock('../src/lib/auth/session', () => ({ useSession: () => ({ status: 'authenticated', user: { id: 'me', name: 'Lina' }, logout: s.logout }) }));
vi.mock('../src/lib/auth/access', () => ({ useAccess: () => ({ data: { menu: [] } }), seesMyDashboard: () => false, isOperationUser: () => false }));
vi.mock('../src/lib/shifts', () => ({ useShiftStatus: () => s.shift }));
vi.mock('../src/components/notifications/bell', () => ({ NotificationBell: () => null }));
vi.mock('../src/components/notifications/push-prompt', () => ({ PushPrompt: () => <div role="region" aria-label="Push notifications" /> }));
vi.mock('../src/components/shifts/shift-card', () => ({ ShiftCard: () => null }));
vi.mock('../src/components/team/ops-backup', () => ({ BackupBanner: () => null }));
vi.mock('../src/components/shifts/live-profiles', () => ({ maySeeProfilesBoard: () => false }));
vi.mock('../src/lib/work/dashboard', () => ({ homeItem: () => null }));
vi.mock('../src/components/shell/nav', () => ({ BAR_ITEM: '', Nav: ({ bar }: { bar?: React.ReactNode }) => (bar ? <nav aria-label="Bottom bar">{bar}</nav> : null) }));

import { AppShell } from '../src/components/shell/app-shell';

beforeEach(() => s.logout.mockReset());
afterEach(cleanup);

// On a phone Log out is in the Menu (the bottom bar's last button); on a desktop it is the icon at the bottom of the sidebar.
const openMenu = () => fireEvent.click(within(screen.getByRole('navigation', { name: 'Bottom bar' })).getByRole('button', { name: 'Menu' }));
const phoneLogOut = () => within(document.getElementById('mobile-menu') as HTMLElement).getByRole('button', { name: 'Log out' });
const desktopLogOut = () => within(document.querySelector('aside') as HTMLElement).getByRole('button', { name: 'Log out' });

describe('logout while on shift', () => {
  it('logs out at once when not on shift (phone Menu and desktop sidebar)', () => {
    s.shift = 'off';
    render(<AppShell>page</AppShell>);
    openMenu();
    fireEvent.click(phoneLogOut());
    expect(s.logout).toHaveBeenCalledTimes(1);
    fireEvent.click(desktopLogOut());
    expect(s.logout).toHaveBeenCalledTimes(2);
    expect(screen.queryByText('Log out and end your shift?')).toBeNull();
  });

  it('asks first while on shift; Stay logged in keeps the session, Log out ends it', () => {
    s.shift = 'on';
    render(<AppShell>page</AppShell>);
    openMenu();
    fireEvent.click(phoneLogOut());
    expect(s.logout).not.toHaveBeenCalled();
    expect(screen.getByText('Log out and end your shift?')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Stay logged in' }));
    expect(screen.queryByText('Log out and end your shift?')).toBeNull();
    expect(s.logout).not.toHaveBeenCalled();
    fireEvent.click(phoneLogOut());
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Log out' }));
    expect(s.logout).toHaveBeenCalledTimes(1);
  });

  it('asks first on a desktop too', () => {
    s.shift = 'on';
    render(<AppShell>page</AppShell>);
    fireEvent.click(desktopLogOut());
    expect(s.logout).not.toHaveBeenCalled();
    expect(screen.getByText('Log out and end your shift?')).toBeTruthy();
  });
});

describe('banners and the sidebar', () => {
  it('a banner sits in the content column, beside the sidebar, so Log out stays on screen', () => {
    s.shift = 'off';
    const { container } = render(<AppShell>page</AppShell>);
    const aside = container.querySelector('aside') as HTMLElement;
    const banner = screen.getByRole('region', { name: 'Push notifications' });
    expect(aside.parentElement?.contains(banner)).toBe(true);
    expect(aside.contains(banner)).toBe(false);
    // The banners sit in their own wrapper (it sets --shell-banner), next to <main> in the content column.
    expect(banner.parentElement?.parentElement?.querySelector('main')).not.toBeNull();
  });
});
