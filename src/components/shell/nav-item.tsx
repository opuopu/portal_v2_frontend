'use client';

import Link from 'next/link';
import type { LucideIcon } from 'lucide-react';
import { cn } from '@/lib/utils';

/** The one menu item. Every entry in the main menu uses it, so size, spacing and the active pill cannot drift apart. */
export function NavItem({
  href,
  label,
  icon: Icon,
  active,
  count = 0,
  countLabel,
  collapsed = false,
  onNavigate,
}: {
  href: string;
  label: string;
  icon: LucideIcon;
  active: boolean;
  count?: number;
  countLabel?: string;
  collapsed?: boolean;
  onNavigate?: () => void;
}) {
  return (
    <Link
      href={href}
      onClick={onNavigate}
      aria-current={active ? 'page' : undefined}
      title={collapsed ? label : undefined}
      className={cn(
        'relative flex h-9 w-full items-center rounded-[10px] text-[13px] focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-accent-bar/35',
        collapsed ? 'justify-center px-0' : 'gap-3 px-2.5',
        'group', active ? 'bg-side-active font-semibold text-side-text' : 'font-medium text-side-muted hover:bg-side-box hover:text-side-text',
      )}
    >
      <Icon aria-hidden strokeWidth={1.75} className={cn('h-[18px] w-[18px] shrink-0', !active && 'text-side-muted group-hover:text-side-text')} />
      <span className={cn('min-w-0 flex-1 truncate', collapsed && 'sr-only')}>{label}</span>
      {count > 0 && (
        <span
          aria-label={countLabel}
          className={cn(
            // T-336: menu badges are pills in the "waiting on me" orange with white text.
            'rounded-full bg-mine-text px-1.5 text-[11px] font-bold text-white',
            collapsed ? 'absolute top-0.5 right-1 min-w-4 text-center text-[10px] leading-4' : 'ml-auto',
          )}
        >
          {count > 99 ? '99+' : count}
        </span>
      )}
    </Link>
  );
}
