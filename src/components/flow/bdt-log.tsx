'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Trash2 } from 'lucide-react';
import { Pager } from '@/components/pager';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { useBdtLog, useDeleteBdtOrder, type BdtFilter } from '@/lib/flow/api';
import { homePath, useFlowRole } from '@/lib/flow/role';
import type { BdtLogRow } from '@/lib/flow/types';
import { errorText } from '@/lib/org/org';
import { niceWhen } from '@/lib/when';
import { PageError, PageLoading } from './admin/states';
import { useToast } from './admin/toast';
import { BdtFilters } from './bdt-orders';
import { Box, EmptyState, orderHref, PageHead } from './parts';

const STATE: Record<BdtLogRow['state'], { label: string; tone: string }> = {
  WIP: { label: 'WIP', tone: 'Y' },
  DELIVERED: { label: 'Delivered', tone: 'G' },
  REMOVED: { label: 'Removed', tone: '' },
  DELETED: { label: 'Deleted', tone: '' },
};

const hrefOf = (projectId: string, orderId: string) => orderHref({ projectId, orderId, phase: null });

/** Deleting cannot be undone, so it names the order and asks once. */
function DeleteOrder({ row, onClose, onDone }: { row: BdtLogRow; onClose: () => void; onDone: () => void }) {
  const remove = useDeleteBdtOrder();
  return (
    <Dialog title="Delete order" subtitle={[row.orderNumber, row.client].filter(Boolean).join(', ')} onClose={onClose}>
      <div className="space-y-3">
        <p>The order, its messages and its files are deleted for BDT and Sales. This can&apos;t be undone. Its line stays in this list as Deleted.</p>
        {remove.isError && (
          <p role="alert" className="text-sm text-late-text">
            {errorText(remove.error)}
          </p>
        )}
        <div className="flex gap-2">
          <Button type="button" variant="destructive" disabled={remove.isPending} onClick={() => remove.mutate(row.orderId, { onSuccess: onDone })}>
            {remove.isPending ? 'Deleting…' : 'Delete order'}
          </Button>
          <Button type="button" variant="ghost" onClick={onClose}>
            Keep
          </Button>
        </div>
      </div>
    </Dialog>
  );
}

/** ADR 0104: who added which BDT order. It stays after the order and its messages are removed, 30 days after delivery. */
export function BdtLog() {
  const [deleting, setDeleting] = useState<BdtLogRow | null>(null);
  const router = useRouter();
  const toast = useToast();
  const [page, setPage] = useState(1);
  const [filter, setFilter] = useState<BdtFilter>({});
  const q = useBdtLog(page, 20, filter);
  const change = useCallback((patch: BdtFilter) => {
    setFilter((f) => ({ ...f, ...patch }));
    setPage(1);
  }, []);
  if (q.isPending) return <PageLoading />;
  if (q.isError && !q.data) return <PageError text="The BDT log could not be loaded." onRetry={() => void q.refetch()} />;
  const { rows, meta } = q.data!;
  return (
    <Box title="BDT log" count={meta?.total ?? 0}>
      <p className="mb-3 text-sm text-ink-2">Every order BDT added. An order and its messages are removed 30 days after delivery; this line stays.</p>
      <BdtFilters query={filter} onChange={change} />
      {rows.length === 0 ? (
        <EmptyState title={Object.values(filter).some(Boolean) ? 'No orders found' : 'Nothing added yet'} />
      ) : (
        <div className="f-scroll">
          <table aria-label="BDT log" className="f-table">
            <thead>
              <tr>
                {['Order ID', 'Client', 'Profile', 'Added by', 'Added', 'Status'].map((h) => (
                  <th key={h} scope="col">
                    {h}
                  </th>
                ))}
                <th scope="col">
                  <span className="sr-only">Delete</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr
                  key={r.id}
                  className={r.projectId ? 'go' : undefined}
                  onClick={(e) => {
                    if (!r.projectId || (e.target as HTMLElement).closest('a, button') || window.getSelection()?.toString()) return;
                    router.push(hrefOf(r.projectId, r.orderId));
                  }}
                >
                  <td>
                    {r.projectId ? (
                      <Link href={hrefOf(r.projectId, r.orderId)} className="f-name">
                        {r.orderNumber ?? 'Not added'}
                      </Link>
                    ) : (
                      (r.orderNumber ?? 'Not added')
                    )}
                  </td>
                  <td>{r.client}</td>
                  <td>{r.profile}</td>
                  <td>{r.addedBy}</td>
                  <td className="whitespace-nowrap">{niceWhen(r.addedAt)}</td>
                  <td>
                    <span className={`f-chip ${STATE[r.state].tone}`}>{STATE[r.state].label}</span>
                  </td>
                  <td className="text-right">
                    {(r.state === 'WIP' || r.state === 'DELIVERED') && (
                      <button
                        type="button"
                        aria-label={`Delete order ${r.orderNumber ?? `of ${r.client}`}`}
                        title="Delete order"
                        onClick={() => setDeleting(r)}
                        className="inline-grid h-9 w-9 place-items-center rounded-md text-late hover:bg-chip-danger-bg focus-visible:outline-[3px] focus-visible:outline-amber"
                      >
                        <Trash2 aria-hidden className="h-[18px] w-[18px]" strokeWidth={1.8} />
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <Pager meta={meta} onPage={setPage} />
      {deleting && (
        <DeleteOrder
          row={deleting}
          onClose={() => setDeleting(null)}
          onDone={() => {
            setDeleting(null);
            toast.show('Order deleted');
          }}
        />
      )}
      {toast.node}
    </Box>
  );
}

/** /bdt: Super Admin only. Anyone else goes to their own home. */
export function BdtLogPage() {
  const { role, loading } = useFlowRole();
  const router = useRouter();
  const allowed = role === 'SUPER_ADMIN';
  useEffect(() => {
    if (!loading && !allowed) router.replace(homePath(role));
  }, [loading, allowed, role, router]);
  if (loading || !allowed) return <PageLoading />;
  return (
    <>
      <PageHead title="BDT" />
      <BdtLog />
    </>
  );
}
