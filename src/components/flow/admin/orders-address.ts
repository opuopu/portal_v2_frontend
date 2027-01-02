import type { OrdersQuery } from '@/lib/flow/api';
import type { OrdersTab, StatusKey } from '@/lib/flow/types';

// Every filter of the Orders page lives in the address. These two functions are the only way in and out.

export const ORDERS_LIMIT = 30;
export const ORDER_TABS: OrdersTab[] = ['open', 'overdue', 'soon', 'issues', 'delivered', 'cancelled', 'all'];
const STATUSES: StatusKey[] = ['needsTeam', 'needsMember', 'readyToStart', 'inProgress', 'inQc', 'readyToSend', 'delivered', 'cancelled'];

/** The query the address asks for. A tab or status the page does not know is ignored. */
export function parseOrdersAddress(sp: URLSearchParams): OrdersQuery {
  const tab = sp.get('tab');
  const status = sp.get('status');
  const page = Number.parseInt(sp.get('page') ?? '', 10);
  const text = (k: string) => sp.get(k)?.trim() || undefined;
  const day = (k: string) => (/^\d{4}-\d{2}-\d{2}$/.test(sp.get(k) ?? '') ? sp.get(k)! : undefined);
  return {
    tab: ORDER_TABS.includes(tab as OrdersTab) ? (tab as OrdersTab) : undefined,
    status: STATUSES.includes(status as StatusKey) ? (status as StatusKey) : undefined,
    serviceLineId: text('serviceLineId'),
    teamId: text('teamId'),
    assigneeId: text('assigneeId'),
    profileId: text('profileId'),
    from: day('from'),
    to: day('to'),
    q: text('q'),
    month: /^\d{4}-(0[1-9]|1[0-2])$/.test(sp.get('month') ?? '') ? sp.get('month')! : undefined,
    page: Number.isFinite(page) && page > 1 ? page : undefined,
  };
}

/** The address for a query. Nothing is written for a filter that is not set, so the plain list is just /orders. */
export function ordersHref(query: OrdersQuery): string {
  const sp = new URLSearchParams();
  const put = (k: string, v: string | number | undefined) => {
    if (v !== undefined && v !== '') sp.set(k, String(v));
  };
  put('tab', query.tab && query.tab !== 'open' ? query.tab : undefined);
  put('status', query.status);
  put('serviceLineId', query.serviceLineId);
  put('teamId', query.teamId);
  put('assigneeId', query.assigneeId);
  put('profileId', query.profileId);
  put('from', query.from);
  put('to', query.to);
  put('q', query.q);
  put('month', query.month);
  put('page', query.page && query.page > 1 ? query.page : undefined);
  const s = sp.toString();
  return s ? `/orders?${s}` : '/orders';
}
