'use client';

import { useRef, useState } from 'react';
import { ExternalLink, Eye, Video } from 'lucide-react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useJumpToRow } from '@/lib/work/jump';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { Pager } from '@/components/pager';
import type { PageMeta } from '@/lib/ops/types';
import { api } from '@/lib/api';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { EmptyState, ErrorState, Skeleton } from '@/components/ui/feedback';
import { Chip } from '@/components/ui/display';
import { Dialog } from '@/components/ui/dialog';
import { ZoomLogo } from '@/components/ui/zoom-logo';
import { DateRangeFilter, ProjectFilter, type PickedProject } from '@/components/work/project-date-filters';
import { FilterPills, PageHeader } from '@/components/ui/page';
import { MeetingRecordingPanel, MeetingTasksList } from '@/components/ai/meeting-recording';
import { CancelMeetingDialog, MeetingForm } from '@/components/work/work-dialogs';
import { TeamFilter } from '@/components/work/work-filters';
import { SideFilters } from '@/components/work/side-filters';
import { useWorkFilters } from '@/lib/work/filters';
import { useSideFilters } from '@/lib/work/side-filters';
import { COUNTS_KEY, clock, type MeetingList, type MeetingRow } from '@/lib/work/v2';

type When = 'upcoming' | 'past';

const LIMIT = 20;
/** A deep link looks through this many pages for its row at most. */
const FIND_PAGES = 25;
const NO_MORE = { hasNextPage: false, isFetchingNextPage: false, isFetchNextPageError: false, fetchNextPage: () => undefined };

const when2 = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Dhaka', weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
/** "Mon, 14 Dec 2026 · 3:30 PM" in Dhaka time. */
const dateTime = (iso: string) => `${when2.format(new Date(iso))} · ${clock(iso)}`;
const th = 'px-4 py-2.5 text-left text-[12px] font-medium text-ink-2';
const td = 'px-4 py-2.5 align-middle text-sm text-ink';

