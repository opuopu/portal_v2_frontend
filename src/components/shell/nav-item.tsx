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
        'relative flex h-11 w-full items-center rounded-[14px] text-base focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-accent-bar/35',
        collapsed ? 'justify-center px-0' : 'gap-3 px-3.5',
        active ? 'bg-side-active font-bold text-link shadow-[0_1px_4px_rgba(40,50,120,0.14)]' : 'font-medium text-side-text hover:bg-side-box',
      )}
    >
      <Icon aria-hidden strokeWidth={1.75} className={cn('h-5 w-5 shrink-0')} />
      <span className={cn('min-w-0 flex-1 truncate', collapsed && 'sr-only')}>{label}</span>
      {count > 0 && (
        <span
          aria-label={countLabel}
          className={cn(
            // ADR 0100: menu badges are yellow, the "needs you" colour.
            'min-w-6 rounded-full bg-sun px-1.5 py-0.5 text-center text-xs leading-5 font-bold text-sun-ink',
            collapsed ? 'absolute top-0 right-0.5 min-w-5 px-1 py-0 text-[11px] leading-5' : 'ml-auto',
          )}
        >
          {count > 99 ? '99+' : count}
        </span>
      )}
    </Link>
  );
}
