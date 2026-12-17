import * as React from 'react';
import { cn } from '@/lib/utils';

export type SelectFieldProps = React.SelectHTMLAttributes<HTMLSelectElement> & {
  id: string;
  label: string;
  error?: string;
  options: { value: string; label: string }[];
  placeholder?: string;
};

/** A native select with a label and an error, styled like Input. Native keeps it keyboard and phone friendly. */
export function SelectField({ id, label, error, options, placeholder, className, ...rest }: SelectFieldProps) {
  return (
    <div className="space-y-1.5">
      <label htmlFor={id} className="text-sm font-medium">
        {label}
      </label>
      <select
        id={id}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-error` : undefined}
        className={cn(
          'h-11 w-full rounded-md border border-input bg-background px-3 text-sm text-foreground placeholder:text-ink-3 focus-visible:border-brand focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-accent-bar/35 disabled:bg-subtle aria-[invalid=true]:border-chip-danger-ink',
          className,
        )}
        {...rest}
      >
        {placeholder !== undefined && <option value="">{placeholder}</option>}
        {placeholder === undefined && rest.value === '' && !options.some((o) => o.value === '') && (
          <option value="" disabled hidden>
            Choose {label.toLowerCase()}
          </option>
        )}
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
      {error && (
        <p id={`${id}-error`} role="alert" className="text-sm text-late-text">
          {error}
        </p>
      )}
    </div>
  );
}
