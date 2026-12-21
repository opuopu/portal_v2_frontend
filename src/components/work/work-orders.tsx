'use client';

import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { SystemNote } from '@/components/ui/conversation';
import { Chip } from '@/components/ui/display';
import { History, PageButton, type BubbleActions } from '@/components/work/work-history';
import { api } from '@/lib/api';
import { cn } from '@/lib/utils';
import { mergePage, type HistoryPage } from '@/lib/work/history';
import {
  ORDER_TEXT,
  chipLabel,
  collapsedText,
  deliveredByText,
  hasOrderEvent,
  isClosedOrder,
  orderLine,
  panelLine1,
  panelLine2,
  runCount,
  splitByOrder,
  totalText,
  type OrderRow,
  type OrdersView,
} from '@/lib/work/orders';
import { withParam } from '@/lib/work/paging';
import { withoutRepeatedSheets, type ProjectView } from '@/lib/work/v2';

// T-272 / ADR 0060 §2.6: order chips above the thread, the thread cut by order with closed orders folded, and
// the Orders list of the Project panel. Wording: docs/03-design/v4-ui-wording.md §1.1 to §1.5.

const FOCUS = 'focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-accent-bar/35';
const LINK = cn('font-medium text-brand underline underline-offset-2', FOCUS);

/** "All" and one chip per order; `value` null is All. Scrolls sideways on a phone. */
export function OrderChips({ orders, value, onChange, className }: { orders: OrderRow[]; value: string | null; onChange: (orderId: string | null) => void; className?: string }) {
  const chip = (on: boolean) =>
    cn('h-9 shrink-0 whitespace-nowrap rounded-full border px-3.5 text-xs font-semibold', on ? 'border-brand bg-brand-soft text-brand-pressed' : 'border-line bg-paper text-ink-2 hover:bg-surface', FOCUS);
  return (
    <div role="group" aria-label={ORDER_TEXT.heading} className={cn('mt-2 flex gap-1.5 overflow-x-auto pb-0.5', className)}>
      <button type="button" aria-pressed={value === null} onClick={() => onChange(null)} className={chip(value === null)}>
        {ORDER_TEXT.all}
      </button>
      {orders.map((o) => (
        <button key={o.id} type="button" aria-pressed={value === o.id} title={ORDER_TEXT.chipTip} onClick={() => onChange(o.id)} className={chip(value === o.id)}>
          {chipLabel(o)}
        </button>
      ))}
    </div>
  );
}

/** The line of an order that has no ORDER_ADDED event (an order from before orders existed): "Order #…". */
function OrderLine({ order }: { order: OrderRow }) {
  return (
    <div className="my-3">
      <SystemNote>{orderLine(order, true)}</SystemNote>
    </div>
  );
}

/**
 * "All": every order in time order; Delivered and Cancelled orders start folded. The order line is the order's
 * ORDER_ADDED event, drawn by the thread where it happened. An order with no such event gets its "Order #…" line
 * at its first stretch, unless earlier messages are still to load.
 */
export function OrderedHistory({ view, orders, focusId, actions }: { view: ProjectView; orders: OrderRow[]; focusId: string | null; actions: BubbleActions }) {
  const [opened, setOpened] = useState<Set<string>>(new Set());
  const runs = splitByOrder({ ...view, events: withoutRepeatedSheets(view.events) }, orders);
  const toggle = (key: string, open: boolean) =>
    setOpened((cur) => {
      const next = new Set(cur);
      if (open) next.add(key);
      else next.delete(key);
      return next;
    });
  return (
    <>
      {runs.map((run, index) => {
        const o = run.order;
        const part = <History view={{ ...view, items: run.items, events: run.events }} focusId={focusId} actions={actions} />;
        if (!o) return <div key={run.key}>{part}</div>;
        const firstStretch = runs.findIndex((r) => r.order?.id === o.id) === index;
        const drawLine = firstStretch && !hasOrderEvent(view.events, o.id) && (index > 0 || !view.hasOlder);
        const folds = isClosedOrder(o);
        // A linked message inside a folded order opens it.
        const open = !folds || opened.has(run.key) || (!!focusId && run.items.some((i) => i.id === focusId));
        if (!open)
          return (
            <div key={run.key} className="my-3 flex justify-center">
              <button type="button" aria-expanded={false} onClick={() => toggle(run.key, true)} className={cn('rounded-full border border-line bg-paper px-3 py-1.5 text-center text-xs text-ink-2 hover:bg-surface', FOCUS)}>
                {collapsedText(o, runCount(run, runs))} · <span className="font-medium text-brand underline underline-offset-2">{ORDER_TEXT.show}</span>
              </button>
            </div>
          );
        return (
          <section key={run.key} aria-label={chipLabel(o)}>
            {drawLine && <OrderLine order={o} />}
            {folds && (
              <p className={cn('mb-2 text-center text-xs', drawLine ? '-mt-1' : 'mt-3')}>
                <button type="button" aria-expanded onClick={() => toggle(run.key, false)} className={LINK}>
                  {ORDER_TEXT.hide}
                </button>
              </p>
            )}
            {part}
          </section>
        );
      })}
    </>
  );
}

