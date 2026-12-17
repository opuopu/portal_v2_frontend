'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { LogOut, Menu, PanelLeftClose, PanelLeftOpen } from 'lucide-react';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Avatar } from '@/components/ui/display';
import { useShiftStatus } from '@/lib/shifts';
import { cn } from '@/lib/utils';
import { isOperationUser, seesMyDashboard, useAccess } from '@/lib/auth/access';
import { useSession } from '@/lib/auth/session';
import { PushPrompt } from '@/components/notifications/push-prompt';
import { ShiftCard } from '@/components/shifts/shift-card';
import { BackupBanner } from '@/components/team/ops-backup';
import { maySeeProfilesBoard } from '@/components/shifts/live-profiles';
import { homeItem } from '@/lib/work/dashboard';
import { BAR_ITEM, Nav } from './nav';
import { Logo } from './logo';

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
      className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md text-icon hover:bg-subtle hover:text-ink focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-accent-bar/35"
      onClick={toggleNav}
    >
      {rail ? <PanelLeftOpen aria-hidden strokeWidth={1.75} className="h-[18px] w-[18px]" /> : <PanelLeftClose aria-hidden strokeWidth={1.75} className="h-[18px] w-[18px]" />}
    </button>
  );

  // T-320: on a desktop there is no top bar (it was mostly empty): the menu toggle sits at the top of the
  // menu column (the menu's own Activity item is the bell), the name and Log out at its bottom. A phone has the bottom bar.
  // --shell-top is the height that bar takes (0 on a desktop), for pages that fill the window.
  // --shell-banner is the height of the banners above a page, so a page that fills the window still ends at its bottom edge.
  const banners = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = banners.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const o = new ResizeObserver(() => document.documentElement.style.setProperty('--shell-banner', `${el.offsetHeight}px`));
    o.observe(el);
    return () => o.disconnect();
  }, []);

  return (
    <div className="min-h-screen bg-page [--shell-top:calc(4rem+env(safe-area-inset-bottom))] md:[--shell-top:0px]">
      {/* ADR 0100: a phone has a bottom bar instead of a top bar: four places, and Menu for the rest, the shift and Log out. */}
      <div className="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-paper pb-[env(safe-area-inset-bottom)] md:hidden">
        {open && (
          <>
            <button type="button" aria-hidden tabIndex={-1} onClick={() => setOpen(false)} className="fixed inset-0 -z-10 bg-ink/30" />
            <div id="mobile-menu" className="side-theme absolute inset-x-0 bottom-full max-h-[calc(100dvh-7rem)] overflow-y-auto rounded-t-[20px] bg-side py-3">
              <Nav menu={menu} live={live} desk={desk} ops={ops} home={home} hideWork={data?.systemRole === 'SUPER_ADMIN'} onNavigate={() => setOpen(false)} />
              <ShiftCard onNavigate={() => setOpen(false)} />
              <div className="mt-2 flex items-center gap-2 px-3">
                <Link href="/account" onClick={() => setOpen(false)} className="flex min-w-0 flex-1 items-center gap-2 rounded-md px-2 py-1 text-sm font-semibold text-ink focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-accent-bar/35">
                  <Avatar name={user?.name ?? '?'} size="lg" />
                  <span className="truncate">{user?.name}</span>
                </Link>
                <Button variant="outline" size="sm" onClick={logOut}>
                  Log out
                </Button>
              </div>
            </div>
          </>
        )}
        <Nav
          menu={menu}
          live={live}
          desk={desk}
          ops={ops}
          home={home}
          hideWork={data?.systemRole === 'SUPER_ADMIN'}
          onNavigate={() => setOpen(false)}
          bar={
            <button type="button" aria-expanded={open} aria-controls="mobile-menu" onClick={() => setOpen((v) => !v)} className={cn(BAR_ITEM, open ? 'font-semibold text-link' : 'text-ink-2')}>
              <Menu aria-hidden strokeWidth={1.75} className="h-[22px] w-[22px]" />
              Menu
            </button>
          }
        />
      </div>
      <div className="flex">
        <aside
          className={cn(
            'side-theme sticky top-0 z-20 hidden h-dvh shrink-0 flex-col bg-side transition-[width] duration-200 ease-out md:flex',
            rail ? 'w-[72px]' : 'w-[250px]',
          )}
        >
          <div className={cn('flex shrink-0 items-center gap-2.5 px-5 pt-5 pb-3', rail && 'flex-col px-2')}>
            <Logo />
            {!rail && <span className="flex-1 font-display text-xl font-semibold text-ink">Portal</span>}
            {toggleButton}
          </div>
          <div className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto pt-1">
            <Nav menu={menu} live={live} desk={desk} ops={ops} home={home} hideWork={data?.systemRole === 'SUPER_ADMIN'} collapsed={rail} />
            <ShiftCard collapsed={rail} />
          </div>
          <div className={cn('flex shrink-0 items-center gap-1 py-3', rail ? 'flex-col px-2' : 'px-3')}>
            <Link
              href="/account"
              title={user?.name}
              aria-label={rail ? user?.name : undefined}
              className={cn(
                'flex min-w-0 items-center gap-2 rounded-[14px] text-sm font-semibold text-ink hover:bg-subtle hover:text-ink focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-accent-bar/35',
                rail ? 'justify-center p-1' : 'flex-1 px-2 py-1',
              )}
            >
              <Avatar name={user?.name ?? '?'} size="lg" />
              {!rail && <span className="truncate">{user?.name}</span>}
            </Link>
            <button
              type="button"
              aria-label="Log out"
              title="Log out"
              onClick={logOut}
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-md text-icon hover:bg-subtle hover:text-ink focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-accent-bar/35"
            >
              <LogOut aria-hidden strokeWidth={1.75} className="h-[18px] w-[18px]" />
            </button>
          </div>
        </aside>
        {/* Banners sit in the content column, so they never push the full-height sidebar (and Log out) off the screen. */}
        <div className="flex min-w-0 flex-1 flex-col pb-[var(--shell-top)]">
          <div ref={banners}>
            <PushPrompt />
            <BackupBanner name={user?.name} />
          </div>
          <main className={cn('min-w-0 flex-1', !wide && 'px-4 py-6 md:px-10 md:py-8')}>{children}</main>
        </div>
      </div>
      {askLogout && (
        <Dialog title="Log out and end your shift?" onClose={() => setAskLogout(false)}>
          <p className="text-sm text-ink-2">Logging out ends your shift and releases the profiles you hold, so nobody is answering them until someone takes them.</p>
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
