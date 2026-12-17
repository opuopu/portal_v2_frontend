'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { FolderX, MessagesSquare, AlarmClock, Inbox, Siren } from 'lucide-react';
import { useGreeting } from '@/components/dashboard/greeting';
import { count, NeedsNow, type Need } from '@/components/dashboard/needs-now';
import { STAT_TINT, StatBoxes, type StatBox } from '@/components/dashboard/team-summary';
import { Chip } from '@/components/ui/display';
import { RowMenu } from '@/components/ui/menu';
import { PageHeader } from '@/components/ui/page';
import { QuickLinks } from '@/components/dashboard/quick-links';
import { BACK_TO_DASHBOARD, deskHref, type DeskList } from '@/lib/work/dashboard-links';
import { Num, heading, opsCards, plural, ring, th } from './ops-dashboard';
import { api } from '@/lib/api';
import type { StatusCounts } from '@/lib/projects/types';
import { cn } from '@/lib/utils';
import { delayText, onTimeText, worstFirst, type Oversight, type OversightTeam, type TeamDashboard } from '@/lib/work/dashboard';

// T-327 (ADR 0068 §8): My dashboard of an Operation Manager. It is about oversight, not assigning or passing QC: five
// boxes across every team under the Manager, the team table (worst team first; a row opens that team's Lead view),
// the escalations the Leads sent up, and the weekly comparison per team. Everything is one answer of
// GET /work/dashboard, which the server scopes to the caller's own teams. My projects (T-335)
// lists the teams' projects grouped by team, from GET /work/my-projects. No Manpower here.
// T-347 / ADR 0086: the cards every Operation dashboard shares, the team table, Escalations, My projects and This
// week by team. ADR 0091: no Open tickets card, column or tickets block; the project thread is the ticket.
// ADR 0094: the Manager gets Open tickets back, counted from the threads: waiting on Operation, and waiting on Sales.

// T-380: the summary only. Escalations, the projects of every team and This week by team are their own pages, and a
// figure opens its list already filtered.
const teamHref = (teamId: string, list: DeskList = {}) => deskHref({ team: teamId, ...list });
/** The list behind each figure. */
const LIST = {
  late: { tab: 'attention', only: 'late' },
  atRisk: { tab: 'mine', only: 'atRisk' },
  unassignedOver3h: { tab: 'attention', only: 'unassigned' },
  qcWaiting: { tab: 'qc' },
  waitingOnOps: { tab: 'mine', only: 'ticket' },
} satisfies Record<string, DeskList>;

/** The shared cards (ADR 0086, 0091), in the one order, across every team under the Manager. */
export const managerBoxes = (o: Oversight): StatBox[] => {
  const t = o.totals;
  const across = `Across ${plural(o.teams.length, 'team')}`;
  // A card whose orders all sit in one team opens that team's list; otherwise the list of every team.
  const to = (k: 'late' | 'atRisk' | 'unassignedOver3h' | 'qcWaiting') => {
    const hit = o.teams.filter((x) => x[k] > 0);
    return hit.length === 1 ? teamHref(hit[0].teamId, LIST[k]) : deskHref(LIST[k]);
  };
  return opsCards({
    late: { value: t.late, hint: across, href: to('late') },
    atRisk: { value: t.atRisk, hint: 'Due in 2 days', href: to('atRisk') },
    unassigned: { value: t.unassignedOver3h, label: 'Unassigned > 3 h', hint: 'Nobody took them', href: to('unassignedOver3h') },
    qc: { value: t.qcWaiting, hint: t.qcOver8h > 0 ? `${t.qcOver8h} over 8 h` : 'None over 8 h', href: to('qcWaiting') },
    escalations: { value: t.escalations, hint: 'Waiting on you', href: deskHref({ tab: 'escalations' }) },
  });
};

/** ADR 0094: the threads of the Manager's teams whose turn is on Operation; the hint says how many wait on Sales. */
export const openTicketsBox = (o: Oversight): StatBox => ({
  key: 'openTickets',
  label: 'Open tickets',
  value: o.totals.waitingOnOps ?? 0,
  icon: MessagesSquare,
  tint: STAT_TINT.warn,
  tone: 'warn',
  hint: `Waiting on Ops · ${o.totals.waitingOnSales ?? 0} on Sales`,
  href: deskHref(LIST.waitingOnOps),
});

