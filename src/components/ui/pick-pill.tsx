'use client';

import { ChevronDown, type LucideIcon } from 'lucide-react';
import { cn } from '@/lib/utils';

/**
 * A small filter pill: shows the picked option (or "All …") and opens the system list on click. Used for the
 * Manager's Team filter and the Lead's Person filter, so filters never look like full-width form fields.
 */
export function PickPill({
  label,
  allLabel,
  icon: Icon,
  options,
  value,
  onChange,
  className,
}: {
  /** The accessible name of the list ("Team", "Person"). */
  label: string;
  allLabel: string;
  icon?: LucideIcon;
  options: { id: string; name: string }[];
  value: string | null;
  onChange: (id: string | null) => void;
  className?: string;
}) {
  const picked = options.find((o) => o.id === value);
  return (
    <label
      className={cn(
        'relative inline-flex h-7 max-w-[60%] min-w-0 items-center gap-1.5 rounded-full pr-7 pl-2.5 text-[12px] font-medium focus-within:ring-[3px] focus-within:ring-accent-bar/35',
        picked ? 'bg-brand-soft text-brand' : 'bg-surface-2 text-ink hover:bg-subtle',
        className,
      )}
    >
      {Icon && <Icon aria-hidden strokeWidth={1.75} className="h-3.5 w-3.5 shrink-0" />}
      <select aria-label={label} value={value ?? ''} onChange={(e) => onChange(e.target.value || null)} className="absolute inset-0 w-full cursor-pointer appearance-none rounded-full opacity-0 focus:outline-none">
        <option value="">{allLabel}</option>
        {options.map((o) => (
          <option key={o.id} value={o.id}>
            {o.name}
          </option>
        ))}
      </select>
      <span aria-hidden className="truncate">
        {picked?.name ?? allLabel}
      </span>
      <ChevronDown aria-hidden strokeWidth={1.75} className="pointer-events-none absolute right-2 h-3.5 w-3.5" />
    </label>
  );
}
