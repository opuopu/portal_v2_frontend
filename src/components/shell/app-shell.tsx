'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { LogOut, PanelLeftClose, PanelLeftOpen } from 'lucide-react';
import { useState, useSyncExternalStore } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { useShiftStatus } from '@/lib/shifts';
import { cn } from '@/lib/utils';
import { isOperationUser, seesMyDashboard, useAccess } from '@/lib/auth/access';
import { useSession } from '@/lib/auth/session';
import { NotificationBell } from '@/components/notifications/bell';
import { PushPrompt } from '@/components/notifications/push-prompt';
import { ShiftCard } from '@/components/shifts/shift-card';
import { BackupBanner } from '@/components/team/ops-backup';
import { maySeeProfilesBoard } from '@/components/shifts/live-profiles';
import { homeItem } from '@/lib/work/dashboard';
import { Nav } from './nav';

// Menu column: full labels or icons only (like WhatsApp Web). A per-browser convenience; with no saved choice, Chat starts as icons and other pages with labels.
const NAV_KEY = 'portal-nav';
const navKey = (userId?: string) => (userId ? `${NAV_KEY}:${userId}` : NAV_KEY);
const navListeners = new Set<() => void>();
const subscribeNav = (l: () => void) => {
  navListeners.add(l);
  return () => void navListeners.delete(l);
};
const readNav = (key: string): string => {
  try {
    return window.localStorage.getItem(key) ?? '';
  } catch {
    return '';
  }
};

const subscribeNarrow = (l: () => void) => {
  if (typeof window.matchMedia !== 'function') return () => {};
  const m = window.matchMedia('(max-width: 1099px)');
  m.addEventListener('change', l);
  return () => m.removeEventListener('change', l);
};
const readNarrow = () => typeof window.matchMedia === 'function' && window.matchMedia('(max-width: 1099px)').matches;

