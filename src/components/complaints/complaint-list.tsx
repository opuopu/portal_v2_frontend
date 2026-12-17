'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { useAccess } from '@/lib/auth/access';
import { useSession } from '@/lib/auth/session';
import { MessageSquareWarning, Plus } from 'lucide-react';
import { Dialog } from '@/components/ui/dialog';
import { Chip, type ChipTone } from '@/components/ui/display';
import { EmptyCard } from '@/components/ui/feedback';
import { BACK_TO_MORE, FilterPills, PageHeader } from '@/components/ui/page';
import { FilterPick } from '@/components/ui/pick-pill';
import { Button } from '@/components/ui/button';
import { Pager } from '@/components/pager';
import { SelectField } from '@/components/update-sheet/text-area';
import { SafeHtml } from '@/components/update-sheet/safe-html';
import { attachmentName, openAttachment } from '@/lib/update-sheet/files';
import { STATUSES, formatDateTime, priorityLabel, statusLabel, type Complaint, type PageMeta } from '@/lib/ops/types';

const LIMIT = 20;
const STATUS_TONE: Record<string, ChipTone> = { OPEN: 'warn', IN_PROGRESS: 'ack', RESOLVED: 'done', REJECTED: 'neutral' };
const PRIORITY_TONE: Record<string, ChipTone> = { HIGH: 'danger', MEDIUM: 'warn', LOW: 'neutral' };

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
    <li className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3">
      <div className="min-w-0 flex-1 basis-60">
        <p className="text-sm font-semibold [overflow-wrap:anywhere] text-ink">{complaint.subject}</p>
        <p className="mt-0.5 text-xs text-ink-2">
          {complaint.uniqueId}
          {manager ? `, from ${complaint.creator?.fullName ?? 'Unknown'}` : ''}, {formatDateTime(complaint.createdAt)}
        </p>
      </div>
      <div className="flex items-center gap-2">
        <Chip tone={PRIORITY_TONE[complaint.priority]}>{`${priorityLabel(complaint.priority)} priority`}</Chip>
        <Chip tone={STATUS_TONE[complaint.status]}>{statusLabel(complaint.status)}</Chip>
      </div>
      <Button type="button" size="sm" variant="outline" aria-label={`View details of ${complaint.subject}`} onClick={() => setOpen(true)}>
        View details
      </Button>
      {open && (
        <Dialog wide title={complaint.subject} subtitle={`${complaint.uniqueId}, ${priorityLabel(complaint.priority)} priority, ${statusLabel(complaint.status)}`} onClose={() => setOpen(false)}>
        <div className="space-y-4">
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
            <p className="text-sm text-ink-2">
              Closed by {complaint.resolvedBy?.fullName ?? 'a manager'}, {formatDateTime(complaint.resolvedAt)}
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
            <p role="alert" className="text-sm text-late-text">
              {error.message}
            </p>
          )}
        </div>
        </Dialog>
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
    <section className="space-y-5">
      <PageHeader
        back={BACK_TO_MORE}
        title="Complaints"
        subtitle={isManager ? 'Complaints from the team. Open one to answer it.' : 'Raise a complaint and follow what happens to it.'}
        actions={
          access.data &&
          access.data.systemRole !== 'VIEWER' && (
            <Button asChild>
              <Link href="/more/complaints/new">
                <Plus aria-hidden className="h-4 w-4" />
                Raise a complaint
              </Link>
            </Button>
          )
        }
      />

      <div className="flex flex-wrap items-center justify-between gap-3">
        {isManager && (
          <FilterPills<'mine' | 'all'>
            label="Which complaints"
            value={view}
            onChange={(k) => {
              setScope(k);
              setPage(1);
            }}
            options={[
              { value: 'mine', label: 'My complaints' },
              { value: 'all', label: 'All complaints' },
            ]}
          />
        )}
        <FilterPick
          label="Status"
          value={status}
          onChange={(v) => {
            setStatus(v);
            setPage(1);
          }}
          options={STATUSES.map(([value, label]) => ({ value, label }))}
        />
      </div>

      {list.isLoading && <p className="text-muted-foreground">Loading…</p>}
      {list.isError && (
        <p role="alert" className="text-late-text">
          {list.error.message}
        </p>
      )}
      {list.isSuccess && rows.length === 0 && (
        <EmptyCard
          icon={MessageSquareWarning}
          text={
            status
              ? 'No complaints with this status. Choose All to see the rest.'
              : view === 'all'
                ? 'No complaints have been raised yet.'
                : 'You have not raised a complaint. Use Raise a complaint if something needs attention.'
          }
        />
      )}
      {rows.length > 0 && (
        <ul className="divide-y divide-line rounded-xl bg-paper shadow-card">
          {rows.map((c) => (
            <ComplaintRow key={c.id} complaint={c} manager={view === 'all' && isManager} />
          ))}
        </ul>
      )}
      <Pager meta={list.data?.meta} onPage={setPage} />
    </section>
  );
}
