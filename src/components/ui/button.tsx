import * as React from 'react';
import { Slot } from '@radix-ui/react-slot';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '@/lib/utils';

// Primary (default), secondary (outline), ghost and danger. Rounded 8px: 42px, 46px large, 34px small. Secondary is white with a line. One primary button per area.
const buttonVariants = cva(
  'inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-md text-sm font-medium transition-[color,background-color,border-color,transform] duration-150 disabled:pointer-events-none disabled:opacity-50 focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-accent-bar/35',
  {
    variants: {
      variant: {
        default: 'bg-primary text-primary-foreground hover:bg-brand-2 active:bg-brand-pressed',
        outline: 'border border-[var(--mw-btn-border)] bg-paper text-ink hover:bg-surface-2',
        soft: 'bg-brand-soft text-brand-2 hover:bg-[color-mix(in_srgb,var(--brand-soft)_86%,var(--primary))]',
        destructive: 'border border-[var(--mw-issue-border)] bg-paper text-chip-danger-ink hover:bg-chip-danger-bg',
        ghost: 'bg-transparent text-link hover:bg-brand-soft hover:text-brand-2',
        link: 'text-link underline-offset-4 hover:text-brand-2 hover:underline',
      },
      size: {
        default: 'h-[42px] px-[18px]',
        lg: 'h-[46px] px-5',
        sm: 'h-[34px] px-[13px] text-[13.5px]',
      },
    },
    defaultVariants: { variant: 'default', size: 'default' },
  },
);

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement>, VariantProps<typeof buttonVariants> {
  asChild?: boolean;
}

const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(({ className, variant, size, asChild = false, ...props }, ref) => {
  const Comp = asChild ? Slot : 'button';
  return <Comp ref={ref} className={cn(buttonVariants({ variant, size }), className)} {...props} />;
});
Button.displayName = 'Button';

export { Button, buttonVariants };
