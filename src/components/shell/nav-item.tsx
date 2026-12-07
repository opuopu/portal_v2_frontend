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
        'relative flex h-9 w-full items-center rounded-lg text-sm focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-accent-bar/35',
        collapsed ? 'justify-center px-0' : 'gap-3 px-1',
        active ? 'bg-brand-soft font-semibold text-brand' : 'font-medium text-ink-2 hover:bg-subtle hover:text-ink',
      )}
    >
      <Icon aria-hidden strokeWidth={1.75} className="h-[18px] w-[18px] shrink-0" />
      <span className={cn('min-w-0 flex-1 truncate', collapsed && 'sr-only')}>{label}</span>
      {count > 0 && (
        <span
          aria-label={countLabel}
          className={cn(
            // ADR 0059 point 8: menu badges are red so they catch the eye (white on #B91C1C, 6.5:1).
            'rounded-full bg-chip-danger-ink px-1.5 text-[11px] font-semibold text-white',
            collapsed ? 'absolute top-0.5 right-1 min-w-4 text-center text-[10px] leading-4' : 'ml-auto',
          )}
        >
          {count > 99 ? '99+' : count}
        </span>
      )}
    </Link>
  );
}
