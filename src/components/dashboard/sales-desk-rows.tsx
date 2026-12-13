'use client';

import Link from 'next/link';
import type { ReactNode } from 'react';
import { CalendarClock, CalendarDays, Flag, PackageCheck, Ticket, type LucideIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Chip } from '@/components/ui/display';
import { useNow } from '@/components/work/ticket-card';
import { cn } from '@/lib/utils';
import { deskRowHref, deskTimer, type DeskCardKey, type DeskMeeting, type DeskTicket } from '@/lib/work/sales-desk';
import { clock } from '@/lib/work/v2';
import { STAT_TINT } from './team-summary';

// T-324, T-330: the parts the Sales member dashboard (sales-member-dashboard.tsx) and the Sales Lead dashboard
// (sales-lead-dashboard.tsx) share: the boxes, one list row with its one timer, and the row builders.

export const ring = 'focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-accent-bar/35';
export const heading = 'text-base font-semibold text-ink';
export const LIST_ID = 'sales-dashboard-list';
export const LOAD_FAILED = 'Could not load your dashboard. Check your connection and try again.';

export type SalesBoxKey = DeskCardKey;
type Tone = 'danger' | 'warn';
export type BoxDef = { key: SalesBoxKey; label: string; icon: LucideIcon; tint: string; tone?: Tone; hint: (lead: boolean) => string; empty: string };
// Tickets first. The hints are plain facts about the list behind the box. T-330: "My open tickets" is gone; it
// repeated Requests from Operation.
export const BOXES: BoxDef[] = [
  { key: 'requestsFromOps', label: 'Requests from Operation', icon: Ticket, tint: STAT_TINT.brand, tone: 'warn', hint: (lead) => (lead ? 'Tickets waiting on your team' : 'Tickets waiting on you'), empty: 'No open requests from Operation.' },
  { key: 'readyToDeliver', label: 'Ready for delivery', icon: PackageCheck, tint: STAT_TINT.done, hint: () => 'QC passed, not delivered yet', empty: 'Nothing is waiting for delivery.' },
  { key: 'clientIssues', label: 'Client issues open', icon: Flag, tint: STAT_TINT.danger, tone: 'danger', hint: () => 'With Operation, not resolved', empty: 'No open client issues.' },
  { key: 'meetingsToday', label: 'Meetings today', icon: CalendarDays, tint: STAT_TINT.ack, hint: () => 'With time and link', empty: 'No meetings today.' },
  { key: 'clientUpdatesDue', label: 'Client updates due', icon: CalendarClock, tint: STAT_TINT.warn, tone: 'warn', hint: () => 'Clients waiting for news', empty: 'No client updates are due.' },
];
/** The `?box=` values a link may carry. */
export const BOX_PARAM: Record<string, SalesBoxKey> = { requests: 'requestsFromOps', delivery: 'readyToDeliver', issues: 'clientIssues', meetings: 'meetingsToday', updates: 'clientUpdatesDue' };

export type Row = {
  id: string;
  href: string;
  chip: string;
  urgent?: boolean;
  title: string;
  sub: string;
  /** The ticket behind the row, for its one timer. */
  timer?: { type: string; openedAt: string; dueAt: string | null };
  /** A meeting link, shown only when it is a web address. */
  link?: string | null;
};

const withOrder = (name: string, orderNumber?: string | null) => (orderNumber ? `${name} · #${orderNumber.replace(/^#/, '')}` : name);
const join = (...parts: (string | null | undefined)[]) => parts.filter(Boolean).join(' · ');

/** `profile: false` leaves the profile name out (a member's rows are all on the profiles they hold). */
export const ticketRow = (t: DeskTicket, { profile = true }: { profile?: boolean } = {}): Row => ({
  id: t.id,
  href: deskRowHref(t.projectId, t.itemId),
  chip: t.name,
  urgent: t.type === 'CLIENT_ISSUE',
  title: withOrder(t.client || t.projectName || 'Project', t.orderNumber),
  sub: join(t.client ? t.projectName : null, profile ? t.profileName : null),
  timer: { type: t.type, openedAt: t.openedAt, dueAt: t.dueAt },
});
export const meetingRow = (m: DeskMeeting, { profile = true }: { profile?: boolean } = {}): Row => ({
  id: m.id,
  href: deskRowHref(m.projectId),
  chip: clock(m.scheduledAt),
  title: m.client || m.projectName || 'Project',
  sub: join(m.client ? m.projectName : null, profile ? m.profileName : null, m.note),
  link: m.link && /^https?:\/\//i.test(m.link) ? m.link : null,
});

/** The row's one timer: "Update due in 8 h", red once overdue. */
function RowTimer({ timer }: { timer: NonNullable<Row['timer']> }) {
  const s = deskTimer(timer, useNow());
  return (
    <span data-row-timer={s.late ? 'late' : 'open'} className={cn('text-[12px] font-medium', s.late ? 'text-chip-danger-ink' : 'text-ink-2')}>
      {s.text}
    </span>
  );
}

/**
 * One list row. T-331: `action` renames the main button (Reply on Requests from Ops), `extra` adds buttons before it
 * and `below` a block under the row (the AI draft on Client updates due).
 */
export function RowItem({ row, action = 'Open', extra, below }: { row: Row; action?: string; extra?: ReactNode; below?: ReactNode }) {
  return (
    <li data-desk-row={row.id} data-urgent={row.urgent || undefined} className={cn('flex flex-col gap-3 rounded-lg border-2 bg-paper px-4 py-3 shadow-card sm:flex-row sm:items-start sm:justify-between sm:gap-4', row.urgent ? 'border-late' : 'border-transparent')}>
      <div className="min-w-0 flex-1 space-y-1.5">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
          <Chip tone={row.urgent ? 'danger' : 'neutral'}>{row.chip}</Chip>
          <Link href={row.href} className="font-medium break-words text-ink underline-offset-4 hover:underline">
            {row.title}
          </Link>
        </div>
        {(row.sub || row.timer) && (
          <div className="flex flex-wrap items-baseline gap-x-2 text-[13px] text-ink-2">
            {row.sub && <span className="break-words">{row.sub}</span>}
            {row.timer && <RowTimer timer={row.timer} />}
          </div>
        )}
      </div>
      <div className="flex shrink-0 flex-wrap items-center gap-2">
        {extra}
        {row.link && (
          <Button asChild size="sm" variant="outline">
            <a href={row.link} target="_blank" rel="noopener noreferrer" aria-label={`Join the meeting, ${row.title}`}>
              Join
            </a>
          </Button>
        )}
        <Button asChild size="sm">
          <Link href={row.href} aria-label={`${action} ${row.chip}, ${row.title}`}>
            {action}
          </Link>
        </Button>
      </div>
      {below && <div className="w-full sm:basis-full">{below}</div>}
    </li>
  );
}
