'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { CalendarClock, CircleAlert, Clock, FileCheck, PackageCheck, Timer, type LucideIcon } from 'lucide-react';
import { freeFor } from '@/components/shifts/lead-profiles';
import { EmptyState, ErrorState, Skeleton } from '@/components/ui/feedback';
import { PageHeader } from '@/components/ui/page';
import { useNow } from '@/components/work/ticket-card';
import { ApiError } from '@/lib/api';
import { useFeatures } from '@/lib/auth/features';
import { plural } from '@/lib/shifts';
import { cn } from '@/lib/utils';
import { useTeamDashboard, type BoxKey, type DashboardTeam } from '@/lib/work/dashboard';
import { deskRowHref, fetchSalesDesk, isNotSales, salesDeskKey, type SalesDesk } from '@/lib/work/sales-desk';
import { fetchSalesLeadDesk, salesLeadDeskKey, type LeadBoxKey, type LeadFreeProfile, type LeadOrder, type LeadStation, type SalesLeadDesk } from '@/lib/work/sales-lead-desk';
import { clock } from '@/lib/work/v2';
import { BOX_PARAM, BOXES, heading, LIST_ID, LOAD_FAILED, meetingRow, ring, RowItem, ticketRow, type Row, type SalesBoxKey } from './sales-desk-rows';
import { SalesDeskLinks, StatBody, statBoxClass, STAT_TINT, TeamSummary } from './team-summary';

// T-324, T-330, T-332 (ADR 0069 §5): My dashboard of a Sales Lead (and a Sales Manager) is a team view. Six team boxes
// (GET /work/sales-lead-desk), each with its list under it, then the table by station, the team's other lists (GET
// /work/sales-desk) and the team summary. Free profiles with open work come first. The Lead's own work is in My Work.
// `?team=` narrows everything to one of the Lead's teams (the server refuses others).

type Tone = 'danger' | 'warn';
type TeamBox = { key: LeadBoxKey; label: string; hint: string; icon: LucideIcon; tint: string; tone?: Tone; empty: string };
export const TEAM_BOXES: TeamBox[] = [
  { key: 'freeWithOpenWork', label: 'Free profiles with open work', hint: 'Nobody holds them now', icon: CircleAlert, tint: STAT_TINT.danger, tone: 'danger', empty: 'Every profile with open work is held.' },
  { key: 'opsRequestsOver12h', label: 'Ops requests unanswered over 12 h', hint: 'Operation is still waiting', icon: Timer, tint: STAT_TINT.danger, tone: 'danger', empty: 'No request from Operation has waited over 12 hours.' },
  { key: 'clientUpdatesDue', label: 'Client updates due', hint: 'Clients waiting for news', icon: CalendarClock, tint: STAT_TINT.warn, tone: 'warn', empty: 'No client updates are due.' },
  { key: 'lateOrders', label: 'Late orders', hint: 'Past the due date, not delivered', icon: Clock, tint: STAT_TINT.danger, tone: 'danger', empty: 'No order is late.' },
  { key: 'proofPending', label: 'Proof pending', hint: 'Delivery requested, no proof yet', icon: FileCheck, tint: STAT_TINT.warn, tone: 'warn', empty: 'No delivery is waiting for proof.' },
  { key: 'deliveredToday', label: 'Delivered today', hint: 'Orders delivered today', icon: PackageCheck, tint: STAT_TINT.done, empty: 'Nothing was delivered today yet.' },
];
/** The team's other lists, kept from the earlier dashboard. Client updates due is a team box above. */
const MORE_BOXES = BOXES.filter((b) => b.key !== 'clientUpdatesDue');

type Picked = { team: LeadBoxKey } | { more: SalesBoxKey };
/** The `?box=` values a link may carry: the team boxes, and the older list names. */
const TEAM_PARAM: Record<string, LeadBoxKey> = { cover: 'freeWithOpenWork', overdue: 'opsRequestsOver12h', updates: 'clientUpdatesDue', late: 'lateOrders', proof: 'proofPending', delivered: 'deliveredToday' };
const fromParam = (box: string | null): Picked | null => {
  if (!box) return null;
  if (TEAM_PARAM[box]) return { team: TEAM_PARAM[box] };
  return BOX_PARAM[box] ? { more: BOX_PARAM[box] } : null;
};

