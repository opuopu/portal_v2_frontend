'use client';

import { Pager } from '@/components/pager';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState, type ReactNode } from 'react';
import { CalendarClock, CalendarDays, Clock, Flag, Hourglass, PackageCheck, Ticket, UserX, type LucideIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { FilterPills, PageHeader } from '@/components/ui/page';
import { BACK_TO_DASHBOARD, salesHref } from '@/lib/work/dashboard-links';
import { QuickLinks } from './quick-links';
import { Avatar, Chip } from '@/components/ui/display';
import { EmptyState } from '@/components/ui/feedback';
import { ClientUpdatePanel } from '@/components/work/client-update-panel';
import { aiVisible, useAiStatus } from '@/lib/ai/ai';
import { useFeatures } from '@/lib/auth/features';
import { cn } from '@/lib/utils';
import { lateText, PROJECT_CARD, type BoardCardKey, type BoardMember, type BoardProject, type SalesBoard } from '@/lib/work/sales-board';
import { deskRowHref } from '@/lib/work/sales-desk';
import { shortDate } from '@/lib/work/v2';
import { heading, meetingRow, ring, RowItem, ticketRow } from './sales-desk-rows';
import { count as many, NeedsNow, type Need } from './needs-now';
import { StatBody, statBoxClass, STAT_TINT } from './team-summary';

// T-348 / ADR 0087: the one Sales dashboard design, the same for a member and a Lead. Stat cards on top, one table
// below. A member's table is the projects on the profiles they hold; a Lead's is one row per team member, and a row
// opens that member's projects. A card opens the rows it counts (Meetings today and Client updates due are lists of
// their own). Data: GET /work/sales-board.
// T-380: the dashboard is the summary (Needs you now, the cards, a Lead's team table). A card, a member or "All
// projects" opens its list on its own page: the same route with ?box= (and ?member=), so Back returns to the summary.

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

/** "3 hours", "2 days": how long the longest one has waited. */
const waited = (iso: string, now = Date.now()) => {
  const h = Math.floor((now - new Date(iso).getTime()) / 3_600_000);
  return h < 1 ? 'less than an hour' : h < 48 ? many(h, 'hour', 'hours') : `${Math.floor(h / 24)} days`;
};
const clientOf = (p: BoardProject) => p.client || p.projectName;

/** ADR 0100: what a Sales member or Lead must do next, from the same rows as the cards. */
export const salesNeeds = (data: SalesBoard, to: (k: BoardCardKey) => string, clientUpdates = true): Need[] => {
  const mine = data.projects.filter((p) => p.waitingOn === 'SALES');
  const oldest = mine.filter((p) => p.waitingSince).sort((a, b) => a.waitingSince!.localeCompare(b.waitingSince!))[0];
  const ready = data.projects.filter((p) => p.readyToDeliver);
  const nobody = data.lead ? data.members.find((m) => m.userId === null) : undefined;
  const free = nobody?.profiles ?? [];
  const late = data.projects.filter((p) => p.late).sort((a, b) => b.lateMinutes - a.lateMinutes);
  return [
    { key: 'waitingOnMe', icon: Ticket, count: mine.length, text: many(mine.length, `ticket waits for ${data.lead ? "your team's" : 'your'} reply`, `tickets wait for ${data.lead ? "your team's" : 'your'} reply`), detail: oldest ? `${clientOf(oldest)} has waited ${mine.length > 1 ? 'the longest, ' : ''}${waited(oldest.waitingSince!)}.` : null, ...(mine.length === 1 ? { action: 'Reply', href: deskRowHref(mine[0].projectId, mine[0].itemId) } : { href: to('waitingOnMe') }) },
    { key: 'readyToDeliver', icon: PackageCheck, count: ready.length, text: many(ready.length, 'project is ready to deliver', 'projects are ready to deliver'), detail: ready.length ? `${ready.slice(0, 2).map(clientOf).join(' and ')}${ready.length > 2 ? ` and ${ready.length - 2} more` : ''}.` : null, ...(ready.length === 1 ? { action: 'Deliver', href: deskRowHref(ready[0].projectId, ready[0].itemId) } : { href: to('readyToDeliver') }) },
    { key: 'nobody', icon: UserX, count: free.length, text: many(free.length, 'profile has nobody on it', 'profiles have nobody on them'), detail: free.length ? `${free.slice(0, 2).map((p) => p.name).join(', ')}${free.length > 2 ? ` and ${free.length - 2} more` : ''}.${nobody && nobody.waitingOnMe > 0 ? ` ${many(nobody.waitingOnMe, 'reply is', 'replies are')} waiting.` : ''}` : null, action: 'Give to someone', href: '/live-profiles' },
    { key: 'late', icon: Clock, count: late.length, text: many(late.length, 'project is late', 'projects are late'), detail: late[0] ? `${clientOf(late[0])}: ${lateText(late[0].lateMinutes).toLowerCase()}.` : null, href: to('late') },
    { key: 'clientUpdatesDue', icon: CalendarClock, count: clientUpdates ? data.clientUpdatesDue.length : 0, text: many(data.clientUpdatesDue.length, 'client waits for news', 'clients wait for news'), href: to('clientUpdatesDue') },
  ];
};

/** The `?box=` value of each card, and of the page with every project. */
const BOX_OF: Record<BoardCardKey, string> = { waitingOnMe: 'waiting', waitingOnOps: 'ops', readyToDeliver: 'delivery', clientIssues: 'issues', meetingsToday: 'meetings', late: 'late', clientUpdatesDue: 'updates' };
const ALL = 'all';

type Picked = { userId: string | null } | null;

const th = 'px-4 py-2.5 text-left text-xs font-medium text-ink-2';
const td = 'px-4 py-2.5 text-sm text-ink';
const link = cn('rounded text-sm font-medium text-brand underline-offset-4 hover:underline', ring);
const figure = (n: number, tone?: Tone) => <span className={cn('tabular-nums', n === 0 ? 'text-ink-3' : tone === 'danger' ? 'font-semibold text-chip-danger-ink' : tone === 'warn' ? 'font-semibold text-chip-warn-ink' : 'font-medium')}>{n}</span>;

export function SalesBoardView({ data, box = null, memberId = null, team = null }: { data: SalesBoard; /** `?box=`: the list this page shows; none shows the summary. */ box?: string | null; /** `?member=`: that person's projects (a Lead). */ memberId?: string | null; /** The Lead's picked team, kept in every link. */ team?: string | null }) {
  const router = useRouter();
  const features = useFeatures();
  const showAi = aiVisible(useAiStatus().data);
  const cards = features.clientUpdates ? BOARD_CARDS : BOARD_CARDS.filter((c) => c.key !== 'clientUpdatesDue');
  const [draftFor, setDraftFor] = useState<string | null>(null);
  const lead = data.lead;
  const cardHref = (k: BoardCardKey) => salesHref({ team, box: BOX_OF[k] });
  const memberHref = (m: BoardMember) => (m.userId ? salesHref({ team, box: ALL, member: m.userId }) : salesHref({ team, box: 'cover' }));

  if (!box) {
    // Requests from Operation that have waited on Sales for more than 12 hours: a note on the Waiting on me card.
    const over12h = overTwelveHours(data.projects);
    const grid = cards.length === 7 ? 'md:grid-cols-4 xl:grid-cols-7' : 'md:grid-cols-3 xl:grid-cols-6';
    return (
      <>
        <NeedsNow needs={salesNeeds(data, cardHref, features.clientUpdates)} />
        <section aria-label="Summary" className={cn('grid grid-cols-2 gap-1 rounded-2xl bg-paper p-2 shadow-card', grid)}>
          {cards.map((c) => {
            const n = data.counts[c.key] ?? 0;
            const tone = c.tone && n > 0 ? c.tone : null;
            return (
              <Link key={c.key} href={cardHref(c.key)} data-box={c.key} data-tone={tone ?? undefined} aria-label={`${c.label}: ${n}`} className={statBoxClass({ link: true })}>
                <StatBody value={n} label={c.label} hint={c.key === 'waitingOnMe' && over12h > 0 ? `${over12h} over 12 h` : c.hint(lead)} icon={c.icon} tint={c.tint} tone={tone} />
              </Link>
            );
          })}
        </section>
        {lead && (
          <section aria-labelledby="team-heading" className="space-y-3">
            <h2 id="team-heading" className={heading}>
              Team
            </h2>
            <MemberTable members={data.members} hrefOf={memberHref} />
          </section>
        )}
        <QuickLinks links={[{ label: lead ? 'All projects' : 'All my projects', href: salesHref({ team, box: ALL }), count: data.projects.length }]} />
      </>
    );
  }

  const key = BOX_PARAM[box];
  // A card that is switched off (Client updates due) counts as none.
  const cardDef = cards.find((c) => c.key === key);
  const card = cardDef?.key ?? null;
  const member: Picked = !lead ? null : box === 'cover' ? { userId: null } : memberId ? { userId: memberId } : null;
  const memberRow = member ? data.members.find((m) => m.userId === member.userId) : undefined;
  const test = card ? PROJECT_CARD[card] : undefined;
  const rows: BoardProject[] = data.projects.filter((p) => (!member || p.holderId === member.userId) && (!test || test(p)));
  const title = cardDef ? cardDef.label : member ? (member.userId ? `Projects of ${memberRow?.name ?? 'this person'}` : 'Projects nobody holds') : lead ? 'All projects' : 'My projects';
  const count = card === 'meetingsToday' ? data.meetingsToday.length : card === 'clientUpdatesDue' ? data.clientUpdatesDue.length : rows.length;
  return (
    <>
      <PageHeader
        back={{ href: salesHref({ team }), label: BACK_TO_DASHBOARD }}
        title={title}
        subtitle={cardDef ? cardDef.hint(lead) : many(count, 'project', 'projects')}
        actions={
          member?.userId === null ? (
            <Link href="/live-profiles" className={link}>
              Give them out on Profiles
            </Link>
          ) : undefined
        }
      />
      <FilterPills
        label="Lists"
        value={member ? '' : card ? BOX_OF[card] : ALL}
        onChange={(v) => router.replace(salesHref({ team, box: v }))}
        options={[{ value: ALL, label: 'All', count: data.projects.length }, ...cards.map((c) => ({ value: BOX_OF[c.key], label: c.label, count: data.counts[c.key] ?? 0 }))]}
      />
      <section aria-label={title} className="space-y-3">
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
        ) : (
          <ProjectTable key={`${box}|${member?.userId ?? ''}`} rows={rows} lead={lead} empty={cardDef?.empty ?? (lead ? 'No open projects here.' : 'No open projects on the profiles you hold.')} />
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
function MemberTable({ members, hrefOf }: { members: BoardMember[]; hrefOf: (m: BoardMember) => string }) {
  const router = useRouter();
  if (members.length === 0) {
    return (
      <div className="rounded-xl bg-paper shadow-card">
        <EmptyState text="No members in this team yet." />
      </div>
    );
  }
  return (
    <div className="relative overflow-x-auto rounded-xl bg-paper shadow-card">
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
            <tr key={m.userId ?? 'nobody'} data-member={m.userId ?? 'nobody'} onClick={() => router.push(hrefOf(m))} className="cursor-pointer border-b border-line last:border-b-0 hover:bg-surface-2">
              <th scope="row" className="px-4 py-2.5 text-left text-sm font-medium text-ink">
                <span className="flex items-center gap-3">
                {m.userId ? (
                  <Avatar name={m.name} size="lg" />
                ) : (
                  <span aria-hidden className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-sun text-sun-ink">
                    <UserX strokeWidth={1.75} className="h-5 w-5" />
                  </span>
                )}
                <Link href={hrefOf(m)} onClick={(e) => e.stopPropagation()} aria-label={m.userId ? `Open the projects of ${m.name}` : 'Open the projects nobody holds'} className={cn('rounded text-left underline-offset-4 hover:underline', ring)}>
                  {m.name}
                </Link>
                </span>
              </th>
              <td className={td}>
                <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  {m.userId ? m.onShift ? <Chip tone="ack">On shift</Chip> : <span className="text-sm text-ink-3">Off shift</span> : <span className="text-sm text-ink-2">Free:</span>}
                  <span className="text-sm text-ink-2">{m.profiles.length ? m.profiles.map((p) => p.name).join(', ') : m.userId ? 'No profiles' : 'none'}</span>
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
    <div className="relative overflow-x-auto rounded-xl bg-paper shadow-card">
      <table aria-label="Projects" className="stack-table w-full border-collapse md:min-w-[760px]">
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
              <th scope="row" className="px-4 py-2.5 text-left text-sm font-normal max-md:w-full max-md:p-0">
                <Link href={deskRowHref(p.projectId, p.itemId)} className={cn('rounded font-medium break-words text-ink underline-offset-4 hover:underline', ring)}>
                  {p.client || p.projectName}
                </Link>
                {p.client && <span className="block text-xs text-ink-2">{p.projectName}</span>}
              </th>
              <td className={td}>
                {p.profileName ?? '—'}
                {lead && <span className="block text-xs text-ink-2">{p.holderName ?? 'Nobody holds'}</span>}
              </td>
              <td data-label="Order" className={cn(td, 'tabular-nums')}>{p.orderNumber ? `#${p.orderNumber.replace(/^#/, '')}` : '—'}</td>
              <td className={td}>
                <span className="flex flex-wrap items-center gap-1.5">
                  {p.stageLabel ?? '—'}
                  {p.readyToDeliver && <Chip tone="done">Ready for delivery</Chip>}
                </span>
              </td>
              <td data-label="Waiting on" className={td}>
                <span className="inline-flex flex-wrap items-center gap-1.5">
                  {p.waitingOn === 'SALES' ? <Chip tone="warn">{lead ? 'Sales' : 'You'}</Chip> : p.waitingOn === 'OPERATION' ? <Chip tone="ack">Operation</Chip> : <span className="text-ink-3">Nobody</span>}
                  {p.clientIssue && <Chip tone="danger">Client issue</Chip>}
                </span>
              </td>
              <td data-label="Due" className={cn(td, 'tabular-nums')}>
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
