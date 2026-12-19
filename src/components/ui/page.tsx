'use client';

import * as React from 'react';
import { useEffect, useRef } from 'react';
import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';
import { cn } from '@/lib/utils';

/** T-321: one page header for every portal page. Title, one-line subtitle, and room for one or two actions on the right. */
export function PageHeader({ title, subtitle, actions, className, id, back }: { title: React.ReactNode; /** A link above the title, for a page inside another page. */ back?: { href: string; label: string }; subtitle?: React.ReactNode; actions?: React.ReactNode; className?: string; id?: string }) {
  const header = (
    <header className={cn('flex flex-wrap items-end justify-between gap-x-4 gap-y-2', className)}>
      <div className="min-w-0">
        <h1 id={id} className="text-[22px] leading-tight [overflow-wrap:anywhere] md:text-[25px] font-semibold tracking-[-0.01em] text-ink">
          {title}
        </h1>
        {subtitle && <p className="mt-1 text-sm text-ink-2">{subtitle}</p>}
      </div>
      {actions && <div className="flex min-w-0 max-w-full flex-wrap items-center gap-2">{actions}</div>}
    </header>
  );
  if (!back) return header;
  return (
    <div className="space-y-3">
      <BackLink {...back} />
      {header}
    </div>
  );
}

/** "Back to More" above a page title. */
export function BackLink({ href, label }: { href: string; label: string }) {
  return (
    <Link href={href} className="inline-flex items-center gap-1.5 rounded-md text-sm font-medium text-link hover:text-brand-2 focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-accent-bar/35">
      <ArrowLeft aria-hidden strokeWidth={1.75} className="h-4 w-4" />
      {label}
    </Link>
  );
}
export const BACK_TO_MORE = { href: '/dashboard', label: 'Back to dashboard' };

/** Filter pills. A row of tabs with an optional count; the selected one is soft blue. */
export function FilterPills<T extends string>({
  options,
  value,
  onChange,
  label,
  className,
  line = false,
}: {
  options: { value: T; label: string; count?: number; tone?: 'danger' | 'warn' }[];
  value: T;
  onChange: (v: T) => void;
  label: string;
  className?: string;
  /** The parts of a page (not a filter of one list): the underlined tabs every page has under its title. */
  line?: boolean;
}) {
  // On a phone the row scrolls sideways: the selected tab is brought into view.
  const row = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = row.current;
    const on = el?.querySelector<HTMLElement>('[aria-selected="true"]');
    if (el && on && on.offsetLeft + on.offsetWidth > el.scrollLeft + el.clientWidth) el.scrollLeft = on.offsetLeft - 16;
  }, [value]);
  return (
    <div ref={row} role="tablist" aria-label={label} className={line ? cn('f-tabs relative mb-0!', className) : cn('relative flex items-center gap-2 max-md:-mx-4 max-md:max-w-[100vw] max-md:overflow-x-auto max-md:px-4 md:flex-wrap', className)}>
      {options.map((o) => {
        const on = o.value === value;
        return (
          <button
            key={o.value}
            type="button"
            role="tab"
            aria-selected={on}
            onClick={() => onChange(o.value)}
            className={line ? undefined : cn(
              'inline-flex h-10 shrink-0 items-center gap-1.5 rounded-md px-3.5 text-sm font-semibold whitespace-nowrap focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-accent-bar/35',
              on ? 'bg-brand-soft text-brand-2' : 'bg-transparent text-ink-2 hover:bg-subtle hover:text-ink',
            )}
          >
            {line ? o.label : <span>{o.label}</span>}
            {o.count !== undefined && (
              <span
                className={cn(
                  'text-xs tabular-nums',
                  on && !line ? 'text-brand-2' : o.tone === 'danger' && o.count > 0 ? 'text-chip-danger-ink' : o.tone === 'warn' && o.count > 0 ? 'text-chip-warn-ink' : 'text-ink-3',
                )}
              >
                {o.count}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}
