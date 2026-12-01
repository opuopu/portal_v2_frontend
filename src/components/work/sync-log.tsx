'use client';

import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { Pager } from '@/components/pager';
import { useAccess } from '@/lib/auth/access';
import type { PageMeta } from '@/lib/sync/types';
import { dateTime, type SyncRun } from '@/lib/work/v2';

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
      <h1>Sync log</h1>
      {q.isLoading && <p className="text-muted-foreground">Loading…</p>}
      {q.isError && (
        <p role="alert" className="text-late-text">
          The log could not be loaded.
        </p>
      )}
      {q.data && rows.length === 0 && <p className="text-[15px] text-muted-foreground">No syncs yet.</p>}
      {rows.length > 0 && (
        <ul className="divide-y divide-line rounded-[10px] border border-line">
          {rows.map((r) => (
            <li key={r.id} className="space-y-1 px-4 py-3">
              <p className="flex flex-wrap items-baseline gap-x-3 text-[14px]">
                <span className="font-medium">{dateTime(r.startedAt)}</span>
                <span className={r.ok ? 'text-ink-2' : 'text-late-text'}>{r.ok ? 'OK' : 'Failed'}</span>
                <span className="text-[13px] text-ink-2">{`${r.trigger.toLowerCase()}${r.user ? ` · ${r.user.fullName}` : ''}`}</span>
              </p>
              <p className="text-[13px] text-muted-foreground">{`${r.rowsRead} rows read · ${r.created} new · ${r.filled} filled · ${r.errors} errors`}</p>
              {r.message && <p className="text-[13px]">{r.message}</p>}
            </li>
          ))}
        </ul>
      )}
      <Pager meta={q.data?.meta} onPage={setPage} />
    </section>
  );
}
