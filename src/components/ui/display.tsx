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
    <span className={cn('inline-flex h-6 max-w-full items-center gap-1 rounded-full px-2.5 text-xs font-semibold whitespace-nowrap', tones[tone], className)}>
      <span className="truncate">{children}</span>
      {onRemove ? (
        <button type="button" aria-label="Remove" onClick={onRemove} className="-mr-1 flex h-4 w-4 items-center justify-center rounded-full hover:bg-ink/10">
          ×
        </button>
      ) : null}
    </span>
  );
}

/** Small count badge: yellow for waiting, red only for late. */
export function CountBadge({ count, late }: { count: number; late?: boolean }) {
  if (count <= 0) return null;
  return (
    <span className={cn('inline-flex h-[22px] min-w-[22px] items-center justify-center rounded-full px-1.5 text-xs font-bold', late ? 'bg-late text-white' : 'bg-sun text-sun-ink')}>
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

// One of six soft tints, picked from the name, so a person or client keeps the same colour everywhere.
const AVATAR_TINTS = ['bg-surface-2 text-link', 'bg-chip-warn-bg text-chip-warn-ink', 'bg-chip-done-bg text-chip-done-ink', 'bg-sun text-sun-ink', 'bg-chip-danger-bg text-chip-danger-ink', 'bg-chip-ack-bg text-chip-ack-ink'];
export const avatarTint = (name: string): string => AVATAR_TINTS[[...name].reduce((sum, c) => sum + c.charCodeAt(0), 0) % AVATAR_TINTS.length];

/** A Sales profile's mark: the first two letters on a soft square. */
export function ProfileMark({ name, className }: { name: string; className?: string }) {
  return (
    <span aria-hidden className={cn('inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px] font-display text-xs font-semibold', avatarTint(name), className)}>
      {name.replace(/[^\p{L}\p{N}]/gu, '').slice(0, 2).toUpperCase() || '?'}
    </span>
  );
}

/** Initials on a soft tint. */
export function Avatar({ name, size = 'md', className }: { name: string; size?: keyof typeof sizes; className?: string }) {
  return (
    <span aria-hidden className={cn('inline-flex shrink-0 items-center justify-center rounded-full font-display font-semibold', avatarTint(name), sizes[size], className)}>
      {initialsOf(name)}
    </span>
  );
}
