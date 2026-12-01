import { cn } from '@/lib/utils';

export type ChipTone = 'new' | 'ack' | 'done' | 'warn' | 'danger' | 'neutral';

const tones: Record<ChipTone, string> = {
  new: 'bg-chip-new-bg text-chip-new-ink',
  ack: 'bg-chip-ack-bg text-chip-ack-ink',
  done: 'bg-chip-done-bg text-chip-done-ink',
  warn: 'bg-chip-warn-bg text-chip-warn-ink',
  danger: 'bg-chip-danger-bg text-chip-danger-ink',
  neutral: 'bg-subtle text-ink-2',
};

/** Status chip. Colours only from the status tokens. */
export function Chip({ tone = 'neutral', children, className, onRemove }: { tone?: ChipTone; children: React.ReactNode; className?: string; onRemove?: () => void }) {
  return (
    <span className={cn('inline-flex h-5 max-w-full items-center gap-1 rounded-full px-2 text-[11px] font-medium whitespace-nowrap', tones[tone], className)}>
      <span className="truncate">{children}</span>
      {onRemove ? (
        <button type="button" aria-label="Remove" onClick={onRemove} className="-mr-1 flex h-4 w-4 items-center justify-center rounded-full hover:bg-ink/10">
          ×
        </button>
      ) : null}
    </span>
  );
}

/** Small count badge: brand for unread, red only for late. */
export function CountBadge({ count, late }: { count: number; late?: boolean }) {
  if (count <= 0) return null;
  return (
    <span className={cn('inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-full px-1.5 text-[11px] font-medium text-white', late ? 'bg-chip-danger-ink' : 'bg-accent-bar')}>
      {count > 99 ? '99+' : count}
    </span>
  );
}

const sizes = { sm: 'h-6 w-6 text-[10px]', md: 'h-8 w-8 text-xs', lg: 'h-10 w-10 text-sm' };

export function initialsOf(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  return ((parts[0][0] ?? '') + (parts.length > 1 ? (parts[parts.length - 1][0] ?? '') : '')).toUpperCase();
}

/** Initials on a soft neutral tint. */
export function Avatar({ name, size = 'md', className }: { name: string; size?: keyof typeof sizes; className?: string }) {
  return (
    <span aria-hidden className={cn('inline-flex shrink-0 items-center justify-center rounded-full bg-subtle font-medium text-ink-2', sizes[size], className)}>
      {initialsOf(name)}
    </span>
  );
}
