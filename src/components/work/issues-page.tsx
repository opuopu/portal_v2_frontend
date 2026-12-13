'use client';

import { useRef, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useJumpToRow } from '@/lib/work/jump';
import { cn } from '@/lib/utils';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { Pager } from '@/components/pager';
import type { PageMeta } from '@/lib/ops/types';
import { api } from '@/lib/api';
import { ProjectChips } from '@/components/work/kam-parts';
import { Button } from '@/components/ui/button';
import { Chip } from '@/components/ui/display';
import { EmptyState, ErrorState, Skeleton } from '@/components/ui/feedback';
import { FilterPills, PageHeader } from '@/components/ui/page';
import { ChangeStatusDialog } from '@/components/work/work-dialogs';
import { IssueFiles } from '@/components/work/issue-files';
import { TeamFilter } from '@/components/work/work-filters';
import { useWorkFilters } from '@/lib/work/filters';
import { COUNTS_KEY, ISSUE_STATUS_LABEL, dayAndClock, projectLine, teamLabel, type IssueList, type IssueRow, type Side } from '@/lib/work/v2';

type Filter = 'open' | 'resolved' | 'all';

const TONE: Record<string, 'danger' | 'new' | 'done' | 'neutral'> = { OPEN: 'danger', DISPUTE: 'danger', WIP: 'new', RESOLVED: 'done', CANCELLED: 'neutral' };

const LIMIT = 20;
/** A deep link looks through this many pages for its row at most. */
const FIND_PAGES = 25;
const NO_MORE = { hasNextPage: false, isFetchingNextPage: false, isFetchNextPageError: false, fetchNextPage: () => undefined };

/** One issue as a row: what and its status, then where and who, with the actions on the right. */
export function IssueCard({
  issue,
  onChange,
  side = null,
  showTeam = false,
  highlight = false,
}: {
  issue: IssueRow;
  onChange: (i: IssueRow) => void;
  side?: Side | null;
  showTeam?: boolean;
  highlight?: boolean;
}) {
  const team = showTeam ? teamLabel(side, issue.project?.operationTeam, issue.project?.salesTeam) : '';
  const resolved = issue.status === 'RESOLVED';
  const facts = [
    issue.project?.name || projectLine(issue.project),
    team,
    `Raised by ${issue.raisedBy.fullName}`,
    dayAndClock(issue.createdAt),
    resolved && issue.resolvedBy ? `Resolved by ${issue.resolvedBy.fullName}${issue.resolvedAt ? ` · ${dayAndClock(issue.resolvedAt)}` : ''}` : '',
  ].filter(Boolean);
  return (
    <li id={`row-${issue.id}`} className={cn('flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3', highlight && 'ring-2 ring-inset ring-brand/40')}>
      <div className="min-w-0 flex-1 basis-64">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <h2 className="min-w-0 text-sm font-semibold text-ink">{issue.reasonLabel}</h2>
          <Chip tone={TONE[issue.status] ?? 'neutral'}>{ISSUE_STATUS_LABEL[issue.status]}</Chip>
          <ProjectChips p={issue.project} side={side} />
        </div>
        <p className="mt-0.5 text-[13px] text-ink-2 [overflow-wrap:anywhere]">{facts.join(' · ')}</p>
        {issue.summary && issue.summary !== issue.reasonLabel && <p className="mt-1 line-clamp-2 text-[13px] text-ink">{issue.summary}</p>}
        {issue.files && issue.files.length > 0 && (
          <div className="mt-2">
            <IssueFiles files={issue.files} />
          </div>
        )}
      </div>
      {(issue.project || issue.canChangeStatus) && (
        <div className="flex shrink-0 flex-wrap gap-2">
          {issue.project && (
            <Button asChild variant="outline" size="sm">
              <Link href={`/my-work?project=${issue.project.id}`}>Open project</Link>
            </Button>
          )}
          {issue.canChangeStatus && (
            <Button type="button" variant="outline" size="sm" onClick={() => onChange(issue)}>
              Change status
            </Button>
          )}
        </div>
      )}
    </li>
  );
}

