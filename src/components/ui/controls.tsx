import * as React from 'react';
import { ChevronDown, Search, X } from 'lucide-react';
import { cn } from '@/lib/utils';

const field =
  'h-[42px] w-full rounded-md border border-input bg-background px-3 text-sm text-foreground placeholder:text-ink-3 focus-visible:border-brand focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-accent-bar/35 disabled:bg-subtle disabled:opacity-60 aria-[invalid=true]:border-chip-danger-ink';

/** Native select in the shared field style: 42px, 1px border, brand focus ring. */
export const Select = React.forwardRef<HTMLSelectElement, React.SelectHTMLAttributes<HTMLSelectElement>>(({ className, children, ...props }, ref) => (
  <div className="relative w-fit min-w-0 max-w-full has-[>select.w-full]:w-full">
    <select ref={ref} className={cn(field, 'appearance-none pr-9', className)} {...props}>
      {children}
    </select>
    <ChevronDown aria-hidden className="pointer-events-none absolute top-1/2 right-3 h-4 w-4 -translate-y-1/2 text-ink-2" />
  </div>
));
Select.displayName = 'Select';

/** An on/off switch. A real checkbox, so labels and the keyboard work as usual. */
export function Switch({ className, ...props }: Omit<React.InputHTMLAttributes<HTMLInputElement>, 'type'>) {
  return (
    <input
      type="checkbox"
      className={cn(
        "relative h-6 w-11 shrink-0 cursor-pointer appearance-none rounded-full bg-ink-3 transition-colors before:absolute before:top-0.5 before:left-0.5 before:h-5 before:w-5 before:rounded-full before:bg-paper before:transition-transform before:content-[''] checked:bg-brand checked:before:translate-x-5 focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-accent-bar/35 disabled:cursor-default disabled:opacity-60",
        className,
      )}
      {...props}
    />
  );
}

/** Multi-select as a checklist box: same border and focus as every field. */
export function MultiSelect({ options, value, onChange, label }: { options: { value: string; label: string }[]; value: string[]; onChange: (v: string[]) => void; label: string }) {
  return (
    <fieldset
      aria-label={label}
      className="max-h-40 space-y-0.5 overflow-auto rounded-md border border-input bg-background p-1 focus-within:border-brand focus-within:ring-[3px] focus-within:ring-accent-bar/35"
    >
      {options.map((o) => {
        const on = value.includes(o.value);
        return (
          <label key={o.value} className={cn('flex h-10 items-center gap-2 rounded-md px-2 text-sm', on ? 'bg-brand-soft text-ink' : 'hover:bg-surface')}>
            <input type="checkbox" className="accent-brand" checked={on} onChange={() => onChange(on ? value.filter((v) => v !== o.value) : [...value, o.value])} />
            {o.label}
          </label>
        );
      })}
    </fieldset>
  );
}

/** Search box with a leading icon and a clear button. */
export const SearchInput = React.forwardRef<
  HTMLInputElement,
  Omit<React.InputHTMLAttributes<HTMLInputElement>, 'type'> & {
    onClear?: () => void;
  }
>(({ className, onClear, value, ...props }, ref) => (
  <div className="relative">
    <Search aria-hidden className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-ink-3" />
    <input
      ref={ref}
      type="search"
      placeholder="Search"
      value={value}
      className={cn(field, 'pl-9 [&::-webkit-search-cancel-button]:hidden', onClear && value ? 'pr-9' : '', className)}
      {...props}
    />
    {onClear && value ? (
      <button
        type="button"
        aria-label="Clear search"
        onClick={onClear}
        className="absolute top-1/2 right-2 flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded-md text-ink-2 hover:bg-subtle"
      >
        <X aria-hidden className="h-4 w-4" />
      </button>
    ) : null}
  </div>
));
SearchInput.displayName = 'SearchInput';

/** One segmented control for tabs and view switches. Fills its container; each segment shares the width. */
/** `fit`: each tab as wide as its text (long labels such as Maintenance show in full instead of being cut). */
export function Segmented<T extends string>({
  options,
  value,
  onChange,
  label,
  fit = false,
}: {
  options: { value: T; label: string; count?: number }[];
  value: T;
  onChange: (v: T) => void;
  label: string;
  fit?: boolean;
}) {
  return (
    <div role="tablist" aria-label={label} className="flex w-full gap-1 rounded-[14px] bg-subtle p-1">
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
              cn(fit ? 'flex-auto px-1.5' : 'min-w-0 flex-1 px-2'),
              'flex h-9 items-center justify-center gap-1.5 rounded-[10px] text-sm font-semibold whitespace-nowrap focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-accent-bar/35',
              on ? 'bg-paper text-link shadow-sm' : 'text-ink-2 hover:text-ink',
            )}
          >
            <span className="truncate">{o.label}</span>
            {o.count !== undefined && <span className={cn('shrink-0 text-xs font-medium', on ? 'text-brand' : 'text-ink-3')}>{o.count}</span>}
          </button>
        );
      })}
    </div>
  );
}
