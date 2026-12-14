'use client';

import { Pager } from '@/components/pager';

import Link from 'next/link';
import { useState, type ReactNode } from 'react';
import { CalendarClock, CalendarDays, Clock, Flag, Hourglass, PackageCheck, Ticket, type LucideIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Chip } from '@/components/ui/display';
import { EmptyState } from '@/components/ui/feedback';
import { ClientUpdatePanel } from '@/components/work/client-update-panel';
import { aiVisible, useAiStatus } from '@/lib/ai/ai';
import { useFeatures } from '@/lib/auth/features';
import { cn } from '@/lib/utils';
import { lateText, PROJECT_CARD, type BoardCardKey, type BoardMember, type BoardProject, type SalesBoard } from '@/lib/work/sales-board';
import { deskRowHref } from '@/lib/work/sales-desk';
import { shortDate } from '@/lib/work/v2';
import { heading, LIST_ID, meetingRow, ring, RowItem, ticketRow } from './sales-desk-rows';
import { StatBody, statBoxClass, STAT_TINT } from './team-summary';

// T-348 / ADR 0087: the one Sales dashboard design, the same for a member and a Lead. Stat cards on top, one table
// below. A member's table is the projects on the profiles they hold; a Lead's is one row per team member, and a row
// opens that member's projects. A card opens the rows it counts (Meetings today and Client updates due are lists of
// their own). Data: GET /work/sales-board.

type Tone = 'danger' | 'warn';
type Card = { key: BoardCardKey; label: string; hint: (lead: boolean) => string; icon: LucideIcon; tint: string; tone?: Tone; empty: string };
export const BOARD_CARDS: Card[] = [
  { key: 'waitingOnMe', label: 'Waiting on me', hint: (lead) => (lead ? 'Requests from Operation on your team' : 'Requests from Operation'), icon: Ticket, tint: STAT_TINT.warn, tone: 'warn', empty: 'Nothing is waiting on you.' },
  { key: 'waitingOnOps', label: 'Waiting on Ops', hint: () => 'Operation has the next turn', icon: Hourglass, tint: STAT_TINT.ack, empty: 'Nothing is waiting on Operation.' },
  { key: 'readyToDeliver', label: 'Ready for delivery', hint: () => 'Delivery requested, not delivered yet', icon: PackageCheck, tint: STAT_TINT.done, empty: 'Nothing is waiting for delivery.' },
  { key: 'clientIssues', label: 'Client issues open', hint: () => 'With Operation, not resolved', icon: Flag, tint: STAT_TINT.danger, tone: 'danger', empty: 'No open client issues.' },
  { key: 'meetingsToday', label: 'Meetings today', hint: () => 'With time and link', icon: CalendarDays, tint: STAT_TINT.neutral, empty: 'No meetings today.' },
  { key: 'late', label: 'Late', hint: () => 'Past the due date, not delivered', icon: Clock, tint: STAT_TINT.danger, tone: 'danger', empty: 'No project is late.' },
  { key: 'clientUpdatesDue', label: 'Client updates due', hint: () => 'Clients waiting for news', icon: CalendarClock, tint: STAT_TINT.warn, tone: 'warn', empty: 'No client updates are due.' },
];

/** The `?box=` values a link may carry, old names included. `cover` opens the projects nobody holds (a Lead). */
const BOX_PARAM: Record<string, BoardCardKey> = {
  requests: 'waitingOnMe',
  overdue: 'waitingOnMe',
  waiting: 'waitingOnMe',
  ops: 'waitingOnOps',
  delivery: 'readyToDeliver',
  proof: 'readyToDeliver',
  issues: 'clientIssues',
  meetings: 'meetingsToday',
  late: 'late',
  updates: 'clientUpdatesDue',
};

const OVER_MS = 12 * 60 * 60 * 1000;
/** Rows waiting on Sales for more than 12 hours. */
const overTwelveHours = (rows: SalesBoard['projects'], now = Date.now()) =>
  rows.filter((p) => p.waitingOn === 'SALES' && p.waitingSince && now - new Date(p.waitingSince).getTime() > OVER_MS).length;

