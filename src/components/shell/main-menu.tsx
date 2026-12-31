'use client';

import { Fragment, useState, useSyncExternalStore } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { CalendarDays, ChevronDown, CircleAlert, ClipboardCheck, Clock, LayoutDashboard, MessageCircle, MessageSquare, Package, Send, Settings, UserRound, Users, type LucideIcon } from 'lucide-react';
import { useWorkCounts } from '@/components/notifications/unread';
import { useAccess } from '@/lib/auth/access';
import { CHATS_HREF, useDcMe, useDcUnreadLive, type DcMe } from '@/lib/direct-clients/chat-api';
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
const QUALITY_CHECK: Entry = { label: 'Quality check', href: '/quality-check', icon: ClipboardCheck };
const MY_SHIFT: Entry = { label: 'My shift', href: '/my-shift', icon: Clock };
const SETTINGS: Entry = { label: 'Settings', href: '/settings', icon: Settings };
/** ADR 0112: a Leader's or Manager's own people and teams. The Super Admin has them in Settings. */
/** ADR 0125: the one BDT updates page for BDT, the Super Admin and Sales. */
const BDT_UPDATES: Entry = { label: 'BDT updates', href: '/bdt', icon: Send };
const PEOPLE: Entry = { label: 'People', href: '/people', icon: Users };