/** The meeting link, only when it is https. */
const safeLink = (m: MeetingRow) => (m.link && /^https:\/\//i.test(m.link) ? m.link : null);

/** One meeting as a table row: Zoom logo and title, project, Dhaka date and time, status, Join and View details. */
export function MeetingTableRow({ meeting, past, onDetails, highlight = false }: { meeting: MeetingRow; past: boolean; onDetails: (m: MeetingRow) => void; highlight?: boolean }) {
  const p = meeting.project;
  const title = p?.name || p?.clientName || 'Meeting';
  const link = safeLink(meeting);
  return (
    <tr id={`row-${meeting.id}`} className={cn('border-b border-line last:border-b-0', highlight && 'ring-2 ring-inset ring-brand/40')}>
      <td className={td}>
        <div className="flex items-center gap-3">
          <ZoomLogo />
          <span className="min-w-0 font-semibold [overflow-wrap:anywhere]">{title}</span>
        </div>
      </td>
      <td className={cn(td, 'text-[13px] text-ink-2')}>{[p?.clientName, p?.profileName].filter(Boolean).join(' · ') || '-'}</td>
      <td className={cn(td, 'whitespace-nowrap tabular-nums')}>
        <time dateTime={meeting.scheduledAt}>{dateTime(meeting.scheduledAt)}</time>
      </td>
      <td className={td}>
        <Chip tone={past ? 'neutral' : 'ack'}>{past ? 'Past' : 'Upcoming'}</Chip>
      </td>
      <td className={cn(td, 'whitespace-nowrap text-right')}>
        <div className="flex items-center justify-end gap-2">
          {link && (
            <Button asChild size="sm">
              <a href={link} target="_blank" rel="noopener noreferrer" aria-label={`Join ${title}`}>
                <Video aria-hidden className="h-3.5 w-3.5" />
                Join
              </a>
            </Button>
          )}
          <Button variant="soft" size="sm" onClick={() => onDetails(meeting)} aria-label={`View details of ${title}`}>
            <Eye aria-hidden className="h-3.5 w-3.5" />
            View details
          </Button>
        </div>
      </td>
    </tr>
  );
}

/** The details dialog: notes, recording, attendees and the actions. */
function MeetingDetails({ meeting, past, onClose, onReschedule, onCancel }: { meeting: MeetingRow; past: boolean; onClose: () => void; onReschedule: (m: MeetingRow) => void; onCancel: (m: MeetingRow) => void }) {
  const p = meeting.project;
  const link = safeLink(meeting);
  const canChange = meeting.canChange && !past;
  const joins = meeting.joins?.map((j) => j.fullName).join(', ');
  const row = (label: string, value: React.ReactNode) => (
    <div className="flex flex-col gap-0.5">
      <dt className="text-[12px] font-medium text-ink-2">{label}</dt>
      <dd className="text-sm text-ink [overflow-wrap:anywhere]">{value}</dd>
    </div>
  );
  return (
    <Dialog title={p?.name || p?.clientName || 'Meeting'} subtitle={dateTime(meeting.scheduledAt)} onClose={onClose}>
      <dl className="flex flex-col gap-3">
        {row('Project', [p?.clientName, p?.profileName, p?.orderNumber].filter(Boolean).join(' · ') || '-')}
        {row('Scheduled by', meeting.scheduledBy.fullName)}
        {row('Attendees', joins || 'Not set')}
        {meeting.note && row('Notes', meeting.note)}
        {link && (
          row('Link', (
            <a href={link} target="_blank" rel="noopener noreferrer" className="text-brand underline underline-offset-2">
              {link}
            </a>
          ))
        )}
      </dl>
      {past && <MeetingRecordingPanel meetingId={meeting.id} recordingLink={meeting.recordingLink ?? null} canSetRecordingLink={!!meeting.canSetRecordingLink} />}
      <div className="mt-5 flex flex-wrap justify-end gap-2">
        {p && (
          <Button asChild variant="soft" size="sm">
            <Link href={`/my-work?project=${p.id}`}>
              <ExternalLink aria-hidden className="h-3.5 w-3.5" />
              Open project
            </Link>
          </Button>
        )}
        {canChange && (
          <>
            <Button variant="outline" size="sm" onClick={() => onReschedule(meeting)}>
              Reschedule
            </Button>
            <Button variant="destructive" size="sm" onClick={() => onCancel(meeting)}>
              Cancel meeting
            </Button>
          </>
        )}
      </div>
    </Dialog>
  );
}

/** The Meetings page (ADR 0089): a table of Upcoming (soonest first) or Past meetings, 20 to a page, with Project and From / To filters. */
export function MeetingsView() {
  const qc = useQueryClient();
  const [when, setWhen] = useState<When>('upcoming');
  const [moving, setMoving] = useState<MeetingRow | null>(null);
  const [cancelling, setCancelling] = useState<MeetingRow | null>(null);
  const [details, setDetails] = useState<MeetingRow | null>(null);
  const [project, setProject] = useState<PickedProject | null>(null);
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const f = useWorkFilters('meetings');
  // ADR 0098: the Super Admin filters by Operation and Sales team instead of the one mixed list.
  const sf = useSideFilters();
  // ADR 0043: /meetings?meeting=<id> opens the page that holds that meeting, scrolls to it and rings it for 3 seconds.
  const target = useSearchParams()?.get('meeting') ?? null;
  // T-323: numbered pages. `null` means "the page that holds the linked meeting", until the person picks a page or a filter.
  const [page, setPage] = useState<number | null>(target ? null : 1);
  const top = useRef<HTMLElement>(null);
  const q = useQuery({
    queryKey: ['work', 'meetings', when, sf.on ? sf.key : f.teamKey, project?.id ?? '', from, to, page ?? `find:${target}`],
    queryFn: async () => {
      const load = (n: number) => {
        const sp = sf.on ? sf.apply(new URLSearchParams({ when })) : f.apply(new URLSearchParams({ when }), false);
        if (project) sp.set('projectId', project.id);
        if (from) sp.set('from', from);
        if (to) sp.set('to', to);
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
    enabled: f.ready && sf.ready,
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
    setDetails(null);
    void qc.invalidateQueries({ queryKey: ['work', 'meetings'] });
    void qc.invalidateQueries({ queryKey: COUNTS_KEY });
  };
  return (
    <section ref={top} className="min-h-[calc(100dvh-var(--shell-top)-4rem)] scroll-mt-4 text-ink">
      <div className="mx-auto flex w-full max-w-5xl flex-col gap-5">
        <PageHeader title="Meetings" subtitle={sf.on ? 'Client calls on every project.' : 'Client calls on your projects.'} />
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
        </div>
        {/* The same Project and From / To filters as the Issues page. */}
        <div className="flex flex-wrap items-end gap-x-4 gap-y-3" role="search" aria-label="Meeting filters">
          <div className="w-full sm:w-72">
            <ProjectFilter
              value={project}
              onChange={(v) => {
                setProject(v);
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
          <ErrorState text="The meetings could not be loaded." onRetry={() => void q.refetch()} />
        ) : q.data && items.length === 0 ? (
          <div className="rounded-xl bg-paper shadow-card">
            <EmptyState text={`No ${when} meetings.`} />
          </div>
        ) : (
          <div aria-busy={q.isPlaceholderData} className={cn('relative overflow-x-auto rounded-xl bg-paper shadow-card', q.isPlaceholderData && 'opacity-60')}>
            <table aria-label="Meetings" className="w-full min-w-[820px] border-collapse">
              <thead>
                <tr className="border-b border-line">
                  <th scope="col" className={th}>Meeting</th>
                  <th scope="col" className={th}>Project</th>
                  <th scope="col" className={th}>Date and time</th>
                  <th scope="col" className={th}>Status</th>
                  <th scope="col" className={cn(th, 'text-right')}>
                    <span className="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {items.map((m) => (
                  <MeetingTableRow key={m.id} meeting={m} past={when === 'past'} onDetails={setDetails} highlight={lit === m.id} />
                ))}
              </tbody>
            </table>
          </div>
        )}
        <Pager meta={q.data?.meta} onPage={goTo} />
        {/* The tasks list brings its own top margin; the column gap already spaces it. */}
        <div className="[&>section]:mt-0">
          <MeetingTasksList />
        </div>
      </div>
      {details && (
        <MeetingDetails
          meeting={details}
          past={when === 'past'}
          onClose={() => setDetails(null)}
          onReschedule={(m) => {
            setDetails(null);
            setMoving(m);
          }}
          onCancel={(m) => {
            setDetails(null);
            setCancelling(m);
          }}
        />
      )}
      {moving && <MeetingForm meetingId={moving.id} onClose={() => setMoving(null)} onDone={done} />}
      {cancelling && <CancelMeetingDialog meetingId={cancelling.id} onClose={() => setCancelling(null)} onDone={done} />}
    </section>
  );
}
