'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { AlarmClock, CalendarClock, ClipboardCheck, Inbox, Siren, type LucideIcon } from 'lucide-react';
import { STAT_TINT, type StatBox } from '@/components/dashboard/team-summary';
import { Avatar } from '@/components/ui/display';
import { Button } from '@/components/ui/button';
import { ApiError } from '@/lib/api';
import { ageText, orderTitle } from '@/lib/ops/desk';
import { cn } from '@/lib/utils';
import { DASHBOARD_KEY, type Escalation } from '@/lib/work/dashboard';
import type { MemberRow, ProjectsOnly, ProjectsTab } from '@/lib/work/my-projects';
import { invalidateTickets, resolveTicket } from '@/lib/work/tickets';
import { useThreadHref } from '@/lib/work/thread-link';

// T-347 / ADR 0086: the parts the three Operation dashboards (Manager, Lead, Member) share, so they read as one design.
// Top: the same stat cards in the same order (Late, At risk, Unassigned, QC waiting, Escalations; ADR 0091 dropped Open tickets), each
// counted in the caller's scope; a role leaves out a card that means nothing to it. Then one table in the same style:
// a row per team (Manager), per member (Lead) or per project (Member, My projects). Only the rows differ.

export const ring = 'focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-accent-bar/35';
export const heading = 'text-base font-semibold text-ink';
export const th = 'px-3 py-2 text-right text-xs leading-tight font-medium text-ink-2';
export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export type CardKey = 'late' | 'atRisk' | 'unassigned' | 'qc' | 'escalations';
/** One card's figure and where it goes: a page or "#id" (href), or a list this page shows itself (onSelect). */
export type Card = { value: number; hint?: string | null; href?: string; onSelect?: () => void; current?: boolean; label?: string };

const CARD: Record<CardKey, { label: string; icon: LucideIcon; tint: string; tone: 'danger' | 'warn' }> = {
  late: { label: 'Late', icon: AlarmClock, tint: STAT_TINT.danger, tone: 'danger' },
  atRisk: { label: 'At risk', icon: CalendarClock, tint: STAT_TINT.warn, tone: 'warn' },
  unassigned: { label: 'Unassigned', icon: Inbox, tint: STAT_TINT.warn, tone: 'warn' },
  qc: { label: 'QC waiting', icon: ClipboardCheck, tint: STAT_TINT.ack, tone: 'warn' },
  escalations: { label: 'Escalations', icon: Siren, tint: STAT_TINT.danger, tone: 'danger' },
};
export const CARD_ORDER: CardKey[] = ['late', 'atRisk', 'unassigned', 'qc', 'escalations'];

/** The cards in the one order. A card left out (undefined) is a card the role does not have. */
export const opsCards = (cards: Partial<Record<CardKey, Card>>): StatBox[] =>
  CARD_ORDER.flatMap((key) => {
    const c = cards[key];
    if (!c) return [];
    const d = CARD[key];
    return [{ key, label: c.label ?? d.label, value: c.value, icon: d.icon, tint: d.tint, tone: d.tone, hint: c.hint ?? null, href: c.href, onSelect: c.onSelect, current: c.current }];
  });

/** One figure of a table: a link to the list behind it. Coloured only while urgent. */
export function Num({ n, tone, href, label }: { n: number; tone?: 'danger' | 'warn'; href: string; label: string }) {
  const on = !!tone && n > 0;
  const cls = cn(
    'inline-block min-w-9 rounded-md px-2 py-1 text-center text-base font-semibold tabular-nums hover:underline',
    on ? (tone === 'danger' ? 'bg-chip-danger-bg text-chip-danger-ink' : 'bg-chip-warn-bg text-chip-warn-ink') : n === 0 ? 'text-ink-3' : 'text-ink',
    ring,
  );
  return (
    <Link href={href} aria-label={label} data-tone={on ? tone : undefined} onClick={(e) => e.stopPropagation()} className={cls}>
      {n}
    </Link>
  );
}

/** What a row or a figure of the Lead's table opens: My projects on that person, with one filter or tab. */
export type MemberFocus = { person: string; only?: ProjectsOnly | null; tab?: ProjectsTab };

/**
 * T-347: the Lead's table, in the style of the Manager's team table: one row per team member, the worst first. A
 * project with several people counts for each of them. The row opens that member's projects; a figure opens them on
 * that one filter, so the figure equals the rows shown.
 */
