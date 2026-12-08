'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useJumpToRow } from '@/lib/work/jump';
import { useInfiniteQuery, useQueryClient } from '@tanstack/react-query';
import { ListFooter } from '@/components/work/list-footer';
import { withParam, type PageMeta } from '@/lib/work/paging';
import { api } from '@/lib/api';
import { cn } from '@/lib/utils';
import { ProjectChips } from '@/components/work/kam-parts';
import { Segmented } from '@/components/ui/controls';
import { Chip } from '@/components/ui/display';
import { MeetingRecordingPanel, MeetingTasksList } from '@/components/ai/meeting-recording';
import { CancelMeetingDialog, MeetingForm } from '@/components/work/work-dialogs';
import { TeamFilter } from '@/components/work/work-filters';
import { useWorkFilters } from '@/lib/work/filters';
import { COUNTS_KEY, calendarParts, clock, teamLabel, whenChip, type MeetingList, type MeetingRow, type Side } from '@/lib/work/v2';

type When = 'upcoming' | 'past';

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
  const cal = calendarParts(meeting.scheduledAt);
  const p = meeting.project;
  const title = p?.name || p?.clientName || 'Meeting';
  const team = showTeam ? teamLabel(side, p?.operationTeam, p?.salesTeam) : '';
  const sub = [clock(meeting.scheduledAt), p?.clientName].filter(Boolean).join(' · ');
  return (
    <li id={`row-${meeting.id}`} className={cn('flex gap-4 rounded-xl border border-line bg-paper p-4', highlight && 'ring-2 ring-brand/40')}>
      <div className="flex h-16 w-14 shrink-0 flex-col items-center justify-center rounded-lg bg-subtle text-ink-2" aria-hidden>
        <span className="text-[11px] font-bold">{cal.month}</span>
        <span className="text-[22px] font-bold leading-6">{cal.day}</span>
        <span className="text-[11px]">{cal.weekday}</span>
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-sm font-semibold text-ink">{title}</h2>
          {!past && <Chip tone="ack">{whenChip(meeting.scheduledAt)}</Chip>}
        </div>
        <p className="mt-1 text-[13px] text-ink-2">{sub}</p>
        <ProjectChips p={p} side={side} className="mt-1" />
        {team && <p className="text-xs text-ink-2">{team}</p>}
        {meeting.note && <p className="mt-2 text-sm text-ink">{meeting.note}</p>}
        {meeting.link && /^https:\/\//i.test(meeting.link) && (
          <p className="mt-2 min-w-0 text-[13px] text-ink-2 [overflow-wrap:anywhere]">
            Link{' '}
            <a href={meeting.link} target="_blank" rel="noopener noreferrer" className="text-brand underline underline-offset-2">
              {meeting.link}
            </a>
          </p>
        )}
        {!!meeting.joins?.length && <p className="mt-1 text-[13px] text-ink-2">Who joins {meeting.joins.map((j) => j.fullName).join(', ')}</p>}
        <p className="mt-2 text-[13px] text-ink-2">Scheduled by {meeting.scheduledBy.fullName}</p>
        <div className="mt-3 flex flex-wrap gap-2">
          {p && (
            <Link href={`/my-work?project=${p.id}`} className="inline-flex h-8 items-center rounded-lg border border-line bg-paper px-3 text-[13px] text-ink hover:bg-surface">
              Open project
            </Link>
          )}
          {meeting.canChange && !past && (
            <>
              <button type="button" onClick={() => onReschedule(meeting)} className="inline-flex h-8 items-center rounded-lg border border-line bg-paper px-3 text-[13px] text-ink hover:bg-surface">
                Reschedule
              </button>
              <button type="button" onClick={() => onCancel(meeting)} className="inline-flex h-8 items-center rounded-lg border border-chip-danger-ink bg-paper px-3 text-[13px] text-chip-danger-ink hover:bg-chip-danger-bg">
                Cancel meeting
              </button>
            </>
          )}
        </div>
        {past && <MeetingRecordingPanel meetingId={meeting.id} />}
      </div>
    </li>
  );
}

