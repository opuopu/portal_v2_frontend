import { KAM_LABEL, dayMonth, money, type Item, type ProjectHead, type ProjectView, type WorkEvent } from '@/lib/work/v2';

export { dayMonth, money };

// T-272 / ADR 0060 §2.6: a project's orders. Response shape of GET /work/projects/:id/orders, the thread split
// by order and the wording (docs/03-design/v4-ui-wording.md §1.1 to §1.5).

export type OrderRow = {
  id: string;
  /** The order number from the KAM sheet. */
  kamOrderId: string | null;
  status: string;
  startDate: string | null;
  deadlineAt: string | null;
  valueCents: number | null;
  instructionUrl: string | null;
  deliveredBy: string | null;
  /** When KAM turned it Delivered, when the portal saw that change. */
  deliveredAt: string | null;
  /** Messages on this order (cancelled ones left out). */
  messageCount: number;
  isCurrent: boolean;
};
/** An order in the KAM sheet that could not be added yet (v4 UI wording §1.7); sent to the Sales side only. */
export type WaitingOrder = { orderNumber: string; missing: string[] };
export type OrdersView = { orders: OrderRow[]; totalValueCents: number | null; waiting?: WaitingOrder[] };

/** §1.7: the banner on a project whose new order waits on the sheet. */
export const waitingText = (w: WaitingOrder): string => `New order #${w.orderNumber} is waiting. Fill these in the KAM sheet first: ${w.missing.join(', ')}`;

/** True when the loaded events hold this order's ORDER_ADDED line (the thread then draws the line from the event). */
export const hasOrderEvent = (events: readonly WorkEvent[], orderId: string): boolean => events.some((e) => e.type === 'ORDER_ADDED' && e.orderId === orderId);

export const ordersKey = (projectId: string) => ['work', 'project-orders', projectId] as const;

export const ORDER_TEXT = {
  all: 'All',
  current: 'current',
  chipTip: "Show only this order's messages",
  show: 'Show',
  hide: 'Hide',
  heading: 'Orders',
  currentMark: 'Current',
  sheet: 'Instruction sheet',
  loadError: 'Could not load this page. Reload to try again.',
} as const;

export const statusWord = (status: string): string => KAM_LABEL[status] ?? status;
export const orderNo = (o: Pick<OrderRow, 'kamOrderId'>): string => `#${o.kamOrderId ?? '–'}`;
export const isClosedOrder = (o: Pick<OrderRow, 'status' | 'isCurrent'>): boolean => !o.isCurrent && (o.status === 'DELIVERED' || o.status === 'CANCELLED');

/** §1.2: "#FO1842 Delivered", "#FO2210 WIP current". */
export const chipLabel = (o: OrderRow): string => `${orderNo(o)} ${statusWord(o.status)}${o.isCurrent ? ` ${ORDER_TEXT.current}` : ''}`;

/**
 * §1.1: the centered line where an order starts. An added order's line comes from its ORDER_ADDED event
 * (`orderAddedText`); this one is for an order with no event (from the migration), which drops the word "New".
 */
export const orderLine = (o: OrderRow, first: boolean): string =>
  [
    `${first ? 'Order' : 'New order'} ${orderNo(o)}`,
    o.startDate ? `started ${dayMonth(o.startDate)}` : null,
    o.deadlineAt ? `due ${dayMonth(o.deadlineAt)}` : 'no due date',
    o.valueCents !== null ? money(o.valueCents) : null,
  ]
    .filter(Boolean)
    .join(' · ');

/** §1.3: the collapsed block, without the "Show" link. */
export const collapsedText = (o: OrderRow, count: number): string => {
  const state = o.status === 'DELIVERED' && o.deliveredAt ? `Delivered ${dayMonth(o.deliveredAt)}` : statusWord(o.status);
  return `${count} ${count === 1 ? 'message' : 'messages'} on ${orderNo(o)} · ${state}`;
};

/** §1.4: "<client> | <profile> | $<value>" with the current order's value; no value, no last part. */
export const orderTitle = (p: Pick<ProjectHead, 'clientName' | 'profileName' | 'name'>, orders: OrderRow[] | undefined, fallback: string): string => {
  const current = orders?.find((o) => o.isCurrent);
  if (!current || !p.clientName) return fallback;
  return [p.clientName, p.profileName, current.valueCents !== null ? money(current.valueCents) : null].filter(Boolean).join(' | ');
};

/** §1.5: the two lines of an order in the Project panel. */
export const panelLine1 = (o: OrderRow): string => [orderNo(o), statusWord(o.status), o.valueCents !== null ? money(o.valueCents) : null].filter(Boolean).join(' · ');
export const panelLine2 = (o: OrderRow): string =>
  [o.startDate ? `Started ${dayMonth(o.startDate)}` : null, o.deadlineAt ? `due ${dayMonth(o.deadlineAt)}` : 'no due date'].filter(Boolean).join(' · ');
export const deliveredByText = (team: string): string => `Delivered by ${team}`;
export const totalText = (cents: number): string => `Project total: ${money(cents)}`;

/** A stretch of the thread that belongs to one order (null: written before the project had orders). */
export type OrderRun = { key: string; order: OrderRow | null; items: Item[]; events: WorkEvent[] };

/**
 * The loaded thread in time order, cut where the order changes. Events of an item stay with the item; a message
 * or note with no order (or an order not in the list) stays in the stretch it falls in.
 */
export const splitByOrder = (view: Pick<ProjectView, 'items' | 'events'>, orders: OrderRow[]): OrderRun[] => {
  const byId = new Map(orders.map((o) => [o.id, o]));
  type Entry = { at: number; rank: number; orderId: string | null; item?: Item; event?: WorkEvent };
  const entries: Entry[] = [];
  for (const i of view.items) entries.push({ at: new Date(i.createdAt).getTime(), rank: 1, orderId: i.orderId ?? null, item: i });
  for (const e of view.events) if (e.itemId === null) entries.push({ at: new Date(e.at).getTime(), rank: 0, orderId: e.orderId ?? null, event: e });
  entries.sort((a, b) => a.at - b.at || a.rank - b.rank);
  const bound = new Map<string, WorkEvent[]>();
  for (const e of view.events) if (e.itemId !== null) bound.set(e.itemId, [...(bound.get(e.itemId) ?? []), e]);

  const runs: OrderRun[] = [];
  let run: OrderRun | null = null;
  for (const en of entries) {
    const order = en.orderId ? (byId.get(en.orderId) ?? null) : null;
    if (!run || (order && order.id !== run.order?.id)) {
      run = { key: `${order?.id ?? 'none'}:${runs.length}`, order, items: [], events: [] };
      runs.push(run);
    }
    if (en.item) {
      run.items.push(en.item);
      run.events.push(...(bound.get(en.item.id) ?? []));
    } else if (en.event) run.events.push(en.event);
  }
  return runs;
};

/** Messages to name on a collapsed stretch: the order's full count when this is its only stretch on screen. */
export const runCount = (run: OrderRun, runs: OrderRun[]): number => {
  if (!run.order) return run.items.length;
  const alone = runs.filter((r) => r.order?.id === run.order?.id).length === 1;
  return alone ? Math.max(run.order.messageCount, run.items.length) : run.items.length;
};