/** ADR 0102: each role's menu, in this order. Someone with no team yet has only the dashboard, which says so. */
const MENU: Record<FlowRole, Entry[]> = {
  SUPER_ADMIN: [DASHBOARD, ORDERS, MESSAGES, ISSUES, MEETINGS, BDT_UPDATES, PROFILES, SETTINGS],
  VIEWER: [DASHBOARD, ORDERS, MESSAGES, ISSUES, MEETINGS],
  OPS_MANAGER: [DASHBOARD, ORDERS, MESSAGES, ISSUES, MEETINGS],
  OPS_LEADER: [{ ...DASHBOARD, label: 'My team' }, QUALITY_CHECK, ORDERS, MESSAGES, ISSUES, MEETINGS],
  OPS_MEMBER: [{ ...DASHBOARD, label: 'My work' }, ORDERS, MESSAGES, ISSUES, MEETINGS],
  SALES_MEMBER: [DASHBOARD, MY_SHIFT, ORDERS, MESSAGES, BDT_UPDATES, ISSUES, MEETINGS],
  SALES_LEADER: [DASHBOARD, MY_SHIFT, ORDERS, MESSAGES, BDT_UPDATES, ISSUES, MEETINGS, PROFILES],
  // ADR 0124, 0125: BDT has only BDT updates (and Profiles with profile access); the old Orders and Messages screens are gone for them.
  BDT: [BDT_UPDATES],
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

/** ADR 0140: the Direct Clients group, or for Operations members one item with its own unread count. */
function DirectClients({ me, pathname, onNavigate }: { me: DcMe; pathname: string; onNavigate?: () => void }) {
  const { nav, unread } = me;
  const at = (href: string) => pathname === href || pathname.startsWith(`${href}/`);
  const badge = { count: unread, countLabel: `${unread} unread from direct clients` };
  if (nav.topLevelTab) return <MenuItem label="Direct Clients" href={CHATS_HREF} icon={MessageCircle} active={at(CHATS_HREF)} onNavigate={onNavigate} {...badge} />;
  const items = [
    { on: nav.chats, label: 'Chats', href: CHATS_HREF },
    { on: nav.clients, label: 'Clients', href: '/direct-clients/clients' },
    { on: nav.automation, label: 'Automation', href: '/direct-clients/automation' },
    { on: nav.access, label: 'Access', href: '/direct-clients/access' },
  ].filter((i) => i.on);
  if (items.length === 0) return null;
  const inside = pathname.startsWith('/direct-clients');
  // The key resets a click made inside or outside Direct Clients when the person crosses that line.
  return <DirectClientsGroup key={inside ? 'in' : 'out'} items={items} unread={unread} badgeLabel={badge.countLabel} inside={inside} at={at} onNavigate={onNavigate} />;
}

const DC_OPEN_KEY = 'dc-menu-open';
const subscribeStorage = (onChange: () => void) => {
  window.addEventListener('storage', onChange);
  return () => window.removeEventListener('storage', onChange);
};

/** Opens and closes like a folder; open on a Direct Clients page, otherwise as the person last left it. */
function DirectClientsGroup({ items, unread, badgeLabel, inside, at, onNavigate }: { items: { label: string; href: string }[]; unread: number; badgeLabel: string; inside: boolean; at: (href: string) => boolean; onNavigate?: () => void }) {
  const stored = useSyncExternalStore(subscribeStorage, () => window.localStorage.getItem(DC_OPEN_KEY) === '1', () => false);
  const [clicked, setClicked] = useState<boolean | null>(null);
  const open = clicked ?? (inside || stored);
  const toggle = () => {
    window.localStorage.setItem(DC_OPEN_KEY, open ? '0' : '1');
    setClicked(!open);
  };
  return (
    <>
      <button
        type="button"
        onClick={toggle}
        aria-expanded={open}
        aria-controls="direct-clients-menu"
        className={cn(
          'flex min-h-[42px] w-full items-center gap-[11px] rounded-md px-3 text-left text-sm font-medium focus-visible:outline-[3px] focus-visible:outline-amber',
          inside || open ? 'bg-side-box text-side-active' : 'text-side-text hover:bg-side-box hover:text-side-active',
        )}
      >
        <MessageCircle aria-hidden strokeWidth={1.8} className="h-[18px] w-[18px] shrink-0" />
        <span className="min-w-0 flex-1 truncate">Direct Clients</span>
        {!open && unread > 0 && (
          <span aria-label={badgeLabel} className="min-w-[21px] rounded-full bg-amber px-1.5 py-px text-center text-[12px] font-semibold text-amber-ink">
            {unread > 99 ? '99+' : unread}
          </span>
        )}
        <ChevronDown aria-hidden strokeWidth={1.8} className={cn('h-4 w-4 shrink-0 transition-transform duration-150', open && 'rotate-180')} />
      </button>
      {open && (
        <ul id="direct-clients-menu" aria-label="Direct Clients" className="mt-1 ml-5 grid gap-[3px] border-l border-side-line pl-2">
          {items.map((i) => (
            <li key={i.href}>
              <Link
                href={i.href}
                onClick={onNavigate}
                aria-current={at(i.href) ? 'page' : undefined}
                className={cn('flex min-h-10 items-center gap-2 rounded-md px-3 text-sm font-medium focus-visible:outline-[3px] focus-visible:outline-amber', at(i.href) ? 'bg-side-active text-pine' : 'text-side-text hover:bg-side-box hover:text-side-active')}
              >
                <span className="min-w-0 flex-1 truncate">{i.label}</span>
                {i.href === CHATS_HREF && unread > 0 && (
                  <span aria-label={badgeLabel} className="min-w-[21px] rounded-full bg-amber px-1.5 py-px text-center text-[12px] font-semibold text-amber-ink">
                    {unread > 99 ? '99+' : unread}
                  </span>
                )}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

export function MainMenu({ role, onNavigate }: { role: FlowRole; onNavigate?: () => void }) {
  const pathname = usePathname() ?? '';
  const counts = useWorkCounts();
  const access = useAccess();
  const caps = access.data?.capabilities;
  const direct = useDcMe().data;
  useDcUnreadLive();
  const showDirect = Boolean(direct && (direct.nav.topLevelTab || direct.nav.chats || direct.nav.clients || direct.nav.automation || direct.nav.access));
  // ADR 0122: a BDT member with profile access manages profiles too.
  const base = role === 'BDT' && caps?.canManageProfiles ? [...MENU[role], PROFILES] : MENU[role];
  // A Manager who is also a team's Lead gets the Lead's Quality check too, right after the dashboard.
  const managerLeads = role === 'OPS_MANAGER' && caps?.isTeamLead === true;
  // The same answer the Leader's dashboard reads, so the pill and the page agree.
  const overview = useOverview({ enabled: role === 'OPS_LEADER' || managerLeads });
  // isTeamLead counts any team; the overview names the Operation teams they head, so a Sales team alone adds nothing.
  const showQc = managerLeads && (overview.data ? !!overview.data.lead : true);
  const withQc = showQc ? [base[0], QUALITY_CHECK, ...base.slice(1)] : base;
  const entries = role !== 'SUPER_ADMIN' && caps?.canManagePeople ? [...withQc, PEOPLE] : withQc;
  const countOf: Record<string, { n: number; words: string }> = {
    // A Manager's Quality check page is wider than the teams they head, so it gets no number there.
    ...(managerLeads ? {} : { [QUALITY_CHECK.href]: { n: overview.data?.counts?.inQc ?? 0, words: 'waiting for you' } }),
    // The same numbers as the Open tab of Issues and the meetings of today.
    [ISSUES.href]: { n: counts?.openIssues ?? 0, words: 'open' },
    // Every unread message: the number above the list in Messages.
    [MESSAGES.href]: { n: counts?.unreadMessages ?? 0, words: 'unread' },
    // ADR 0125: WIP updates for the profiles this person holds.
    [BDT_UPDATES.href]: { n: counts?.bdtToSend ?? 0, words: 'to send' },
    [MEETINGS.href]: { n: counts?.meetingsToday ?? 0, words: 'today' },
  };
  return (
    <nav aria-label="Main" className="min-h-0 flex-1">
      <ul className="grid content-start gap-[3px]">
        {entries.map((i, n) => {
          const count = countOf[i.href];
          // Right under Messages; for a menu without Messages, at the end.
          const after = entries.includes(MESSAGES) ? i === MESSAGES : n === entries.length - 1;
          return (
            <Fragment key={i.href}>
              <li>
                <MenuItem {...i} active={pathname === i.href || pathname.startsWith(`${i.href}/`)} count={count?.n} countLabel={count && `${count.n} ${count.words}`} onNavigate={onNavigate} />
              </li>
              {showDirect && after && direct && (
                <li>
                  <DirectClients me={direct} pathname={pathname} onNavigate={onNavigate} />
                </li>
              )}
            </Fragment>
          );
        })}
      </ul>
    </nav>
  );
}
