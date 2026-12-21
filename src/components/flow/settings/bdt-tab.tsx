'use client';

import { useCallback, useState } from 'react';
import { Pager } from '@/components/pager';
import { useBdtLog, type BdtFilter } from '@/lib/flow/api';
import type { BdtLogRow } from '@/lib/flow/types';
import { niceWhen } from '@/lib/when';
import { PageError, PageLoading } from '../admin/states';
import { BdtFilters } from '../bdt-orders';
import { Box, EmptyState } from '../parts';

const STATE: Record<BdtLogRow['state'], { label: string; tone: string }> = {
  WIP: { label: 'WIP', tone: 'Y' },
  DELIVERED: { label: 'Delivered', tone: 'G' },
  REMOVED: { label: 'Removed', tone: '' },
};

/** ADR 0104: who added which BDT order. It stays after the order and its messages are removed, 30 days after delivery. */
export function BdtTab() {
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
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  <td>{r.orderNumber}</td>
                  <td>{r.client}</td>
                  <td>{r.profile}</td>
                  <td>{r.addedBy}</td>
                  <td className="whitespace-nowrap">{niceWhen(r.addedAt)}</td>
                  <td>
                    <span className={`f-chip ${STATE[r.state].tone}`}>{STATE[r.state].label}</span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <Pager meta={meta} onPage={setPage} />
    </Box>
  );
}
