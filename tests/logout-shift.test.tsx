import { cleanup, fireEvent, render, screen } from '@testing-library/react';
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
vi.mock('../src/components/shell/nav', () => ({ Nav: () => null }));

import { AppShell } from '../src/components/shell/app-shell';

beforeEach(() => s.logout.mockReset());
afterEach(cleanup);

const logOutButtons = () => screen.getAllByRole('button', { name: 'Log out' });

describe('logout while on shift', () => {
  it('logs out at once when not on shift', () => {
    s.shift = 'off';
    render(<AppShell>page</AppShell>);
    fireEvent.click(logOutButtons()[0]);
    expect(s.logout).toHaveBeenCalledTimes(1);
    expect(screen.queryByText('Log out and end your shift?')).toBeNull();
  });

  it('asks first while on shift; Stay logged in keeps the session, Log out ends it', () => {
    s.shift = 'on';
    render(<AppShell>page</AppShell>);
    fireEvent.click(logOutButtons()[0]);
    expect(s.logout).not.toHaveBeenCalled();
    expect(screen.getByText('Log out and end your shift?')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Stay logged in' }));
    expect(screen.queryByText('Log out and end your shift?')).toBeNull();
    expect(s.logout).not.toHaveBeenCalled();
    fireEvent.click(logOutButtons()[0]);
    const all = logOutButtons();
    fireEvent.click(all[all.length - 1]);
    expect(s.logout).toHaveBeenCalledTimes(1);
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
    expect(banner.parentElement?.querySelector('main')).not.toBeNull();
  });
});