const join = (...parts: (string | null | undefined)[]) => parts.filter(Boolean).join(' · ');
const lateText = (minutes: number): string => {
  if (minutes >= 48 * 60) return `Late by ${Math.floor(minutes / (24 * 60))} d`;
  if (minutes >= 60) return `Late by ${Math.floor(minutes / 60)} h`;
  return `Late by ${Math.max(1, minutes)} min`;
};
const freeRow = (p: LeadFreeProfile, now: number): Row => ({
  id: p.profileId,
  href: '/live-profiles',
  chip: 'Free',
  urgent: true,
  title: p.name,
  sub: join(p.openProjects > 0 ? plural(p.openProjects, 'open project') : null, p.openTickets > 0 ? plural(p.openTickets, 'open ticket') : null, p.stationName, freeFor(p.freeSince, now)),
});
const orderRow = (o: LeadOrder): Row => ({
  id: o.id,
  href: deskRowHref(o.projectId),
  chip: o.late ? 'Late' : o.stageLabel,
  urgent: o.late,
  title: join(o.client || o.projectName || 'Project', o.orderNumber ? `#${o.orderNumber.replace(/^#/, '')}` : null),
  sub: join(o.client ? o.projectName : null, o.profileName, o.late ? lateText(o.lateMinutes) : null, o.deliveredAt ? `Delivered ${clock(o.deliveredAt)}` : null),
});
const teamRows = (d: SalesLeadDesk, key: LeadBoxKey, now: number): Row[] => {
  if (key === 'freeWithOpenWork') return d.freeWithOpenWork.map((p) => freeRow(p, now));
  if (key === 'opsRequestsOver12h' || key === 'clientUpdatesDue') return d[key].map((t) => ticketRow(t));
  return d[key].map(orderRow);
};

const th = 'px-4 py-2.5 text-left text-[12px] font-medium text-ink-2';
const td = 'px-4 py-2.5 text-sm tabular-nums text-ink';
const figure = (n: number, tone?: Tone) => <span className={cn(n === 0 ? 'text-ink-3' : tone === 'danger' ? 'font-semibold text-chip-danger-ink' : tone === 'warn' ? 'font-semibold text-chip-warn-ink' : 'font-medium')}>{n}</span>;

