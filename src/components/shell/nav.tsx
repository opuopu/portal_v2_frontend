'use client';

import type { ReactNode } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Bell, CalendarDays, ClipboardList, FolderKanban, ListChecks, MessageCircle, MoreHorizontal, UserCheck, Users, type LucideIcon } from 'lucide-react';
import type { MenuKey } from '@/lib/auth/access';
import { useUrgentCount, useWorkBadge, useWorkCounts } from '@/components/notifications/unread';
import { useChatUnread } from '@/lib/realtime/chat-events';
import { CHAT_ENABLED } from '@/lib/env';
import { cn } from '@/lib/utils';
import { NavItem } from './nav-item';
import { LayoutDashboard } from 'lucide-react';
import type { HomeItem } from '@/lib/work/dashboard';

type Entry = { key: MenuKey | 'meetings' | 'activity' | 'live-profiles' | 'ops-desk' | 'dashboard'; label: string; href: string; icon: LucideIcon };
// T-322: the first item for the Super Admin ("Dashboard") and for a Sales lead or manager with no Ops desk ("Sales desk"); the shell passes `home`.
const HOME: Record<Exclude<HomeItem, null>, Entry> = {
  // ADR 0098: the Super Admin's company dashboard.
  company: { key: 'dashboard', label: 'Dashboard', href: '/dashboard', icon: LayoutDashboard },
  // T-324: Sales members and Leads: their own "My dashboard", first in the menu like the Operation one.
  mine: { key: 'dashboard', label: 'My dashboard', href: '/dashboard', icon: LayoutDashboard },
};
const ITEMS: Entry[] = [
  // ADR 0043: everyone has an Activity page, above My Work.
  { key: 'activity', label: 'Activity', href: '/activity', icon: Bell },
  { key: 'my-work', label: 'My Work', href: '/my-work', icon: ClipboardList },
  { key: 'meetings', label: 'Meetings', href: '/meetings', icon: CalendarDays },
  { key: 'issues', label: 'Issues', href: '/issues', icon: ListChecks },
  { key: 'projects', label: 'Projects', href: '/projects', icon: FolderKanban },
  { key: 'chat', label: 'Chat', href: '/chat', icon: MessageCircle },
  // T-284: only for people who lead a Sales team; the shell passes `live` from the canSeeLiveProfiles flag.
  { key: 'live-profiles', label: 'Live profiles', href: '/live-profiles', icon: UserCheck },
  // T-303: the Super Admin's "Ops desk". For Operation people it is "My dashboard" and moves to the top (T-323).
  { key: 'ops-desk', label: 'Ops desk', href: '/ops-desk', icon: LayoutDashboard },
  { key: 'team', label: 'Team', href: '/team', icon: Users },
  { key: 'more', label: 'More', href: '/more', icon: MoreHorizontal },
];

// T-323: the first item for everyone on the Operation side (member, Lead, backup, Manager). My tasks lives inside it.
const MY_DASHBOARD: Entry = { key: 'ops-desk', label: 'My dashboard', href: '/ops-desk', icon: LayoutDashboard };

/** The bottom bar's places, most used first; the first four this person has are shown. */
const BAR_ORDER: Entry['key'][] = ['dashboard', 'ops-desk', 'my-work', 'issues', 'activity', 'projects'];
export const BAR_ITEM =
  'flex min-w-0 flex-col items-center justify-center gap-1 rounded-md text-xs focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-accent-bar/35';

const GROUP_ONE = ['dashboard', 'activity', 'my-work', 'meetings', 'issues'];