/** The Meetings page: Upcoming (soonest first) and Past. */
export function MeetingsView() {
  const qc = useQueryClient();
  const [when, setWhen] = useState<When>('upcoming');
  const [moving, setMoving] = useState<MeetingRow | null>(null);
  const [cancelling, setCancelling] = useState<MeetingRow | null>(null);
  const f = useWorkFilters('meetings');
  // ADR 0041: 20 meetings at a time, more on scroll.
  const q = useInfiniteQuery({
    queryKey: ['work', 'meetings', when, f.teamKey],
    queryFn: async ({ pageParam }) => {
      const path = `/work/meetings?${f.apply(new URLSearchParams({ when }), false).toString()}`;
      const { data, meta } = await api.requestFull<MeetingList, PageMeta>(withParam(path, 'cursor', pageParam));
      return { ...data, nextCursor: meta?.nextCursor ?? null };
    },
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    enabled: f.ready,
  });
  const counts = q.data?.pages[0]?.counts;
  const items = (q.data?.pages ?? []).flatMap((pg) => pg.items);
  // ADR 0043: /meetings?meeting=<id> scrolls to that meeting and rings it for 3 seconds.
  const target = useSearchParams()?.get('meeting') ?? null;
  const lit = useJumpToRow(target, items.map((m) => m.id), q, f.ready);
  const tabs: { key: When; label: string }[] = [
    { key: 'upcoming', label: counts ? `Upcoming · ${counts.upcoming}` : 'Upcoming' },
    { key: 'past', label: counts ? `Past · ${counts.past}` : 'Past' },
  ];
  const done = () => {
    setMoving(null);
    setCancelling(null);
    void qc.invalidateQueries({ queryKey: ['work', 'meetings'] });
    void qc.invalidateQueries({ queryKey: COUNTS_KEY });
  };
  return (
    <section className="min-h-[calc(100dvh-3.5rem)] bg-surface px-5 py-6 text-ink md:px-8">
      <h1>Meetings</h1>
      <div className="mt-4 max-w-md">
        <Segmented label="Filter" value={when} onChange={setWhen} options={tabs.map((t) => ({ value: t.key, label: t.label }))} />
      </div>
      {f.teams.length > 0 && (
        <div className="mt-4 max-w-xs">
          <TeamFilter teams={f.teams} selected={f.teamIds} onChange={f.setTeamIds} />
        </div>
      )}
      {!f.ready || q.isLoading ? (
        <p className="mt-6 text-sm text-ink-2">Loading…</p>
      ) : q.isError && !q.data ? (
        <p className="mt-6 text-sm text-ink-2">The meetings could not be loaded.</p>
      ) : q.data && items.length === 0 ? (
        <p className="mt-6 text-sm text-ink-2">No {when} meetings.</p>
      ) : (
        <div className="mt-4 max-w-3xl">
          <ul className="flex flex-col gap-2">
            {items.map((m) => (
              <MeetingCard key={m.id} meeting={m} past={when === 'past'} onReschedule={setMoving} onCancel={setCancelling} side={f.me.data?.sides?.[0] ?? null} showTeam={f.multiTeam} highlight={lit === m.id} />
            ))}
          </ul>
          <ListFooter card hasMore={q.hasNextPage} loading={q.isFetchingNextPage} failed={q.isFetchNextPageError} onMore={() => void q.fetchNextPage()} />
        </div>
      )}
      <MeetingTasksList />
      {moving && <MeetingForm meetingId={moving.id} onClose={() => setMoving(null)} onDone={done} />}
      {cancelling && <CancelMeetingDialog meetingId={cancelling.id} onClose={() => setCancelling(null)} onDone={done} />}
    </section>
  );
}
