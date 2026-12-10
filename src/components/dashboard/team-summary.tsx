'use client';

import Link from 'next/link';
import { createContext, useContext, useState } from 'react';
import { Banknote, ChevronDown, Flag, FolderKanban, Inbox, Ticket, Users, type LucideIcon } from 'lucide-react';
import { Skeleton } from '@/components/ui/feedback';
import { cn } from '@/lib/utils';
import { formatMoney } from '@/lib/projects/types';
import { boxHref, type BoxKey, type DashboardCounts, type DashboardSide, type DashboardTeam, type TeamDashboard } from '@/lib/work/dashboard';

// T-322: the team summary. A totals row when more than one team is shown, then the teams grouped by side:
// one white card per team with its boxes, or (the company dashboard) one table per side with a row per team.
// Every team figure opens the list behind it, filtered to that team. Project value is shown, never linked.

type Tone = 'danger' | 'warn';
type Box = { key: BoxKey; label: string; icon: LucideIcon; tone?: Tone };
const BOXES: Box[] = [
  { key: 'openProjects', label: 'Open projects', icon: FolderKanban },
  { key: 'openTickets', label: 'Open tickets', icon: Ticket },
  { key: 'runningIssues', label: 'Running issues', icon: Flag, tone: 'danger' },
  { key: 'unassigned', label: 'Unassigned', icon: Inbox, tone: 'warn' },
  { key: 'manpower', label: 'Manpower', icon: Users },
];
const VALUE_LABEL = 'Project value';
const SIDES: { side: DashboardSide; label: string }[] = [
  { side: 'OPERATION', label: 'Operation teams' },
  { side: 'SALES', label: 'Sales teams' },
];

const ring = 'focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-accent-bar/35';
const toneOf = (tone: Tone | undefined, n: number): Tone | null => (tone && n > 0 ? tone : null);
const toneInk = (tone: Tone | null) => (tone === 'danger' ? 'text-chip-danger-ink' : tone === 'warn' ? 'text-mine-text' : 'text-ink');
// The big number of a stat card: coloured only on the urgent cards (Late in red, Waiting on me in orange).
const statInk = (tone: Tone | null) => (tone === 'danger' ? 'text-late' : tone === 'warn' ? 'text-mine' : 'text-ink');
const toneBg = (tone: Tone | null, base: string) => (tone === 'danger' ? 'bg-late-tint' : tone === 'warn' ? 'bg-mine-tint' : base);
const money = (v: DashboardCounts['valueCents']) => formatMoney(v === null || v === undefined ? null : String(v));

/** The tint chip of each box, with the colour of its dot. Green is kept for done. */
export const STAT_TINT = {
  neutral: 'bg-subtle text-icon',
  brand: 'bg-subtle text-ink',
  danger: 'bg-late-tint text-late-text',
  warn: 'bg-mine-tint text-mine',
  ack: 'bg-theirs-tint text-theirs',
  done: 'bg-done-tint text-done',
} as const;
const BOX_TINT: Record<BoxKey, string> = { openProjects: STAT_TINT.neutral, openTickets: STAT_TINT.brand, runningIssues: STAT_TINT.danger, unassigned: STAT_TINT.warn, manpower: STAT_TINT.ack };

/** What a click on a team figure does in place, where the page can show the list itself. Return true when handled. */
export type BoxAction = (team: DashboardTeam, box: BoxKey) => boolean;

/**
 * One box as a white card with the card shadow and no border. `small` is the variant inside a team card. A linked box answers hover;
 * `current` marks the box whose list is on screen.
 */
export const statBoxClass = ({ small = false, link = false, current = false }: { small?: boolean; link?: boolean; current?: boolean } = {}) =>
  cn(
    'flex min-w-0 flex-col justify-between rounded-2xl text-left',
    small ? 'min-h-[104px] gap-2 p-4' : 'min-h-[120px] gap-3 p-5',
    'bg-paper shadow-card',
    current && 'ring-2 ring-ink',
    link && !current && 'hover:bg-surface-2',
    link && ring,
  );

