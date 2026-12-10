'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlarmClock, CalendarClock, ClipboardCheck, FolderX, Inbox, Siren } from 'lucide-react';
import { STAT_TINT, StatBoxes, type StatBox } from '@/components/dashboard/team-summary';
import { Button } from '@/components/ui/button';
import { Chip } from '@/components/ui/display';
import { RowMenu } from '@/components/ui/menu';
import { PageHeader } from '@/components/ui/page';
import { MyProjects } from './my-projects';
import { TicketsBlock } from './tickets-block';
import { useThreadHref } from '@/lib/work/thread-link';
import { ApiError, api } from '@/lib/api';
import type { StatusCounts } from '@/lib/projects/types';
import { DESK_TEXT, ageText, orderTitle } from '@/lib/ops/desk';
import { cn } from '@/lib/utils';
import { DASHBOARD_KEY, delayText, onTimeText, worstFirst, type Escalation, type Oversight, type OversightTeam, type TeamDashboard } from '@/lib/work/dashboard';
import { invalidateTickets, resolveTicket } from '@/lib/work/tickets';

// T-327 (ADR 0068 §8): My dashboard of an Operation Manager. It is about oversight, not assigning or passing QC: five
// boxes across every team under the Manager, the team table (worst team first; a row opens that team's Lead view),
// the escalations the Leads sent up, and the weekly comparison per team. Everything is one answer of
// GET /work/dashboard, which the server scopes to the caller's own teams. My projects (T-335)
// lists the teams' projects grouped by team, from GET /work/my-projects. No Manpower here.

const ring = 'focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-accent-bar/35';
const heading = 'text-base font-semibold text-ink';
const th = 'px-3 py-2 text-right text-[12px] font-medium whitespace-nowrap text-ink-2';
const teamHref = (teamId: string, tab?: string) => `/ops-desk?team=${encodeURIComponent(teamId)}${tab ? `&tab=${tab}` : ''}`;
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** The five boxes, in the shared order (Late, At risk, then the waits and the escalations). */
export const managerBoxes = (o: Oversight): StatBox[] => {
  const t = o.totals;
  const across = `Across ${plural(o.teams.length, 'team')}`;
  // A box whose orders all sit in one team opens that team's list; otherwise the table, where each team's number does.
  const to = (k: 'late' | 'unassignedOver3h' | 'qcOver8h', tab: string) => {
    const hit = o.teams.filter((x) => x[k] > 0);
    return hit.length === 1 ? teamHref(hit[0].teamId, tab) : '#teams';
  };
  return [
    { key: 'late', label: 'Late', value: t.late, icon: AlarmClock, tint: STAT_TINT.danger, tone: 'danger', hint: across, href: to('late', 'attention') },
    { key: 'atRisk', label: 'At risk', value: t.atRisk, icon: CalendarClock, tint: STAT_TINT.warn, tone: 'warn', hint: 'Due in 2 days', href: '#teams' },
    { key: 'unassigned', label: 'Unassigned > 3 h', value: t.unassignedOver3h, icon: Inbox, tint: STAT_TINT.warn, tone: 'warn', hint: 'Nobody took them', href: to('unassignedOver3h', 'attention') },
    { key: 'qc', label: 'QC > 8 h', value: t.qcOver8h, icon: ClipboardCheck, tint: STAT_TINT.ack, tone: 'warn', hint: `Of ${t.qcWaiting} in QC`, href: to('qcOver8h', 'qc') },
    { key: 'escalations', label: 'Escalations', value: t.escalations, icon: Siren, tint: STAT_TINT.danger, tone: 'danger', hint: 'Waiting on you', href: '#escalations' },
  ];
};

/**
 * E2E finding: every Operation manager sees the same count of open projects with no Operation team yet (blank
 * Delivered By). It is the /projects count with the same filter, so the box equals the list it opens.
 */
export const noTeamBox = (counts: StatusCounts | undefined): StatBox | null => {
  if (!counts) return null;
  const open = Object.entries(counts).reduce((n, [status, c]) => (status === 'DELIVERED' || status === 'CANCELLED' ? n : n + c), 0);
  return { key: 'noTeam', label: 'No Ops team yet', value: open, icon: FolderX, tint: STAT_TINT.warn, tone: 'warn', hint: 'Set Delivered By in KAM, then sync', href: '/projects?scope=noteam&status=open' };
};

