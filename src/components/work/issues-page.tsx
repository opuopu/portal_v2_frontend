'use client';

import { useRef, useState } from 'react';
import { ExternalLink, Eye } from 'lucide-react';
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
import { IssueThumbs } from '@/components/work/issue-files';
import { DateRangeFilter, ProjectFilter, type PickedProject } from '@/components/work/project-date-filters';
import { Dialog } from '@/components/ui/dialog';
import { Table, Td, Th, Tr } from '@/components/ui/table';
import { TeamFilter } from '@/components/work/work-filters';
import { SideFilters } from '@/components/work/side-filters';
import { useWorkFilters } from '@/lib/work/filters';
import { useSideFilters } from '@/lib/work/side-filters';
import { COUNTS_KEY, ISSUE_STATUS_LABEL, dayAndClock, projectLine, teamLabel, type IssueList, type IssueRow, type Side } from '@/lib/work/v2';

type Filter = 'open' | 'resolved' | 'all';

const TONE: Record<string, 'danger' | 'new' | 'done' | 'neutral'> = { OPEN: 'danger', DISPUTE: 'danger', WIP: 'new', RESOLVED: 'done', CANCELLED: 'neutral' };

const LIMIT = 20;
/** A deep link looks through this many pages for its row at most. */
const FIND_PAGES = 25;
const NO_MORE = { hasNextPage: false, isFetchingNextPage: false, isFetchNextPageError: false, fetchNextPage: () => undefined };

/** One issue as a table row. Everything else is in the details dialog. */
function IssueTableRow({ issue, onOpen, side, showTeam, highlight }: { issue: IssueRow; onOpen: (i: IssueRow) => void; side: Side | null; showTeam: boolean; highlight: boolean }) {
  const team = showTeam ? teamLabel(side, issue.project?.operationTeam, issue.project?.salesTeam) : '';
  const files = issue.files?.length ?? 0;
  return (
    <Tr id={`row-${issue.id}`} className={cn('h-auto align-top', highlight && 'ring-2 ring-inset ring-brand/40')}>
      <Td className="py-3 font-medium text-ink">{issue.reasonLabel}</Td>
      <Td className="py-3">
        <div className="text-ink [overflow-wrap:anywhere]">{issue.project?.name || projectLine(issue.project) || 'No project'}</div>
        {(team || issue.project) && <div className="text-[12px] text-ink-2">{[team, issue.project ? projectLine(issue.project) : ''].filter(Boolean).join(' · ')}</div>}
        <ProjectChips p={issue.project} side={side} className="mt-1" />
      </Td>
      <Td className="py-3">
        <div className="text-ink">{issue.raisedBy.fullName}</div>
        <div className="text-[12px] text-ink-2">{dayAndClock(issue.createdAt)}</div>
      </Td>
      <Td className="py-3">
        <Chip tone={TONE[issue.status] ?? 'neutral'}>{ISSUE_STATUS_LABEL[issue.status]}</Chip>
      </Td>
      <Td className="py-3 text-ink-2" aria-label={`${files} files`}>
        {files}
      </Td>
      <Td className="py-3 text-right">
        <Button type="button" variant="soft" size="sm" onClick={() => onOpen(issue)}>
          <Eye aria-hidden className="h-3.5 w-3.5" />
          View details
        </Button>
      </Td>
    </Tr>
  );
}

/** ADR 0089: the full issue: description, attachments, proof, activity and the actions. */
function IssueDetails({ issue, onClose, onChange, side }: { issue: IssueRow; onClose: () => void; onChange: (i: IssueRow) => void; side: Side | null }) {
  const resolved = issue.status === 'RESOLVED';
  return (
    <Dialog wide title={issue.reasonLabel} subtitle={issue.project?.name || projectLine(issue.project)} onClose={onClose}>
      <div className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center gap-2">
          <Chip tone={TONE[issue.status] ?? 'neutral'}>{ISSUE_STATUS_LABEL[issue.status]}</Chip>
          <ProjectChips p={issue.project} side={side} />
          {issue.project && <span className="text-[13px] text-ink-2">{projectLine(issue.project)}</span>}
        </div>
        <section className="flex flex-col gap-1">
          <h3 className="text-[12px] font-medium text-ink-2">Description</h3>
          <p className="text-[14px] whitespace-pre-wrap text-ink [overflow-wrap:anywhere]">{issue.summary || issue.reasonLabel}</p>
        </section>
        <IssueThumbs files={issue.files} />
        <section className="flex flex-col gap-1">
          <h3 className="text-[12px] font-medium text-ink-2">Activity</h3>
          <ul className="flex flex-col gap-1 text-[13px] text-ink">
            <li>
              Raised by {issue.raisedBy.fullName} · {dayAndClock(issue.createdAt)}
            </li>
            {resolved && issue.resolvedBy && (
              <li>
                Resolved by {issue.resolvedBy.fullName}
                {issue.resolvedAt ? ` · ${dayAndClock(issue.resolvedAt)}` : ''}
              </li>
            )}
          </ul>
        </section>
        {(issue.project || issue.canChangeStatus) && (
          <div className="flex flex-wrap justify-end gap-2">
            {issue.project && (
              <Button asChild variant="soft" size="sm">
                <Link href={`/my-work?project=${issue.project.id}`}>
                  <ExternalLink aria-hidden className="h-3.5 w-3.5" />
                  Open project
                </Link>
              </Button>
            )}
            {issue.canChangeStatus && (
              <Button type="button" size="sm" onClick={() => onChange(issue)}>
                Change status
              </Button>
            )}
          </div>
        )}
      </div>
    </Dialog>
  );
}

