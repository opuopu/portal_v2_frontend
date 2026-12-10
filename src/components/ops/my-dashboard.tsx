'use client';

import Link from 'next/link';
import { AlarmClock, CalendarClock, Flag } from 'lucide-react';
import { MY_DASHBOARD_BOXES, STAT_TINT, StatBoxes, TeamSummary, type StatBox } from '@/components/dashboard/team-summary';
import { ErrorState, Skeleton } from '@/components/ui/feedback';
import { MyProjects } from '@/components/ops/my-projects';
import { TicketsBlock } from '@/components/ops/tickets-block';
import { useThreadHref } from '@/lib/work/thread-link';
import { PageHeader } from '@/components/ui/page';
import { OrdersSkeleton } from '@/components/work/my-tasks-screen';
import { DESK_TEXT } from '@/lib/ops/desk';
import { isWebUrl } from '@/lib/ops/types';
import { cn } from '@/lib/utils';
import { useTeamDashboard } from '@/lib/work/dashboard';
import { tasksLoadError, useMyDesk, type DeskMeeting, type MyDesk } from '@/lib/work/my-tasks';

// T-323, T-327 (ADR 0068 §8): My dashboard for an Operation member. One page, top to bottom: the tickets block (T-329,
// the one ticket count), three boxes (Late, Due in 2 days, Client issues), today's meetings, then My projects (T-335: one line
// per project, from GET /work/my-projects). The rest comes from GET /work/my-desk; both answer for the caller only. A member has no Manpower,
// Unassigned or Board here: those are the Lead's.

const ring = 'focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-accent-bar/35';
type Counts = MyDesk['counts'];
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** The three boxes, in the shared order: Late, Due soon, Issues. The tickets have their own block above. */
export const memberBoxes = (c: Counts): StatBox[] => {
  return [
    { key: 'late', label: 'Late', value: c.late ?? 0, icon: AlarmClock, href: '#my-projects', tint: STAT_TINT.danger, tone: 'danger', hint: 'Deadline passed' },
    { key: 'dueSoon', label: 'Due in 2 days', value: c.dueSoon, icon: CalendarClock, href: '#my-projects', tint: STAT_TINT.warn, tone: 'warn', hint: `Of ${plural(c.openOrders, 'open order')}` },
    { key: 'runningIssues', label: 'Client issues', value: c.runningIssues, icon: Flag, href: '/issues', tint: STAT_TINT.danger, tone: 'danger', hint: 'On your projects' },
  ];
};

const CLOCK = new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit', hour12: true, timeZone: 'Asia/Dhaka' });
const clock = (iso: string) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : CLOCK.format(d);
};

/** Today's meetings in one banner: the time, the project and the join link. Nothing when there is none. */
function MeetingsToday({ meetings }: { meetings: DeskMeeting[] }) {
  const toThread = useThreadHref();
  if (meetings.length === 0) return null;
  return (
    <section aria-label="Meetings today" data-meetings-today className="rounded-xl border border-line bg-brand-soft px-4 py-3">
      <h2 className="font-sans text-[13px] font-semibold text-ink">{meetings.length === 1 ? 'Meeting today' : `${meetings.length} meetings today`}</h2>
      <ul className="mt-1.5 flex flex-col gap-1.5">
        {meetings.map((m) => (
          <li key={m.id} className="flex flex-wrap items-baseline gap-x-3 gap-y-1 text-sm text-ink">
            <span className="font-semibold tabular-nums">{clock(m.scheduledAt)}</span>
            <span className="min-w-0 break-words">{[m.client, m.projectName && m.projectName !== m.client ? m.projectName : null].filter(Boolean).join(' · ') || 'Meeting'}</span>
            {m.link && isWebUrl(m.link) && (
              <a href={m.link} target="_blank" rel="noopener noreferrer" className={cn('rounded font-medium text-brand underline underline-offset-4', ring)}>
                Join
              </a>
            )}
            {m.projectId && (
              <Link href={toThread(m.projectId)} className={cn('rounded text-[13px] text-ink-2 underline underline-offset-4', ring)}>
                Open thread
              </Link>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

const heading = 'text-base font-semibold text-ink';

export function MyDashboardScreen({ teamName, withSummary = false }: { teamName?: string | null; /** A Deputy also has the team summary (canSeeDashboard). */ withSummary?: boolean }) {
  const q = useMyDesk();
  const summary = useTeamDashboard({ enabled: withSummary }).data;
  const data = q.data;
  const subtitle = `${teamName ? `${teamName} · ` : ''}Your projects and tickets, the most urgent first.`;
  return (
    <div className="flex w-full max-w-6xl flex-col gap-6">
      <PageHeader title={DESK_TEXT.title} subtitle={subtitle} />
      {q.isError && !data ? (
        <ErrorState text={tasksLoadError(q.error)} onRetry={() => void q.refetch()} />
      ) : !data ? (
        <div className="flex flex-col gap-6" aria-busy="true">
          <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
            {[0, 1, 2, 3].map((i) => (
              <Skeleton key={i} className="h-[120px] rounded-2xl" />
            ))}
          </div>
          <OrdersSkeleton />
        </div>
      ) : (
        <>
          <TicketsBlock role="MEMBER" />
          <StatBoxes boxes={memberBoxes(data.counts)} />
          <MeetingsToday meetings={data.meetingsToday ?? []} />
          <MyProjects />
          {summary && summary.teams.length > 0 && (
            <div className="space-y-2">
              <h2 className={heading}>{summary.teams.length > 1 ? 'Your teams' : 'Your team'}</h2>
              <TeamSummary data={summary} foldAfter={4} boxes={MY_DASHBOARD_BOXES} />
            </div>
          )}
        </>
      )}
    </div>
  );
}
