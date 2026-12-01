'use client';

import Link from 'next/link';
import { useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { useUnreadCount } from './unread';
import { describeNotification, readPath, type AppNotification } from '@/lib/realtime/notifications';
import { noticeHref } from '@/lib/realtime/work-notice';
import { formatDateTime } from '@/lib/ops/types';
import { bellKey, markAllReadLocally, markReadLocally } from '@/lib/notifications/live';

/** ADR 0037: the list shows the last 50; ADR 0043: the bell shows the last 10 and links to Activity. */
const LIMIT = 50;

/** The notifications of the signed-in person with Mark read, shown in the bell and, for roles without a queue, on My Work. */
export function NotificationList({ heading, onOpen, limit = LIMIT, footer }: { heading?: React.ReactNode; onOpen?: () => void; limit?: number; footer?: React.ReactNode }) {
  const qc = useQueryClient();
  const unread = useUnreadCount();
  const list = useInfiniteQuery({
    queryKey: bellKey(limit),
    initialPageParam: '',
    queryFn: ({ pageParam }) =>
      api.requestFull<AppNotification[], { nextCursor: string | null }>(`/notifications?limit=${limit}${pageParam ? `&cursor=${pageParam}` : ''}`),
    // One page only: the bell is a short recent list, not an archive.
    getNextPageParam: () => undefined,
  });
  const rows = list.data?.pages.flatMap((p) => p.data) ?? [];

  // ADR 0047: marks change the loaded rows and the count in place; Mark all read is one request.
  const markOne = useMutation({
    mutationFn: (id: string) => api.request(readPath({ id }), { method: 'POST' }),
    onSuccess: (_d, id) => markReadLocally(qc, id, true),
  });
  const markAll = useMutation({ mutationFn: () => api.request('/notifications/read-all', { method: 'POST' }), onSuccess: () => markAllReadLocally(qc) });
  const error = markOne.error ?? markAll.error;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        {heading}
        {unread > 0 && (
          <Button type="button" variant="outline" disabled={markAll.isPending} onClick={() => markAll.mutate()}>
            Mark all read
          </Button>
        )}
      </div>
      <p className="text-[13px] text-ink-2" data-testid="unread-summary">
        {unread > 0 ? `${unread} unread` : 'You are all caught up.'}
      </p>
      {list.isLoading && <p className="text-muted-foreground">Loading…</p>}
      {list.isError && (
        <p role="alert" className="text-late-text">
          Could not load your notifications. Reload the page to try again.
        </p>
      )}
      {error && (
        <p role="alert" className="text-[13px] text-late-text">
          {error.message}
        </p>
      )}
      {list.isSuccess && rows.length === 0 && (
        <p className="text-muted-foreground">Nothing needs you right now. When someone assigns you work or sends you an update, it shows up here.</p>
      )}
      {rows.length > 0 && (
        <ul className="divide-y divide-line rounded-xl border border-line bg-paper">
          {rows.map((n) => (
            <li key={n.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-3">
              <div className={n.readAt === null ? 'pl-3.5' : 'pl-3.5 text-ink-2'}>
                <Link
                  href={noticeHref(n)}
                  data-unread={n.readAt === null ? 'true' : undefined}
                  className={`block text-sm underline-offset-4 hover:underline ${n.readAt === null ? 'font-semibold' : ''}`}
                  onClick={() => {
                    if (n.readAt === null) markOne.mutate(n.id);
                    onOpen?.();
                  }}
                >
                  {describeNotification(n)}
                </Link>
                <time className="text-xs text-ink-3" dateTime={n.createdAt}>
                  {formatDateTime(n.createdAt)}
                </time>
              </div>
              {n.readAt === null && (
                <Button type="button" size="sm" variant="ghost" disabled={markOne.isPending} onClick={() => markOne.mutate(n.id)}>
                  Mark read
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
      {footer}
    </div>
  );
}