/** The Issues page: status tabs, Project and date filters, a table with one row per issue, 20 to a page. */
export function IssuesView({ projectId, teamId, salesTeamId }: { projectId?: string; teamId?: string; salesTeamId?: string } = {}) {
  const qc = useQueryClient();
  const [filter, setFilter] = useState<Filter>('open');
  const [editing, setEditing] = useState<IssueRow | null>(null);
  const [viewing, setViewing] = useState<IssueRow | null>(null);
  // T-350: the Project picker and the raised-date range (YYYY-MM-DD, inclusive).
  const [picked, setPicked] = useState<PickedProject | null>(null);
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const projectFilter = picked?.id ?? projectId;
  // ADR 0098: the Super Admin filters by Operation and Sales team instead of the one mixed list.
  const sf = useSideFilters({ ops: teamId, sales: salesTeamId });
  const linkedTeam = teamId ?? salesTeamId;
  const f = useWorkFilters('issues', linkedTeam ? [linkedTeam] : undefined);
  // T-322: a dashboard link names a team. When the team is not in this person's own filter list it is still sent, with a way to take it off.
  const [linkedOff, setLinkedOff] = useState(false);
  const linked = !sf.on && teamId && !linkedOff && f.ready && f.teamIds.length === 0 && !f.teams.some((t) => t.id === teamId) ? teamId : null;
  // A Sales team's Running issues box: the issues of that Sales team's projects, sent until "Show all" takes it off.
  const salesLinked = !sf.on && salesTeamId && !linkedOff ? salesTeamId : null;
  // ADR 0043: /issues?issue=<id> opens the page that holds that issue, scrolls to it and rings it for 3 seconds.
  const target = useSearchParams()?.get('issue') ?? null;
  // T-323: numbered pages. `null` means "the page that holds the linked issue", until the person picks a page or a filter.
  const [page, setPage] = useState<number | null>(target ? null : 1);
  const top = useRef<HTMLElement>(null);
  const q = useQuery({
    queryKey: ['work', 'issues', filter, projectFilter ?? null, from, to, sf.on ? sf.key : f.teamKey || linked || '', salesLinked, page ?? `find:${target}`],
    queryFn: async () => {
      const load = (n: number) => {
        const sp = sf.on ? sf.apply(new URLSearchParams({ filter })) : f.apply(new URLSearchParams({ filter }), false);
        if (projectFilter) sp.set('projectId', projectFilter);
        if (from) sp.set('from', from);
        if (to) sp.set('to', to);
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
    enabled: f.ready && sf.ready,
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
          subtitle={projectId ? 'Problems raised on this project.' : sf.on ? 'Problems raised on every project.' : 'Problems raised on your projects.'}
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
          {sf.on && <SideFilters state={sf} onChange={() => setPage(1)} />}
          {!sf.on && f.teams.length > 0 && (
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
        <div className="flex flex-wrap items-end gap-x-4 gap-y-3">
          <div className="w-full sm:w-72">
            <ProjectFilter
              value={picked}
              onChange={(p) => {
                setPicked(p);
                setPage(1);
              }}
            />
          </div>
          <DateRangeFilter
            from={from}
            to={to}
            onChange={(a, b) => {
              setFrom(a);
              setTo(b);
              setPage(1);
            }}
          />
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
          <div aria-busy={q.isPlaceholderData} className={cn('overflow-x-auto rounded-xl bg-paper shadow-card', q.isPlaceholderData && 'opacity-60')}>
            <Table aria-label="Issues" className="min-w-[760px]">
              <thead>
                <tr>
                  <Th>Type</Th>
                  <Th>Project</Th>
                  <Th>Raised by</Th>
                  <Th>Status</Th>
                  <Th>Files</Th>
                  <Th>
                    <span className="sr-only">Details</span>
                  </Th>
                </tr>
              </thead>
              <tbody>
                {items.map((i) => (
                  <IssueTableRow key={i.id} issue={i} onOpen={setViewing} side={f.me.data?.sides?.[0] ?? null} showTeam={f.multiTeam} highlight={lit === i.id} />
                ))}
              </tbody>
            </Table>
          </div>
        )}
        <Pager meta={q.data?.meta} onPage={goTo} />
      </div>
      {viewing && (
        <IssueDetails
          issue={viewing}
          side={f.me.data?.sides?.[0] ?? null}
          onClose={() => setViewing(null)}
          onChange={(i) => {
            setViewing(null);
            setEditing(i);
          }}
        />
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
