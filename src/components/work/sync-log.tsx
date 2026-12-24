'use client';

import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { Pager } from '@/components/pager';
import { useAccess } from '@/lib/auth/access';
import type { PageMeta } from '@/lib/sync/types';
import Link from 'next/link';
import { syncRunSummary, type SyncRun, type SyncRunChange, type SyncRunDetails } from '@/lib/work/v2';
import { useThreadHref } from '@/lib/work/thread-link';
import { STATUSES } from '@/lib/projects/types';
import { niceWhen } from '@/lib/when';
import { cn } from '@/lib/utils';
import { SyncTitle } from '@/components/sync/sync-tabs';
import { Chip } from '@/components/ui/display';
import { EmptyCard } from '@/components/ui/feedback';
import { Table, Td, Th, Tr } from '@/components/ui/table';
import { ScrollText } from 'lucide-react';

/** "Manual" or "Schedule" from the server's word, for a run with no person on it. */
const startedBy = (trigger: string) => trigger.charAt(0).toUpperCase() + trigger.slice(1).toLowerCase().replace(/_/g, ' ');

const KIND_LABEL: Record<SyncRunDetails['items'][number]['kind'], string> = { created: 'New thread', joined: 'Joined', updated: 'Updated', skipped: 'Skipped' };

/** One side of a change, readable: a date for the deadline, the status in words, the rest as stored. */
const changeValue = (field: SyncRunChange['field'], v: string | null): string => {
  if (v === null || v === '') return 'empty';
  if (field === 'Deadline') return niceWhen(v);
  if (field === 'Order status') return STATUSES.find(([k]) => k === v)?.[1] ?? v;
  return v;
};

/** ADR 0118: the short line of what a run imported, and each order under it when opened. */
export function ImportDetails({ details }: { details: SyncRunDetails }) {
  const [open, setOpen] = useState(false);
  const href = useThreadHref();
  const summary = syncRunSummary(details);
  return (
    <div className="mt-1 text-xs">
      {details.items.length > 0 ? (
        <button type="button" aria-expanded={open} onClick={() => setOpen((v) => !v)} className="font-semibold text-ink underline-offset-4 hover:underline">
          {summary}
          <span className="font-normal text-ink-2"> · {open ? 'Hide' : 'Show'}</span>
        </button>
      ) : (
        <span className="font-semibold text-ink">{summary}</span>
      )}
      {open && (
        <ul className="mt-2 space-y-1.5" aria-label="What this run imported">
          {details.items.map((it, i) => (
            <li key={i} className="max-w-[60ch] leading-snug">
              <span className={cn('mr-1.5 font-semibold', it.kind === 'skipped' ? 'text-due-text' : 'text-done-text')}>{KIND_LABEL[it.kind]}</span>
              {it.projectId ? (
                <Link href={href(it.projectId)} className="text-ink underline underline-offset-2">
                  {[it.client, it.profile, it.orderNumber].filter(Boolean).join(' | ')}
                </Link>
              ) : (
                <span className="text-ink">{[it.client, it.profile, it.orderNumber].filter(Boolean).join(' | ')}</span>
              )}
              {it.team && <span className="text-ink-2"> · {it.team}</span>}
              {it.reason && <span className="block text-ink-2">{it.reason}</span>}
              {it.changes?.map((c) => (
                <span key={c.field} className="block break-all text-ink-2">
                  {c.field}: {changeValue(c.field, c.from)} → {changeValue(c.field, c.to)}
                </span>
              ))}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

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
      <SyncTitle title="Sync log" subtitle="Every read of the KAM sheet and every project added from it, newest first." />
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
                    {r.details && <ImportDetails details={r.details} />}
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