/** The table by station: who is on the profiles now, and what waits there. T-337: no Updates due column while client updates are off. */
function StationTable({ stations, updates }: { stations: LeadStation[]; updates: boolean }) {
  return (
    <div className="overflow-x-auto rounded-xl bg-paper shadow-card">
      <table aria-label="By station" className="w-full min-w-[640px] border-collapse">
        <thead>
          <tr className="border-b border-line">
            <th scope="col" className={th}>Station</th>
            <th scope="col" className={th}>Profiles</th>
            <th scope="col" className={th}>Holders on shift</th>
            {updates && <th scope="col" className={th}>Updates due</th>}
            <th scope="col" className={th}>Unanswered Ops requests</th>
            <th scope="col" className={th}>High-risk clients</th>
          </tr>
        </thead>
        <tbody>
          {stations.map((s) => (
            <tr key={s.stationId ?? 'none'} data-station={s.stationId ?? 'none'} className="border-b border-line last:border-b-0">
              <th scope="row" className="px-4 py-2.5 text-left text-sm font-medium text-ink">{s.stationName ?? 'No station'}</th>
              <td className={td}>{s.profiles}</td>
              <td className={td}>{figure(s.holdersOnShift)}</td>
              {updates && <td className={td}>{figure(s.updatesDue, 'warn')}</td>}
              <td className={td}>
                {figure(s.opsRequests, s.opsRequestsOver12h > 0 ? 'danger' : undefined)}
                {s.opsRequestsOver12h > 0 && <span className="ml-2 text-[12px] font-normal text-chip-danger-ink">{s.opsRequestsOver12h} over 12 h</span>}
              </td>
              <td className={td}>{figure(s.highRiskClients, 'danger')}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function SalesLeadDashboard({
  team: firstTeam = null,
  box: firstBox = null,
}: {
  /** `?team=`: one of the Lead's teams. */
  team?: string | null;
  /** `?box=`: the list to open first. */
  box?: string | null;
}) {
  const router = useRouter();
  const now = useNow();
  const [team, setTeam] = useState<string | null>(firstTeam);
  const [pickedRaw, setPicked] = useState<Picked | null>(fromParam(firstBox));
  // T-337: no Client updates due box while FEATURE_CLIENT_UPDATES is off; the grid closes the gap.
  const { clientUpdates } = useFeatures();
  const teamBoxes = clientUpdates ? TEAM_BOXES : TEAM_BOXES.filter((b) => b.key !== 'clientUpdatesDue');
  const picked = pickedRaw && 'team' in pickedRaw && !teamBoxes.some((b) => b.key === pickedRaw.team) ? null : pickedRaw;
  const teamGrid = teamBoxes.length === 6 ? 'xl:grid-cols-6' : 'xl:grid-cols-5';
  const q = useQuery({
    queryKey: salesDeskKey(team),
    queryFn: () => fetchSalesDesk(team),
    staleTime: 30_000,
    placeholderData: keepPreviousData,
    retry: (count, e) => !(e instanceof ApiError) && count < 1,
  });
  const leadQ = useQuery({
    queryKey: salesLeadDeskKey(team),
    queryFn: () => fetchSalesLeadDesk(team),
    staleTime: 30_000,
    placeholderData: keepPreviousData,
    retry: (count, e) => !(e instanceof ApiError) && count < 1,
  });
  const refused = q.isError && isNotSales(q.error);
  const summary = useTeamDashboard({ enabled: true }).data;
  // A team this person does not lead (an old link): back to their own answer (state adjusted during render, not in an effect).
  if (refused && team) setTeam(null);
  // Not Sales at all: My Work.
  useEffect(() => {
    if (refused && !team) router.replace('/my-work');
  }, [refused, team, router]);

  const data: SalesDesk | undefined = q.data;
  const teamDesk: SalesLeadDesk | undefined = leadQ.data;
  // Someone the server gives no team boxes (403) keeps the lists below; any other failure offers Retry.
  const teamFailed = leadQ.isError && !teamDesk && !(leadQ.error instanceof ApiError && leadQ.error.status === 403);
  const countOf = (k: SalesBoxKey) => data?.counts?.[k] ?? 0;
  const teamCount = (k: LeadBoxKey) => teamDesk?.counts?.[k] ?? 0;
  // Until a box is picked: Free profiles with open work when there are any, else the first box with something in it.
  const firstTeamBox = teamDesk ? teamBoxes.find((b) => teamCount(b.key) > 0)?.key : undefined;
  const current: Picked =
    picked && ('more' in picked || teamDesk)
      ? picked
      : firstTeamBox
        ? { team: firstTeamBox }
        : teamDesk && !MORE_BOXES.some((b) => countOf(b.key) > 0)
          ? { team: 'freeWithOpenWork' }
          : { more: MORE_BOXES.find((b) => countOf(b.key) > 0)?.key ?? 'requestsFromOps' };
  const teamBox = 'team' in current ? teamBoxes.find((b) => b.key === current.team) : undefined;
  const moreBox = 'more' in current ? (BOXES.find((b) => b.key === current.more) ?? BOXES[0]) : undefined;
  const shown = { label: teamBox?.label ?? moreBox?.label ?? '', empty: teamBox?.empty ?? moreBox?.empty ?? '', count: teamBox ? teamCount(teamBox.key) : moreBox ? countOf(moreBox.key) : 0 };
  const rows: Row[] =
    teamBox && teamDesk
      ? teamRows(teamDesk, teamBox.key, now)
      : !data || !moreBox
        ? []
        : moreBox.key === 'meetingsToday'
          ? (data.meetingsToday ?? []).map((m) => meetingRow(m))
          : (data[moreBox.key] ?? []).map((t) => ticketRow(t));

  const salesTeams = (summary?.teams ?? []).filter((t) => t.side === 'SALES');
  const teamName = team ? (salesTeams.find((t) => t.teamId === team)?.teamName ?? teamDesk?.teams.find((t) => t.teamId === team)?.name ?? 'One team') : null;
  // A Sales team's Open tickets box is the Requests from Operation list: shown here, for that team.
  const onBox = (t: DashboardTeam, k: BoxKey): boolean => {
    if (t.side !== 'SALES' || k !== 'openTickets') return false;
    setTeam(salesTeams.length > 1 ? t.teamId : null);
    setPicked({ more: 'requestsFromOps' });
    document.getElementById(LIST_ID)?.scrollIntoView?.({ block: 'start' });
    return true;
  };
  const isOn = (p: Picked) => ('team' in p && 'team' in current && p.team === current.team) || ('more' in p && 'more' in current && p.more === current.more);
  const subtitle = 'Your team at a glance. Your own work is in My Work.';

  return (
    <div className="flex w-full flex-col gap-6" data-desk-scope={data ? (data.lead ? 'team' : 'mine') : undefined}>
      <PageHeader title="My dashboard" subtitle={subtitle} />
      {refused ? (
        <p className="text-sm text-ink-2">Going to My Work…</p>
      ) : q.isError && !data ? (
        <ErrorState text={LOAD_FAILED} onRetry={() => void q.refetch()} />
      ) : !data ? (
        <div className={cn('grid grid-cols-2 gap-4 md:grid-cols-3', teamGrid)} role="status" aria-label="Loading…" aria-busy="true">
          {teamBoxes.map((b) => (
            <Skeleton key={b.key} className="h-[120px] rounded-2xl" />
          ))}
        </div>
      ) : (
        <>
          {teamName && (
            <p role="status" className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-xl bg-brand-soft px-4 py-2.5 text-sm text-ink">
              <span>
                Showing <span className="font-medium">{teamName}</span> only.
              </span>
              <button type="button" onClick={() => setTeam(null)} className={cn('rounded text-[13px] font-medium text-brand underline-offset-4 hover:underline', ring)}>
                Show all my teams
              </button>
            </p>
          )}
          {teamFailed && <ErrorState text="Could not load the team boxes. Check your connection and try again." onRetry={() => void leadQ.refetch()} />}
          {teamDesk && (
            <section aria-label="Team" className={cn('grid grid-cols-2 gap-4 md:grid-cols-3', teamGrid)}>
              {teamBoxes.map((b) => {
                const n = teamCount(b.key);
                const tone = b.tone && n > 0 ? b.tone : null;
                const on = isOn({ team: b.key });
                return (
                  <button key={b.key} type="button" data-box={`team-${b.key}`} data-tone={tone ?? undefined} aria-pressed={on} aria-controls={LIST_ID} aria-label={`${b.label}: ${n}`} onClick={() => setPicked({ team: b.key })} className={statBoxClass({ link: true, current: on })}>
                    <StatBody value={n} label={b.label} hint={b.hint} icon={b.icon} tint={b.tint} tone={tone} />
                  </button>
                );
              })}
            </section>
          )}
          <section id={LIST_ID} aria-labelledby={`${LIST_ID}-heading`} className="scroll-mt-6 space-y-3">
            <div className="flex flex-wrap items-baseline justify-between gap-x-4">
              <h2 id={`${LIST_ID}-heading`} className={heading}>
                {shown.label} <span className="font-sans text-[13px] font-medium text-ink-2">{shown.count}</span>
              </h2>
              {teamBox?.key === 'freeWithOpenWork' ? (
                <Link href="/live-profiles" className={cn('rounded text-[13px] font-medium text-brand underline-offset-4 hover:underline', ring)}>
                  Give them out on Profiles
                </Link>
              ) : (
                <Link href="/my-work" className={cn('rounded text-[13px] font-medium text-brand underline-offset-4 hover:underline', ring)}>
                  All my work
                </Link>
              )}
            </div>
            {rows.length === 0 ? (
              <div className="rounded-xl bg-paper shadow-card">
                <EmptyState text={shown.empty} />
              </div>
            ) : (
              <ul className="flex flex-col gap-2">
                {rows.map((r) => (
                  <RowItem key={r.id} row={r} />
                ))}
              </ul>
            )}
          </section>
          {teamDesk && teamDesk.stations.length > 0 && (
            <section aria-labelledby="sales-lead-stations" className="space-y-2">
              <h2 id="sales-lead-stations" className={heading}>
                By station
              </h2>
              <StationTable stations={teamDesk.stations} updates={clientUpdates} />
            </section>
          )}
          <section aria-labelledby="sales-lead-more" className="space-y-2">
            <h2 id="sales-lead-more" className={heading}>
              More team lists
            </h2>
            <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
              {MORE_BOXES.map((b) => {
                const n = countOf(b.key);
                const tone = b.tone && n > 0 ? b.tone : null;
                const on = isOn({ more: b.key });
                return (
                  <button key={b.key} type="button" data-box={b.key} data-tone={tone ?? undefined} aria-pressed={on} aria-controls={LIST_ID} aria-label={`${b.label}: ${n}`} onClick={() => { setPicked({ more: b.key }); document.getElementById(LIST_ID)?.scrollIntoView?.({ block: 'start' }); }} className={statBoxClass({ small: true, link: true, current: on })}>
                    <StatBody small value={n} label={b.label} hint={b.hint(data.lead)} icon={b.icon} tint={b.tint} tone={tone} />
                  </button>
                );
              })}
            </div>
          </section>
          {summary && summary.teams.length > 0 && (
            <div className="space-y-2">
              <h2 className={heading}>{summary.teams.length > 1 ? 'Your teams' : 'Your team'}</h2>
              <SalesDeskLinks.Provider value>
                <TeamSummary data={summary} foldAfter={4} onBox={onBox} currentTeamId={team} currentBox={team && 'more' in current && current.more === 'requestsFromOps' ? 'openTickets' : null} />
              </SalesDeskLinks.Provider>
            </div>
          )}
        </>
      )}
    </div>
  );
}