/** The inside of one box: the label with the icon in a round tinted chip, then the big number and a small hint under it. */
export function StatBody({ value, label, hint, icon: Icon, tint, tone, small = false, compact = false }: { value: React.ReactNode; label: string; hint?: string | null; icon: LucideIcon; tint: string; tone: Tone | null; small?: boolean; /** A long value (money): one step smaller. */ compact?: boolean }) {
  return (
    <>
      <span className="flex items-start justify-between gap-2">
        <span className="min-w-0 pt-1 text-[12px] leading-snug font-semibold text-ink-2">{label}</span>
        <span aria-hidden className={cn('flex h-[26px] w-[26px] shrink-0 items-center justify-center rounded-full', tint)}>
          <Icon strokeWidth={1.75} className="stat-dot" />
        </span>
      </span>
      <span className="block min-w-0">
        <span data-stat-value className={cn('block truncate font-extrabold tabular-nums leading-none tracking-[-0.03em]', small || compact ? 'text-[26px]' : 'text-[32px]', statInk(tone))}>
          {value}
        </span>
        {hint && <span className="mt-1.5 block truncate text-[12px] text-ink-3">{hint}</span>}
      </span>
    </>
  );
}

/**
 * T-327 / ADR 0068 §8: one top box of a role dashboard. The whole box is the link (or the button, when the page shows
 * the list itself); the number is coloured only while it is urgent and above zero.
 */
export type StatBox = {
  key: string;
  label: string;
  value: number;
  icon: LucideIcon;
  tint: string;
  tone?: Tone;
  hint?: string | null;
  /** Where the box goes: a page, or "#id" for a list on this page. */
  href?: string;
  /** The page shows the list itself. */
  onSelect?: () => void;
  /** The box whose list is on screen. */
  current?: boolean;
};

/** The row of top boxes every Operation role shares (Member, Lead, Manager); only the boxes differ. */
export function StatBoxes({ boxes, label = 'Summary', className }: { boxes: StatBox[]; label?: string; className?: string }) {
  return (
    <section aria-label={label} className={cn(statGrid(boxes.length), className)}>
      {boxes.map((b) => {
        const tone = toneOf(b.tone, b.value);
        const cls = statBoxClass({ link: true, current: b.current });
        const body = <StatBody value={b.value} label={b.label} hint={b.hint} icon={b.icon} tint={b.tint} tone={tone} />;
        const name = `${b.label}: ${b.value}`;
        const shared = { 'aria-label': name, 'data-tone': tone ?? undefined, 'data-box': b.key, className: cls };
        if (b.onSelect)
          return (
            <button key={b.key} type="button" aria-pressed={!!b.current} onClick={b.onSelect} {...shared}>
              {body}
            </button>
          );
        const href = b.href ?? '#';
        return href.startsWith('#') ? (
          <a key={b.key} href={href} {...shared}>
            {body}
          </a>
        ) : (
          <Link key={b.key} href={href} {...shared}>
            {body}
          </Link>
        );
      })}
    </section>
  );
}

export const statGrid = (n: number) => cn('grid grid-cols-2 gap-4', n > 5 ? 'md:grid-cols-3 lg:grid-cols-6' : n === 5 ? 'md:grid-cols-3 lg:grid-cols-5' : n === 3 ? 'md:grid-cols-3' : 'md:grid-cols-4');
const gridOf = statGrid;

/** Whether the viewer can open the Ops desk; when not, Operation boxes link to the team's open projects instead. */
export const OpsDeskLinks = createContext(true);
/** T-324: whether the viewer has the Sales My dashboard; then a Sales team's Open tickets box opens its list there. */
export const SalesDeskLinks = createContext(false);

/** One team figure as a link, or as a button when the page handles the click itself. */
function Figure({ team, box, onBox, className, current = false, children }: { team: DashboardTeam; box: Box; onBox?: BoxAction; className: string; current?: boolean; children: React.ReactNode }) {
  const n = team[box.key] ?? 0;
  const tone = toneOf(box.tone, n);
  const name = `${box.label}: ${n}, ${team.teamName}`;
  const href = boxHref(team, box.key, useContext(OpsDeskLinks), useContext(SalesDeskLinks));
  // A plain click is handled in place when the page can; the link stays real, so it can still be opened in a new tab.
  return (
    <Link
      href={href}
      aria-label={name}
      data-tone={tone ?? undefined}
      aria-current={current ? 'true' : undefined}
      className={className}
      onClick={(e) => {
        if (onBox && !e.metaKey && !e.ctrlKey && !e.shiftKey && onBox(team, box.key)) e.preventDefault();
      }}
    >
      {children}
    </Link>
  );
}

