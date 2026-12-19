import * as React from 'react';
import { cn } from '@/lib/utils';

// 42px, 1px border, brand focus ring at 30%. size="lg" is kept for callers and is the same height.
export interface InputProps extends Omit<React.InputHTMLAttributes<HTMLInputElement>, 'size'> {
  size?: 'default' | 'lg';
}

const Input = React.forwardRef<HTMLInputElement, InputProps>(({ className, size = 'default', type, ...props }, ref) => (
  <input
    ref={ref}
    type={type}
    data-size={size}
    className={cn(
      'w-full rounded-md border border-input bg-background px-3 text-sm text-foreground placeholder:text-ink-3 focus-visible:border-brand focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-accent-bar/35 disabled:bg-subtle disabled:opacity-60 aria-[invalid=true]:border-chip-danger-ink',
      'h-[42px]',
      className,
    )}
    {...props}
  />
));
Input.displayName = 'Input';

export { Input };
