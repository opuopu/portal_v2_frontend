'use client';

import { ChevronDown, type LucideIcon } from 'lucide-react';
import { cn } from '@/lib/utils';

/** A filter button with its name and the picked option: "Status All". Opens the system list. */
export function FilterPick({ label, value, onChange, options, allLabel = 'All', className }: { label: string; value: string; onChange: (v: string) => void; options: { value: string; label: string }[]; allLabel?: string; className?: string }) {
  const picked = options.find((o) => o.value === value);
  return (
    <label
      className={cn(
        'relative inline-flex h-11 max-w-full min-w-0 items-center gap-1.5 rounded-md border pr-9 pl-3 text-sm focus-within:ring-[3px] focus-within:ring-accent-bar/35',
        picked ? 'border-transparent bg-brand-soft text-brand-2' : 'border-input bg-paper text-ink hover:bg-surface',
        className,
      )}
    >
      <select aria-label={label} value={value} onChange={(e) => onChange(e.target.value)} className="absolute inset-0 w-full cursor-pointer appearance-none rounded-md opacity-0 focus:outline-none">
        <option value="">{allLabel}</option>
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
      <span aria-hidden className={cn('shrink-0', picked ? 'text-brand-2' : 'text-ink-2')}>
        {label}
      </span>
      <span aria-hidden className="truncate font-semibold">
        {picked?.label ?? allLabel}
      </span>
      <ChevronDown aria-hidden strokeWidth={1.75} className="pointer-events-none absolute right-3 h-4 w-4" />
    </label>
  );
}

/** An on/off filter that looks like the other filters. A real checkbox underneath. */
export function FilterToggle({ label, checked, onChange }: { label: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label
      className={cn(
        'relative inline-flex h-11 cursor-pointer items-center rounded-md border px-3.5 text-sm font-semibold whitespace-nowrap focus-within:ring-[3px] focus-within:ring-accent-bar/35',
        checked ? 'border-transparent bg-brand-soft text-brand-2' : 'border-input bg-paper text-ink hover:bg-surface',
      )}
    >
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="absolute inset-0 cursor-pointer appearance-none rounded-md opacity-0" />
      {label}
    </label>
  );
}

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
        'relative inline-flex h-9 max-w-[60%] min-w-0 items-center gap-1.5 rounded-md pr-7 pl-3 text-xs font-medium focus-within:ring-[3px] focus-within:ring-accent-bar/35',
        picked ? 'bg-brand-soft text-brand' : 'bg-surface-2 text-ink hover:bg-subtle',
        className,
      )}
    >
      {Icon && <Icon aria-hidden strokeWidth={1.75} className="h-3.5 w-3.5 shrink-0" />}
      <select aria-label={label} value={value ?? ''} onChange={(e) => onChange(e.target.value || null)} className="absolute inset-0 w-full cursor-pointer appearance-none rounded-md opacity-0 focus:outline-none">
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
