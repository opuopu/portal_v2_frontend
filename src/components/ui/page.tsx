'use client';

import * as React from 'react';
import { cn } from '@/lib/utils';

/** T-321: one page header for every portal page. Title, one-line subtitle, and room for one or two actions on the right. */
export function PageHeader({ title, subtitle, actions, className, id }: { title: React.ReactNode; subtitle?: React.ReactNode; actions?: React.ReactNode; className?: string; id?: string }) {
  return (
    <header className={cn('flex flex-wrap items-end justify-between gap-x-4 gap-y-2', className)}>
      <div className="min-w-0">
        <h1 id={id} className="text-[24px] leading-tight font-extrabold tracking-[-0.02em] text-ink">
          {title}
        </h1>
        {subtitle && <p className="mt-1 text-[13px] text-ink-2">{subtitle}</p>}
      </div>
      {actions && <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>}
    </header>
  );
}

/** Filter pills. A row of tabs with an optional count; the selected pill is ink with white text. */
export function FilterPills<T extends string>({
  options,
  value,
  onChange,
  label,
  className,
}: {
  options: { value: T; label: string; count?: number; tone?: 'danger' | 'warn' }[];
  value: T;
  onChange: (v: T) => void;
  label: string;
  className?: string;
}) {
  return (
    <div role="tablist" aria-label={label} className={cn('flex flex-wrap items-center gap-2', className)}>
      {options.map((o) => {
        const on = o.value === value;
        return (
          <button
            key={o.value}
            type="button"
            role="tab"
            aria-selected={on}
            onClick={() => onChange(o.value)}
            className={cn(
              'inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-[13px] font-medium whitespace-nowrap focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-accent-bar/35',
              on ? 'bg-ink text-paper' : 'bg-paper text-ink-2 shadow-card hover:bg-surface-2 hover:text-ink',
            )}
          >
            <span>{o.label}</span>
            {o.count !== undefined && (
              <span
                className={cn(
                  'text-[12px] tabular-nums',
                  on ? 'text-paper' : o.tone === 'danger' && o.count > 0 ? 'text-chip-danger-ink' : o.tone === 'warn' && o.count > 0 ? 'text-chip-warn-ink' : 'text-ink-3',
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
