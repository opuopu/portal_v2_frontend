'use client';

import { Suspense, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Search } from 'lucide-react';
import { Pager } from '@/components/pager';
import { Select } from '@/components/ui/controls';
import { Button } from '@/components/ui/button';
import { orderPath } from '@/lib/flow/old-links';
import { useFlowRole } from '@/lib/flow/role';
import { useKamMonths, useOrders, useOverview, type OrdersQuery } from '@/lib/flow/api';
import { earlierMonth, monthLabel, MonthSelect } from './month-select';
import type { OrdersTab } from '@/lib/flow/types';
import { AddOrderDialog, EditOrderDialog } from './add-order';
import { BdtFilters, BdtOrdersTable } from './bdt-orders';
import { mayStartOrder, StartOrderDialogs } from './new-order';
import { orderFilterSelects, OrdersFilters } from './orders-filters';
import { ORDERS_LIMIT, ordersHref, parseOrdersAddress } from './admin/orders-address';
import { PageError, PageLoading } from './admin/states';
import { useToast } from './admin/toast';
import { Box, EmptyState, OrdersTable, PageHead, Tabs, statusLabel, type Choice } from './parts';

const TAB_LABEL: Record<OrdersTab, string> = { open: 'Open', overdue: 'Overdue', soon: 'Due in 3 days', issues: 'With issues', delivered: 'Delivered', cancelled: 'Cancelled', all: 'All' };
const TAB_ORDER: OrdersTab[] = ['open', 'overdue', 'soon', 'issues', 'delivered', 'all'];

/** ADR 0104: BDT orders have no due date and no issues. */
const BDT_TAB_ORDER: OrdersTab[] = ['open', 'delivered'];

