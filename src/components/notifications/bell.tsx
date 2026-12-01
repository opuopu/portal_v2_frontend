'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { Bell } from 'lucide-react';
import { BELL_LIMIT } from '@/lib/notifications/activity';
import { useUnreadCount } from './unread';
import { NotificationList } from './notification-list';

/** The bell in the header: the unread count, and the notification list in a flat panel. */
export function NotificationBell() {
  const unread = useUnreadCount();
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => {
      if (box.current && !box.current.contains(e.target as Node)) setOpen(false);
    };
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', away);
    document.addEventListener('keydown', esc);
    return () => {
      document.removeEventListener('mousedown', away);
      document.removeEventListener('keydown', esc);
    };
  }, [open]);

  return (
    <div ref={box} className="relative">
      <button
        type="button"
        aria-label={unread > 0 ? `Notifications, ${unread} unread` : 'Notifications'}
        aria-expanded={open}
        className="relative flex h-9 w-9 items-center justify-center rounded-lg text-ink-2 hover:bg-subtle focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-accent-bar/35"
        onClick={() => setOpen((v) => !v)}
      >
        <Bell aria-hidden className="h-5 w-5" />
        {unread > 0 && <span className="absolute top-0 right-0 min-w-4 rounded-full bg-accent-bar px-1 text-center text-[10px] leading-4 font-medium text-white">{unread > 99 ? '99+' : unread}</span>}
      </button>
      {open && (
        <div role="dialog" aria-label="Notifications" className="fixed top-14 right-2 left-2 z-20 max-h-[70vh] overflow-y-auto rounded-xl border border-line bg-paper p-4 shadow-md sm:absolute sm:top-full sm:left-auto sm:mt-2 sm:w-[420px]">
          <NotificationList
            heading={<h2>Notifications</h2>}
            limit={BELL_LIMIT}
            onOpen={() => setOpen(false)}
            footer={
              <Link href="/activity" className="block text-center text-sm font-medium text-brand underline-offset-4 hover:underline" onClick={() => setOpen(false)}>
                See all activity
              </Link>
            }
          />
        </div>
      )}
    </div>
  );
}
