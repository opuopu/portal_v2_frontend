'use client';

import { useEffect, useRef, type ReactNode } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowLeft, ArrowRight, Check, CircleAlert, Clock, Inbox, type LucideIcon } from 'lucide-react';
import { Avatar } from '@/components/ui/display';
import { orderPath } from '@/lib/flow/old-links';
import type { FlowCounts, OrderRow, Person, RailStep, StatusKey, Step } from '@/lib/flow/types';
import { cn } from '@/lib/utils';
import { niceDay } from '@/lib/when';
import { DeleteThread } from './delete-thread';
import { assigneesOf } from '@/lib/assignees';

// ADR 0102: the pieces every version 2 screen is made of. Their look is in src/app/flow.css; .f-job, .f-kam, .f-picks,
// .f-pick, .f-table, .f-scroll, .f-link and .f-small are used as plain classes.

/** Amber = now or needs you, red = late or wrong, green = done, blue = being worked on. */
export type Tone = 'Y' | 'R' | 'G' | 'B';

export const STEPS: { step: Step; label: string }[] = [
  { step: 'RECEIVED', label: 'Received' },
  { step: 'TEAM', label: 'Team' },
  { step: 'MEMBER', label: 'Member' },
  { step: 'CHECKLIST', label: 'Checklist' },
  { step: 'WORK', label: 'Work' },
  { step: 'QC', label: 'QC' },
  { step: 'SEND', label: 'Send' },
  { step: 'DELIVERED', label: 'Delivered' },
];

const STATUS: Record<StatusKey, { label: string; tone?: Tone }> = {
  needsTeam: { label: 'Needs a team', tone: 'Y' },
  needsMember: { label: 'Needs a member', tone: 'Y' },
  readyToStart: { label: 'Ready to start' },
  inProgress: { label: 'In progress', tone: 'B' },
  inQc: { label: 'In QC', tone: 'Y' },
  readyToSend: { label: 'Ready to send', tone: 'G' },
  delivered: { label: 'Delivered', tone: 'G' },
  cancelled: { label: 'Cancelled' },
};
export const statusLabel = (s: StatusKey): string => STATUS[s].label;

export function StatusChip({ status, sent }: { status: StatusKey; sent?: boolean }) {
  const { label, tone } = sent ? { label: 'Sent', tone: 'G' as Tone } : STATUS[status];
  return <span className={cn('f-chip', tone)}>{label}</span>;
}

export function PageHead({ title, sub, back, children }: { title: ReactNode; sub?: ReactNode; back?: { href: string; label: string }; /** Buttons on the right. */ children?: ReactNode }) {
  return (
    <>
      {back && (
        <Link href={back.href} className="f-back">
          <ArrowLeft aria-hidden className="h-4 w-4" />
          {back.label}
        </Link>
      )}
      <div className="f-head">
        <div className="min-w-0">
          <h1>{title}</h1>
          {sub && <p>{sub}</p>}
        </div>
        {children && <div className="f-actions">{children}</div>}
      </div>
    </>
  );
}

// ───────────── The flow card ─────────────

const FLOW_STEPS: (keyof FlowCounts)[] = ['needsTeam', 'needsMember', 'readyToStart', 'inProgress', 'inQc', 'readyToSend', 'delivered'];
/** The list a count opens. Delivered orders are closed, so they need their own tab. */
export const statusHref = (s: keyof FlowCounts): string => (s === 'delivered' ? '/orders?tab=delivered&status=delivered' : `/orders?status=${s}`);

/** The seven counts, and what is late, due soon or has an issue. Each opens its list. */
export function FlowCard({ counts, overdue, dueSoon, openIssues }: { counts: FlowCounts; overdue: number; dueSoon: number; openIssues: number }) {
  const pills: { n: number; label: string; href: string; tone: string }[] = [
    { n: overdue, label: 'overdue', href: '/orders?tab=overdue', tone: 'R' },
    { n: dueSoon, label: 'due in 3 days', href: '/orders?tab=soon', tone: 'Y' },
    { n: openIssues, label: openIssues === 1 ? 'open issue' : 'open issues', href: '/issues', tone: 'B' },
  ];
  return (
    <section aria-label="Where the orders are" className="f-flow">
      <ol className="f-flow-steps">
        {FLOW_STEPS.map((s) => (
          <li key={s}>
            <Link href={statusHref(s)} className={cn(s === 'delivered' && 'end', counts[s] === 0 && 'zero')}>
              <b>{counts[s]}</b>
              <span>{statusLabel(s)}</span>
            </Link>
          </li>
        ))}
      </ol>
      <div className="f-flow-pills">
        {pills.map((p) => (
          <Link key={p.href} href={p.href} className={p.n === 0 ? 'zero' : p.tone}>
            <b>{p.n}</b> {p.label}
          </Link>
        ))}
      </div>
    </section>
  );
}

