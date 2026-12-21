'use client';

import { Suspense, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Search } from 'lucide-react';
import { Pager } from '@/components/pager';
import { Select } from '@/components/ui/controls';
import { Button } from '@/components/ui/button';
import { KamImportDialog } from '@/components/work/kam-import';
import { MaintenanceForm } from '@/components/work/maintenance-form';
import { orderPath } from '@/lib/flow/old-links';
import { isSales, useFlowRole } from '@/lib/flow/role';
import { useOrders, useOverview, type OrdersQuery } from '@/lib/flow/api';
import type { FlowRole, OrdersTab } from '@/lib/flow/types';
import { AddOrderDialog, EditOrderDialog } from './add-order';
import { BdtFilters, BdtOrdersTable } from './bdt-orders';
import { ORDERS_LIMIT, ordersHref, parseOrdersAddress } from './admin/orders-address';
import { PageError, PageLoading } from './admin/states';
import { useToast } from './admin/toast';
import { Box, EmptyState, OrdersTable, PageHead, Tabs, statusLabel, type Choice } from './parts';

const TAB_LABEL: Record<OrdersTab, string> = { open: 'Open', overdue: 'Overdue', soon: 'Due in 3 days', issues: 'With issues', delivered: 'Delivered', all: 'All' };
const TAB_ORDER: OrdersTab[] = ['open', 'overdue', 'soon', 'issues', 'delivered', 'all'];

/** ADR 0104: BDT orders have no due date and no issues. */
const BDT_TAB_ORDER: OrdersTab[] = ['open', 'delivered'];

/** Sales and the Super Admin start an order by hand, from the KAM sheet. */
export const mayStartOrder = (role: FlowRole): boolean => isSales(role) || role === 'SUPER_ADMIN';

function Orders() {
  const router = useRouter();
  const { role } = useFlowRole();
  const bdt = role === 'BDT';
  const [importing, setImporting] = useState(false);
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const [maintenance, setMaintenance] = useState(false);
  const toast = useToast();
  const open = (id: string) => router.push(orderPath(id));
  const params = useSearchParams();
  // Everything is read from the address on every render; nothing is kept in state.
  const query = parseOrdersAddress(new URLSearchParams(params?.toString() ?? ''));
  const tab = query.tab ?? 'open';
  const go = (patch: Partial<OrdersQuery>) => router.push(ordersHref({ ...query, page: undefined, ...patch }));

  const list = useOrders({ ...query, limit: ORDERS_LIMIT });
  // Sales has no service lines, and that answer is not theirs to ask for.
  const lines = useOverview({ enabled: role === 'SUPER_ADMIN' || role === 'VIEWER' || role.startsWith('OPS_') }).data?.serviceLines ?? [];
  const meta = list.data?.meta;
  const rows = list.data?.rows ?? [];
  const tabs: Choice<OrdersTab>[] = (bdt ? BDT_TAB_ORDER : TAB_ORDER).map((t) => ({ value: t, label: bdt && t === 'open' ? 'WIP' : TAB_LABEL[t], count: meta?.tabs?.[t] }));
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
      <Tabs label="Orders" options={tabs} value={tab} onChange={(t) => go({ tab: t })} />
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
        <EmptyState page icon={Search} title="No orders here" text={bdt && (query.q || query.profileId || query.from || query.to) ? 'Try another word, or clear the filters.' : query.q ? 'Try another word, or clear the search.' : 'Nothing matches this list yet.'} />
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
        <KamImportDialog
          onClose={() => setImporting(false)}
          onOpen={(id) => {
            setImporting(false);
            open(id);
          }}
          onCreated={(text, project, visible) => {
            setImporting(false);
            toast.show(text);
            if (visible) open(project.id);
          }}
          canAddOrder
          onOrderAdded={(text, project) => {
            setImporting(false);
            toast.show(text);
            open(project.id);
          }}
          // A maintenance project starts from one of the person's own profiles, so it is for Sales only.
          onMaintenance={
            isSales(role)
              ? () => {
                  setImporting(false);
                  setMaintenance(true);
                }
              : undefined
          }
        />
      )}
      {maintenance && <MaintenanceForm onClose={() => setMaintenance(false)} onOpen={(id) => open(id)} onCreated={(id) => open(id)} />}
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
