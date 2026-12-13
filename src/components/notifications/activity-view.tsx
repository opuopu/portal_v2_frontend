'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  AtSign,
  Bell,
  BellOff,
  CalendarDays,
  CheckCircle2,
  Clock,
  FolderPlus,
  MessageSquare,
  Zap,
  type LucideIcon,
} from 'lucide-react';
import { api } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { EmptyState, ErrorState, Skeleton } from '@/components/ui/feedback';
import { FilterPills, PageHeader } from '@/components/ui/page';
import { ListFooter } from '@/components/work/list-footer';
import { activityKey, markAllReadLocally, markReadLocally } from '@/lib/notifications/live';
import { cn } from '@/lib/utils';
import { readPath, type AppNotification } from '@/lib/realtime/notifications';
import { noticeHref } from '@/lib/realtime/work-notice';
import {
  ACTIVITY_FILTERS,
  ACTIVITY_PAGE,
  activityKind,
  activityLine,
  activityPreview,
  groupByDay,
  projectNameOf,
  type ActivityFilter,
  type ActivityKind,
} from '@/lib/notifications/activity';
import { useUnreadCount, useUrgentCount } from './unread';

const ICON: Record<ActivityKind, LucideIcon> = {
  message: MessageSquare,
  quick: Zap,
  status: CheckCircle2,
  waiting: Clock,
  meeting: CalendarDays,
  issue: AlertTriangle,
  project: FolderPlus,
  mention: AtSign,
  other: Bell,
};

const EMPTY: Record<ActivityFilter, string> = {
  all: 'No activity yet. Messages, meetings and issues on your projects show up here.',
  unread: 'You are all caught up.',
  urgent: 'Nothing urgent. Normal updates are under All.',
  updates: 'No updates yet.',
  meetings: 'No meeting notifications yet.',
  issues: 'No issue notifications yet.',
};

type Row = AppNotification;
type Page = { data: Row[]; meta: { nextCursor: string | null } | null };

const time = (iso: string) => new Date(iso).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });

/** ADR 0043, 0047: every notification of the person, newest first, grouped by day, 20 at a time on a server cursor. */
export function ActivityView() {
  const qc = useQueryClient();
  const router = useRouter();
  const unread = useUnreadCount();
  const urgent = useUrgentCount();
  const [filter, setFilter] = useState<ActivityFilter>('all');
  const list = useInfiniteQuery({
    queryKey: activityKey(filter),
    initialPageParam: '',
    queryFn: ({ pageParam }) =>
      api.requestFull<Row[], { nextCursor: string | null }>(
        `/notifications?limit=${ACTIVITY_PAGE}&filter=${filter}${pageParam ? `&cursor=${pageParam}` : ''}`,
      ) as Promise<Page>,
    getNextPageParam: (last) => last.meta?.nextCursor ?? undefined,
  });
  const rows = list.data?.pages.flatMap((p) => p.data) ?? [];

  // ADR 0047: marks change the loaded rows and the count in place; Mark all read is one request.
  const markOne = useMutation({ mutationFn: (id: string) => api.request(readPath({ id }), { method: 'POST' }) });
  const markAll = useMutation({ mutationFn: () => api.request('/notifications/read-all', { method: 'POST' }), onSuccess: () => markAllReadLocally(qc) });
  const { hasNextPage, isFetchingNextPage, isFetchNextPageError, fetchNextPage } = list;

  const open = (n: Row) => {
    if (n.readAt === null) {
      // Shown as read at once; the server confirms.
      markReadLocally(qc, n.id, true);
      markOne.mutate(n.id);
    }
    router.push(noticeHref(n));
  };

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-5">
      <PageHeader
        title="Activity"
        subtitle="Messages, meetings and issues on your projects."
        actions={
          <Button type="button" variant="outline" size="sm" disabled={(unread === 0 && !rows.some((r) => r.readAt === null)) || markAll.isPending} onClick={() => markAll.mutate()}>
            Mark all read
          </Button>
        }
      />
      <FilterPills label="Show" options={ACTIVITY_FILTERS.map((f) => (f.value === 'unread' && unread > 0 ? { ...f, count: unread } : f.value === 'urgent' && urgent > 0 ? { ...f, count: urgent, tone: 'danger' as const } : f))} value={filter} onChange={setFilter} />

      {list.isLoading && (
        <div className="space-y-2" aria-label="Loading">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-14 w-full" />
          ))}
        </div>
      )}
      {list.isError && <ErrorState text="Could not load your activity." onRetry={() => void list.refetch()} />}
      {list.isSuccess && rows.length === 0 && <EmptyState text={EMPTY[filter]} />}

      {groupByDay(rows).map((g) => (
        <section key={g.label} aria-label={g.label}>
          <h2 className="mb-2 px-1 text-[13px] font-medium text-ink-2">{g.label}</h2>
          <ul className="divide-y divide-line overflow-hidden rounded-xl bg-paper shadow-card">
            {g.rows.map((n) => {
              const Icon = ICON[activityKind(n.type)];
              const unreadRow = n.readAt === null;
              const { who, what } = activityLine(n);
              const project = projectNameOf(n);
              const preview = activityPreview(n);
              return (
                <li key={n.id}>
                  <button
                    type="button"
                    data-unread={unreadRow ? 'true' : undefined}
                    onClick={() => open(n)}
                    className="flex w-full items-start gap-3 px-4 py-3 text-left hover:bg-surface-2 focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-accent-bar/35 focus-visible:ring-inset"
                  >
                    <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-surface text-icon">
                      <Icon aria-hidden className="h-4 w-4" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className={cn('block text-sm text-ink', unreadRow && 'font-semibold')}>
                        {who ? (
                          <>
                            {who} <span className={unreadRow ? '' : 'text-ink-2'}>{what}</span>
                          </>
                        ) : (
                          what
                        )}
                      </span>
                      {project && <span className="block truncate text-[13px] text-ink-2">{project}</span>}
                      {preview && <span className="block truncate text-[13px] text-ink-3">{preview}</span>}
                    </span>
                    <span className="flex shrink-0 items-center gap-2 text-xs text-ink-3">
                      {n.muted && <BellOff aria-label="Muted project" className="h-3.5 w-3.5" />}
                      <time dateTime={n.createdAt}>{time(n.createdAt)}</time>
                      {unreadRow && <span aria-label="Unread" className="h-2 w-2 rounded-full bg-mine" />}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      ))}

      {/* ADR 0047: the next 20 when the end of the list scrolls near. */}
      <ListFooter hasMore={!!hasNextPage} loading={isFetchingNextPage} failed={isFetchNextPageError} onMore={() => void fetchNextPage()} />
    </div>
  );
}