// ───────────── The eight steps ─────────────

/** The steps of one order with who did each. `compact` is one slim row of dots and names. */
export function StepRail({ rail, compact = false }: { rail: RailStep[]; compact?: boolean }) {
  // On a phone the row scrolls sideways: the step the order is at comes into view.
  const row = useRef<HTMLOListElement>(null);
  const at = rail.findIndex((r) => r.state === 'now');
  useEffect(() => {
    const el = row.current;
    const now = el?.children[at] as HTMLElement | undefined;
    if (el && now && el.scrollWidth > el.clientWidth) el.scrollLeft = now.offsetLeft - el.offsetLeft - (el.clientWidth - now.offsetWidth) / 2;
  }, [at]);
  return (
    <ol ref={row} aria-label="Steps" className={cn('f-rail', compact && 'slim')}>
      {rail.map((r, i) => (
        <li key={r.step} className={r.state} aria-current={r.state === 'now' ? 'step' : undefined} title={compact && r.by ? `${r.label}: ${r.by}` : undefined}>
          <span className="f-dot">{r.state === 'done' ? <Check aria-hidden strokeWidth={3} /> : i + 1}</span>
          <b>
            {r.label}
            {r.state === 'done' && <span className="sr-only"> (done)</span>}
          </b>
          {!compact && r.by && <small>{r.by}</small>}
        </li>
      ))}
    </ol>
  );
}

/** Eight small bars and the step's short words. */
export function HandoffBars({ step, label }: { step: Step; label: string }) {
  const at = STEPS.findIndex((s) => s.step === step);
  const over = step === 'DELIVERED';
  return (
    <div>
      <div role="img" aria-label={`Step ${at + 1} of ${STEPS.length}: ${STEPS[at]?.label ?? label}`} className="f-mini">
        {STEPS.map((s, i) => (
          <i key={s.step} className={i < at || over ? 'done' : i === at ? 'now' : undefined} />
        ))}
      </div>
      <small className="f-small">{label}</small>
    </div>
  );
}

/** Who has the order now and what comes next. Amber when it is the reader's turn. */
export function NowLine({ person, next, yourTurn = false, sent = false }: { person: Person | null; next: string; yourTurn?: boolean; sent?: boolean }) {
  const Icon = yourTurn ? ArrowRight : Clock;
  return (
    <div className={cn('f-now', yourTurn && 'turn')}>
      <Icon aria-hidden />
      <p>
        <b>{sent && !person ? 'Sent' : yourTurn ? 'Your turn' : person ? `With ${person.name}` : 'With nobody yet'}</b>
        {next}
      </p>
    </div>
  );
}

/** The red line for an open issue, in the same shape as NowLine. */
export function IssueLineBox({ children }: { children: ReactNode }) {
  return (
    <div className="f-now issue">
      <CircleAlert aria-hidden />
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  );
}

// ───────────── People, figures and boxes ─────────────

/** Initials and a name. Nobody shows an empty ring. */
export function PersonCell({ person, none = 'Nobody yet', small, more = 0 }: { person: { name: string } | null; none?: string; /** A grey line under the name. */ small?: ReactNode; /** ADR 0155: how many more members the order has, shown as " +N". */ more?: number }) {
  return (
    <span className="f-who">
      {person ? <Avatar name={person.name} className="h-7 w-7 text-[11.5px]" /> : <span aria-hidden className="f-nobody">?</span>}
      <span className={cn('min-w-0', !person && 'text-ink-3')}>
        {person?.name ?? none}
        {person && more > 0 ? ` +${more}` : ''}
        {small && <small className="f-small">{small}</small>}
      </span>
    </span>
  );
}

export type Figure = { label: string; value: number; tone?: Tone; href?: string };

/** A row of big numbers. One with an address opens its list. */
export function Figures({ items }: { items: Figure[] }) {
  return (
    <div className="f-figs">
      {items.map((f) => {
        const look = f.value === 0 ? 'zero' : f.tone;
        const inside = (
          <>
            <b>{f.value}</b>
            <span>{f.label}</span>
          </>
        );
        return f.href ? (
          <Link key={f.label} href={f.href} className={look}>
            {inside}
          </Link>
        ) : (
          <div key={f.label} className={look}>
            {inside}
          </div>
        );
      })}
    </div>
  );
}

/** A white box. `action` is the link or button on the right of its title. */
export function Box({ title, count, action, children }: { title?: string; count?: number; action?: ReactNode; children: ReactNode }) {
  return (
    <section aria-label={title} className="f-box">
      {(title || action) && (
        <header>
          <h2>
            {title}
            {count !== undefined && <span className="f-count">{count}</span>}
          </h2>
          {action}
        </header>
      )}
      {children}
    </section>
  );
}