function TeamCard({ team, onBox, current, currentBox, showValue, boxes, small }: { team: DashboardTeam; onBox?: BoxAction; current: boolean; currentBox: BoxKey | null; showValue: boolean; boxes: Box[]; small: boolean }) {
  return (
    <li className="space-y-3" aria-label={team.teamName} data-current={current || undefined}>
      <div className="min-w-0 px-1">
        <h3 className="truncate text-base font-bold text-ink">{team.teamName}</h3>
        {team.parentName && <p className="truncate text-[12px] text-ink-3">{team.parentName}</p>}
      </div>
      <div className={gridOf(boxes.length + (showValue ? 1 : 0))}>
        {boxes.map((b) => {
          const n = team[b.key] ?? 0;
          const tone = toneOf(b.tone, n);
          const on = current && currentBox === b.key;
          return (
            <Figure key={b.key} team={team} box={b} onBox={onBox} current={on} className={statBoxClass({ small, link: true, current: on })}>
              <StatBody small={small} value={n} label={b.label} icon={b.icon} tint={BOX_TINT[b.key]} tone={tone} />
            </Figure>
          );
        })}
        {showValue && (
          <div className={statBoxClass({ small })}>
            <StatBody small={small} compact value={money(team.valueCents)} label={VALUE_LABEL} hint={small ? null : 'Of open projects'} icon={Banknote} tint={STAT_TINT.done} tone={null} />
          </div>
        )}
      </div>
    </li>
  );
}

function Totals({ totals, count, showValue, boxes }: { totals: DashboardCounts; count: number; showValue: boolean; boxes: Box[] }) {
  const hint = `Across ${count} teams`;
  return (
    <div role="group" aria-label={`Totals for ${count} teams`} className={gridOf(boxes.length + (showValue ? 1 : 0))}>
      {boxes.map((b) => {
        const n = totals[b.key] ?? 0;
        const tone = toneOf(b.tone, n);
        return (
          <div key={b.key} data-tone={tone ?? undefined} className={statBoxClass()}>
            <StatBody value={n} label={b.label} hint={hint} icon={b.icon} tint={BOX_TINT[b.key]} tone={tone} />
          </div>
        );
      })}
      {showValue && (
        <div className={statBoxClass()}>
          <StatBody compact value={money(totals.valueCents)} label={VALUE_LABEL} hint="Of open projects" icon={Banknote} tint={STAT_TINT.done} tone={null} />
        </div>
      )}
    </div>
  );
}