function Orders() {
  const router = useRouter();
  const { role } = useFlowRole();
  const bdt = role === 'BDT';
  const [importing, setImporting] = useState(false);
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const toast = useToast();
  const open = (id: string) => router.push(orderPath(id));
  const params = useSearchParams();
  // Everything is read from the address on every render; nothing is kept in state.
  const query = parseOrdersAddress(new URLSearchParams(params?.toString() ?? ''));
  // Cancelled is a tab of an earlier month only.
  if (query.tab === 'cancelled' && !query.month) query.tab = undefined;
  const tab = query.tab ?? 'open';
  const go = (patch: Partial<OrdersQuery>) => router.push(ordersHref({ ...query, page: undefined, ...patch }));

  const list = useOrders({ ...query, limit: ORDERS_LIMIT });
  // Sales has no service lines, and that answer is not theirs to ask for.
  const lines = useOverview({ enabled: role === 'SUPER_ADMIN' || role === 'VIEWER' || role.startsWith('OPS_') }).data?.serviceLines ?? [];
  const meta = list.data?.meta;
  const rows = list.data?.rows ?? [];
  const months = useKamMonths().data;
  const earlier = earlierMonth(months, query.month);
  const currentMonth = months?.find((m) => m.current);
  // An earlier month also lists its Cancelled orders, next to Delivered.
  const tabOrder = bdt ? BDT_TAB_ORDER : earlier ? TAB_ORDER.flatMap((t) => (t === 'delivered' ? [t, 'cancelled' as const] : [t])) : TAB_ORDER;
  const tabs: Choice<OrdersTab>[] = tabOrder.map((t) => ({ value: t, label: bdt && t === 'open' ? 'WIP' : TAB_LABEL[t], count: meta?.tabs?.[t] }));
  const narrowed = [query.status && statusLabel(query.status), query.teamId && 'one team', query.assigneeId && 'one person'].filter(Boolean) as string[];

  return (
    <>
      <PageHead title="Orders">
        {mayStartOrder(role) && (
          <Button type="button" variant="outline" onClick={() => setImporting(true)}>
            New order
          </Button>
        )}
        {bdt && (
          <Button type="button" onClick={() => setAdding(true)}>
            Add order
          </Button>
        )}
      </PageHead>
      <div className="flex flex-wrap items-end justify-between gap-x-4">
        {/* The tabs keep their full width; the selects move under them when there is no room. */}
        <div className="w-full min-w-0 sm:w-auto sm:flex-[1_1_40rem]">
          <Tabs label="Orders" options={tabs} value={tab} onChange={(t) => go({ tab: t })} />
        </div>
        <div className="flex flex-wrap items-center gap-x-3">
          <MonthSelect month={query.month} onChange={(month) => go({ month, ...(tab === 'cancelled' && !month ? { tab: undefined } : {}) })} />
          {orderFilterSelects(role).member && <OrdersFilters role={role} teamId={query.teamId} assigneeId={query.assigneeId} onChange={go} />}
        </div>
      </div>
      {bdt && <BdtFilters query={query} onChange={(patch) => router.replace(ordersHref({ ...query, page: undefined, ...patch }))} />}
      <div className="mb-4 flex flex-wrap items-center gap-3">
        {lines.length > 0 && (
          <Select aria-label="Service line" className="w-64 max-w-full" value={query.serviceLineId ?? ''} onChange={(e) => go({ serviceLineId: e.target.value || undefined })}>
            <option value="">All service lines</option>
            {lines.map((l) => (
              <option key={l.id} value={l.id}>
                {l.name}
              </option>
            ))}
          </Select>
        )}
        {narrowed.length > 0 && (
          <p className="text-sm text-ink-2">
            Showing {narrowed.join(', ')} ·{' '}
            <button type="button" className="f-link" onClick={() => go({ status: undefined, teamId: undefined, assigneeId: undefined })}>
              Clear filters
            </button>
          </p>
        )}
      </div>
      {earlier && !query.q && (
        <p className="mb-4 text-ink-2">
          Showing {monthLabel(earlier.month)}: orders of that month&apos;s KAM tab that are not in the {currentMonth ? monthLabel(currentMonth.month) : 'current'} tab.
        </p>
      )}
      {query.q && !bdt && (
        <p className="mb-4 text-ink-2">
          Results for &ldquo;{query.q}&rdquo; ·{' '}
          <Link href={ordersHref({ ...query, q: undefined, page: undefined })} className="f-link">
            Clear search
          </Link>
        </p>
      )}
      {list.isPending ? (
        <PageLoading />
      ) : list.isError && !list.data ? (
        <PageError text="The orders could not be loaded." onRetry={() => void list.refetch()} />
      ) : rows.length === 0 ? (
        query.q && !bdt ? (
          <EmptyState page icon={Search} title={`No order found for "${query.q.trim()}"`} text="It is not in the portal, or not in this list. What to check:">
            <ul className="mx-auto max-w-[560px] list-disc space-y-1 pl-5 text-left text-sm text-ink-2">
              <li>The Order ID is typed right. A # in front is fine; part of the ID also works.</li>
              <li>A new order: it must be a row in the KAM sheet with this Order ID. The portal reads the sheet every few minutes, so wait a little after adding it.</li>
              <li>The row&apos;s Delivered By must name an Operation team of the portal. If it is empty or misspelled, the order waits for the Operations Manager to choose a team.</li>
              <li>You see only the orders of your own team or service line. If it belongs to someone else, ask your Manager or the Super Admin.</li>
              <li>A tab or filter is on: open All, or clear the filters.</li>
            </ul>
          </EmptyState>
        ) : (
          <EmptyState page icon={Search} title="No orders here" text={bdt && (query.q || query.profileId || query.from || query.to) ? 'Try another word, or clear the filters.' : query.q ? 'Try another word, or clear the search.' : 'Nothing matches this list yet.'} />
        )
      ) : (
        <div aria-busy={list.isPlaceholderData} className={list.isPlaceholderData ? 'opacity-60' : undefined}>
          <Box>
            {bdt ? <BdtOrdersTable rows={rows} onEdit={(o) => setEditing(o.orderId)} /> : <OrdersTable rows={rows} onDeleted={() => toast.show('Thread deleted')} />}
          </Box>
          <Pager meta={meta} onPage={(page) => router.push(ordersHref({ ...query, page }))} />
        </div>
      )}
      {adding && <AddOrderDialog onClose={() => setAdding(false)} />}
      {editing && (
        <EditOrderDialog
          orderId={editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            toast.show('Order saved');
          }}
        />
      )}
      {importing && (
        <StartOrderDialogs
          role={role}
          onClose={() => setImporting(false)}
          onOpen={open}
          onToast={toast.show}
        />
      )}
      {toast.node}
    </>
  );
}

/** /orders: tabs, one service line select and the table, 30 to a page. Tab, status, service line, team, person, search word and page are all in the address. */
export function OrdersPage() {
  return (
    <Suspense fallback={<PageLoading />}>
      <Orders />
    </Suspense>
  );
}