/** The menu. An item the person may not use is left out, not greyed. Two groups with a thin divider; every item is a NavItem. */
export function Nav({
  menu,
  onNavigate,
  collapsed = false,
  live = false,
  desk = false,
  ops = false,
  home = null,
  hideWork = false,
  bar,
}: {
  menu: MenuKey[];
  onNavigate?: () => void;
  collapsed?: boolean;
  /** Show Live profiles (T-284). */
  live?: boolean;
  /** Show the desk entry (T-303, T-323): "My dashboard" first when `ops`, otherwise "Ops desk" in its old place. */
  desk?: boolean;
  /** T-323: an Operation person: the desk is "My dashboard" at the top, and My Work reads "My tickets". */
  ops?: boolean;
  /** Show Dashboard, Sales desk or the Sales My dashboard first (T-322, T-324). */
  home?: HomeItem;
  /** ADR 0098: the Super Admin has no My Work item. The page and links to a thread stay. */
  hideWork?: boolean;
  /** ADR 0100: the phone's bottom bar: up to four places used most, then this (the Menu button, which opens the full menu). */
  bar?: ReactNode;
}) {
  const pathname = usePathname() ?? '';
  const unread = useWorkBadge();
  const chatUnread = useChatUnread();
  const counts = useWorkCounts();
  // T-327: the Activity badge counts urgent notices only; normal updates are listed on the page, not counted here.
  const activity = useUrgentCount();
  // ADR 0052: no Chat entry while chat is hidden, whatever the server menu says.
  const first = desk && ops;
  // T-330 / ADR 0069 §3: for Sales, My Work is the Requests from Operation box and Issues the Client issues box (the
  // same server query as My dashboard), so a member who holds no profile sees 0.
  // T-333 / ADR 0070: requestsFromOps is now the Sales "Waiting on me" thread count.
  const sales = !ops ? (counts?.sales ?? null) : null;
  // T-333: My Work reads "My tickets" for Operation and for Sales (a Sales home item, or the Sales counts).
  const ticketsLabel = ops || home === 'mine' || !!sales;
  const rest = ITEMS.filter(
    (i) => !(hideWork && i.key === 'my-work') && (i.key !== 'chat' || CHAT_ENABLED) && (i.key === 'activity' || (i.key === 'live-profiles' ? live : i.key === 'ops-desk' ? desk && !ops : i.key === 'meetings' ? menu.includes('my-work') : menu.includes(i.key as MenuKey))),
  );
  // 2026-12-14: My Work reads "Projects" (its list is every project thread); "My projects" when the Projects page is
  // also in the menu, so two items never share a name.
  const workLabel = rest.some((i) => i.key === 'projects') ? 'My projects' : 'Projects';
  const items = rest.map((i) => (ticketsLabel && i.key === 'my-work' ? { ...i, label: workLabel } : i));
  const shown = [...(first ? [MY_DASHBOARD] : []), ...(home ? [HOME[home]] : []), ...items];
  const groupOne = first ? [...GROUP_ONE, 'ops-desk'] : GROUP_ONE;
  const countOf = (k: Entry['key']) =>
    k === 'activity'
      ? activity
      : k === 'chat'
        ? chatUnread
        : k === 'my-work'
          ? ops && typeof counts?.myTickets === 'number'
            ? counts.myTickets
            : sales
              ? sales.requestsFromOps
              : (counts?.myWork ?? unread)
          : k === 'meetings'
            ? (counts?.meetings ?? 0)
            : k === 'issues'
              ? sales
                ? sales.clientIssues
                : (counts?.issues ?? 0)
              : 0;
  const labelOf = (k: Entry['key'], n: number) =>
    k === 'chat' ? `${n} unread messages` : k === 'activity' ? `${n} urgent` : k === 'meetings' ? `${n} upcoming` : k === 'issues' ? `${n} open` : `${n} waiting`;
  const item = (i: Entry) => {
    const n = countOf(i.key);
    return (
      <li key={i.key}>
        <NavItem
          href={i.href}
          label={i.label}
          icon={i.icon}
          active={pathname === i.href || pathname.startsWith(i.href + '/')}
          count={n}
          countLabel={labelOf(i.key, n)}
          collapsed={collapsed}
          onNavigate={onNavigate}
        />
      </li>
    );
  };
  if (bar) {
    const most = BAR_ORDER.flatMap((k) => shown.filter((i) => i.key === k)).slice(0, 4);
    return (
      <nav aria-label="Bottom bar" className="mx-auto grid h-16 max-w-lg auto-cols-fr grid-flow-col px-1">
        {most.map((i) => {
          const n = countOf(i.key);
          const on = pathname === i.href || pathname.startsWith(i.href + '/');
          return (
            <Link key={i.key} href={i.href} onClick={onNavigate} aria-current={on ? 'page' : undefined} className={cn(BAR_ITEM, on ? 'font-semibold text-link' : 'text-ink-2')}>
              <span className="relative">
                <i.icon aria-hidden strokeWidth={1.75} className="h-[22px] w-[22px]" />
                {n > 0 && (
                  <span aria-label={labelOf(i.key, n)} className="absolute -top-2 left-3 min-w-5 rounded-full bg-sun px-1 text-center text-[11px] leading-5 font-bold text-sun-ink">
                    {n > 99 ? '99+' : n}
                  </span>
                )}
              </span>
              <span className="max-w-full truncate">{i.key === 'dashboard' || (i.key === 'ops-desk' && ops) ? 'Home' : i.label}</span>
            </Link>
          );
        })}
        {bar}
      </nav>
    );
  }
  const one = shown.filter((i) => groupOne.includes(i.key));
  const two = shown.filter((i) => !groupOne.includes(i.key));
  return (
    <nav aria-label="Main" className="px-3">
      <ul className="flex flex-col gap-1">{one.map(item)}</ul>
      {one.length > 0 && two.length > 0 && (collapsed ? <hr className="mx-1 my-2 border-line" /> : <p className="px-3.5 pt-4 pb-1 text-sm text-side-muted">{two.length > 1 ? 'Manage' : 'Also'}</p>)}
      <ul className="flex flex-col gap-1">{two.map(item)}</ul>
    </nav>
  );
}
