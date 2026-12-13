'use client';

import { useRef, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useJumpToRow } from '@/lib/work/jump';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { Pager } from '@/components/pager';
import type { PageMeta } from '@/lib/ops/types';
import { api } from '@/lib/api';
import { cn } from '@/lib/utils';
import { ProjectChips } from '@/components/work/kam-parts';
import { Button } from '@/components/ui/button';
import { EmptyState, ErrorState, Skeleton } from '@/components/ui/feedback';
import { RowMenu } from '@/components/ui/menu';
import { FilterPills, PageHeader } from '@/components/ui/page';
import { MeetingRecordingPanel, MeetingTasksList } from '@/components/ai/meeting-recording';
import { CancelMeetingDialog, MeetingForm } from '@/components/work/work-dialogs';
import { TeamFilter } from '@/components/work/work-filters';
import { useWorkFilters } from '@/lib/work/filters';
import { COUNTS_KEY, clock, dayKey, dayLabel, daysAway, teamLabel, type MeetingList, type MeetingRow, type Side } from '@/lib/work/v2';

type When = 'upcoming' | 'past';

const LIMIT = 20;
/** A deep link looks through this many pages for its row at most. */
const FIND_PAGES = 25;
const NO_MORE = { hasNextPage: false, isFetchingNextPage: false, isFetchNextPageError: false, fetchNextPage: () => undefined };

/** "Today", "Tomorrow", "Yesterday" or the date. */
const dayTitle = (iso: string) => (daysAway(iso) === 1 ? 'Tomorrow' : dayLabel(iso));

/** Meetings in list order, cut into days. */
const byDay = (rows: MeetingRow[]): { key: string; title: string; rows: MeetingRow[] }[] => {
  const days: { key: string; title: string; rows: MeetingRow[] }[] = [];
  for (const m of rows) {
    const key = dayKey(m.scheduledAt);
    const last = days[days.length - 1];
    if (last?.key === key) last.rows.push(m);
    else days.push({ key, title: dayTitle(m.scheduledAt), rows: [m] });
  }
  return days;
};

/** One meeting as a row: the time on the left, then the project and the details, with the actions on the right. */
export function MeetingCard({
  meeting,
  past,
  onReschedule,
  onCancel,
  side = null,
  showTeam = false,
  highlight = false,
}: {
  meeting: MeetingRow;
  past: boolean;
  onReschedule: (m: MeetingRow) => void;
  onCancel: (m: MeetingRow) => void;
  side?: Side | null;
  showTeam?: boolean;
  highlight?: boolean;
}) {
  const p = meeting.project;
  const title = p?.name || p?.clientName || 'Meeting';
  const team = showTeam ? teamLabel(side, p?.operationTeam, p?.salesTeam) : '';
  const joins = meeting.joins?.length ? `Who joins ${meeting.joins.map((j) => j.fullName).join(', ')}` : '';
  const facts = [p?.clientName, team, `Scheduled by ${meeting.scheduledBy.fullName}`, joins].filter((x): x is string => !!x);
  const canChange = meeting.canChange && !past;
  const link = meeting.link && /^https:\/\//i.test(meeting.link) ? meeting.link : null;
  return (
    <li id={`row-${meeting.id}`} className={cn('flex gap-3 px-4 py-3', highlight && 'ring-2 ring-inset ring-brand/40')}>
      <time dateTime={meeting.scheduledAt} className="w-[4.5rem] shrink-0 pt-px text-sm font-semibold tabular-nums text-ink">
        {clock(meeting.scheduledAt)}
      </time>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <h3 className="min-w-0 text-sm font-semibold text-ink">{title}</h3>
          <ProjectChips p={p} side={side} />
        </div>
        <p className="mt-0.5 flex flex-wrap gap-x-1.5 text-[13px] text-ink-2">
          {facts.map((fact, i) => (
            <span key={fact} className="flex gap-x-1.5">
              {i > 0 && <span aria-hidden>·</span>}
              <span>{fact}</span>
            </span>
          ))}
        </p>
        {meeting.note && <p className="mt-1 line-clamp-2 text-[13px] text-ink [overflow-wrap:anywhere]">{meeting.note}</p>}
        {link && (
          <p className="mt-1 min-w-0 truncate text-[13px] text-ink-2">
            Link{' '}
            <a href={link} target="_blank" rel="noopener noreferrer" className="text-brand underline underline-offset-2">
              {link}
            </a>
          </p>
        )}
        {past && <MeetingRecordingPanel meetingId={meeting.id} />}
      </div>
      <div className="flex shrink-0 items-start gap-1">
        {p && (
          <Button asChild variant="outline" size="sm">
            <Link href={`/my-work?project=${p.id}`}>Open project</Link>
          </Button>
        )}
        {/* Reschedule and Cancel meeting, for the people who may change this meeting. The gap keeps rows aligned. */}
        {canChange ? (
          <RowMenu
            label="Meeting actions"
            items={[
              { label: 'Reschedule', onSelect: () => onReschedule(meeting) },
              { label: 'Cancel meeting', onSelect: () => onCancel(meeting), danger: true },
            ]}
          />
        ) : (
          <span aria-hidden className="w-8" />
        )}
      </div>
    </li>
  );
}

