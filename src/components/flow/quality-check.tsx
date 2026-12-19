'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Paged } from '@/components/pager';
import { ErrorState, Skeleton } from '@/components/ui/feedback';
import { api } from '@/lib/api';
import { invalidateFlow } from '@/lib/flow/keys';
import { QcCard, type QcList } from './ops/qc-card';
import { errText, useToast } from './ops/shared';
import { niceWhen } from '@/lib/when';
import Link from 'next/link';
import { orderPath } from '@/lib/flow/old-links';
import { Box, EmptyState, PageHead } from './parts';

const QC_KEY = ['work', 'qc'] as const;

export function QualityCheckPage() {
  const qc = useQueryClient();
  const toast = useToast();
  const q = useQuery({ queryKey: QC_KEY, queryFn: () => api.request<QcList>('/work/qc') });
  const done = (text: string) => {
    toast.show(text);
    void qc.invalidateQueries({ queryKey: QC_KEY });
    invalidateFlow(qc);
  };
  return (
    <>
      <PageHead title="Quality check" sub="Everything going to a client passes through here first." />
      <Box title="Waiting for you" count={q.data?.orders.length}>
        {q.isError ? (
          <ErrorState text={errText(q.error)} onRetry={() => void q.refetch()} />
        ) : !q.data ? (
          <div aria-busy="true" className="space-y-3">
            <Skeleton className="h-40 w-full" />
          </div>
        ) : q.data.orders.length === 0 ? (
          <EmptyState title="Nothing is waiting for you" />
        ) : (
          <Paged rows={q.data.orders} size={5} label="Pages of waiting">
            {(shown) => shown.map((o) => <QcCard key={o.orderId} order={o} checks={q.data.checklist} onDone={done} />)}
          </Paged>
        )}
      </Box>
      {q.data?.checked && (
        <Box title="Checked" count={q.data.checked.length}>
          {q.data.checked.length === 0 ? (
            <EmptyState title="Nothing checked yet" />
          ) : (
            <Paged rows={q.data.checked} label="Pages of checked">
              {(shown) => (
            <ul className="divide-y divide-line">
              {shown.map((c, i) => (
                <li key={`${c.projectId}-${c.at}-${i}`} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                  <span className="min-w-0">
                    <Link href={orderPath(c.projectId, {})} className="f-name">
                      {c.client}
                    </Link>
                    <small className="f-small">{[c.orderNumber, `${c.by}, ${niceWhen(c.at)}`].filter(Boolean).join(' · ')}</small>
                    {c.message && <small className="f-small">{c.message.slice(0, 140)}</small>}
                  </span>
                  <span className={c.result === 'APPROVED' ? 'f-chip G' : 'f-chip R'}>{c.result === 'APPROVED' ? 'Approved' : 'Sent back'}</span>
                </li>
              ))}
            </ul>
              )}
            </Paged>
          )}
        </Box>
      )}
      {toast.node}
    </>
  );
}
