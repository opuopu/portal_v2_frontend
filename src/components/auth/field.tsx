import { Input, type InputProps } from '@/components/ui/input';

const TYPE_HINT: Record<string, string> = { password: 'Enter your password', email: 'name@company.com', date: 'Pick a date', month: 'Pick a month', time: 'Pick a time', search: 'Search' };
/** A short plain hint from the field type or label; a placeholder passed by the caller wins. */
const defaultHint = (label: string, type?: string) => (type && TYPE_HINT[type]) || `Enter ${label.charAt(0).toLowerCase()}${label.slice(1)}`;

/** A label, an input and its error, wired together for screen readers. */
export function Field({ id, label, error, ...input }: InputProps & { id: string; label: string; error?: string }) {
  return (
    <div className="space-y-1.5">
      <label htmlFor={id} className="text-[13px] font-medium">
        {label}
      </label>
      <Input
        placeholder={defaultHint(label, input.type)}
        id={id}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-error` : undefined}
        {...input}
      />
      {error && (
        <p id={`${id}-error`} role="alert" className="text-[13px] text-late-text">
          {error}
        </p>
      )}
    </div>
  );
}