/** One side as a table: a row per team, a column per figure. Reads faster than boxes when there are many teams. */
function TeamTable({ label, teams, onBox, showValue, boxes }: { label: string; teams: DashboardTeam[]; onBox?: BoxAction; showValue: boolean; boxes: Box[] }) {
  const th = 'px-3 py-2 text-right text-[12px] font-semibold whitespace-nowrap text-ink-2';
  return (
    <div className="overflow-x-auto rounded-xl bg-paper shadow-card">
      <table aria-label={label} className="w-full min-w-[640px] border-collapse text-sm">
        <thead>
          <tr className="border-b border-line">
            <th scope="col" className={cn(th, 'text-left')}>
              Team
            </th>
            {boxes.map((b) => (
              <th key={b.key} scope="col" className={th}>
                {b.label}
              </th>
            ))}
            {showValue && (
              <th scope="col" className={th}>
                {VALUE_LABEL}
              </th>
            )}
          </tr>
        </thead>
        <tbody>
          {teams.map((t) => (
            <tr key={t.teamId} className="border-b border-line last:border-b-0 hover:bg-surface">
              <th scope="row" className="max-w-[260px] px-3 py-2 text-left font-normal">
                <span className="block truncate font-semibold text-ink">{t.teamName}</span>
                {t.parentName && <span className="block truncate text-[12px] text-ink-3">{t.parentName}</span>}
              </th>
              {boxes.map((b) => {
                const n = t[b.key] ?? 0;
                const tone = toneOf(b.tone, n);
                return (
                  <td key={b.key} className="px-2 py-1.5 text-right">
                    <Figure
                      team={t}
                      box={b}
                      onBox={onBox}
                      className={cn('inline-block min-w-9 rounded-md px-2 py-1 text-center text-[15px] font-semibold tabular-nums hover:underline', toneBg(tone, 'hover:bg-subtle'), n === 0 && !tone ? 'text-ink-3' : toneInk(tone), ring)}
                    >
                      {n}
                    </Figure>
                  </td>
                );
              })}
              {showValue && <td className="px-3 py-2 text-right whitespace-nowrap tabular-nums text-ink">{money(t.valueCents)}</td>}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/**
 * The summary itself.
 * `layout`: "cards" (default) or "table" (one table per side).
 * `onBox` lets the page answer a click in place (the Ops desk switches its own list).
 * `currentTeamId` and `currentBox` mark the box whose list is on screen (ink ring).
 * `foldAfter` hides the teams behind one button when there are more than that (the totals stay), so a long list does not push the page down.
 * `boxes` picks the figures and their order (T-323: My dashboard leads with Open tickets and leaves Open projects
 * to the company Dashboard); every figure, in the usual order, when it is not given.
 * Project value is shown only when the answer covers every team (the Super Admin).
 */
export function TeamSummary({
  data,
  layout = 'cards',
  onBox,
  currentTeamId = null,
  currentBox = null,
  foldAfter,
  boxes,
  className,
}: {
  data: TeamDashboard;
  layout?: 'cards' | 'table';
  onBox?: BoxAction;
  currentTeamId?: string | null;
  currentBox?: BoxKey | null;
  foldAfter?: number;
  boxes?: BoxKey[];
  className?: string;
}) {
  const list = boxes ? boxes.map((k) => BOXES.find((b) => b.key === k)).filter((b): b is Box => !!b) : BOXES;
  const many = data.teams.length > 1;
  const showValue = data.scope === 'ALL';
  const foldable = foldAfter !== undefined && data.teams.length > foldAfter;
  const [shown, setShown] = useState(false);
  const open = shown || !foldable;
  const groups = SIDES.map((s) => ({ ...s, teams: data.teams.filter((t) => t.side === s.side) })).filter((g) => g.teams.length > 0);
  return (
    <section aria-label="Team summary" className={cn('flex flex-col gap-6', className)}>
      {many && <Totals totals={data.totals} count={data.teams.length} showValue={showValue} boxes={list} />}
      {foldable && (
        <button type="button" aria-expanded={open} onClick={() => setShown((v) => !v)} className={cn('inline-flex h-8 items-center gap-1 rounded-md px-2 text-[13px] font-medium text-ink-2 hover:bg-subtle hover:text-ink', ring)}>
          <ChevronDown aria-hidden className={cn('h-4 w-4 text-icon', open && 'rotate-180')} />
          {open ? 'Hide teams' : `Show all ${data.teams.length} teams`}
        </button>
      )}
      {open &&
        groups.map((g) => (
          <div key={g.side} className="space-y-3">
            {many && (
              <h2 className="px-1 text-[12px] font-bold tracking-[0.04em] text-ink-2 uppercase">
                {g.label} <span className="font-normal text-ink-3">· {g.teams.length}</span>
              </h2>
            )}
            {layout === 'table' ? (
              <TeamTable label={g.label} teams={g.teams} onBox={onBox} showValue={showValue} boxes={list} />
            ) : (
              <ul aria-label={g.label} className={cn('grid gap-6', many && !showValue && 'xl:grid-cols-2')}>
                {g.teams.map((t) => (
                  <TeamCard key={t.teamId} team={t} onBox={onBox} current={currentTeamId === t.teamId} currentBox={currentBox} showValue={showValue} boxes={list} small={many} />
                ))}
              </ul>
            )}
          </div>
        ))}
    </section>
  );
}

/** T-323: the figures of My dashboard (Operation member, Lead, Manager): tickets first, no Open projects. */
export const MY_DASHBOARD_BOXES: BoxKey[] = ['openTickets', 'runningIssues', 'unassigned', 'manpower'];

/** The shape of the summary while it loads. */
export function TeamSummarySkeleton({ cards = 2, boxes = BOXES.length }: { cards?: number; boxes?: number }) {
  return (
    <div role="status" aria-label="Loading…" className="flex flex-col gap-6">
      <div className={gridOf(boxes)}>
        {Array.from({ length: boxes }, (_, i) => (
          <Skeleton key={i} className="h-[120px] rounded-2xl" />
        ))}
      </div>
      <div className="grid gap-6 xl:grid-cols-2">
        {Array.from({ length: cards }, (_, i) => (
          <Skeleton key={i} className="h-[140px] rounded-2xl" />
        ))}
      </div>
    </div>
  );
}