function Num({ n, tone, href, label }: { n: number; tone?: 'danger' | 'warn'; href: string; label: string }) {
  const on = !!tone && n > 0;
  return (
    <Link
      href={href}
      aria-label={label}
      data-tone={on ? tone : undefined}
      onClick={(e) => e.stopPropagation()}
      className={cn(
        'inline-block min-w-9 rounded-md px-2 py-1 text-center text-[15px] font-semibold tabular-nums hover:underline',
        on ? (tone === 'danger' ? 'bg-chip-danger-bg text-chip-danger-ink' : 'bg-chip-warn-bg text-chip-warn-ink') : n === 0 ? 'text-ink-3' : 'text-ink',
        ring,
      )}
    >
      {n}
    </Link>
  );
}

/** The main part: one row per team, the worst first. The row opens that team's Lead view. */
function TeamTable({ teams }: { teams: OversightTeam[] }) {
  const router = useRouter();
  return (
    <div className="overflow-x-auto rounded-xl bg-paper shadow-card">
      <table aria-label="Teams" className="w-full min-w-[880px] border-collapse text-sm">
        <thead>
          <tr className="border-b border-line">
            <th scope="col" className={cn(th, 'text-left')}>
              Team
            </th>
            <th scope="col" className={cn(th, 'text-left')}>
              Leader / Backup
            </th>
            {['Active orders', 'Late', 'Unassigned > 3 h', 'At risk', 'QC waiting', 'Open tickets', 'People in today'].map((c) => (
              <th key={c} scope="col" className={th}>
                {c}
              </th>
            ))}
            <th scope="col" className={th}>
              <span className="sr-only">Actions</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {teams.map((t) => {
            const open = teamHref(t.teamId);
            return (
              <tr key={t.teamId} data-team-row={t.teamId} className="cursor-pointer border-b border-line last:border-b-0 hover:bg-surface-2" onClick={() => router.push(open)}>
                <th scope="row" className="max-w-[240px] px-3 py-2.5 text-left font-normal">
                  <Link href={open} onClick={(e) => e.stopPropagation()} className={cn('block truncate rounded font-semibold text-ink underline-offset-4 hover:underline', ring)}>
                    {t.teamName}
                  </Link>
                  {t.escalations > 0 && <span className="text-[12px] font-medium text-chip-danger-ink">{plural(t.escalations, 'escalation')}</span>}
                </th>
                <td className="max-w-[260px] px-3 py-2.5 text-left">
                  <span className="block truncate text-ink">
                    {t.leader?.name ?? 'No leader'}
                    <span className="text-ink-3"> / </span>
                    {t.backup?.name ?? 'no backup'}
                  </span>
                  {t.warning && (
                    <Chip tone="warn" className="mt-1">
                      {t.warning}
                    </Chip>
                  )}
                </td>
                <td className="px-2 py-1.5 text-right">
                  <Num n={t.activeOrders} href={teamHref(t.teamId, 'board')} label={`Active orders: ${t.activeOrders}, ${t.teamName}`} />
                </td>
                <td className="px-2 py-1.5 text-right">
                  <Num n={t.late} tone="danger" href={teamHref(t.teamId, 'attention')} label={`Late: ${t.late}, ${t.teamName}`} />
                </td>
                <td className="px-2 py-1.5 text-right">
                  <Num n={t.unassignedOver3h} tone="warn" href={teamHref(t.teamId, 'attention')} label={`Unassigned over 3 hours: ${t.unassignedOver3h}, ${t.teamName}`} />
                </td>
                <td className="px-2 py-1.5 text-right">
                  <Num n={t.atRisk} tone="warn" href={teamHref(t.teamId, 'board')} label={`At risk: ${t.atRisk}, ${t.teamName}`} />
                </td>
                <td className="px-2 py-1.5 text-right">
                  <Num n={t.qcWaiting} tone={t.qcOver8h > 0 ? 'warn' : undefined} href={teamHref(t.teamId, 'qc')} label={`QC waiting: ${t.qcWaiting}, ${t.teamName}`} />
                </td>
                <td className="px-2 py-1.5 text-right">
                  <Num n={t.openTickets} href={teamHref(t.teamId, 'tickets')} label={`Open tickets: ${t.openTickets}, ${t.teamName}`} />
                </td>
                <td className={cn('px-3 py-2.5 text-right whitespace-nowrap tabular-nums', t.peopleIn === 0 && t.people > 0 ? 'font-semibold text-chip-warn-ink' : 'text-ink')}>
                  {t.peopleIn} / {t.people}
                </td>
                <td className="px-2 py-1.5 text-right" onClick={(e) => e.stopPropagation()}>
                  {/* The Manager-only actions (ADR 0065) live on the pages that already own them. */}
                  <RowMenu
                    label={`Actions for ${t.teamName}`}
                    items={[
                      { label: 'Open team view', onSelect: () => router.push(open) },
                      { label: t.backup ? 'Change backup' : 'Set backup', onSelect: () => router.push(`/team?unit=${encodeURIComponent(t.teamId)}`) },
                      { label: 'Move a person to another team', onSelect: () => router.push(`/team?unit=${encodeURIComponent(t.teamId)}`) },
                      { label: 'Move an order to another team', onSelect: () => router.push(`/projects?team=${encodeURIComponent(t.teamId)}&status=open`) },
                    ]}
                  />
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function EscalationRow({ item, onDone }: { item: Escalation; onDone: (message: string) => void }) {
  const toThread = useThreadHref();
  const qc = useQueryClient();
  const [error, setError] = useState<string | null>(null);
  const href = toThread(item.projectId);
  const title = orderTitle(item);
  const answer = useMutation({
    mutationFn: () => resolveTicket(item.id),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: DASHBOARD_KEY });
      invalidateTickets(qc);
      onDone('Escalation closed.');
    },
    onError: (e) => {
      setError(e instanceof ApiError && [403, 404, 409].includes(e.status) && e.message ? e.message : "Couldn't close the escalation. Try again.");
      void qc.invalidateQueries({ queryKey: DASHBOARD_KEY });
    },
  });
  return (
    <li data-escalation={item.id} className="flex flex-col gap-3 rounded-xl border border-chip-danger-ink bg-paper px-4 py-3 sm:flex-row sm:items-start sm:justify-between sm:gap-4">
      <div className="min-w-0 flex-1 space-y-1">
        <Link href={href} className="text-sm font-medium break-words text-ink underline-offset-4 hover:underline">
          {title}
        </Link>
        <p className="text-[13px] break-words text-ink-2">
          {[item.teamName, item.openedBy ? `Escalated by ${item.openedBy}` : 'Escalated', `${ageText(item.ageMinutes)} ago`].filter(Boolean).join(' · ')}
        </p>
        {error && (
          <p role="alert" className="text-[13px] text-chip-danger-ink">
            {error}
          </p>
        )}
      </div>
      <div className="flex shrink-0 flex-wrap items-center gap-2">
        {item.canAnswer && (
          <Button type="button" size="sm" variant="outline" disabled={answer.isPending} aria-label={`Mark answered, ${title}`} onClick={() => answer.mutate()}>
            {answer.isPending ? 'Closing…' : 'Mark answered'}
          </Button>
        )}
        <Button asChild size="sm">
          <Link href={href} aria-label={`Answer in thread, ${title}`}>
            Answer in thread
          </Link>
        </Button>
      </div>
    </li>
  );
}

/** The weekly comparison: deliveries of the last 7 days per team, with last week's on-time figure beside it. */
function WeekTable({ teams }: { teams: OversightTeam[] }) {
  return (
    <div className="overflow-x-auto rounded-xl bg-paper shadow-card">
      <table aria-label="This week by team" className="w-full min-w-[560px] border-collapse text-sm">
        <thead>
          <tr className="border-b border-line">
            <th scope="col" className={cn(th, 'text-left')}>
              Team
            </th>
            {['Delivered', 'On time', 'Last week', 'Revisions', 'Average delay'].map((c) => (
              <th key={c} scope="col" className={th}>
                {c}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {teams.map((t) => {
            const low = t.week.onTimePct !== null && t.week.onTimePct < 80;
            return (
              <tr key={t.teamId} data-week-row={t.teamId} className="border-b border-line last:border-b-0">
                <th scope="row" className="max-w-[240px] truncate px-3 py-2.5 text-left font-semibold text-ink">
                  {t.teamName}
                </th>
                <td className="px-3 py-2.5 text-right tabular-nums text-ink">{t.week.delivered}</td>
                <td className={cn('px-3 py-2.5 text-right font-semibold tabular-nums', low ? 'text-chip-danger-ink' : 'text-ink')}>{onTimeText(t.week)}</td>
                <td className="px-3 py-2.5 text-right tabular-nums text-ink-3">{onTimeText(t.lastWeek)}</td>
                <td className={cn('px-3 py-2.5 text-right tabular-nums', t.week.revisions > 0 ? 'text-chip-warn-ink' : 'text-ink-3')}>{t.week.revisions}</td>
                <td className="px-3 py-2.5 text-right tabular-nums text-ink">{delayText(t.week)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

export function ManagerDashboard({ data }: { data: TeamDashboard & { oversight: Oversight } }) {
  const o = data.oversight;
  const [note, setNote] = useState<string | null>(null);
  const teams = worstFirst(o.teams);
  const parents = [...new Set(o.teams.map((t) => t.parentName).filter((p): p is string => !!p))];
  const where = parents.length > 0 && parents.length <= 2 ? `${plural(o.teams.length, 'team')} under ${parents.join(' and ')}` : plural(o.teams.length, 'team');
  const delivered = o.teams.some((t) => t.week.delivered > 0 || t.week.revisions > 0 || t.lastWeek.delivered > 0);
  const urgent = o.totals.late + o.totals.atRisk;
  const noTeam = noTeamBox(useQuery({ queryKey: ['projects', 'counts', 'no-ops-team'], queryFn: () => api.request<StatusCounts>('/projects/counts?operationTeam=none') }).data);
  return (
    <div className="flex w-full max-w-6xl flex-col gap-6">
      <PageHeader title={DESK_TEXT.title} subtitle={`${where} · Watch the teams and step in on escalations. Leads assign and pass QC.`} />
      <TicketsBlock role="MANAGER" />
      <StatBoxes boxes={noTeam ? [...managerBoxes(o), noTeam] : managerBoxes(o)} />
      <section id="teams" aria-labelledby="teams-heading" className="scroll-mt-6 space-y-3">
        <h2 id="teams-heading" className={heading}>
          Teams <span className="font-sans text-[13px] font-medium text-ink-2">worst first · open a row for the team&apos;s Lead view</span>
        </h2>
        <TeamTable teams={teams} />
      </section>
      {/* T-335: the same three tabs as a Lead, grouped by team. */}
      <MyProjects />
      <section id="escalations" aria-labelledby="escalations-heading" className="scroll-mt-6 space-y-3">
        <h2 id="escalations-heading" className={heading}>
          Escalations <span className="font-sans text-[13px] font-medium text-ink-2">{o.escalations.length}</span>
        </h2>
        {note && (
          <p role="status" className="rounded-xl bg-brand-soft px-4 py-2.5 text-sm text-ink">
            {note}
          </p>
        )}
        {o.escalations.length === 0 ? (
          <p data-empty-line className="rounded-xl bg-paper shadow-card px-4 py-2.5 text-sm text-ink-2">
            No escalations
            {urgent > 0 && (
              <>
                {' · '}
                <a href="#teams" className={cn('rounded font-medium text-brand underline-offset-4 hover:underline', ring)}>
                  {plural(urgent, 'order')} late or at risk → view
                </a>
              </>
            )}
          </p>
        ) : (
          <ul className="flex flex-col gap-2">
            {o.escalations.map((e) => (
              <EscalationRow key={e.id} item={e} onDone={setNote} />
            ))}
          </ul>
        )}
      </section>
      <section aria-labelledby="week-heading" className="space-y-3">
        <h2 id="week-heading" className={heading}>
          This week by team <span className="font-sans text-[13px] font-medium text-ink-2">last 7 days</span>
        </h2>
        {delivered ? (
          <WeekTable teams={teams} />
        ) : (
          <p data-empty-line className="rounded-xl bg-paper shadow-card px-4 py-2.5 text-sm text-ink-2">
            Nothing delivered in the last 14 days ·{' '}
            <a href="#teams" className={cn('rounded font-medium text-brand underline-offset-4 hover:underline', ring)}>
              {plural(o.totals.activeOrders, 'active order')} → view
            </a>
          </p>
        )}
      </section>
    </div>
  );
}
