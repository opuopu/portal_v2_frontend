import { AlertCircle } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Button } from './button';

export const TOAST_MS = 4000;

/** Dark toast. The caller places it bottom-centre and removes it after TOAST_MS. */
export function Toast({ children }: { children: React.ReactNode }) {
  return (
    <div role="status" className="rounded-lg bg-toast px-4 py-2 text-sm text-white shadow-md">
      {children}
    </div>
  );
}

/** One sentence and one action. */
export function EmptyState({ text, action }: { text: string; action?: { label: string; onClick: () => void } }) {
  return (
    <div className="flex flex-col items-center gap-3 px-4 py-10 text-center">
      <p className="text-sm text-ink-2">{text}</p>
      {action ? (
        <Button variant="outline" size="sm" onClick={action.onClick}>
          {action.label}
        </Button>
      ) : null}
    </div>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return <div aria-hidden className={cn('animate-pulse rounded-md bg-subtle', className)} />;
}

/** Inline message and Retry. */
export function ErrorState({ text, onRetry }: { text: string; onRetry: () => void }) {
  return (
    <div role="alert" className="flex items-center gap-3 rounded-lg border border-line bg-paper px-4 py-3 text-sm">
      <AlertCircle aria-hidden className="h-4 w-4 shrink-0 text-chip-danger-ink" />
      <span className="min-w-0 flex-1 text-ink">{text}</span>
      <Button variant="outline" size="sm" onClick={onRetry}>
        Retry
      </Button>
    </div>
  );
}
