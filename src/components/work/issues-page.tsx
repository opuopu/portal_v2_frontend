'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useJumpToRow } from '@/lib/work/jump';
import { cn } from '@/lib/utils';
import { useInfiniteQuery, useQueryClient } from '@tanstack/react-query';
import { ListFooter } from '@/components/work/list-footer';
import { withParam, type PageMeta } from '@/lib/work/paging';
import { Flag } from 'lucide-react';
import { api } from '@/lib/api';
import { ProjectChips } from '@/components/work/kam-parts';
import { Segmented } from '@/components/ui/controls';
import { Chip } from '@/components/ui/display';
import { ChangeStatusDialog } from '@/components/work/work-dialogs';
import { TeamFilter } from '@/components/work/work-filters';
import { useWorkFilters } from '@/lib/work/filters';
import { COUNTS_KEY, ISSUE_STATUS_LABEL, dayAndClock, projectLine, teamLabel, type IssueList, type IssueRow, type Side } from '@/lib/work/v2';

type Filter = 'open' | 'resolved' | 'all';

const TONE: Record<string, 'danger' | 'new' | 'done' | 'neutral'> = { OPEN: 'danger', DISPUTE: 'danger', WIP: 'new', RESOLVED: 'done', CANCELLED: 'neutral' };

export function IssueCard({ issue, onChange, side = null, showTeam = false, highlight = false }: { issue: IssueRow; onChange: (i: IssueRow) => void; side?: Side | null; showTeam?: boolean; highlight?: boolean }) {
  const team = showTeam ? teamLabel(side, issue.project?.operationTeam, issue.project?.salesTeam) : '';
  const resolved = issue.status === 'RESOLVED';
  return (
    <li id={`row-${issue.id}`} className={cn('rounded-xl border border-line bg-paper p-4', highlight && 'ring-2 ring-brand/40')}>
      <div className="flex flex-wrap items-center gap-2">
        <Flag aria-hidden className="h-4 w-4 text-ink-3" />
        <h2 className="text-sm font-semibold text-ink">{issue.reasonLabel}</h2>
        <Chip tone={TONE[issue.status] ?? 'neutral'}>{ISSUE_STATUS_LABEL[issue.status]}</Chip>
      </div>
      <p className="mt-1 text-[13px] text-ink-2">{issue.project?.name || projectLine(issue.project)}</p>
      <ProjectChips p={issue.project} side={side} className="mt-1" />
      {team && <p className="text-xs text-ink-2">{team}</p>}
      {issue.summary && <p className="mt-2 text-sm text-ink">{issue.summary}</p>}
      <p className="mt-2 text-[13px] text-ink-2">
        Raised by {issue.raisedBy.fullName} · {dayAndClock(issue.createdAt)}
      </p>
      {resolved && issue.resolvedBy && (
        <p className="text-[13px] text-ink-2">
          Resolved by {issue.resolvedBy.fullName}
          {issue.resolvedAt ? ` · ${dayAndClock(issue.resolvedAt)}` : ''}
        </p>
      )}
      <div className="mt-3 flex flex-wrap gap-2">
        {issue.project && (
          <Link href={`/my-work?project=${issue.project.id}`} className="inline-flex h-8 items-center rounded-lg border border-line bg-paper px-3 text-[13px] text-ink hover:bg-surface">
            Open project
          </Link>
        )}
        {issue.canChangeStatus && (
          <button type="button" onClick={() => onChange(issue)} className="inline-flex h-8 items-center rounded-lg border border-line bg-paper px-3 text-[13px] text-ink hover:bg-surface">
            Change status
          </button>
        )}
      </div>
    </li>
  );
}

/** The Issues page: filter, one card per issue. */
export function IssuesView({ projectId }: { projectId?: string } = {}) {
  const qc = useQueryClient();
  const [filter, setFilter] = useState<Filter>('open');
  const [editing, setEditing] = useState<IssueRow | null>(null);
  const f = useWorkFilters('issues');
  // ADR 0041: 20 issues at a time, more on scroll.
  const q = useInfiniteQuery({
    queryKey: ['work', 'issues', filter, projectId ?? null, f.teamKey],
    queryFn: async ({ pageParam }) => {
      const sp = f.apply(new URLSearchParams({ filter }), false);
      if (projectId) sp.set('projectId', projectId);
      const { data, meta } = await api.requestFull<IssueList, PageMeta>(withParam(`/work/issues?${sp.toString()}`, 'cursor', pageParam));
      return { ...data, nextCursor: meta?.nextCursor ?? null };
    },
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    enabled: f.ready,
  });
  const counts = q.data?.pages[0]?.counts;
  const items = (q.data?.pages ?? []).flatMap((pg) => pg.items);
  // ADR 0043: /issues?issue=<id> scrolls to that issue and rings it for 3 seconds.
  const target = useSearchParams()?.get('issue') ?? null;
  const lit = useJumpToRow(target, items.map((i) => i.id), q, f.ready);
  const tabs: { key: Filter; label: string }[] = [
    { key: 'open', label: counts ? `Open · ${counts.open}` : 'Open' },
    { key: 'resolved', label: counts ? `Resolved · ${counts.resolved}` : 'Resolved' },
    { key: 'all', label: 'All' },
  ];
  return (
    <section className="min-h-[calc(100dvh-3.5rem)] bg-surface px-5 py-6 text-ink md:px-8">
      <h1>Issues</h1>
      <div className="mt-4 max-w-md">
        <Segmented label="Filter" value={filter} onChange={setFilter} options={tabs.map((t) => ({ value: t.key, label: t.label }))} />
      </div>
      {f.teams.length > 0 && (
        <div className="mt-4 max-w-xs">
          <TeamFilter teams={f.teams} selected={f.teamIds} onChange={f.setTeamIds} />
        </div>
      )}
      {!f.ready || q.isLoading ? (
        <p className="mt-6 text-sm text-ink-2">Loading…</p>
      ) : q.isError && !q.data ? (
        <p className="mt-6 text-sm text-ink-2">The issues could not be loaded.</p>
      ) : q.data && items.length === 0 ? (
        <p className="mt-6 text-sm text-ink-2">No issues here.</p>
      ) : (
        <div className="mt-4 max-w-3xl">
          <ul className="flex flex-col gap-2">
            {items.map((i) => (
              <IssueCard key={i.id} issue={i} onChange={setEditing} side={f.me.data?.sides?.[0] ?? null} showTeam={f.multiTeam} highlight={lit === i.id} />
            ))}
          </ul>
          <ListFooter card hasMore={q.hasNextPage} loading={q.isFetchingNextPage} failed={q.isFetchNextPageError} onMore={() => void q.fetchNextPage()} />
        </div>
      )}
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