type Picked = { userId: string | null } | null;

const th = 'px-4 py-2.5 text-left text-[12px] font-medium text-ink-2';
const td = 'px-4 py-2.5 text-sm text-ink';
const link = cn('rounded text-[13px] font-medium text-brand underline-offset-4 hover:underline', ring);
const figure = (n: number, tone?: Tone) => <span className={cn('tabular-nums', n === 0 ? 'text-ink-3' : tone === 'danger' ? 'font-semibold text-chip-danger-ink' : tone === 'warn' ? 'font-semibold text-chip-warn-ink' : 'font-medium')}>{n}</span>;

export function SalesBoardView({ data, firstBox = null }: { data: SalesBoard; /** `?box=`: the list to open first. */ firstBox?: string | null }) {
  const features = useFeatures();
  const showAi = aiVisible(useAiStatus().data);
  const cards = features.clientUpdates ? BOARD_CARDS : BOARD_CARDS.filter((c) => c.key !== 'clientUpdatesDue');
  const [picked, setCard] = useState<BoardCardKey | null>(firstBox ? (BOX_PARAM[firstBox] ?? null) : null);
  // A card that is switched off (Client updates due) counts as none; access may load after the first render.
  const card = picked && cards.some((c) => c.key === picked) ? picked : null;
  const [member, setMember] = useState<Picked>(firstBox === 'cover' && data.lead ? { userId: null } : null);
  const [draftFor, setDraftFor] = useState<string | null>(null);
  const lead = data.lead;
  // Requests from Operation that have waited on Sales for more than 12 hours: a note on the Waiting on me card.
  const over12h = overTwelveHours(data.projects);
  const cardDef = card ? cards.find((c) => c.key === card) : undefined;
  const memberRow = member ? data.members.find((m) => m.userId === member.userId) : undefined;

  const pickCard = (k: BoardCardKey) => {
    setCard((c) => (c === k ? null : k));
    setMember(null);
    document.getElementById(LIST_ID)?.scrollIntoView?.({ block: 'start' });
  };
  const pickMember = (m: BoardMember) => {
    setMember({ userId: m.userId });
    setCard(null);
  };
  const reset = () => {
    setCard(null);
    setMember(null);
  };

  const test = card ? PROJECT_CARD[card] : undefined;
  const rows: BoardProject[] = data.projects.filter((p) => (!member || p.holderId === member.userId) && (!test || test(p)));
  const showMembers = lead && !card && !member;
  const title = cardDef ? cardDef.label : memberRow ? (memberRow.userId ? `${memberRow.name}: projects` : 'Projects nobody holds') : lead ? 'Team' : 'My projects';
  const count = card === 'meetingsToday' ? data.meetingsToday.length : card === 'clientUpdatesDue' ? data.clientUpdatesDue.length : showMembers ? data.projects.length : rows.length;
  const grid = cards.length === 7 ? 'md:grid-cols-4 xl:grid-cols-7' : 'md:grid-cols-3 xl:grid-cols-6';

  return (
    <>
      <section aria-label="Summary" className={cn('grid grid-cols-2 gap-4', grid)}>
        {cards.map((c) => {
          const n = data.counts[c.key] ?? 0;
          const tone = c.tone && n > 0 ? c.tone : null;
          const on = card === c.key;
          return (
            <button key={c.key} type="button" data-box={c.key} data-tone={tone ?? undefined} aria-pressed={on} aria-controls={LIST_ID} aria-label={`${c.label}: ${n}`} onClick={() => pickCard(c.key)} className={statBoxClass({ link: true, current: on })}>
              <StatBody value={n} label={c.label} hint={c.key === 'waitingOnMe' && over12h > 0 ? `${over12h} over 12 h` : c.hint(lead)} icon={c.icon} tint={c.tint} tone={tone} />
            </button>
          );
        })}
      </section>

      <section id={LIST_ID} aria-labelledby={`${LIST_ID}-heading`} className="scroll-mt-6 space-y-3">
        <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
          <h2 id={`${LIST_ID}-heading`} className={heading}>
            {title} <span className="font-sans text-[13px] font-medium text-ink-2">{count}</span>
          </h2>
          <div className="flex flex-wrap items-baseline gap-4">
            {lead && member?.userId === null && (
              <Link href="/live-profiles" className={link}>
                Give them out on Profiles
              </Link>
            )}
            {(card || member) && (
              <button type="button" onClick={reset} className={link}>
                {lead ? 'Back to team' : 'Show all my projects'}
              </button>
            )}
          </div>
        </div>
        {card === 'meetingsToday' ? (
          <RowList empty={cardDef?.empty ?? ''}>
            {data.meetingsToday.map((m) => (
              <RowItem key={m.id} row={meetingRow(m, { profile: lead })} />
            ))}
          </RowList>
        ) : card === 'clientUpdatesDue' ? (
          <RowList empty={cardDef?.empty ?? ''}>
            {data.clientUpdatesDue.map((t) => {
              const row = ticketRow(t, { profile: lead });
              const open = draftFor === t.id;
              return (
                <RowItem
                  key={row.id}
                  row={row}
                  extra={
                    showAi ? (
                      <Button type="button" size="sm" variant="outline" aria-expanded={open} aria-label={`AI draft for ${row.title}`} onClick={() => setDraftFor(open ? null : t.id)}>
                        AI draft
                      </Button>
                    ) : null
                  }
                  below={open ? <ClientUpdatePanel projectId={t.projectId} /> : null}
                />
              );
            })}
          </RowList>
        ) : showMembers ? (
          <MemberTable members={data.members} onPick={pickMember} />
        ) : (
          <ProjectTable key={`${picked ?? ''}|${member ? (member.userId ?? 'none') : ''}`} rows={rows} lead={lead} empty={cardDef?.empty ?? (lead ? 'No open projects here.' : 'No open projects on the profiles you hold.')} />
        )}
      </section>
    </>
  );
}

