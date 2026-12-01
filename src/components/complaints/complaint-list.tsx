'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { useAccess } from '@/lib/auth/access';
import { useSession } from '@/lib/auth/session';
import { Button } from '@/components/ui/button';
import { Pager } from '@/components/pager';
import { SelectField } from '@/components/update-sheet/text-area';
import { SafeHtml } from '@/components/update-sheet/safe-html';
import { attachmentName, openAttachment } from '@/lib/update-sheet/files';
import { STATUSES, formatDateTime, priorityLabel, statusLabel, type Complaint, type PageMeta } from '@/lib/ops/types';

const LIMIT = 20;

function ComplaintRow({ complaint, manager }: { complaint: Complaint; manager: boolean }) {
  const { user } = useSession();
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [next, setNext] = useState(complaint.status);
  const [confirming, setConfirming] = useState(false);
  const closed = complaint.status === 'RESOLVED' || complaint.status === 'REJECTED';
  const mine = !!user && complaint.creator?.id === user.id;

  const refresh = () => void qc.invalidateQueries({ queryKey: ['complaints'] });
  const change = useMutation({
    mutationFn: () => api.request(`/complaints/${complaint.id}/status`, { method: 'PATCH', body: { status: next } }),
    onSuccess: refresh,
  });
  const remove = useMutation({
    mutationFn: () => api.request(`/complaints/${complaint.id}`, { method: 'DELETE' }),
    onSuccess: refresh,
  });
  const download = useMutation({ mutationFn: (key: string) => openAttachment(key) });
  const error = change.error ?? remove.error ?? download.error;

  return (
    <li>
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className="block w-full space-y-1 px-4 py-3 text-left hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-ring"
      >
        <span className="flex flex-wrap items-baseline justify-between gap-x-4">
          <span className="text-sm font-medium">{complaint.subject}</span>
          <span className="tabular-nums text-xs text-muted-foreground">{complaint.uniqueId}</span>
        </span>
        <span className="block text-[13px] text-ink-2">
          {statusLabel(complaint.status)} · {priorityLabel(complaint.priority)} priority
          {manager ? ` · from ${complaint.creator?.fullName ?? 'Unknown'}` : ''} · {formatDateTime(complaint.createdAt)}
        </span>
      </button>
      {open && (
        <div className="space-y-4 border-t border-line px-4 py-4">
          <SafeHtml html={complaint.message} />
          {complaint.supportingDocs.length > 0 && (
            <ul className="space-y-1">
              {complaint.supportingDocs.map((key) => (
                <li key={key}>
                  <Button type="button" variant="link" className="h-auto p-0" onClick={() => download.mutate(key)}>
                    {attachmentName(key)}
                  </Button>
                </li>
              ))}
            </ul>
          )}
          {complaint.resolvedAt && (
            <p className="text-[13px] text-ink-2">
              Closed by {complaint.resolvedBy?.fullName ?? 'a manager'} · {formatDateTime(complaint.resolvedAt)}
            </p>
          )}
          {manager && !closed && (
            <div className="flex flex-wrap items-end gap-3">
              <SelectField id={`status-${complaint.id}`} label="Status" value={next} onChange={(e) => setNext(e.target.value)}>
                {STATUSES.map(([k, l]) => (
                  <option key={k} value={k}>
                    {l}
                  </option>
                ))}
              </SelectField>
              <Button type="button" variant="outline" disabled={next === complaint.status || change.isPending} onClick={() => change.mutate()}>
                Update status
              </Button>
            </div>
          )}
          {mine && !confirming && (
            <Button type="button" variant="ghost" size="sm" onClick={() => setConfirming(true)}>
              Delete my complaint
            </Button>
          )}
          {confirming && (
            <div className="flex gap-2">
              <Button type="button" variant="destructive" size="sm" disabled={remove.isPending} onClick={() => remove.mutate()}>
                Delete for good
              </Button>
              <Button type="button" variant="ghost" size="sm" onClick={() => setConfirming(false)}>
                Keep it
              </Button>
            </div>
          )}
          {error && (
            <p role="alert" className="text-[13px] text-late-text">
              {error.message}
            </p>
          )}
        </div>
      )}
    </li>
  );
}

export function ComplaintList() {
  const access = useAccess();
  const isManager = !!access.data?.capabilities?.isComplaintManager;
  const [scope, setScope] = useState<'mine' | 'all'>('mine');
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);
  // A person who is not a manager always sees their own list, whatever the tab state says.
  const view = isManager ? scope : 'mine';

  const list = useQuery({
    queryKey: ['complaints', view, status, page],
    queryFn: () => {
      const q = new URLSearchParams({ page: String(page), limit: String(LIMIT) });
      if (status) q.set('status', status);
      return api.requestFull<Complaint[], PageMeta>(`${view === 'all' ? '/complaints' : '/complaints/me'}?${q}`);
    },
  });
  const rows = list.data?.data ?? [];

  return (
    <section className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1>Complaints</h1>
        {access.data && access.data.systemRole !== 'VIEWER' && (
          <Button asChild>
            <Link href="/more/complaints/new">Raise a complaint</Link>
          </Button>
        )}
      </div>

      <div className="flex flex-wrap items-end justify-between gap-4">
        {isManager ? (
          <div role="group" aria-label="Which complaints" className="flex gap-1">
            {(
              [
                ['mine', 'My complaints'],
                ['all', 'All complaints'],
              ] as const
            ).map(([k, l]) => (
              <Button
                key={k}
                type="button"
                size="sm"
                variant={view === k ? 'outline' : 'ghost'}
                aria-pressed={view === k}
                onClick={() => {
                  setScope(k);
                  setPage(1);
                }}
              >
                {l}
              </Button>
            ))}
          </div>
        ) : (
          <span />
        )}
        <div className="w-44">
          <SelectField
            id="complaint-status"
            label="Status"
            value={status}
            onChange={(e) => {
              setStatus(e.target.value);
              setPage(1);
            }}
          >
            <option value="">All</option>
            {STATUSES.map(([k, l]) => (
              <option key={k} value={k}>
                {l}
              </option>
            ))}
          </SelectField>
        </div>
      </div>

      {list.isLoading && <p className="text-muted-foreground">Loading…</p>}
      {list.isError && (
        <p role="alert" className="text-late-text">
          {list.error.message}
        </p>
      )}
      {list.isSuccess && rows.length === 0 && (
        <p className="text-muted-foreground">
          {status
            ? 'No complaints with this status. Choose All to see the rest.'
            : view === 'all'
              ? 'No complaints have been raised yet.'
              : 'You have not raised a complaint. Use Raise a complaint if something needs attention.'}
        </p>
      )}
      {rows.length > 0 && (
        <ul className="divide-y divide-line rounded-xl border border-line">
          {rows.map((c) => (
            <ComplaintRow key={c.id} complaint={c} manager={view === 'all' && isManager} />
          ))}
        </ul>
      )}
      <Pager meta={list.data?.meta} onPage={setPage} />
    </section>
  );
}
