'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Briefcase, CalendarDays, CircleAlert, ClipboardCheck, Clock, History, LayoutDashboard, MessageSquare, Package, Send, Settings, UserRound, Users, type LucideIcon } from 'lucide-react';
import { useWorkCounts } from '@/components/notifications/unread';
import { useAccess } from '@/lib/auth/access';
import { useOverview } from '@/lib/flow/api';
import type { FlowRole } from '@/lib/flow/types';
import { cn } from '@/lib/utils';

type Entry = { label: string; href: string; icon: LucideIcon };

const DASHBOARD: Entry = { label: 'Dashboard', href: '/dashboard', icon: LayoutDashboard };
const ORDERS: Entry = { label: 'Orders', href: '/orders', icon: Package };
const MESSAGES: Entry = { label: 'Messages', href: '/messages', icon: MessageSquare };
const ISSUES: Entry = { label: 'Issues', href: '/issues', icon: CircleAlert };
const MEETINGS: Entry = { label: 'Meetings', href: '/meetings', icon: CalendarDays };
const PROFILES: Entry = { label: 'Profiles', href: '/profiles', icon: UserRound };
const BDT_LOG: Entry = { label: 'BDT', href: '/bdt', icon: Briefcase };
const QUALITY_CHECK: Entry = { label: 'Quality check', href: '/quality-check', icon: ClipboardCheck };
const MY_SHIFT: Entry = { label: 'My shift', href: '/my-shift', icon: Clock };
const SETTINGS: Entry = { label: 'Settings', href: '/settings', icon: Settings };
/** ADR 0112: a Leader's or Manager's own people and teams. The Super Admin has them in Settings. */
/** ADR 0123: BDT sends one-way updates instead of working in order threads. */
const SEND_UPDATE: Entry = { label: 'Send update', href: '/send-update', icon: Send };
const MY_UPDATES: Entry = { label: 'My updates', href: '/my-updates', icon: History };
const PEOPLE: Entry = { label: 'People', href: '/people', icon: Users };

/** ADR 0102: each role's menu, in this order. Someone with no team yet has only the dashboard, which says so. */
const MENU: Record<FlowRole, Entry[]> = {
  SUPER_ADMIN: [DASHBOARD, ORDERS, MESSAGES, ISSUES, MEETINGS, BDT_LOG, PROFILES, SETTINGS],
  VIEWER: [DASHBOARD, ORDERS, MESSAGES, ISSUES, MEETINGS],
  OPS_MANAGER: [DASHBOARD, ORDERS, MESSAGES, ISSUES, MEETINGS],
  OPS_LEADER: [{ ...DASHBOARD, label: 'My team' }, QUALITY_CHECK, ORDERS, MESSAGES, ISSUES, MEETINGS],
  OPS_MEMBER: [{ ...DASHBOARD, label: 'My work' }, ORDERS, MESSAGES, ISSUES, MEETINGS],
  SALES_MEMBER: [DASHBOARD, MY_SHIFT, ORDERS, MESSAGES, ISSUES, MEETINGS],
  SALES_LEADER: [DASHBOARD, MY_SHIFT, ORDERS, MESSAGES, ISSUES, MEETINGS, PROFILES],
  // ADR 0123: BDT sends updates and sees its own; the old Orders and Messages screens are gone for them.
  BDT: [SEND_UPDATE, MY_UPDATES],
  NONE: [DASHBOARD],
};

/** The one menu item: white with green text when it is the current page, an amber pill for what needs you. */
function MenuItem({ href, label, icon: Icon, active, count = 0, countLabel, onNavigate }: { href: string; label: string; icon: LucideIcon; active: boolean; count?: number; countLabel?: string; onNavigate?: () => void }) {
  return (
    <Link
      href={href}
      onClick={onNavigate}
      aria-current={active ? 'page' : undefined}
      className={cn(
        'flex min-h-[42px] items-center gap-[11px] rounded-md px-3 text-sm font-medium focus-visible:outline-[3px] focus-visible:outline-amber',
        active ? 'bg-side-active text-pine' : 'text-side-text hover:bg-side-box hover:text-side-active',
      )}
    >
      <Icon aria-hidden strokeWidth={1.8} className="h-[18px] w-[18px] shrink-0" />
      <span className="min-w-0 flex-1 truncate">{label}</span>
      {count > 0 && (
        <span aria-label={countLabel} className="min-w-[21px] rounded-full bg-amber px-1.5 py-px text-center text-[12px] font-semibold text-amber-ink">
          {count > 99 ? '99+' : count}
        </span>
      )}
    </Link>
  );
}

export function MainMenu({ role, onNavigate }: { role: FlowRole; onNavigate?: () => void }) {
  const pathname = usePathname() ?? '';
  const counts = useWorkCounts();
  const access = useAccess();
  const caps = access.data?.capabilities;
  // ADR 0122: a BDT member with profile access manages profiles too.
  const base = role === 'BDT' && caps?.canManageProfiles ? [...MENU[role], PROFILES] : MENU[role];
  const entries = role !== 'SUPER_ADMIN' && caps?.canManagePeople ? [...base, PEOPLE] : base;
  // The same answer the Leader's dashboard reads, so the pill and the page agree.
  const overview = useOverview({ enabled: role === 'OPS_LEADER' });
  const countOf: Record<string, { n: number; words: string }> = {
    [QUALITY_CHECK.href]: { n: overview.data?.counts?.inQc ?? 0, words: 'waiting for you' },
    // The same numbers as the Open tab of Issues and the meetings of today.
    [ISSUES.href]: { n: counts?.openIssues ?? 0, words: 'open' },
    // Every unread message: the number above the list in Messages.
    // ADR 0123: plus the BDT updates waiting for this person to send.
    [MESSAGES.href]: { n: (counts?.unreadMessages ?? 0) + (counts?.bdtToSend ?? 0), words: counts?.bdtToSend ? 'unread or to send' : 'unread' },
    [MEETINGS.href]: { n: counts?.meetingsToday ?? 0, words: 'today' },
  };
  return (
    <nav aria-label="Main" className="min-h-0 flex-1">
      <ul className="grid content-start gap-[3px]">
        {entries.map((i) => {
          const count = countOf[i.href];
          return (
            <li key={i.href}>
              <MenuItem {...i} active={pathname === i.href || pathname.startsWith(`${i.href}/`)} count={count?.n} countLabel={count && `${count.n} ${count.words}`} onNavigate={onNavigate} />
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
