import * as React from 'react';
import { Slot } from '@radix-ui/react-slot';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '@/lib/utils';

// Primary (default), secondary (outline), ghost and danger. 36px, 32px small. One primary button per area.
const buttonVariants = cva(
  'inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-lg text-sm font-medium transition-[color,background-color,border-color,transform] duration-150 disabled:pointer-events-none disabled:opacity-50 focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-accent-bar/35',
  {
    variants: {
      variant: {
        default: 'bg-primary text-primary-foreground hover:bg-brand-2 active:bg-brand-pressed',
        outline: 'border border-line bg-paper text-ink hover:bg-surface',
        destructive: 'border border-chip-danger-ink bg-paper text-chip-danger-ink hover:bg-chip-danger-bg',
        ghost: 'bg-transparent text-ink-2 hover:bg-subtle hover:text-ink',
        link: 'text-brand underline-offset-4 hover:text-brand-2 hover:underline',
      },
      size: {
        default: 'h-9 px-4',
        lg: 'h-9 px-4',
        sm: 'h-8 px-3 text-[13px]',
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
