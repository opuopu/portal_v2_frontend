'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { useAccess } from '@/lib/auth/access';
import { Button } from '@/components/ui/button';
import { Chip } from '@/components/ui/display';
import { BackLink, PageHeader } from '@/components/ui/page';
import { EntryActions, can } from './entry-actions';
import { SafeHtml } from './safe-html';
import { TextAreaField } from './text-area';
import { attachmentName, openAttachment } from '@/lib/update-sheet/files';
import {
  ACTIVITY_LABEL, entryStatus, formatDateTime, updateToLabel, type Activity, type Entry,
} from '@/lib/update-sheet/types';

export function ActivityLog({ items }: { items: Activity[] }) {
  if (items.length === 0) return <p className="text-muted-foreground">No activity yet. Add a comment to start the log.</p>;
  return (
    <ol className="space-y-3">
      {items.map((a) => (
        <li key={a.id} className="border-l-2 border-line pl-4">
          <p className="text-sm text-ink-2">
            <span className="font-medium text-foreground">{a.actor?.fullName ?? 'Someone'}</span> {ACTIVITY_LABEL[a.type] ?? a.type.toLowerCase()}
            {a.meta?.reference ? ` (${a.meta.reference})` : ''} ·{' '}
            <time className="tabular-nums text-xs text-muted-foreground" dateTime={a.createdAt}>
              {formatDateTime(a.createdAt)}
            </time>
          </p>
          {a.content && <p className="mt-1 whitespace-pre-wrap text-sm">{a.content}</p>}
        </li>
      ))}
    </ol>
  );
}

export function EntryDetail({ id }: { id: string }) {
  const access = useAccess();
  const qc = useQueryClient();
  const [comment, setComment] = useState('');
  const [fileError, setFileError] = useState('');

  const entry = useQuery({ queryKey: ['update-sheet', 'entry', id], queryFn: () => api.request<Entry>(`/update-sheet/${id}`) });
  const log = useQuery({ queryKey: ['update-sheet', 'activities', id], queryFn: () => api.request<Activity[]>(`/update-sheet/${id}/activities`) });
  const post = useMutation({
    mutationFn: () => api.request(`/update-sheet/${id}/activities`, { method: 'POST', body: { content: comment.trim() } }),
    onSuccess: () => {
      setComment('');
      void qc.invalidateQueries({ queryKey: ['update-sheet'] });
    },
  });

  if (entry.isLoading) return <p className="text-muted-foreground">Loading…</p>;
  if (entry.isError || !entry.data) {
    return (
      <div className="space-y-3">
        <p role="alert" className="text-late-text">{entry.error?.message ?? 'Could not load this entry.'}</p>
        <BackLink href="/more/update-sheet" label="Back to Update Sheet" />
      </div>
    );
  }
  const e = entry.data;
  const allowed = can(access.data);

  return (
    <section className="max-w-3xl space-y-6">
      <div className="space-y-3">
        <PageHeader back={{ href: '/more/update-sheet', label: 'Back to Update Sheet' }} title={e.clientName} subtitle={`Order #${e.orderNumber} on ${e.profile.name}`} />
        <div className="flex flex-wrap gap-2">
          <Chip tone={e.sentAt ? 'done' : e.salesComment ? 'warn' : 'neutral'}>{entryStatus(e)}</Chip>
          <Chip>{updateToLabel(e.updateTo)}</Chip>
          {e.tlCheckedAt && <Chip tone="done">{`TL checked by ${e.tlCheckedBy?.fullName ?? 'a team lead'}`}</Chip>}
        </div>
        <p className="text-sm text-ink-2">
          By {e.createdBy?.fullName ?? 'Unknown'} on {formatDateTime(e.createdAt)}
          {e.editedAt ? `, edited ${formatDateTime(e.editedAt)}` : ''}
          {e.sentAt ? `. Sent ${formatDateTime(e.sentAt)}${e.reference ? ` (${e.reference})` : ''}` : ''}
        </p>
      </div>

      <div className="space-y-4 rounded-xl bg-paper p-5 shadow-card">
      <SafeHtml html={e.message} />

      {e.attachments && (
        <div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => openAttachment(e.attachments as string).catch((err: Error) => setFileError(err.message))}
          >
            Open {attachmentName(e.attachments)}
          </Button>
          {fileError && <p role="alert" className="mt-2 text-sm text-late-text">{fileError}</p>}
        </div>
      )}
      {(e.opsComment || e.salesComment) && (
        <dl className="space-y-3 text-sm">
          {e.opsComment && (
            <div>
              <dt className="text-sm font-medium">Ops comment</dt>
              <dd className="whitespace-pre-wrap">{e.opsComment}</dd>
            </div>
          )}
          {e.salesComment && (
            <div>
              <dt className="text-sm font-medium">Sales comment</dt>
              <dd className="whitespace-pre-wrap">{e.salesComment}</dd>
            </div>
          )}
        </dl>
      )}
      </div>

      <div className="flex flex-wrap items-start gap-2 empty:hidden">
        <EntryActions entry={e} access={access.data} />
        {allowed.create && (
          <Button asChild variant="ghost">
            <Link href={`/more/update-sheet/${e.id}/edit`}>Edit</Link>
          </Button>
        )}
      </div>

      <div className="space-y-4 rounded-xl bg-paper p-5 shadow-card">
        <h2>Activity</h2>
        <form
          className="space-y-3"
          onSubmit={(ev) => {
            ev.preventDefault();
            if (comment.trim()) post.mutate();
          }}
        >
          <TextAreaField id="comment" label="Add a comment" value={comment} onChange={(ev) => setComment(ev.target.value)} error={post.error?.message} />
          <Button type="submit" disabled={!comment.trim() || post.isPending}>
            Post comment
          </Button>
        </form>
        {log.isLoading && <p className="text-muted-foreground">Loading…</p>}
        {log.isError && <p role="alert" className="text-late-text">{log.error.message}</p>}
        {log.data && <ActivityLog items={log.data} />}
      </div>
    </section>
  );
}