/** The Meetings page: Upcoming (soonest first) and Past, grouped by day, 20 to a page. */
export function MeetingsView() {
  const qc = useQueryClient();
  const [when, setWhen] = useState<When>('upcoming');
  const [moving, setMoving] = useState<MeetingRow | null>(null);
  const [cancelling, setCancelling] = useState<MeetingRow | null>(null);
  const f = useWorkFilters('meetings');
  // ADR 0043: /meetings?meeting=<id> opens the page that holds that meeting, scrolls to it and rings it for 3 seconds.
  const target = useSearchParams()?.get('meeting') ?? null;
  // T-323: numbered pages. `null` means "the page that holds the linked meeting", until the person picks a page or a filter.
  const [page, setPage] = useState<number | null>(target ? null : 1);
  const top = useRef<HTMLElement>(null);
  const q = useQuery({
    queryKey: ['work', 'meetings', when, f.teamKey, page ?? `find:${target}`],
    queryFn: async () => {
      const load = (n: number) => {
        const sp = f.apply(new URLSearchParams({ when }), false);
        sp.set('page', String(n));
        sp.set('limit', String(LIMIT));
        return api.requestFull<MeetingList, PageMeta>(`/work/meetings?${sp.toString()}`);
      };
      if (page !== null) {
        const got = await load(page);
        // The page emptied (its last meeting was cancelled): fall back to the last page there is.
        return page > 1 && got.data.items.length === 0 && got.meta && got.meta.totalPage < page ? load(Math.max(1, got.meta.totalPage)) : got;
      }
      const first = await load(1);
      let at = first;
      const has = () => at.data.items.some((m) => m.id === target);
      while (!has() && at.meta && at.meta.page < at.meta.totalPage && at.meta.page < FIND_PAGES) at = await load(at.meta.page + 1);
      return has() ? at : first;
    },
    // The old rows stay, dimmed, while the next page or filter loads, so the list does not jump.
    placeholderData: keepPreviousData,
    enabled: f.ready,
  });
  const counts = q.data?.data.counts;
  const items = q.data?.data.items ?? [];
  const lit = useJumpToRow(page === null ? target : null, items.map((m) => m.id), NO_MORE, f.ready);
  const pills: { value: When; label: string; count?: number }[] = [
    { value: 'upcoming', label: 'Upcoming', count: counts?.upcoming },
    { value: 'past', label: 'Past', count: counts?.past },
  ];
  const goTo = (n: number) => {
    setPage(n);
    top.current?.scrollIntoView?.({ block: 'start' });
  };
  const done = () => {
    setMoving(null);
    setCancelling(null);
    void qc.invalidateQueries({ queryKey: ['work', 'meetings'] });
    void qc.invalidateQueries({ queryKey: COUNTS_KEY });
  };
  return (
    <section ref={top} className="min-h-[calc(100dvh-var(--shell-top)-4rem)] scroll-mt-4 text-ink">
      <div className="mx-auto flex w-full max-w-5xl flex-col gap-5">
        <PageHeader title="Meetings" subtitle="Client calls on your projects, soonest first." />
        <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-3">
          <FilterPills
            label="Filter"
            options={pills}
            value={when}
            onChange={(v) => {
              setWhen(v);
              setPage(1);
            }}
          />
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
        </div>
        {!f.ready || q.isLoading ? (
          <div className="flex flex-col gap-3" role="status" aria-label="Loading…">
            <Skeleton className="h-16 rounded-xl" />
            <Skeleton className="h-16 rounded-xl" />
          </div>
        ) : q.isError && !q.data ? (
          <ErrorState text="The meetings could not be loaded." onRetry={() => void q.refetch()} />
        ) : q.data && items.length === 0 ? (
          <div className="rounded-xl bg-paper shadow-card">
            <EmptyState text={`No ${when} meetings.`} />
          </div>
        ) : (
          <div aria-busy={q.isPlaceholderData} className={cn('flex flex-col gap-4', q.isPlaceholderData && 'opacity-60')}>
            {byDay(items).map((day) => (
              <section key={day.key} aria-label={day.title}>
                <h2 className="mb-1.5 px-1 text-[13px] font-semibold text-ink-2">{day.title}</h2>
                <ul className="divide-y divide-line rounded-xl bg-paper shadow-card">
                  {day.rows.map((m) => (
                    <MeetingCard key={m.id} meeting={m} past={when === 'past'} onReschedule={setMoving} onCancel={setCancelling} side={f.me.data?.sides?.[0] ?? null} showTeam={f.multiTeam} highlight={lit === m.id} />
                  ))}
                </ul>
              </section>
            ))}
          </div>
        )}
        <Pager meta={q.data?.meta} onPage={goTo} />
        {/* The tasks list brings its own top margin; the column gap already spaces it. */}
        <div className="[&>section]:mt-0">
          <MeetingTasksList />
        </div>
      </div>
      {moving && <MeetingForm meetingId={moving.id} onClose={() => setMoving(null)} onDone={done} />}
      {cancelling && <CancelMeetingDialog meetingId={cancelling.id} onClose={() => setCancelling(null)} onDone={done} />}
    </section>
  );
}