function RowList({ empty, children }: { empty: string; children: ReactNode[] }) {
  if (children.length === 0) {
    return (
      <div className="rounded-xl bg-paper shadow-card">
        <EmptyState text={empty} />
      </div>
    );
  }
  return <ul className="flex flex-col gap-2">{children}</ul>;
}

/** A Lead's table: one row per member, and a last row for the projects on profiles nobody holds. */
function MemberTable({ members, onPick }: { members: BoardMember[]; onPick: (m: BoardMember) => void }) {
  if (members.length === 0) {
    return (
      <div className="rounded-xl bg-paper shadow-card">
        <EmptyState text="No members in this team yet." />
      </div>
    );
  }
  return (
    <div className="overflow-x-auto rounded-xl bg-paper shadow-card">
      <table aria-label="Team members" className="w-full min-w-[760px] border-collapse">
        <thead>
          <tr className="border-b border-line">
            <th scope="col" className={th}>Member</th>
            <th scope="col" className={th}>On shift / profiles held</th>
            <th scope="col" className={th}>Projects</th>
            <th scope="col" className={th}>Waiting on me</th>
            <th scope="col" className={th}>Ready for delivery</th>
            <th scope="col" className={th}>Client issues</th>
            <th scope="col" className={th}>Late</th>
          </tr>
        </thead>
        <tbody>
          {members.map((m) => (
            <tr key={m.userId ?? 'nobody'} data-member={m.userId ?? 'nobody'} onClick={() => onPick(m)} className="cursor-pointer border-b border-line last:border-b-0 hover:bg-surface-2">
              <th scope="row" className="px-4 py-2.5 text-left text-sm font-medium text-ink">
                <button type="button" onClick={(e) => { e.stopPropagation(); onPick(m); }} aria-label={m.userId ? `Open the projects of ${m.name}` : 'Open the projects nobody holds'} className={cn('rounded text-left underline-offset-4 hover:underline', ring)}>
                  {m.name}
                </button>
              </th>
              <td className={td}>
                <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  {m.userId ? m.onShift ? <Chip tone="ack">On shift</Chip> : <span className="text-[13px] text-ink-3">Off shift</span> : <span className="text-[13px] text-ink-2">Free:</span>}
                  <span className="text-[13px] text-ink-2">{m.profiles.length ? m.profiles.map((p) => p.name).join(', ') : m.userId ? 'No profiles' : 'none'}</span>
                </span>
              </td>
              <td className={td}>{figure(m.projects)}</td>
              <td className={td}>{figure(m.waitingOnMe, 'warn')}</td>
              <td className={td}>{figure(m.readyToDeliver)}</td>
              <td className={td}>{figure(m.clientIssues, 'danger')}</td>
              <td className={td}>{figure(m.late, 'danger')}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** The projects table: client, profile, order, stage, whose turn, and the due date or how late. */
const PAGE = 20;

function ProjectTable({ rows: all, lead, empty }: { rows: BoardProject[]; lead: boolean; empty: string }) {
  // 20 rows a page; a shorter list after a filter change falls back to its last page.
  const [page, setPage] = useState(1);
  const totalPage = Math.max(1, Math.ceil(all.length / PAGE));
  const at = Math.min(page, totalPage);
  const rows = all.slice((at - 1) * PAGE, at * PAGE);
  if (all.length === 0) {
    return (
      <div className="rounded-xl bg-paper shadow-card">
        <EmptyState text={empty} />
      </div>
    );
  }
  return (
    <div className="overflow-x-auto rounded-xl bg-paper shadow-card">
      <table aria-label="Projects" className="w-full min-w-[760px] border-collapse">
        <thead>
          <tr className="border-b border-line">
            <th scope="col" className={th}>Client</th>
            <th scope="col" className={th}>Profile</th>
            <th scope="col" className={th}>Order</th>
            <th scope="col" className={th}>Stage</th>
            <th scope="col" className={th}>Waiting on</th>
            <th scope="col" className={th}>Deadline</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((p) => (
            <tr key={p.projectId} data-project={p.projectId} data-late={p.late || undefined} className="border-b border-line align-top last:border-b-0">
              <th scope="row" className="px-4 py-2.5 text-left text-sm font-normal">
                <Link href={deskRowHref(p.projectId, p.itemId)} className={cn('rounded font-medium break-words text-ink underline-offset-4 hover:underline', ring)}>
                  {p.client || p.projectName}
                </Link>
                {p.client && <span className="block text-[12px] text-ink-2">{p.projectName}</span>}
              </th>
              <td className={td}>
                {p.profileName ?? '—'}
                {lead && <span className="block text-[12px] text-ink-2">{p.holderName ?? 'Nobody holds'}</span>}
              </td>
              <td className={cn(td, 'tabular-nums')}>{p.orderNumber ? `#${p.orderNumber.replace(/^#/, '')}` : '—'}</td>
              <td className={td}>
                <span className="flex flex-wrap items-center gap-1.5">
                  {p.stageLabel ?? '—'}
                  {p.readyToDeliver && <Chip tone="done">Ready for delivery</Chip>}
                </span>
              </td>
              <td className={td}>
                <span className="flex flex-wrap items-center gap-1.5">
                  {p.waitingOn === 'SALES' ? <Chip tone="warn">{lead ? 'Sales' : 'You'}</Chip> : p.waitingOn === 'OPERATION' ? <Chip tone="ack">Operation</Chip> : <span className="text-ink-3">Nobody</span>}
                  {p.clientIssue && <Chip tone="danger">Client issue</Chip>}
                </span>
              </td>
              <td className={cn(td, 'tabular-nums')}>
                {p.late ? <span className="font-semibold text-chip-danger-ink">{lateText(p.lateMinutes)}</span> : p.deadlineAt ? shortDate(p.deadlineAt) : <span className="text-ink-3">—</span>}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {totalPage > 1 && (
        <div data-projects-pager className="border-t border-line px-4 py-2">
          <Pager meta={{ page: at, limit: PAGE, total: all.length, totalPage }} onPage={setPage} />
        </div>
      )}
    </div>
  );
}
