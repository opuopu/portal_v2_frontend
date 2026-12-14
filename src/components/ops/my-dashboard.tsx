'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { Flag } from 'lucide-react';
import { MY_DASHBOARD_BOXES, STAT_TINT, StatBoxes, TeamSummary, type StatBox } from '@/components/dashboard/team-summary';
import { ErrorState, Skeleton } from '@/components/ui/feedback';
import { MyProjects, type ProjectsFocus } from '@/components/ops/my-projects';
import { opsCards } from '@/components/ops/ops-dashboard';
import { useThreadHref } from '@/lib/work/thread-link';
import { PageHeader } from '@/components/ui/page';
import { OrdersSkeleton } from '@/components/work/my-tasks-screen';
import { DESK_TEXT } from '@/lib/ops/desk';
import { isWebUrl } from '@/lib/ops/types';
import { cn } from '@/lib/utils';
import { useTeamDashboard } from '@/lib/work/dashboard';
import { tasksLoadError, useMyDesk, type DeskMeeting } from '@/lib/work/my-tasks';
import { useMyProjects, type ProjectCounts, type ProjectsOnly } from '@/lib/work/my-projects';

// T-323, T-327 (ADR 0068 §8): My dashboard for an Operation member. One page, top to bottom: three boxes (Late, Due in 2 days, Client issues), today's meetings, then My projects (T-335: one line
// per project, from GET /work/my-projects). The rest comes from GET /work/my-desk; both answer for the caller only. A member has no Manpower,
// Unassigned or Board here: those are the Lead's.
// T-347 / ADR 0086: the same cards as the Lead and the Manager, in the same order, for the member's own work: Late,
// At risk and QC waiting. Unassigned and Escalations are left out: a member only sees work already assigned to them
// and does not answer escalations. Client issues stays as the last card. Late, At risk and QC waiting are counted on
// the rows of My projects and open it on that filter. ADR 0091: no Open tickets card or tickets block.

const ring = 'focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-accent-bar/35';
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** The member's cards. `open` shows My projects on one filter. */
export const memberBoxes = (c: ProjectCounts, runningIssues: number, open: (only: ProjectsOnly) => void, current: ProjectsOnly | null = null): StatBox[] => [
  ...opsCards({
    late: { value: c.late, hint: 'Deadline passed', onSelect: () => open('late'), current: current === 'late' },
    atRisk: { value: c.atRisk ?? 0, hint: `Due in 2 days · of ${plural(c.running, 'running order')}`, onSelect: () => open('atRisk'), current: current === 'atRisk' },
    qc: { value: c.qcWaiting ?? 0, hint: 'Sent to QC', onSelect: () => open('qc'), current: current === 'qc' },
  }),
  { key: 'runningIssues', label: 'Client issues', value: runningIssues, icon: Flag, href: '/issues', tint: STAT_TINT.danger, tone: 'danger', hint: 'On your projects' },
];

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
  const projects = useMyProjects();
  const summary = useTeamDashboard({ enabled: withSummary }).data;
  const data = q.data;
  // A card opens My projects on its filter: a new focus remounts the section and brings it into view.
  const [focus, setFocus] = useState<{ n: number; f: ProjectsFocus | null }>({ n: 0, f: null });
  useEffect(() => {
    if (focus.n > 0) document.getElementById('my-projects')?.scrollIntoView?.({ behavior: 'smooth', block: 'start' });
  }, [focus.n]);
  const open = (only: ProjectsOnly) => setFocus((old) => ({ n: old.n + 1, f: { only, tab: 'running' } }));
  const subtitle = `${teamName ? `${teamName} · ` : ''}Your projects, the most urgent first.`;
  return (
    <div className="flex w-full flex-col gap-6">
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
          {projects.data || projects.isError ? (
            <StatBoxes boxes={memberBoxes(projects.data?.counts ?? { running: 0, late: 0, maintenance: 0, delivered: 0 }, data.counts.runningIssues, open)} />
          ) : (
            <Skeleton className="h-[120px] rounded-2xl" />
          )}
          <MeetingsToday meetings={data.meetingsToday ?? []} />
          <MyProjects key={focus.n} focus={focus.f} />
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
