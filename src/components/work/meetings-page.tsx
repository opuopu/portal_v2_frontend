'use client';

import { useRef, useState } from 'react';
import { ExternalLink, SlidersHorizontal, Video } from 'lucide-react';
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
import { Dialog } from '@/components/ui/dialog';
import { DateRangeFilter, ProjectFilter, type PickedProject } from '@/components/work/project-date-filters';
import { Tabs } from '@/components/flow/parts';
import { PageHeader } from '@/components/ui/page';
import { MeetingRecordingPanel, MeetingTasksList } from '@/components/ai/meeting-recording';
import { CancelMeetingDialog, MeetingForm } from '@/components/work/work-dialogs';
import { TeamFilter } from '@/components/work/work-filters';
import { ZoomLogo } from '@/components/ui/zoom-logo';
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

/** The meeting link, only when it is https. */
const safeLink = (m: MeetingRow) => (m.link && /^https:\/\//i.test(m.link) ? m.link : null);

const dayKey = (d: Date) => d.toLocaleDateString('en-CA', { timeZone: 'Asia/Dhaka' });
const shortDay = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Dhaka', weekday: 'short', day: 'numeric', month: 'short' });

/**
 * One meeting as a row card (ADR 0100): the time, "Client || profile", the note and who joins. A meeting is a reminder,
 * so its link is in the details, not here. Today's meeting is yellow: it needs you.
 */
export function MeetingCard({ meeting, past, onDetails, highlight = false }: { meeting: MeetingRow; past: boolean; onDetails: (m: MeetingRow) => void; highlight?: boolean }) {
  const p = meeting.project;
  const title = p?.clientName || p?.name || 'Meeting';
  const at = new Date(meeting.scheduledAt);
  const today = !past && dayKey(at) === dayKey(new Date());
  const joins = meeting.joins?.map((j) => j.fullName).join(', ');
  return (
    <li
      id={`row-${meeting.id}`}
      data-today={today || undefined}
      className={cn('flex flex-wrap items-center gap-x-6 gap-y-3 rounded-xl px-5 py-4', today ? 'bg-sun' : 'bg-paper shadow-card', highlight && 'ring-2 ring-inset ring-brand/40')}
    >
      <time dateTime={meeting.scheduledAt} title={dateTime(meeting.scheduledAt)} className="w-[112px] shrink-0">
        <span className="block font-display text-xl leading-tight font-semibold whitespace-nowrap text-ink tabular-nums">{clock(meeting.scheduledAt)}</span>
        <span className={cn('block text-sm', today ? 'font-semibold text-sun-ink' : 'text-ink-2')}>{today ? 'Today' : shortDay.format(at)}</span>
      </time>
      <ZoomLogo className="h-9 w-9" />
      <div className="min-w-0 flex-1 basis-[220px]">
        <p className="[overflow-wrap:anywhere] text-ink">
          <span className="font-semibold">{title}</span>
          {p?.clientName && p.profileName && <span className={today ? 'text-sun-ink' : 'text-ink-2'}> || {p.profileName}</span>}
        </p>
        {meeting.note && <p className="line-clamp-1 text-sm text-ink">{meeting.note}</p>}
        <p className={cn('line-clamp-1 text-sm', today ? 'text-sun-ink' : 'text-ink-2')}>{joins ? `With ${joins}` : `Scheduled by ${meeting.scheduledBy.fullName}`}</p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {!past && safeLink(meeting) && (
          <Button asChild variant="soft" size="sm">
            <a href={safeLink(meeting)!} target="_blank" rel="noopener noreferrer">
              <ExternalLink aria-hidden className="h-3.5 w-3.5" />
              Meeting link
            </a>
          </Button>
        )}
        {past && meeting.recordingLink && /^https:\/\//i.test(meeting.recordingLink) && (
          <Button asChild variant="soft" size="sm">
            <a href={meeting.recordingLink} target="_blank" rel="noopener noreferrer">
              <Video aria-hidden className="h-3.5 w-3.5" />
              Recording
            </a>
          </Button>
        )}
        <Button variant="outline" size="sm" onClick={() => onDetails(meeting)} aria-label={`View details of ${title}`}>
          {past ? 'Summary and details' : 'View details'}
        </Button>
      </div>
    </li>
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
      <dt className="text-xs font-medium text-ink-2">{label}</dt>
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
            <span className="flex items-center gap-2">
              <ZoomLogo className="h-5 w-5" />
              <a href={link} target="_blank" rel="noopener noreferrer" className="min-w-0 text-brand underline underline-offset-2">
                {link}
              </a>
            </span>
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

/** The Meetings page (ADR 0089): a list of Upcoming (soonest first) or Past meetings, 20 to a page, with Project and From / To filters. */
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
    { value: 'past', label: 'Completed', count: counts?.past },
  ];
  const [showFilters, setShowFilters] = useState(false);
  const activeFilters = (project ? 1 : 0) + (from || to ? 1 : 0) + (sf.on ? (sf.active ? 1 : 0) : f.teamIds.length > 0 ? 1 : 0);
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
    <section ref={top} className="scroll-mt-4 text-ink">
      <div className="flex w-full flex-col gap-4">
        <PageHeader title="Meetings" subtitle="Client calls and what came of them. Times are Dhaka time." actions={
          <Button type="button" variant="outline" size="sm" aria-expanded={showFilters} onClick={() => setShowFilters((v) => !v)}>
            <SlidersHorizontal aria-hidden className="h-4 w-4" />
            Filters{activeFilters > 0 ? ` (${activeFilters})` : ''}
          </Button>
        } />
        <div className="-mb-4">
          <Tabs
            label="Filter"
            options={pills}
            value={when}
            onChange={(v) => {
              setWhen(v);
              setPage(1);
            }}
          />
        </div>
        {showFilters && (
          <div className="flex flex-wrap items-end gap-x-4 gap-y-3 rounded-xl bg-paper p-4 shadow-card" role="search" aria-label="Meeting filters">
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
        )}
        {!f.ready || q.isLoading ? (
          <div className="flex flex-col gap-3" role="status" aria-label="Loading…">
            <Skeleton className="h-16 rounded-xl" />
            <Skeleton className="h-16 rounded-xl" />
          </div>
        ) : q.isError && !q.data ? (
          <ErrorState text="The meetings could not be loaded." onRetry={() => void q.refetch()} />
        ) : q.data && items.length === 0 ? (
          <div className="rounded-xl bg-paper shadow-card">
            <EmptyState text={when === 'past' ? 'No completed meetings.' : 'No upcoming meetings.'} />
          </div>
        ) : (
          <ul aria-label="Meetings" aria-busy={q.isPlaceholderData} className={cn('flex flex-col gap-3', q.isPlaceholderData && 'opacity-60')}>
            {items.map((m) => (
              <MeetingCard key={m.id} meeting={m} past={when === 'past'} onDetails={setDetails} highlight={lit === m.id} />
            ))}
          </ul>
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
