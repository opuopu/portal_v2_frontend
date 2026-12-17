'use client';

import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { Pager } from '@/components/pager';
import { useAccess } from '@/lib/auth/access';
import type { PageMeta } from '@/lib/sync/types';
import type { SyncRun } from '@/lib/work/v2';
import { niceWhen } from '@/lib/when';
import { cn } from '@/lib/utils';
import { SyncTitle } from '@/components/sync/sync-tabs';
import { Chip } from '@/components/ui/display';
import { EmptyCard } from '@/components/ui/feedback';
import { Table, Td, Th, Tr } from '@/components/ui/table';
import { ScrollText } from 'lucide-react';

/** "Manual" or "Schedule" from the server's word, for a run with no person on it. */
const startedBy = (trigger: string) => trigger.charAt(0).toUpperCase() + trigger.slice(1).toLowerCase().replace(/_/g, ' ');

/** Super Admin: every KAM sheet sync, newest first. */
export function SyncLog() {
  const access = useAccess();
  const allowed = access.data?.systemRole === 'SUPER_ADMIN';
  const [page, setPage] = useState(1);
  const q = useQuery({ queryKey: ['sync', 'runs', page], queryFn: () => api.requestFull<SyncRun[], PageMeta>(`/sync/runs?page=${page}&limit=25`), enabled: allowed });
  if (access.isLoading) return <p className="text-muted-foreground">Loading…</p>;
  if (!allowed) return <p className="text-muted-foreground">Only Super Admin can open the sync log.</p>;
  const rows = q.data?.data ?? [];
  return (
    <section className="space-y-4">
      <SyncTitle title="Sync log" subtitle="Every read of the KAM sheet, newest first." />
      {q.isLoading && <p className="text-sm text-ink-2">Loading…</p>}
      {q.isError && (
        <p role="alert" className="text-sm text-late-text">
          The log could not be loaded.
        </p>
      )}
      {q.data && rows.length === 0 && <EmptyCard icon={ScrollText} text="No syncs yet." />}
      {rows.length > 0 && (
        <div className="relative overflow-x-auto rounded-xl bg-paper shadow-card">
          <Table stack>
            <thead>
              <tr>
                <Th>Started</Th>
                <Th>Result</Th>
                <Th>Started by</Th>
                <Th className="text-right">Rows read</Th>
                <Th className="text-right">New</Th>
                <Th className="text-right">Filled</Th>
                <Th className="text-right">Errors</Th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <Tr key={r.id}>
                  <Td data-full className="py-2.5 whitespace-nowrap max-md:font-semibold">{niceWhen(r.startedAt)}</Td>
                  <Td className="py-2.5">
                    <Chip tone={r.ok ? 'done' : 'danger'}>{r.ok ? 'OK' : 'Failed'}</Chip>
                    {r.message && <span className={cn('mt-1 block max-w-[46ch] text-xs', r.ok ? 'text-ink-2' : 'text-late-text')}>{r.message}</span>}
                  </Td>
                  <Td className="py-2.5 whitespace-nowrap text-ink-2">{r.user ? r.user.fullName : startedBy(r.trigger)}</Td>
                  <Td data-label="Read" className="py-2.5 text-right tabular-nums">{r.rowsRead}</Td>
                  <Td data-label="New" className="py-2.5 text-right tabular-nums">{r.created}</Td>
                  <Td data-label="Filled" className="py-2.5 text-right tabular-nums">{r.filled}</Td>
                  <Td data-label="Errors" className="py-2.5 text-right">{r.errors > 0 ? <Chip tone="warn">{String(r.errors)}</Chip> : <span className="tabular-nums">0</span>}</Td>
                </Tr>
              ))}
            </tbody>
          </Table>
        </div>
      )}
      <Pager meta={q.data?.meta} onPage={setPage} />
    </section>
  );
}
