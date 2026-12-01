import * as React from 'react';
import { cn } from '@/lib/utils';

const errorLine = (id: string, error?: string) =>
  error ? (
    <p id={`${id}-error`} role="alert" className="text-[13px] text-late-text">
      {error}
    </p>
  ) : null;

/** A label, a multi-line box and its error, wired together. */
export function TextAreaField({
  id,
  label,
  error,
  className,
  ...rest
}: React.TextareaHTMLAttributes<HTMLTextAreaElement> & { id: string; label: string; error?: string }) {
  return (
    <div className="space-y-1.5">
      <label htmlFor={id} className="text-[13px] font-medium">
        {label}
      </label>
      <textarea
        placeholder={`Enter ${label.toLowerCase()}`}
        id={id}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-error` : undefined}
        className={cn(
          'min-h-20 w-full py-2 rounded-lg border border-input bg-background px-3 text-sm text-foreground placeholder:text-ink-3 focus-visible:border-brand focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-accent-bar/35 disabled:bg-subtle aria-[invalid=true]:border-chip-danger-ink',
          className,
        )}
        {...rest}
      />
      {errorLine(id, error)}
    </div>
  );
}

export function SelectField({
  id,
  label,
  error,
  children,
  ...rest
}: React.SelectHTMLAttributes<HTMLSelectElement> & { id: string; label: string; error?: string }) {
  return (
    <div className="space-y-1.5">
      <label htmlFor={id} className="text-[13px] font-medium">
        {label}
      </label>
      <select
        id={id}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-error` : undefined}
        className="h-9 w-full rounded-lg border border-input bg-background px-3 text-sm text-foreground placeholder:text-ink-3 focus-visible:border-brand focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-accent-bar/35 disabled:bg-subtle aria-[invalid=true]:border-chip-danger-ink"
        {...rest}
      >
        {rest.value === '' && !React.Children.toArray(children).some((c) => React.isValidElement<{ value?: string }>(c) && c.props.value === '') && (
          <option value="" disabled hidden>
            Choose {label.toLowerCase()}
          </option>
        )}
        {children}
      </select>
      {errorLine(id, error)}
    </div>
  );
}