/**
 * E2E finding: every Operation manager sees the same count of open projects with no Operation team yet (blank
 * Delivered By). It is the /projects count with the same filter, so the box equals the list it opens.
 */
export const noTeamBox = (counts: StatusCounts | undefined): StatBox | null => {
  if (!counts) return null;
  const open = Object.entries(counts).reduce((n, [status, c]) => (status === 'DELIVERED' || status === 'CANCELLED' ? n : n + c), 0);
  return { key: 'noTeam', label: 'No Ops team yet', value: open, icon: FolderX, tint: STAT_TINT.warn, tone: 'warn', hint: 'Set Delivered By in KAM, then sync', href: '/projects?scope=noteam&status=open' };
};

/** The main part: one row per team, the worst first. The row opens that team's Lead view. */
function TeamTable({ teams }: { teams: OversightTeam[] }) {
  const router = useRouter();
  return (
    <div className="relative overflow-x-auto rounded-xl bg-paper shadow-card">
      <table aria-label="Teams" className="w-full min-w-[880px] border-collapse text-sm">
        <thead>
          <tr className="border-b border-line">
            <th scope="col" className={cn(th, 'text-left')}>
              Team
            </th>
            <th scope="col" className={cn(th, 'text-left')}>
              Leader / Backup
            </th>
            {['Active orders', 'Late', 'Unassigned > 3 h', 'At risk', 'QC waiting', 'Waiting on Ops', 'Waiting on Sales', 'People in today'].map((c) => (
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
                  {t.escalations > 0 && <span className="text-xs font-medium text-chip-danger-ink">{plural(t.escalations, 'escalation')}</span>}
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
                  <Num n={t.activeOrders} href={teamHref(t.teamId, { tab: 'board' })} label={`Active orders: ${t.activeOrders}, ${t.teamName}`} />
                </td>
                <td className="px-2 py-1.5 text-right">
                  <Num n={t.late} tone="danger" href={teamHref(t.teamId, LIST.late)} label={`Late: ${t.late}, ${t.teamName}`} />
                </td>
                <td className="px-2 py-1.5 text-right">
                  <Num n={t.unassignedOver3h} tone="warn" href={teamHref(t.teamId, LIST.unassignedOver3h)} label={`Unassigned over 3 hours: ${t.unassignedOver3h}, ${t.teamName}`} />
                </td>
                <td className="px-2 py-1.5 text-right">
                  <Num n={t.atRisk} tone="warn" href={teamHref(t.teamId, LIST.atRisk)} label={`At risk: ${t.atRisk}, ${t.teamName}`} />
                </td>
                <td className="px-2 py-1.5 text-right">
                  <Num n={t.qcWaiting} tone={t.qcOver8h > 0 ? 'warn' : undefined} href={teamHref(t.teamId, LIST.qcWaiting)} label={`QC waiting: ${t.qcWaiting}, ${t.teamName}`} />
                </td>
                <td className="px-2 py-1.5 text-right">
                  <Num n={t.waitingOnOps ?? 0} tone="warn" href={teamHref(t.teamId, LIST.waitingOnOps)} label={`Waiting on Ops: ${t.waitingOnOps ?? 0}, ${t.teamName}`} />
                </td>
                <td className="px-2 py-1.5 text-right">
                  <Num n={t.waitingOnSales ?? 0} href={`/projects?team=${encodeURIComponent(t.teamId)}&status=open&waiting=sales`} label={`Waiting on Sales: ${t.waitingOnSales ?? 0}, ${t.teamName}`} />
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

/** The weekly comparison: deliveries of the last 7 days per team, with last week's on-time figure beside it. */
function WeekTable({ teams }: { teams: OversightTeam[] }) {
  return (
    <div className="relative overflow-x-auto rounded-xl bg-paper shadow-card">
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

/** ADR 0100: where the Manager must step in, from the same totals as the cards. */
export const managerNeeds = (o: Oversight, noTeam: StatBox | null): Need[] => {
  const t = o.totals;
  const tickets = t.waitingOnOps ?? 0;
  const most = (k: 'unassignedOver3h' | 'late') =>
    [...o.teams]
      .filter((x) => x[k] > 0)
      .sort((a, b) => b[k] - a[k])
      .slice(0, 2)
      .map((x) => `${x.teamName} has ${x[k]}`)
      .join(', ');
  const box = (key: string) => managerBoxes(o).find((b) => b.key === key)?.href;
  const first = o.escalations[0];
  return [
    { key: 'escalations', icon: Siren, count: t.escalations, text: count(t.escalations, 'Lead asked for your help', 'projects need your help'), detail: first ? [first.openedBy, first.teamName].filter(Boolean).join(', ') : null, href: deskHref({ tab: 'escalations' }) },
    { key: 'unassigned', icon: Inbox, count: t.unassignedOver3h, text: count(t.unassignedOver3h, 'project is unassigned for over 3 hours', 'projects are unassigned for over 3 hours'), detail: most('unassignedOver3h'), href: box('unassigned') },
    { key: 'noTeam', icon: FolderX, count: noTeam?.value ?? 0, text: count(noTeam?.value ?? 0, 'project has no Operation team yet', 'projects have no Operation team yet'), detail: noTeam?.hint, href: noTeam?.href },
    { key: 'openTickets', icon: MessagesSquare, count: tickets, text: count(tickets, 'ticket waits on Operation', 'tickets wait on Operation'), detail: 'Sales is waiting for an answer.', href: deskHref(LIST.waitingOnOps) },
    { key: 'late', icon: AlarmClock, count: t.late, text: count(t.late, 'project is late', 'projects are late'), detail: most('late'), href: box('late') },
  ];
};

export function ManagerDashboard({ data }: { data: TeamDashboard & { oversight: Oversight } }) {
  const greeting = useGreeting();
  const o = data.oversight;
  const teams = worstFirst(o.teams);
  const parents = [...new Set(o.teams.map((t) => t.parentName).filter((p): p is string => !!p))];
  const where = parents.length > 0 && parents.length <= 2 ? `${plural(o.teams.length, 'team')} under ${parents.join(' and ')}` : plural(o.teams.length, 'team');
  const noTeam = noTeamBox(useQuery({ queryKey: ['projects', 'counts', 'no-ops-team'], queryFn: () => api.request<StatusCounts>('/projects/counts?operationTeam=none') }).data);
  return (
    <div className="flex w-full flex-col gap-6">
      <PageHeader title={greeting} subtitle={where} />
      <NeedsNow needs={managerNeeds(o, noTeam)} />
      <StatBoxes boxes={[...managerBoxes(o), openTicketsBox(o), ...(noTeam ? [noTeam] : [])]} />
      <section id="teams" aria-labelledby="teams-heading" className="scroll-mt-6 space-y-3">
        <h2 id="teams-heading" className={heading}>
          Teams <span className="font-sans text-sm font-medium text-ink-2">worst first</span>
        </h2>
        <TeamTable teams={teams} />
      </section>
      <QuickLinks
        links={[
          { label: 'All projects', href: deskHref({ tab: 'mine' }) },
          { label: 'Board', href: deskHref({ tab: 'board' }) },
          { label: 'This week by team', href: deskHref({ tab: 'week' }) },
        ]}
      />
    </div>
  );
}

/** T-380: the weekly comparison on its own page. */
export function ManagerWeek({ data }: { data: TeamDashboard & { oversight: Oversight } }) {
  const o = data.oversight;
  const delivered = o.teams.some((t) => t.week.delivered > 0 || t.week.revisions > 0 || t.lastWeek.delivered > 0);
  return (
    <div className="flex w-full flex-col gap-5">
      <PageHeader back={{ href: deskHref(), label: BACK_TO_DASHBOARD }} title="This week by team" subtitle="Last 7 days" />
      {delivered ? (
        <WeekTable teams={worstFirst(o.teams)} />
      ) : (
        <p data-empty-line className="rounded-xl bg-paper px-4 py-2.5 text-sm text-ink-2 shadow-card">
          Nothing delivered in the last 14 days.
        </p>
      )}
    </div>
  );
}
