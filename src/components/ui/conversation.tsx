import { FileText } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Avatar, CountBadge } from './display';

/** A message bubble. Others: white with a 1px border, left. Mine: brand tint, no border, right. Max 65% wide, long words wrap. */
export function Bubble({ mine, kind, chip, time, children }: { mine?: boolean; kind?: string; chip?: React.ReactNode; time?: string; children: React.ReactNode }) {
  return (
    <div className={cn('bubble-shadow max-w-[65%] min-w-[240px] rounded-lg px-3 py-2 text-sm [overflow-wrap:anywhere]', mine ? 'bg-bubble-out' : 'border border-line bg-bubble-in')}>
      {(kind || chip) && (
        <div className="mb-1 flex items-center justify-between gap-2">
          <span className="text-[11px] text-ink-2">{kind}</span>
          {chip}
        </div>
      )}
      <div>{children}</div>
      {time && <div className="mt-1 text-right text-[11px] text-bubble-meta">{time}</div>}
    </div>
  );
}

/** A run of messages from one person: the name, side and avatar show once; 2px between bubbles. */
export function MessageGroup({ name, side, mine, children }: { name: string; side?: string; mine?: boolean; children: React.ReactNode }) {
  return (
    <div className={cn('flex items-start gap-2', mine ? 'flex-row-reverse' : 'flex-row')}>
      <Avatar name={name} size="md" />
      <div className={cn('flex min-w-0 flex-1 flex-col gap-0.5', mine ? 'items-end' : 'items-start')}>
        <div className="mb-0.5 text-[13px] font-medium text-ink">
          {name}
          {side && <span className="font-normal text-ink-2"> · {side}</span>}
        </div>
        {children}
      </div>
    </div>
  );
}

/** One style for every system note: a centred 12px grey line with a small icon, no coloured pill. */
export function SystemNote({ icon, children }: { icon?: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="flex items-center justify-center gap-1.5 text-xs text-ink-2 [&_svg]:h-3.5 [&_svg]:w-3.5">
      {icon}
      <span>{children}</span>
    </div>
  );
}

export function DateDivider({ label }: { label: string }) {
  return (
    <div className="flex items-center gap-3 text-xs text-ink-2">
      <span className="h-px flex-1 bg-line" />
      {label}
      <span className="h-px flex-1 bg-line" />
    </div>
  );
}

/** Log line under a bubble: 12px tertiary, plain. */
export function LogLine({ children }: { children: React.ReactNode }) {
  return <div className="text-xs text-ink-3">{children}</div>;
}

/** Compact file card: icon, name, size. */
export function FileCard({ name, size }: { name: string; size: string }) {
  return (
    <button type="button" className="flex h-10 max-w-[240px] items-center gap-2 rounded-lg border border-line bg-paper px-2.5 text-left hover:bg-surface focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-accent-bar/35">
      <FileText aria-hidden className="h-4 w-4 shrink-0 text-ink-2" />
      <span className="min-w-0">
        <span className="block truncate text-[13px] text-ink">{name}</span>
        <span className="block text-[11px] text-ink-3">{size}</span>
      </span>
    </button>
  );
}

/** List row: avatar, name (bold if unread), right-aligned time, one-line preview, badge. The selected row uses the brand tint. */
export function ListRow({ name, preview, time, unread = 0, late, selected, onClick }: { name: string; preview: string; time: string; unread?: number; late?: boolean; selected?: boolean; onClick?: () => void }) {
  return (
    <button type="button" onClick={onClick} className={cn('flex w-full items-center gap-3 px-3 py-2.5 text-left focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-accent-bar/35', selected ? 'bg-brand-soft' : 'hover:bg-surface')}>
      <Avatar name={name} size="lg" />
      <span className="min-w-0 flex-1">
        <span className="flex items-baseline justify-between gap-2">
          <span className={cn('truncate text-sm', unread > 0 ? 'font-semibold text-ink' : 'font-medium text-ink')}>{name}</span>
          <span className={cn('shrink-0 text-xs', late ? 'text-chip-danger-ink' : 'text-ink-3')}>{time}</span>
        </span>
        <span className="mt-0.5 flex items-center justify-between gap-2">
          <span className="truncate text-[13px] text-ink-2">{preview}</span>
          <CountBadge count={unread} />
        </span>
      </span>
    </button>
  );
}
