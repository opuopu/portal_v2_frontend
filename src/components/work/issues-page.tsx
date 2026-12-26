'use client';

import { useRef, useState } from 'react';
import { ExternalLink, Plus, SlidersHorizontal } from 'lucide-react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useJumpToRow } from '@/lib/work/jump';
import { cn } from '@/lib/utils';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { Pager } from '@/components/pager';
import type { PageMeta } from '@/lib/ops/types';
import { api, ApiError } from '@/lib/api';
import { invalidateFlow } from '@/lib/flow/keys';
import { orderPath } from '@/lib/flow/old-links';
import { ProjectChips } from '@/components/work/kam-parts';
import { Button } from '@/components/ui/button';
import { Chip } from '@/components/ui/display';
import { EmptyState, ErrorState, Skeleton } from '@/components/ui/feedback';
import { Tabs } from '@/components/flow/parts';
import { PageHeader } from '@/components/ui/page';
import { AssignMembersBox, AssignTeamBox, ChangeStatusDialog, RaiseIssuePopup } from '@/components/work/work-dialogs';
import { isSales, useFlowRole } from '@/lib/flow/role';
import { IssueThumbs } from '@/components/work/issue-files';
import { DateRangeFilter, ProjectFilter, type PickedProject } from '@/components/work/project-date-filters';
import { Dialog } from '@/components/ui/dialog';
import { Table, Td, Th, Tr } from '@/components/ui/table';
import { TeamFilter } from '@/components/work/work-filters';
import { SideFilters } from '@/components/work/side-filters';
import { useWorkFilters } from '@/lib/work/filters';
import { useSideFilters } from '@/lib/work/side-filters';
import { COUNTS_KEY, ISSUE_STATUS_LABEL, dayAndClock, teamLabel, type IssueList, type IssueRow, type Side } from '@/lib/work/v2';

/** An issue with a reason of its own says what it is, as on the dashboards; "Custom" tells nobody anything. */
const issueTitle = (issue: Pick<IssueRow, 'reasonLabel' | 'summary'>) => (issue.reasonLabel === 'Custom' && issue.summary ? issue.summary : issue.reasonLabel);

type Filter = 'open' | 'resolved';

const TONE: Record<string, 'danger' | 'new' | 'done' | 'neutral'> = { OPEN: 'danger', DISPUTE: 'danger', WIP: 'new', RESOLVED: 'done', CANCELLED: 'neutral' };

const LIMIT = 10;
/** A deep link looks through this many pages for its row at most. */
const FIND_PAGES = 25;
const NO_MORE = { hasNextPage: false, isFetchingNextPage: false, isFetchNextPageError: false, fetchNextPage: () => undefined };

const DAY = 86_400_000;
/** "Today", "1 day", "5 days": how long an open issue has waited. */
export const ageText = (iso: string, now = Date.now()): string => {
  const days = Math.max(0, Math.floor((now - new Date(iso).getTime()) / DAY));
  return days === 0 ? 'Today' : days === 1 ? '1 day' : `${days} days`;
};

/** One issue as a table row; the whole row opens the details. */
function IssueTableRow({ issue, onOpen, side, highlight }: { issue: IssueRow; onOpen: (i: IssueRow) => void; side: Side | null; highlight: boolean }) {
  const team = issue.offPortal ? (issue.team?.name ?? issue.serviceLine?.name) : teamLabel(side, issue.project?.operationTeam, issue.project?.salesTeam);
  const resolved = issue.status === 'RESOLVED';
  const open = (e: React.MouseEvent) => {
    if ((e.target as HTMLElement).closest('a, button') || window.getSelection()?.toString()) return;
    onOpen(issue);
  };
  return (
    <Tr id={`row-${issue.id}`} onClick={open} className={cn('h-auto cursor-pointer align-top', highlight && 'ring-2 ring-inset ring-brand/40')}>
      <Td className="py-3">
        <button type="button" className="line-clamp-1 max-w-[36ch] text-left font-semibold text-ink hover:underline" onClick={() => onOpen(issue)}>
          {issueTitle(issue)}
        </button>
      </Td>
      <Td className="py-3">
        {issue.offPortal ? (
          <div className="text-ink [overflow-wrap:anywhere]">
            <span className="font-semibold">{issue.clientName || 'No client'}</span>
            <span className="block text-xs text-ink-2">Not in portal</span>
          </div>
        ) : (
          <div className="text-ink [overflow-wrap:anywhere]" title={issue.project?.name ?? undefined}>
            <span className="font-semibold">{issue.project?.clientName || issue.project?.name || 'No project'}</span>
            {issue.project?.orderNumber && <span className="block text-xs text-ink-2">{issue.project.orderNumber}</span>}
          </div>
        )}
      </Td>
      <Td className="py-3 text-ink-2">{team || '-'}</Td>
      <Td className="py-3 text-ink">{issue.raisedBy.fullName}</Td>
      <Td className="py-3 text-ink-2">
        {resolved ? (
          <>
            {issue.resolvedBy ? `By ${issue.resolvedBy.fullName}` : 'Resolved'}
            {issue.resolvedAt && <span className="block text-xs">{dayAndClock(issue.resolvedAt)}</span>}
          </>
        ) : (
          ageText(issue.createdAt)
        )}
      </Td>
      <Td className="py-3">
        <Chip tone={TONE[issue.status] ?? 'neutral'}>{ISSUE_STATUS_LABEL[issue.status]}</Chip>
      </Td>
    </Tr>
  );
}