export function MemberTable({ members, hrefOf }: { members: MemberRow[]; /** The page of that person's projects. */ hrefOf: (f: MemberFocus) => string }) {
  const router = useRouter();
  if (members.length === 0) {
    return <p data-empty-line className="rounded-xl bg-paper px-4 py-2.5 text-sm text-ink-2 shadow-card">Nobody in the team yet</p>;
  }
  // The bar shows who has room for more work, against the busiest person.
  const most = Math.max(1, ...members.map((m) => m.activeOrders));
  return (
    <div className="relative overflow-x-auto rounded-xl bg-paper shadow-card">
      <table aria-label="Team members" className="w-full min-w-[720px] border-collapse text-sm">
        <thead>
          <tr className="border-b border-line">
            <th scope="col" className={cn(th, 'text-left')}>
              Member
            </th>
            {['Active orders', 'Maintenance', 'Late', 'At risk', 'QC waiting'].map((c) => (
              <th key={c} scope="col" className={th}>
                {c}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {members.map((m) => {
            const who = m.person.name;
            const to = (f: Omit<MemberFocus, 'person'> = {}) => hrefOf({ person: m.person.id, ...f });
            return (
              <tr key={m.person.id} data-member-row={m.person.id} className="cursor-pointer border-b border-line last:border-b-0 hover:bg-surface-2" onClick={() => router.push(to())}>
                <th scope="row" className="max-w-[260px] px-3 py-2.5 text-left font-normal">
                  <span className="flex min-w-0 items-center gap-3">
                  <Avatar name={who} size="lg" />
                  <Link href={to()} onClick={(e) => e.stopPropagation()} className={cn('block max-w-full truncate rounded text-left font-semibold text-ink underline-offset-4 hover:underline', ring)}>
                    {who}
                  </Link>
                  </span>
                </th>
                <td className="px-2 py-1.5 text-right">
                  <span aria-hidden className="mr-2 inline-block h-2 w-20 overflow-hidden rounded-full bg-subtle align-middle">
                    <span className="block h-full rounded-full bg-brand" style={{ width: `${(m.activeOrders / most) * 100}%` }} />
                  </span>
                  <Num n={m.activeOrders} href={to({ tab: 'running' })} label={`Active orders: ${m.activeOrders}, ${who}`} />
                </td>
                <td className="px-2 py-1.5 text-right">
                  <Num n={m.maintenance} href={to({ tab: 'maintenance' })} label={`Maintenance: ${m.maintenance}, ${who}`} />
                </td>
                <td className="px-2 py-1.5 text-right">
                  <Num n={m.late} tone="danger" href={to({ only: 'late' })} label={`Late: ${m.late}, ${who}`} />
                </td>
                <td className="px-2 py-1.5 text-right">
                  <Num n={m.atRisk} tone="warn" href={to({ only: 'atRisk' })} label={`At risk: ${m.atRisk}, ${who}`} />
                </td>
                <td className="px-2 py-1.5 text-right">
                  <Num n={m.qcWaiting} href={to({ only: 'qc' })} label={`QC waiting: ${m.qcWaiting}, ${who}`} />
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function EscalationRow({ item, onDone }: { item: Escalation; onDone: (message: string) => void }) {
  const toThread = useThreadHref();
  const qc = useQueryClient();
  const [error, setError] = useState<string | null>(null);
  const href = toThread(item.projectId);
  const title = orderTitle(item);
  const answer = useMutation({
    mutationFn: () => resolveTicket(item.id),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: DASHBOARD_KEY });
      invalidateTickets(qc);
      onDone('Escalation closed.');
    },
    onError: (e) => {
      setError(e instanceof ApiError && [403, 404, 409].includes(e.status) && e.message ? e.message : "Couldn't close the escalation. Try again.");
      void qc.invalidateQueries({ queryKey: DASHBOARD_KEY });
    },
  });
  return (
    <li data-escalation={item.id} className="flex flex-col gap-3 rounded-xl border border-chip-danger-ink bg-paper px-4 py-3 sm:flex-row sm:items-start sm:justify-between sm:gap-4">
      <div className="min-w-0 flex-1 space-y-1">
        <Link href={href} className="text-sm font-medium break-words text-ink underline-offset-4 hover:underline">
          {title}
        </Link>
        <p className="text-sm break-words text-ink-2">
          {[item.teamName, item.openedBy ? `Escalated by ${item.openedBy}` : 'Escalated', `${ageText(item.ageMinutes)} ago`].filter(Boolean).join(' · ')}
        </p>
        {error && (
          <p role="alert" className="text-sm text-chip-danger-ink">
            {error}
          </p>
        )}
      </div>
      <div className="flex shrink-0 flex-wrap items-center gap-2">
        {item.canAnswer && (
          <Button type="button" size="sm" variant="outline" disabled={answer.isPending} aria-label={`Mark answered, ${title}`} onClick={() => answer.mutate()}>
            {answer.isPending ? 'Closing…' : 'Mark answered'}
          </Button>
        )}
        <Button asChild size="sm">
          <Link href={href} aria-label={`Answer in thread, ${title}`}>
            Answer in thread
          </Link>
        </Button>
      </div>
    </li>
  );
}

/**
 * The open Escalations of the caller's teams. The Manager answers them; a Lead sees the ones of their team that wait
 * on the Manager (the server's `canAnswer` is false for a Lead, so there is no Mark answered button).
 */
export function EscalationsSection({ escalations, empty, heading: showHeading = true }: { escalations: Escalation[]; /** Off where the page title already says it. */ heading?: boolean; /** The line shown when there is none. */ empty?: React.ReactNode }) {
  const [note, setNote] = useState<string | null>(null);
  return (
    <section id="escalations" aria-labelledby="escalations-heading" className="scroll-mt-6 space-y-3">
      <h2 id="escalations-heading" className={showHeading ? heading : 'sr-only'}>
        Escalations <span className="font-sans text-sm font-medium text-ink-2">{escalations.length}</span>
      </h2>
      {note && (
        <p role="status" className="rounded-xl bg-brand-soft px-4 py-2.5 text-sm text-ink">
          {note}
        </p>
      )}
      {escalations.length === 0 ? (
        <p data-empty-line className="rounded-xl bg-paper px-4 py-2.5 text-sm text-ink-2 shadow-card">
          {empty ?? 'No escalations'}
        </p>
      ) : (
        <ul className="flex flex-col gap-2">
          {escalations.map((e) => (
            <EscalationRow key={e.id} item={e} onDone={setNote} />
          ))}
        </ul>
      )}
    </section>
  );
}