/**
 * One order picked: only its messages, asked from the server so they are all reachable, a page at a time. The
 * key holds the project's last event id, so a new message or status change loads the latest page again.
 */
export function OrderThread({ projectId, order, view, focusId, actions }: { projectId: string; order: OrderRow; view: ProjectView; focusId: string | null; actions: BubbleActions }) {
  const qc = useQueryClient();
  const key = ['work', 'project-order-thread', projectId, order.id, view.lastEventId] as const;
  const base = withParam(`/work/projects/${projectId}/history`, 'orderId', order.id);
  const q = useQuery({ queryKey: key, queryFn: () => api.request<HistoryPage>(base), staleTime: Infinity, refetchOnWindowFocus: false, placeholderData: (prev) => prev });
  const [older, setOlder] = useState<{ loading: boolean; failed: boolean }>({ loading: false, failed: false });
  const page = q.data;

  const loadOlder = async () => {
    const cur = qc.getQueryData<HistoryPage>(key);
    if (!cur?.olderCursor || older.loading) return;
    setOlder({ loading: true, failed: false });
    try {
      const next = await api.request<HistoryPage>(`${base}&before=${encodeURIComponent(cur.olderCursor)}`);
      const merged = mergePage({ ...view, ...(qc.getQueryData<HistoryPage>(key) ?? cur) }, next, 'older');
      qc.setQueryData<HistoryPage>(key, { items: merged.items, events: merged.events, hasOlder: !!merged.hasOlder, olderCursor: merged.olderCursor ?? null, hasNewer: false, newerCursor: null });
      setOlder({ loading: false, failed: false });
    } catch {
      setOlder({ loading: false, failed: true });
    }
  };

  if (!page)
    return q.isError ? (
      <p role="alert" className="py-10 text-center text-sm text-ink-2">
        {ORDER_TEXT.loadError}
      </p>
    ) : (
      <p className="py-10 text-center text-sm text-ink-2">Loading…</p>
    );
  return (
    <>
      {page.hasOlder ? (
        <PageButton label="Load earlier messages" loading={older.loading} failed={older.failed} onClick={() => void loadOlder()} />
      ) : (
        !hasOrderEvent(page.events, order.id) && <OrderLine order={order} />
      )}
      <History view={{ ...view, items: page.items, events: page.events }} focusId={focusId} actions={actions} />
    </>
  );
}

/** Project panel: the Orders list (§1.5). Folded under its heading so the header stays short on a phone. */
export function OrdersSection({ data }: { data: OrdersView }) {
  if (data.orders.length === 0) return null;
  return (
    <details className="mt-2 rounded-lg bg-paper shadow-card">
      <summary className={cn('cursor-pointer px-3 py-2 font-serif text-base font-semibold text-ink', FOCUS)}>{ORDER_TEXT.heading}</summary>
      <ul className="divide-y divide-line border-t border-line">
        {data.orders.map((o) => (
          <li key={o.id} className="px-3 py-2 text-sm text-ink">
            <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <span className="font-medium">{panelLine1(o)}</span>
              {o.isCurrent && <Chip tone="done">{ORDER_TEXT.currentMark}</Chip>}
            </p>
            <p className="text-xs text-ink-2">{panelLine2(o)}</p>
            {(o.instructionUrl || o.deliveredBy) && (
              <p className="mt-0.5 flex flex-wrap gap-x-3 gap-y-1 text-xs text-ink-2">
                {o.instructionUrl && /^https?:\/\//i.test(o.instructionUrl) && (
                  <a href={o.instructionUrl} target="_blank" rel="noopener noreferrer" className={LINK}>
                    {ORDER_TEXT.sheet}
                  </a>
                )}
                {o.deliveredBy && <span>{deliveredByText(o.deliveredBy)}</span>}
              </p>
            )}
          </li>
        ))}
      </ul>
      {data.totalValueCents !== null && <p className="border-t border-line px-3 py-2 text-sm font-medium text-ink">{totalText(data.totalValueCents)}</p>}
    </details>
  );
}
