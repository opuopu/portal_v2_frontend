'use client';

import { usePathname } from 'next/navigation';
import { Bell, CalendarDays, ClipboardList, FolderKanban, ListChecks, MessageCircle, MoreHorizontal, UserCheck, Users, type LucideIcon } from 'lucide-react';
import type { MenuKey } from '@/lib/auth/access';
import { useUnreadCount, useWorkBadge, useWorkCounts } from '@/components/notifications/unread';
import { useChatUnread } from '@/lib/realtime/chat-events';
import { CHAT_ENABLED } from '@/lib/env';
import { NavItem } from './nav-item';
import { ListTodo } from 'lucide-react';
import { LayoutDashboard } from 'lucide-react';

type Entry = { key: MenuKey | 'meetings' | 'activity' | 'live-profiles' | 'my-tasks' | 'ops-desk'; label: string; href: string; icon: LucideIcon };
const ITEMS: Entry[] = [
  // ADR 0043: everyone has an Activity page, above My Work.
  { key: 'activity', label: 'Activity', href: '/activity', icon: Bell },
  { key: 'my-work', label: 'My Work', href: '/my-work', icon: ClipboardList },
  // T-302: only for people in an Operation team; the shell passes `tasks`.
  { key: 'my-tasks', label: 'My tasks', href: '/my-tasks', icon: ListTodo },
  { key: 'meetings', label: 'Meetings', href: '/meetings', icon: CalendarDays },
  { key: 'issues', label: 'Issues', href: '/issues', icon: ListChecks },
  { key: 'projects', label: 'Projects', href: '/projects', icon: FolderKanban },
  { key: 'chat', label: 'Chat', href: '/chat', icon: MessageCircle },
  // T-284: only for people who lead a Sales team; the shell passes `live` from the canSeeLiveProfiles flag.
  { key: 'live-profiles', label: 'Live profiles', href: '/live-profiles', icon: UserCheck },
  // T-303: only for an Ops Lead, the backup standing in and Operation Managers; the shell passes `desk`.
  { key: 'ops-desk', label: 'Ops desk', href: '/ops-desk', icon: LayoutDashboard },
  { key: 'team', label: 'Team', href: '/team', icon: Users },
  { key: 'more', label: 'More', href: '/more', icon: MoreHorizontal },
];

const GROUP_ONE = ['activity', 'my-work', 'my-tasks', 'meetings', 'issues'];

/** The menu. An item the person may not use is left out, not greyed. Two groups with a thin divider; every item is a NavItem. */
export function Nav({ menu, onNavigate, collapsed = false, live = false, tasks = false, desk = false }: { menu: MenuKey[]; onNavigate?: () => void; collapsed?: boolean; /** Show Live profiles (T-284). */ live?: boolean; /** Show My tasks (T-302). */ tasks?: boolean; /** Show Ops desk (T-303). */ desk?: boolean }) {
  const pathname = usePathname() ?? '';
  const unread = useWorkBadge();
  const chatUnread = useChatUnread();
  const counts = useWorkCounts();
  const activity = useUnreadCount();
  // ADR 0052: no Chat entry while chat is hidden, whatever the server menu says.
  const shown = ITEMS.filter(
    (i) => (i.key !== 'chat' || CHAT_ENABLED) && (i.key === 'activity' || (i.key === 'live-profiles' ? live : i.key === 'my-tasks' ? tasks : i.key === 'ops-desk' ? desk : i.key === 'meetings' ? menu.includes('my-work') : menu.includes(i.key))),
  );
  const countOf = (k: Entry['key']) =>
    k === 'activity' ? activity : k === 'chat' ? chatUnread : k === 'my-work' ? (counts?.myWork ?? unread) : k === 'meetings' ? (counts?.meetings ?? 0) : k === 'issues' ? (counts?.issues ?? 0) : 0;
  const labelOf = (k: Entry['key'], n: number) =>
    k === 'chat' ? `${n} unread messages` : k === 'activity' ? `${n} unread` : k === 'meetings' ? `${n} upcoming` : k === 'issues' ? `${n} open` : `${n} waiting`;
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
  const one = shown.filter((i) => GROUP_ONE.includes(i.key));
  const two = shown.filter((i) => !GROUP_ONE.includes(i.key));
  return (
    <nav aria-label="Main" className="px-3">
      <ul className="flex flex-col gap-1">{one.map(item)}</ul>
      {one.length > 0 && two.length > 0 && <hr className="my-3 border-line" />}
      <ul className="flex flex-col gap-1">{two.map(item)}</ul>
    </nav>
  );
}