/** Header plus menu around every logged-in page. The menu is a side column on desktop and a drop-down on a phone. */
export function AppShell({ children }: { children: React.ReactNode }) {
  const { user, logout } = useSession();
  // Logging out ends a Sales member's shift and frees their profiles (ADR 0060), so ask first while on shift.
  const onShift = useShiftStatus() === 'on';
  const [askLogout, setAskLogout] = useState(false);
  const logOut = () => (onShift ? setAskLogout(true) : void logout());
  const { data } = useAccess();
  const [open, setOpen] = useState(false);
  const menu = data?.menu ?? [];
  // T-284, T-324: Live profiles (the Profiles board) shows for Leads and, since ADR 0067, for Sales members too.
  const live = maySeeProfilesBoard(data);
  // T-303, T-323: the desk entry follows the canUseOpsDesk and isOpsMember flags (the routes' own checks). For
  // Operation people it is "My dashboard", first in the menu, and My Work reads "My tickets".
  const desk = seesMyDashboard(data);
  const ops = isOperationUser(data);
  // T-322: the first menu item follows the canSeeDashboard flag (the dashboard route's own check).
  const home = homeItem(data);
  // Chat, My Work and a dashboard's thread page use the whole window, like WhatsApp Web. The menu column can be switched off on a desktop.
  const path = usePathname() ?? '';
  const wide = path.startsWith('/chat') || path.startsWith('/my-work') || path.startsWith('/thread');
  const key = navKey(user?.id);
  const pref = useSyncExternalStore(
    subscribeNav,
    () => readNav(key),
    () => '',
  );
  const narrow = useSyncExternalStore(subscribeNarrow, readNarrow, () => false);
  // Under 1100 px the menu shows icons only.
  const rail = narrow || pref === 'rail' || (pref === '' && wide);
  const toggleNav = () => {
    try {
      window.localStorage.setItem(key, rail ? 'full' : 'rail');
    } catch {
      // Not saving the choice is fine.
    }
    navListeners.forEach((l) => l());
  };

  const toggleButton = (
    <button
      type="button"
      aria-label={rail ? 'Expand menu' : 'Collapse menu'}
      aria-pressed={rail}
      title={rail ? 'Expand menu' : 'Collapse menu'}
      className="flex h-[26px] w-[26px] shrink-0 items-center justify-center rounded-md text-icon hover:bg-subtle hover:text-ink focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-accent-bar/35"
      onClick={toggleNav}
    >
      {rail ? <PanelLeftOpen aria-hidden strokeWidth={1.75} className="h-[18px] w-[18px]" /> : <PanelLeftClose aria-hidden strokeWidth={1.75} className="h-[18px] w-[18px]" />}
    </button>
  );

  // T-320: on a desktop there is no top bar (it was mostly empty): the menu toggle sits at the top of the
  // menu column (the menu's own Activity item is the bell), the name and Log out at its bottom. A phone keeps the top bar with the Menu button.
  // --shell-top is the top bar's height, for pages that fill the window.
  return (
    <div className="min-h-screen bg-page [--shell-top:3.5rem] md:[--shell-top:0px]">
      <header className="sticky top-0 z-10 flex h-14 items-center justify-between bg-page pr-4 pl-3 md:hidden">
        <div className="flex items-center gap-3">
          <Button variant="ghost" size="sm" aria-expanded={open} aria-controls="mobile-menu" onClick={() => setOpen((v) => !v)}>
            Menu
          </Button>
          <span className="text-base font-extrabold tracking-[-0.02em]">Portal</span>
        </div>
        <div className="flex items-center gap-3">
          <NotificationBell />
          <Link href="/account" className="hidden text-sm text-ink-2 underline-offset-4 hover:underline sm:inline">
            {user?.name}
          </Link>
          <Button variant="outline" size="sm" onClick={logOut}>
            Log out
          </Button>
        </div>
      </header>
      {open && (
        <div id="mobile-menu" className="side-theme mx-3 mb-3 rounded-2xl bg-side py-2 shadow-side md:hidden">
          <Nav menu={menu} live={live} desk={desk} ops={ops} home={home} hideWork={data?.systemRole === 'SUPER_ADMIN'} onNavigate={() => setOpen(false)} />
          <div className="pb-3">
            <ShiftCard onNavigate={() => setOpen(false)} />
          </div>
        </div>
      )}
      <div className="flex">
        <aside
          className={cn(
            'side-theme sticky top-3 z-20 my-3 ml-3 hidden h-[calc(100dvh-1.5rem)] shrink-0 flex-col rounded-2xl bg-side shadow-side transition-[width] duration-200 ease-out md:flex',
            rail ? 'w-16' : 'w-[232px]',
          )}
        >
          <div className={cn('flex h-14 shrink-0 items-center gap-2 px-3', rail && 'justify-center')}>
            {toggleButton}
            {!rail && <span className="text-base font-extrabold tracking-[-0.02em] text-ink">Portal</span>}
          </div>
          <div className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto pt-1">
            <Nav menu={menu} live={live} desk={desk} ops={ops} home={home} hideWork={data?.systemRole === 'SUPER_ADMIN'} collapsed={rail} />
            <ShiftCard collapsed={rail} />
          </div>
          <div className={cn('flex shrink-0 items-center gap-1 border-t border-line py-2', rail ? 'flex-col px-2' : 'px-3')}>
            <Link
              href="/account"
              title={user?.name}
              aria-label={rail ? user?.name : undefined}
              className={cn(
                'flex min-w-0 items-center gap-2 rounded-[10px] text-[13px] text-ink-2 hover:bg-subtle hover:text-ink focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-accent-bar/35',
                rail ? 'justify-center p-1' : 'flex-1 px-2 py-1',
              )}
            >
              <span aria-hidden className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-side-box text-xs font-bold text-side-text">
                {(user?.name ?? '?').trim().charAt(0).toUpperCase()}
              </span>
              {!rail && <span className="truncate">{user?.name}</span>}
            </Link>
            <button
              type="button"
              aria-label="Log out"
              title="Log out"
              onClick={logOut}
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-icon hover:bg-subtle hover:text-ink focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-accent-bar/35"
            >
              <LogOut aria-hidden strokeWidth={1.75} className="h-[18px] w-[18px]" />
            </button>
          </div>
        </aside>
        {/* Banners sit in the content column, so they never push the full-height sidebar (and Log out) off the screen. */}
        <div className="flex min-w-0 flex-1 flex-col">
          <PushPrompt />
          <BackupBanner name={user?.name} />
          <main className={cn('min-w-0 flex-1', !wide && 'px-6 py-8 md:px-10')}>{children}</main>
        </div>
      </div>
      {askLogout && (
        <Dialog title="Log out and end your shift?" onClose={() => setAskLogout(false)}>
          <p className="text-[14px] text-ink-2">Logging out ends your shift and releases the profiles you hold, so nobody is answering them until someone takes them.</p>
          <div className="mt-5 flex justify-end gap-2">
            <Button variant="outline" onClick={() => setAskLogout(false)}>
              Stay logged in
            </Button>
            <Button
              onClick={() => {
                setAskLogout(false);
                void logout();
              }}
            >
              Log out
            </Button>
          </div>
        </Dialog>
      )}
    </div>
  );
}