const STATUS_LINE: Record<string, string> = { OPEN: 'Opened again', WIP: 'Work started', DISPUTE: 'Disputed', RESOLVED: 'Resolved', CANCELLED: 'Cancelled' };

/** ADR 0089: the full issue: description, attachments, proof, activity and the actions. */
function IssueDetails({
  issue,
  onClose,
  onChange,
  onStarted,
  onAssigned,
  side,
}: {
  issue: IssueRow;
  onClose: () => void;
  onChange: (i: IssueRow) => void;
  onStarted: () => void;
  onAssigned: (i: IssueRow) => void;
  side: Side | null;
}) {
  const resolved = issue.status === 'RESOLVED';
  // ADR 0102 §16: Start work is one button and no form. A member has only that; the Leader or Manager also changes the status.
  const canChange = !!issue.canChangeStatus && !(issue.statusChoices?.length === 1 && issue.statusChoices[0] === 'WIP');
  const canStart = issue.status === 'OPEN' && !!issue.statusChoices?.includes('WIP');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const start = async () => {
    setBusy(true);
    setError('');
    try {
      await api.request(`/issues/${issue.id}/status`, { method: 'POST', body: { status: 'WIP', note: 'Started work', version: issue.version, attachments: [] } });
      onStarted();
    } catch (e) {
      setError(e instanceof ApiError && e.status !== 500 && e.message ? e.message : "Couldn't save. Try again.");
      setBusy(false);
    }
  };
  return (
    <Dialog wide title={issue.reasonLabel === 'Custom' ? 'Issue' : issue.reasonLabel} subtitle={issue.offPortal ? (issue.clientName ?? undefined) : [issue.project?.clientName || issue.project?.name, issue.project?.orderNumber].filter(Boolean).join(' · ')} onClose={onClose}>
      <div className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center gap-2">
          <Chip tone={TONE[issue.status] ?? 'neutral'}>{ISSUE_STATUS_LABEL[issue.status]}</Chip>
          {issue.offPortal ? (
            <>
              <Chip tone="warn">Not in portal</Chip>
              {issue.serviceLine && <Chip>{issue.serviceLine.name}</Chip>}
              {issue.team && <Chip tone="ack">{issue.team.name}</Chip>}
              {!!issue.members?.length && <span className="text-sm text-ink-2">{issue.members.map((m) => m.fullName).join(', ')}</span>}
            </>
          ) : (
            <>
              <ProjectChips p={issue.project} side={side} />
              {issue.project?.profileName && <span className="text-sm text-ink-2">{issue.project.profileName}</span>}
            </>
          )}
        </div>
        {issue.offPortal && issue.canAssignTeam && !issue.team && <AssignTeamBox issue={issue} onSaved={onAssigned} />}
        {issue.offPortal && issue.canAssignMembers && <AssignMembersBox key={issue.version} issue={issue} onSaved={onAssigned} />}
        <section className="flex flex-col gap-1">
          <h3 className="text-xs font-medium text-ink-2">Description</h3>
          <p className="text-sm whitespace-pre-wrap text-ink [overflow-wrap:anywhere]">{issue.summary || issue.reasonLabel}</p>
        </section>
        {issue.resolvedNote && (
          <section className="flex flex-col gap-1">
            <h3 className="text-xs font-medium text-ink-2">What was done</h3>
            <p className="text-sm whitespace-pre-wrap text-ink [overflow-wrap:anywhere]">{issue.resolvedNote}</p>
          </section>
        )}
        <IssueThumbs files={issue.files} />
        <section className="flex flex-col gap-1">
          <h3 className="text-xs font-medium text-ink-2">Activity</h3>
          <ul className="flex flex-col gap-1 text-sm text-ink">
            <li>
              Raised by {issue.raisedBy.fullName} · {dayAndClock(issue.createdAt)}
            </li>
            {(issue.statusChanges ?? []).map((c, i) => (
              <li key={i}>
                {STATUS_LINE[c.to ?? 'OPEN'] ?? 'Status changed'} by {c.by?.fullName ?? 'Someone'} · {dayAndClock(c.at)}
              </li>
            ))}
            {!issue.statusChanges?.length && resolved && issue.resolvedBy && (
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
                <Link href={orderPath(issue.project.id, {})}>
                  <ExternalLink aria-hidden className="h-3.5 w-3.5" />
                  Open order
                </Link>
              </Button>
            )}
            {canChange && (
              <Button type="button" variant={canStart ? 'soft' : undefined} size="sm" disabled={busy} onClick={() => onChange(issue)}>
                Change status
              </Button>
            )}
            {canStart && (
              <Button type="button" size="sm" disabled={busy} onClick={() => void start()}>
                {busy ? 'Saving…' : 'Start work'}
              </Button>
            )}
          </div>
        )}
        {error && (
          <p role="alert" className="text-right text-sm text-late">
            {error}
          </p>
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
  // The order's next step and the dashboards read the issue's status too.
  const issueChanged = () => {
    void qc.invalidateQueries({ queryKey: ['work', 'issues'] });
    void qc.invalidateQueries({ queryKey: COUNTS_KEY });
    invalidateFlow(qc);
  };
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
  ];
  const { role } = useFlowRole();
  const [showFilters, setShowFilters] = useState(!!(teamId || salesTeamId));
  const [raising, setRaising] = useState(false);
  // The rarely used filters sit behind one button. The button says how many are on.
  const activeFilters = (picked ? 1 : 0) + (from || to ? 1 : 0) + (sf.on ? (sf.active ? 1 : 0) : f.teamIds.length > 0 ? 1 : 0) + (linked || salesLinked ? 1 : 0);
  return (
    <section ref={top} className="scroll-mt-4 text-ink">
      <div className="flex w-full flex-col gap-4">
        <PageHeader
          title="Issues"
          subtitle={projectId ? 'Problems raised on this project.' : 'Problems raised on orders.'}
          actions={
            <>
              {projectId && (
                <Button asChild variant="outline" size="sm">
                  <Link href="/issues">All projects</Link>
                </Button>
              )}
              <Button type="button" variant="outline" size="sm" aria-expanded={showFilters} onClick={() => setShowFilters((v) => !v)}>
                <SlidersHorizontal aria-hidden className="h-4 w-4" />
                Filters{activeFilters > 0 ? ` (${activeFilters})` : ''}
              </Button>
              {(isSales(role) || role === 'SUPER_ADMIN') && (
                <Button type="button" size="sm" onClick={() => setRaising(true)}>
                  <Plus aria-hidden className="h-4 w-4" />
                  Raise an issue
                </Button>
              )}
            </>
          }
        />
        <div className="-mb-4">
          <Tabs label="Filter" options={pills} value={filter} onChange={pickFilter} />
        </div>
        {showFilters && (
          <div className="flex flex-col gap-3 rounded-xl bg-paper p-4 shadow-card" role="search" aria-label="Issue filters">
            <div className="flex flex-wrap items-start gap-x-4 gap-y-3">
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
            {(linked || salesLinked) && (
              <p className="text-sm text-ink-2">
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
        )}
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
          <div aria-busy={q.isPlaceholderData} className={cn('relative overflow-x-auto rounded-xl bg-paper shadow-card', q.isPlaceholderData && 'opacity-60')}>
            <Table aria-label="Issues" className="md:min-w-[760px] max-md:[&_thead]:sr-only max-md:[&_tbody]:block max-md:[&_tr]:flex max-md:[&_tr]:flex-wrap max-md:[&_tr]:items-center max-md:[&_tr]:gap-x-3 max-md:[&_tr]:py-2 max-md:[&_td]:border-0 max-md:[&_td]:py-1 max-md:[&_td:nth-child(-n+2)]:basis-full">
              <thead>
                <tr>
                  <Th>Issue</Th>
                  <Th>Client</Th>
                  <Th>Team</Th>
                  <Th>Raised by</Th>
                  <Th>Reply or age</Th>
                  <Th>Status</Th>
                </tr>
              </thead>
              <tbody>
                {items.map((i) => (
                  <IssueTableRow key={i.id} issue={i} onOpen={setViewing} side={f.me.data?.sides?.[0] ?? null} highlight={lit === i.id} />
                ))}
              </tbody>
            </Table>
          </div>
        )}
        <Pager meta={q.data?.meta} onPage={goTo} />
      </div>
      {raising && (
        <RaiseIssuePopup
          onClose={() => setRaising(false)}
          onDone={() => {
            setRaising(false);
            void qc.invalidateQueries({ queryKey: ['work', 'issues'] });
            void qc.invalidateQueries({ queryKey: COUNTS_KEY });
          }}
        />
      )}
      {viewing && (
        <IssueDetails
          issue={viewing}
          side={f.me.data?.sides?.[0] ?? null}
          onClose={() => setViewing(null)}
          onStarted={() => {
            setViewing(null);
            issueChanged();
          }}
          onAssigned={(row) => {
            setViewing(row);
            issueChanged();
          }}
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
            issueChanged();
          }}
        />
      )}
    </section>
  );
}
