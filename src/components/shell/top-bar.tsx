'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Bell, Clock, Menu, Search } from 'lucide-react';
import { useState, type Ref } from 'react';
import { useUnreadCount } from '@/components/notifications/unread';
import { Input } from '@/components/ui/input';
import { isSales } from '@/lib/flow/role';
import type { FlowRole } from '@/lib/flow/types';
import { clock, useShiftGate } from '@/lib/shifts';

const focus = 'focus-visible:outline-[3px] focus-visible:outline-amber';

/** The Sales person's shift. Opens My shift. */
function ShiftPill() {
  const { data } = useShiftGate();
  if (!data) return null;
  const s = data.session;
  return (
    <Link href="/my-shift" className={`hidden items-center gap-[7px] rounded-full bg-mint px-3.5 py-[5px] font-medium whitespace-nowrap text-pine min-[861px]:inline-flex ${focus}`}>
      <Clock aria-hidden strokeWidth={1.8} className="h-[18px] w-[18px]" />
      {s ? `${s.shiftName} until ${clock(s.plannedEndAt)}` : 'Not on shift'}
    </Link>
  );
}

/** The notifications, with how many are unread. */
export function BellLink() {
  const unread = useUnreadCount();
  return (
    <Link href="/activity" aria-label={unread > 0 ? `Notifications, ${unread} unread` : 'Notifications'} className={`relative grid h-[42px] w-[42px] shrink-0 place-items-center rounded-md hover:bg-subtle ${focus}`}>
      <Bell aria-hidden strokeWidth={1.8} className="h-5 w-5" />
      {unread > 0 && (
        <span aria-hidden className="absolute top-0.5 right-0 min-w-[19px] rounded-full bg-amber px-1 text-center text-[11px] leading-[19px] font-semibold text-amber-ink">
          {unread > 99 ? '99+' : unread}
        </span>
      )}
    </Link>
  );
}

/** Order search, the shift (Sales) and the bell. On a phone also the button that opens the menu. */
export function TopBar({ role, menuOpen, onMenu, menuButton }: { role: FlowRole; menuOpen: boolean; onMenu: () => void; menuButton: Ref<HTMLButtonElement> }) {
  const router = useRouter();
  const [q, setQ] = useState('');
  const searches = role !== 'BDT' && role !== 'NONE';
  return (
    <header className="sticky top-0 z-20 flex h-[var(--shell-top)] items-center gap-2 border-b border-line bg-page px-3.5 min-[861px]:gap-3.5 min-[861px]:px-8">
      <button
        ref={menuButton}
        type="button"
        aria-label="Menu"
        aria-expanded={menuOpen}
        aria-controls="main-menu"
        onClick={onMenu}
        className={`grid h-[42px] w-[42px] shrink-0 place-items-center rounded-md min-[861px]:hidden ${focus}`}
      >
        <Menu aria-hidden strokeWidth={1.8} className="h-6 w-6" />
      </button>
      {searches && (
        <form
          role="search"
          className="relative min-w-0 max-w-[520px] flex-1"
          onSubmit={(e) => {
            e.preventDefault();
            const term = q.trim();
            router.push(term ? `/orders?q=${encodeURIComponent(term)}` : '/orders');
          }}
        >
          <Search aria-hidden strokeWidth={1.8} className="pointer-events-none absolute top-1/2 left-[13px] h-[18px] w-[18px] -translate-y-1/2 text-ink-2" />
          <Input type="search" aria-label="Search orders" placeholder="Search orders" value={q} onChange={(e) => setQ(e.target.value)} className="pl-10" />
        </form>
      )}
      <div className="ml-auto flex items-center gap-2">
        {isSales(role) && <ShiftPill />}
        <BellLink />
      </div>
    </header>
  );
}
