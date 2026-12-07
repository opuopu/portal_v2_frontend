'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { PanelLeftClose, PanelLeftOpen } from 'lucide-react';
import { useState, useSyncExternalStore } from 'react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { seesMyTasks, seesOpsDesk, useAccess } from '@/lib/auth/access';
import { useSession } from '@/lib/auth/session';
import { NotificationBell } from '@/components/notifications/bell';
import { PushPrompt } from '@/components/notifications/push-prompt';
import { ShiftCard } from '@/components/shifts/shift-card';
import { BackupBanner } from '@/components/team/ops-backup';
import { maySeeLiveProfiles } from '@/lib/shifts';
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
  const { data } = useAccess();
  const [open, setOpen] = useState(false);
  const menu = data?.menu ?? [];
  // T-284: Live profiles is shown only to people the access payload marks with canSeeLiveProfiles.
  const live = maySeeLiveProfiles(data);
  // T-302, T-303: My tasks and Ops desk follow the isOpsMember and canUseOpsDesk flags (the routes' own checks).
  const tasks = seesMyTasks(data);
  const desk = seesOpsDesk(data);
  // Chat and My Work use the whole window, like WhatsApp Web. The menu column can be switched off on a desktop.
  const path = usePathname() ?? '';
  const wide = path.startsWith('/chat') || path.startsWith('/my-work');
  const key = navKey(user?.id);
  const pref = useSyncExternalStore(subscribeNav, () => readNav(key), () => '');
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

  return (
    <div className="min-h-screen bg-surface">
      <header className="sticky top-0 z-10 flex h-14 items-center justify-between border-b border-line bg-paper pr-5 pl-3 md:pr-8">
        <div className="flex items-center gap-3">
          <Button
            variant="ghost"
            size="sm"
            className="md:hidden"
            aria-expanded={open}
            aria-controls="mobile-menu"
            onClick={() => setOpen((v) => !v)}
          >
            Menu
          </Button>
          <button
            type="button"
            aria-label={rail ? 'Expand menu' : 'Collapse menu'}
            aria-pressed={rail}
            title={rail ? 'Expand menu' : 'Collapse menu'}
            className="hidden h-[26px] w-[26px] items-center justify-center rounded-md text-ink-2 hover:bg-subtle focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-accent-bar/35 md:flex"
            onClick={toggleNav}
          >
            {rail ? <PanelLeftOpen aria-hidden strokeWidth={1.75} className="h-[18px] w-[18px]" /> : <PanelLeftClose aria-hidden strokeWidth={1.75} className="h-[18px] w-[18px]" />}
          </button>
          <span className="text-base font-semibold">Portal</span>
        </div>
        <div className="flex items-center gap-3">
          <NotificationBell />
          <Link href="/account" className="hidden text-sm text-ink-2 underline-offset-4 hover:underline sm:inline">
            {user?.name}
          </Link>
          <Button variant="outline" size="sm" onClick={() => void logout()}>
            Log out
          </Button>
        </div>
      </header>
      <PushPrompt />
      <BackupBanner name={user?.name} />
      {open && (
        <div id="mobile-menu" className="border-b border-line md:hidden">
          <Nav menu={menu} live={live} tasks={tasks} desk={desk} onNavigate={() => setOpen(false)} />
          <div className="pb-3">
            <ShiftCard onNavigate={() => setOpen(false)} />
          </div>
        </div>
      )}
      <div className="flex">
        <aside
          className={cn(
            'sticky top-14 hidden h-[calc(100dvh-3.5rem)] shrink-0 overflow-x-hidden overflow-y-auto border-r border-line bg-paper pt-4 transition-[width] duration-200 ease-out md:block',
            rail ? 'w-16' : 'w-[232px]',
          )}
        >
          <Nav menu={menu} live={live} tasks={tasks} desk={desk} collapsed={rail} />
          <ShiftCard collapsed={rail} />
        </aside>
        <main className={cn('min-w-0 flex-1', !wide && 'px-5 py-8 md:px-8')}>{children}</main>
      </div>
    </div>
  );
}