/** The Issues page: filter, one row per issue, 20 to a page. */
export function IssuesView({ projectId, teamId, salesTeamId }: { projectId?: string; teamId?: string; salesTeamId?: string } = {}) {
  const qc = useQueryClient();
  const [filter, setFilter] = useState<Filter>('open');
  const [editing, setEditing] = useState<IssueRow | null>(null);
  const linkedTeam = teamId ?? salesTeamId;
  const f = useWorkFilters('issues', linkedTeam ? [linkedTeam] : undefined);
  // T-322: a dashboard link names a team. When the team is not in this person's own filter list it is still sent, with a way to take it off.
  const [linkedOff, setLinkedOff] = useState(false);
  const linked = teamId && !linkedOff && f.ready && f.teamIds.length === 0 && !f.teams.some((t) => t.id === teamId) ? teamId : null;
  // A Sales team's Running issues box: the issues of that Sales team's projects, sent until "Show all" takes it off.
  const salesLinked = salesTeamId && !linkedOff ? salesTeamId : null;
  // ADR 0043: /issues?issue=<id> opens the page that holds that issue, scrolls to it and rings it for 3 seconds.
  const target = useSearchParams()?.get('issue') ?? null;
  // T-323: numbered pages. `null` means "the page that holds the linked issue", until the person picks a page or a filter.
  const [page, setPage] = useState<number | null>(target ? null : 1);
  const top = useRef<HTMLElement>(null);
  const q = useQuery({
    queryKey: ['work', 'issues', filter, projectId ?? null, f.teamKey || linked || '', salesLinked, page ?? `find:${target}`],
    queryFn: async () => {
      const load = (n: number) => {
        const sp = f.apply(new URLSearchParams({ filter }), false);
        if (projectId) sp.set('projectId', projectId);
        if (linked) sp.set('teamIds', linked);
        if (salesLinked) sp.set('salesTeamId', salesLinked);
        sp.set('page', String(n));
        sp.set('limit', String(LIMIT));
        return api.requestFull<IssueList, PageMeta>(`/work/issues?${sp.toString()}`);
      };
      if (page !== null) {
        const got = await load(page);
        // The page emptied (its last issue was resolved): fall back to the last page there is.
        return page > 1 && got.data.items.length === 0 && got.meta && got.meta.totalPage < page ? load(Math.max(1, got.meta.totalPage)) : got;
      }
      const first = await load(1);
      let at = first;
      const has = () => at.data.items.some((i) => i.id === target);
      while (!has() && at.meta && at.meta.page < at.meta.totalPage && at.meta.page < FIND_PAGES) at = await load(at.meta.page + 1);
      return has() ? at : first;
    },
    // The old rows stay, dimmed, while the next page or filter loads, so the list does not jump.
    placeholderData: keepPreviousData,
    enabled: f.ready,
  });
  const counts = q.data?.data.counts;
  const items = q.data?.data.items ?? [];
  const lit = useJumpToRow(
    page === null ? target : null,
    items.map((i) => i.id),
    NO_MORE,
    f.ready,
  );
  const pickFilter = (v: Filter) => {
    setFilter(v);
    setPage(1);
  };
  const goTo = (n: number) => {
    setPage(n);
    top.current?.scrollIntoView?.({ block: 'start' });
  };
  const pills: { value: Filter; label: string; count?: number; tone?: 'danger' }[] = [
    { value: 'open', label: 'Open', count: counts?.open, tone: 'danger' },
    { value: 'resolved', label: 'Resolved', count: counts?.resolved },
    { value: 'all', label: 'All' },
  ];
  return (
    <section ref={top} className="min-h-[calc(100dvh-var(--shell-top)-4rem)] scroll-mt-4 text-ink">
      <div className="mx-auto flex w-full max-w-5xl flex-col gap-5">
        <PageHeader
          title="Issues"
          subtitle={projectId ? 'Problems raised on this project.' : 'Problems raised on your projects.'}
          actions={
            projectId ? (
              <Button asChild variant="outline" size="sm">
                <Link href="/issues">All projects</Link>
              </Button>
            ) : undefined
          }
        />
        <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-3">
          <FilterPills label="Filter" options={pills} value={filter} onChange={pickFilter} />
          {f.teams.length > 0 && (
            <div className="w-full sm:w-64">
              <TeamFilter
                teams={f.teams}
                selected={f.teamIds}
                onChange={(ids) => {
                  f.setTeamIds(ids);
                  setPage(1);
                }}
              />
            </div>
          )}
          {(linked || salesLinked) && (
            <p className="text-[13px] text-ink-2">
              {'Showing one team · '}
              <button
                type="button"
                onClick={() => {
                  setLinkedOff(true);
                  setPage(1);
                  // The linked Sales team may also sit in the team filter: take it off there too, or nothing would change.
                  if (salesTeamId && f.teamIds.length === 1 && f.teamIds[0] === salesTeamId) f.setTeamIds([]);
                }}
                className="font-semibold underline"
              >
                Show all
              </button>
            </p>
          )}
        </div>
        {!f.ready || q.isLoading ? (
          <div className="flex flex-col gap-3" role="status" aria-label="Loading…">
            <Skeleton className="h-16 rounded-xl" />
            <Skeleton className="h-16 rounded-xl" />
          </div>
        ) : q.isError && !q.data ? (
          <ErrorState text="The issues could not be loaded." onRetry={() => void q.refetch()} />
        ) : q.data && items.length === 0 ? (
          <div className="rounded-xl bg-paper shadow-card">
            <EmptyState text="No issues here." />
          </div>
        ) : (
          <ul aria-busy={q.isPlaceholderData} className={cn('divide-y divide-line overflow-hidden rounded-xl bg-paper shadow-card', q.isPlaceholderData && 'opacity-60')}>
            {items.map((i) => (
              <IssueCard key={i.id} issue={i} onChange={setEditing} side={f.me.data?.sides?.[0] ?? null} showTeam={f.multiTeam} highlight={lit === i.id} />
            ))}
          </ul>
        )}
        <Pager meta={q.data?.meta} onPage={goTo} />
      </div>
      {editing && (
        <ChangeStatusDialog
          issue={editing}
          onClose={() => setEditing(null)}
          onDone={() => {
            setEditing(null);
            void qc.invalidateQueries({ queryKey: ['work', 'issues'] });
            void qc.invalidateQueries({ queryKey: COUNTS_KEY });
          }}
        />
      )}
    </section>
  );
}