/** Nothing to show. `page` draws it as its own box; `children` are the buttons. */
export function EmptyState({ title, text, icon: Icon = Inbox, page = false, children }: { title: string; text?: string; icon?: LucideIcon; page?: boolean; children?: ReactNode }) {
  return (
    <div className={cn('f-empty', page && 'page')}>
      <Icon aria-hidden strokeWidth={1.8} />
      <b>{title}</b>
      {text && <p>{text}</p>}
      {children && <div className="f-actions">{children}</div>}
    </div>
  );
}

// ───────────── Choices ─────────────

export type Choice<T extends string> = { value: T; label: string; count?: number };
type ChoiceProps<T extends string> = { options: Choice<T>[]; value: T; onChange: (v: T) => void; label: string };

/** One choice of a few, such as the order tabs. */
export function Segmented<T extends string>({ options, value, onChange, label }: ChoiceProps<T>) {
  return (
    <div role="group" aria-label={label} className="f-seg">
      {options.map((o) => (
        <button key={o.value} type="button" aria-pressed={o.value === value} onClick={() => onChange(o.value)}>
          {o.label}
          {o.count !== undefined && <span>{o.count}</span>}
        </button>
      ))}
    </div>
  );
}

/** Underlined tabs of a page or a side panel. */
export function Tabs<T extends string>({ options, value, onChange, label }: ChoiceProps<T>) {
  return (
    <div role="tablist" aria-label={label} className="f-tabs">
      {options.map((o) => (
        <button key={o.value} type="button" role="tab" aria-selected={o.value === value} onClick={() => onChange(o.value)}>
          {o.label}
          {o.count !== undefined && <span>{o.count}</span>}
        </button>
      ))}
    </div>
  );
}

// ───────────── Orders ─────────────

/** The order page. A project with several orders names the one to open. */
export const orderHref = (o: Pick<OrderRow, 'projectId' | 'orderId' | 'phase'>): string => orderPath(o.projectId, o.phase ? { order: o.orderId } : {});

export function DueCell({ dueAt, overdue }: Pick<OrderRow, 'dueAt' | 'overdue'>) {
  if (!dueAt) return <span className="text-ink-3">No date</span>;
  return (
    <span className={cn('whitespace-nowrap', overdue && 'font-semibold text-late')}>
      {niceDay(dueAt)}
      {overdue && <small className="block text-[12.5px] font-medium">Overdue</small>}
    </span>
  );
}

/** Orders, one a row; a row opens its order. On a phone each order is a card. Put it inside a Box. */
export function OrdersTable({ rows, label = 'Orders', onDeleted }: { rows: OrderRow[]; label?: string; /** With it, a thread the caller may delete has its bin at the end of the row. */ onDeleted?: () => void }) {
  const router = useRouter();
  const bins = !!onDeleted && rows.some((o) => o.canDelete);
  return (
    <div className="f-scroll">
      <table aria-label={label} className="f-table f-orders">
        <thead>
          <tr>
            {['Client', 'Service', 'Assigned to', 'Due', 'Handoff', 'Status'].map((h) => (
              <th key={h} scope="col">
                {h}
              </th>
            ))}
            {bins && (
              <th scope="col">
                <span className="sr-only">Delete</span>
              </th>
            )}
          </tr>
        </thead>
        <tbody>
          {rows.map((o) => {
            const href = orderHref(o);
            return (
              <tr
                key={o.orderId}
                className="go"
                onClick={(e) => {
                  // The client's name is a real link; a click on it, or on selected text, is not the row's.
                  if ((e.target as HTMLElement).closest('a, button, [role=dialog]') || window.getSelection()?.toString()) return;
                  router.push(href);
                }}
              >
                <td>
                  <Link href={href} className="f-name">
                    {o.client}
                  </Link>
                  <small className="f-small">{[o.orderNumber ?? (o.bdt ? 'BDT' : 'No order number'), o.phase].filter(Boolean).join(' · ')}</small>
                </td>
                <td>{o.service}</td>
                <td>
                  <PersonCell person={assigneesOf(o)[0] ?? null} more={assigneesOf(o).length - 1} none={o.team ? o.team.name : 'No team yet'} />
                </td>
                <td>
                  <DueCell dueAt={o.dueAt} overdue={o.overdue} />
                </td>
                <td>
                  <HandoffBars step={o.step} label={o.stepLabel} />
                </td>
                <td className="f-status">
                  <StatusChip status={o.status} sent={o.sent} />
                </td>
                {bins && <td className="f-bin">{o.canDelete && <DeleteThread thread={o} onDone={onDeleted} className="text-late" />}</td>}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
