'use client';

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, ApiError } from '@/lib/api';
import { useAccess, type Access } from '@/lib/auth/access';
import { Button } from '@/components/ui/button';
import { Field } from '@/components/auth/field';
import { Pager } from '@/components/pager';
import { RichEditor } from '@/components/update-sheet/rich-editor';
import { SafeHtml } from '@/components/update-sheet/safe-html';
import { plainText } from '@/lib/update-sheet/sanitize';
import { formatDateTime, type Announcement, type PageMeta } from '@/lib/ops/types';

const LIMIT = 20;

/** Posting, editing and deleting need the announcement permission. The server checks it again. */
export const canPostAnnouncement = (access: Pick<Access, 'toolPermissions'> | undefined) =>
  !!access?.toolPermissions?.includes('ANNOUNCEMENT_CREATE');

function AnnouncementForm({ item, onDone }: { item?: Announcement; onDone: () => void }) {
  const qc = useQueryClient();
  const [title, setTitle] = useState(item?.title ?? '');
  const [body, setBody] = useState(item?.body ?? '');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState('');
  const key = item?.id ?? 'new';

  const save = useMutation({
    mutationFn: async () => {
      const found: Record<string, string> = {};
      if (!title.trim()) found.title = 'Enter a title';
      if (!plainText(body)) found.body = 'Write the announcement';
      if (Object.keys(found).length) throw Object.assign(new Error('invalid'), { found });
      const payload = { title: title.trim(), body };
      return api.request(item ? `/announcements/${item.id}` : '/announcements', { method: item ? 'PATCH' : 'POST', body: payload });
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['announcements'] });
      onDone();
    },
    onError: (e) => {
      const found = (e as { found?: Record<string, string> }).found;
      if (found) return setErrors(found);
      const fe: Record<string, string> = {};
      if (e instanceof ApiError) for (const s of e.errorSources) fe[s.path.split('.').pop() ?? ''] = s.message;
      setErrors(fe);
      setFormError(Object.keys(fe).length ? '' : e.message);
    },
  });

  return (
    <form
      className="max-w-2xl space-y-4 rounded-xl border border-line p-4"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        setErrors({});
        setFormError('');
        save.mutate();
      }}
    >
      <Field id={`a-title-${key}`} label="Title" value={title} onChange={(e) => setTitle(e.target.value)} error={errors.title} autoFocus />
      <RichEditor id={`a-body-${key}`} label="Announcement" initial={item?.body ?? ''} onChange={setBody} error={errors.body} />
      {formError && (
        <p role="alert" className="text-[13px] text-late-text">
          {formError}
        </p>
      )}
      <div className="flex gap-2">
        <Button type="submit" disabled={save.isPending}>
          {save.isPending ? 'Saving…' : item ? 'Save changes' : 'Post announcement'}
        </Button>
        <Button type="button" variant="ghost" onClick={onDone}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

function AnnouncementCard({ item, canPost }: { item: Announcement; canPost: boolean }) {
  const qc = useQueryClient();
  const [editing, setEditing] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const remove = useMutation({
    mutationFn: () => api.request(`/announcements/${item.id}`, { method: 'DELETE' }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['announcements'] }),
  });
  if (editing) return <li className="p-4"><AnnouncementForm item={item} onDone={() => setEditing(false)} /></li>;
  return (
    <li className="space-y-3 px-4 py-4">
      <div>
        <h2 className="text-base">{item.title}</h2>
        <p className="text-[13px] text-ink-2">
          {item.author?.fullName ?? 'Unknown'} · {formatDateTime(item.createdAt)}
        </p>
      </div>
      <SafeHtml html={item.body} />
      {canPost && (
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="outline" size="sm" onClick={() => setEditing(true)}>
            Edit
          </Button>
          {!confirming ? (
            <Button type="button" variant="ghost" size="sm" onClick={() => setConfirming(true)}>
              Delete
            </Button>
          ) : (
            <>
              <Button type="button" variant="destructive" size="sm" disabled={remove.isPending} onClick={() => remove.mutate()}>
                Delete for good
              </Button>
              <Button type="button" variant="ghost" size="sm" onClick={() => setConfirming(false)}>
                Keep it
              </Button>
            </>
          )}
        </div>
      )}
      {remove.error && (
        <p role="alert" className="text-[13px] text-late-text">
          {remove.error.message}
        </p>
      )}
    </li>
  );
}

export function AnnouncementList() {
  const access = useAccess();
  const canPost = canPostAnnouncement(access.data);
  const [page, setPage] = useState(1);
  const [posting, setPosting] = useState(false);
  const list = useQuery({
    queryKey: ['announcements', page],
    queryFn: () => api.requestFull<Announcement[], PageMeta>(`/announcements?page=${page}&limit=${LIMIT}`),
  });
  const rows = list.data?.data ?? [];

  return (
    <section className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1>Announcements</h1>
        {canPost && !posting && (
          <Button type="button" onClick={() => setPosting(true)}>
            Post announcement
          </Button>
        )}
      </div>
      {canPost && posting && <AnnouncementForm onDone={() => setPosting(false)} />}
      {list.isLoading && <p className="text-muted-foreground">Loading…</p>}
      {list.isError && (
        <p role="alert" className="text-late-text">
          {list.error.message}
        </p>
      )}
      {list.isSuccess && rows.length === 0 && (
        <p className="text-muted-foreground">
          {canPost ? 'No announcements yet. Post the first one for the whole company.' : 'No announcements yet. New ones show up here.'}
        </p>
      )}
      {rows.length > 0 && (
        <ul className="divide-y divide-line rounded-xl border border-line">
          {rows.map((a) => (
            <AnnouncementCard key={a.id} item={a} canPost={canPost} />
          ))}
        </ul>
      )}
      <Pager meta={list.data?.meta} onPage={setPage} />
    </section>
  );
}
