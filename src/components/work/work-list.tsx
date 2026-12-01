'use client';

import { createContext, useContext, type ReactNode } from 'react';
import { BellOff, RefreshCw } from 'lucide-react';
import { Segmented } from '@/components/ui/controls';
import { Chip } from '@/components/ui/display';
import { Avatar } from '@/components/work/work-history';
import { formatAmount, rowFullName, rowLetter, rowTitle } from '@/lib/work/sidebar';
import { ProjectChips } from '@/components/work/kam-parts';
import { WorkSearch, type SearchSuggest } from '@/components/work/work-search';
import { cn } from '@/lib/utils';
import { KIND_LABEL, SIDE_NAME, firstName, waited, type ListRow, type OpenProjectRow, type ProjectHead, type QueueRow, type Side, type WaitingItem } from '@/lib/work/v2';

export type TabKey = 'OPEN' | 'WIP' | 'MAINTENANCE' | 'DELIVERED';
const TABS: { value: TabKey; label: string }[] = [
  { value: 'OPEN', label: 'Open' },
  { value: 'WIP', label: 'WIP' },
  { value: 'MAINTENANCE', label: 'Maintenance' },
  { value: 'DELIVERED', label: 'Delivered' },
];

export function ListSkeleton() {
  return (
    <div aria-label="Loading" className="flex flex-col">
      {Array.from({ length: 6 }, (_, i) => (
        <div key={i} className="flex items-center gap-3 border-b border-line px-4 py-[10px]">
          <div className="h-[46px] w-[46px] shrink-0 animate-pulse rounded-full bg-subtle" />
          <div className="flex flex-1 flex-col gap-2">
            <div className="h-3 w-[60%] animate-pulse rounded bg-subtle" />
            <div className="h-3 w-[85%] animate-pulse rounded bg-subtle" />
          </div>
        </div>
      ))}
    </div>
  );
}

export function ListHeader({
  teamName,
  tab,
  onTab,
  openCount,
  search,
  onSearch,
  onRefresh,
  refreshing,
  hasNews = false,
  syncedText = '',
  cooldown = 0,
  suggest,
  filter,
  sort,
  chips,
}: {
  teamName: string;
  tab: TabKey;
  onTab: (t: TabKey) => void;
  openCount: number | null;
  search: string;
  onSearch: (s: string) => void;
  onRefresh: () => void;
  refreshing: boolean;
  /** Other projects changed since the list loaded: a small dot on the Refresh icon. */
  hasNews?: boolean;
  syncedText?: string;
  /** Seconds left before the next sync may start; 0 when it may. */
  cooldown?: number;
  suggest?: SearchSuggest;
  /** The Filter button next to the search box, and the active filter chips under it. */
  filter?: ReactNode;
  /** The Sort icon button (Open tab only). */
  sort?: ReactNode;
  chips?: ReactNode;
}) {
  return (
    <div className="shrink-0 px-4 pb-2 pt-4">
      <div className="mb-3 flex items-center justify-between">
        <div>
          <h1 className="text-[16px] font-bold text-ink">Updates</h1>
          <p className="text-[12px] text-ink-2">{teamName}</p>
        </div>
        <div className="flex items-center gap-2">
          {syncedText && <span className="text-[12px] text-ink-3">{syncedText}</span>}
          {cooldown > 0 ? (
            <span role="status" className="flex h-10 items-center rounded-full bg-subtle px-3 text-[12px] text-ink-3">
              Sync again in {cooldown}s
            </span>
          ) : (
            <button
              type="button"
              aria-label={hasNews ? 'Refresh all (projects updated)' : 'Refresh all'}
              onClick={onRefresh}
              className="relative flex h-10 w-10 items-center justify-center rounded-full bg-subtle text-ink-2 focus-visible:outline-2 focus-visible:outline-ring"
            >
              <RefreshCw aria-hidden className={cn('h-4 w-4', refreshing && 'animate-spin')} />
              {hasNews && <span aria-hidden className="absolute right-2 top-2 h-2 w-2 rounded-full border border-white bg-brand" />}
            </button>
          )}
        </div>
      </div>
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <WorkSearch search={search} onSearch={onSearch} suggest={suggest} />
        </div>
        {sort}
        {filter}
      </div>
      {chips && <div className="mt-2">{chips}</div>}
      <div className="mt-3">
        <Segmented
          label="Projects"
          value={tab}
          onChange={onTab}
          options={TABS.map((t) => ({ ...t, count: t.value === 'OPEN' && openCount !== null ? openCount : undefined }))}
        />
      </div>
    </div>
  );
}

/** Rows show only the Operation team (the Sales team decides who sees a project, it is not shown). */
const teamOf = (p: ProjectHead) => p.operationTeam ?? 'No team yet';

/** Operation team name in grey on line 2. */
const TeamName = ({ p }: { p: ProjectHead }) => <span className={cn('max-w-[40%] shrink-0 truncate text-[12px]', p.operationTeam ? 'text-ink-3' : 'text-ink-3 italic')}>{teamOf(p)}</span>;

/** ADR 0043: the projects this person muted; their rows carry a small muted icon. */
export const MutedProjects = createContext<ReadonlySet<string>>(new Set());

/**
 * Line 1 of a row: "<Client User ID> | <Profile> | $<amount>". When it is too long the first part is cut with "…"
 * and " | $<amount>" always stays visible. The full name is the tooltip.
 */
function RowTitle({ p, bold = false, trailing }: { p: ProjectHead; bold?: boolean; trailing?: ReactNode }) {
  const muted = useContext(MutedProjects).has(p.id);
  return (
    <span className="flex items-baseline gap-2">
      <span title={rowFullName(p)} className={cn('flex min-w-0 flex-1 items-baseline text-[14px] text-ink', bold ? 'font-bold' : 'font-semibold')}>
        <span className="min-w-0 truncate">{rowTitle(p)}</span>
        <span className="ml-1 shrink-0 whitespace-nowrap">| {formatAmount(p.amountCents)}</span>
      </span>
      {muted && <BellOff aria-label="Muted" role="img" className="h-3.5 w-3.5 shrink-0 self-center text-ink-3" />}
      {trailing}
    </span>
  );
}

const RowAvatar = ({ p }: { p: ProjectHead }) => <Avatar name={rowTitle(p)} letter={rowLetter(p)} size={40} className="bg-subtle !text-ink-2" />;

function CloseRowButton({ name, onClick }: { name: string; onClick: () => void }) {
  return (
    <button
      type="button"
      aria-label={`Close ${name}`}
      onClick={onClick}
      className="m-2 h-7 self-start rounded-full border border-line bg-white px-3 text-[12px] font-medium text-ink focus-visible:outline-2 focus-visible:outline-ring"
    >
      Close
    </button>
  );
}

/** ADR 0038: open projects with nothing waiting on my side, under the waiting items. */
export function OpenProjectList({
  rows,
  selected,
  onOpen,
  onClose,
}: {
  rows: OpenProjectRow[];
  selected: string | null;
  onOpen: (r: OpenProjectRow) => void;
  onClose: (projectId: string) => void;
}) {
  if (rows.length === 0) return null;
  return (
    <div>
      <p className="px-4 py-2 text-[12px] text-ink-2">Open · nothing waiting on you</p>
      <ul>
        {rows.map((r) => {
          const name = rowTitle(r);
          return (
            <li key={r.id} className={cn('flex items-stretch border-b border-b-line', selected === r.id && 'bg-brand-soft')}>
              <button type="button" onClick={() => onOpen(r)} className="flex min-w-0 flex-1 items-start gap-3 px-4 py-2.5 text-left hover:bg-surface">
                <RowAvatar p={r} />
                <span className="min-w-0 flex-1">
                  <RowTitle p={r} />
                  <span className="flex items-center gap-2">
                    <span className="min-w-0 flex-1 truncate text-[13px] text-ink-2">
                      {r.lastLine ? `${r.lastLine.byName.split(/\s+/)[0]}: ${r.lastLine.text}` : 'No messages yet'}
                    </span>
                    <TeamName p={r} />
                    {r.lastLine && <span className="shrink-0 text-[12px] text-ink-3">{waited(r.lastLine.at)}</span>}
                  </span>
                </span>
              </button>
              {r.canClose && <CloseRowButton name={name} onClick={() => onClose(r.id)} />}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/** The wait time of a row: grey, red only when a New item has waited too long (ADR 0045). */
function WaitTime({ iso, late }: { iso: string; late: boolean }) {
  return <span className={cn('shrink-0 text-[12px] tabular-nums', late ? 'font-semibold text-chip-danger-ink' : 'text-ink-3')}>{waited(iso)}</span>;
}

/** The latest waiting item in one grey line: "Client wants update", "Coord: gfbeskj…". */
export const waitingLine = (i: WaitingItem): string => {
  if (i.kind === 'CLIENT_WANTS_UPDATE' || i.kind === 'ASK_FEEDBACK') return KIND_LABEL[i.kind];
  return `${firstName(i.createdBy)}: ${i.body.split('\n')[0] || 'files'}`;
};

/**
 * ADR 0045: the waiting projects, one row each. Line 1 title and amount; line 2 the latest waiting item, the New chip
 * when it is New, the team (only when more than one team is in view) and the wait time; line 3 "n new" when more than
 * one item waits. No coloured borders: urgency is the red wait time only.
 */
export function QueueList({
  rows,
  side = null,
  selected,
  total,
  onOpen,
  onClose,
  byTeam = false,
}: {
  rows: QueueRow[];
  /** The person's own side: words the heading and picks which team name a row shows. */
  side?: Side | null;
  /** The project open on the right. */
  selected: string | null;
  /** All waiting projects (the tab total), when more are not loaded yet. */
  total?: number | null;
  onOpen: (r: QueueRow) => void;
  /** ADR 0038: close the row's project for both sides. */
  onClose?: (projectId: string) => void;
  /** Group the rows under team headings, keeping the order inside each group. */
  byTeam?: boolean;
}) {
  if (rows.length === 0) return <p className="px-4 py-8 text-center text-[14px] text-ink-2">All clear. Nothing is waiting{side ? ` on ${SIDE_NAME[side]}` : ''}.</p>;
  const groups = byTeam
    ? [...new Set(rows.map((r) => teamOf(r.project)))].sort((a, b) => a.localeCompare(b)).map((label) => ({ label, rows: rows.filter((r) => teamOf(r.project) === label) }))
    : [{ label: '', rows }];
  const n = total ?? rows.length;
  return (
    <div>
      <p className="px-4 py-2 text-[12px] text-ink-2">
        Waiting on {side ? SIDE_NAME[side] : 'you'} · {n} {n === 1 ? 'project' : 'projects'}
      </p>
      {groups.map((g) => (
        <div key={g.label}>
          {byTeam && <h3 className="bg-subtle px-4 py-1 text-[12px] font-semibold text-ink-2">{g.label || 'No team'}</h3>}
          <ul>
            {g.rows.map((r) => {
              const name = rowTitle(r.project);
              return (
                <li key={r.id} className={cn('flex items-stretch border-b border-line', selected === r.project.id && 'bg-brand-soft')}>
                  <button type="button" onClick={() => onOpen(r)} className="flex min-w-0 flex-1 items-start gap-3 px-4 py-2.5 text-left hover:bg-surface">
                    <RowAvatar p={r.project} />
                    <span className="min-w-0 flex-1">
                      <RowTitle p={r.project} />
                      <span className="flex items-center gap-2">
                        {r.latestWaiting.status === 'NEW' && <Chip tone="new">New</Chip>}
                        <span className="min-w-0 flex-1 truncate text-[13px] text-ink-2">{waitingLine(r.latestWaiting)}</span>
                        <TeamName p={r.project} />
                        <WaitTime iso={r.oldestWaiting.createdAt} late={r.late} />
                      </span>
                      {r.waitingCount > 1 && (
                        <span className="mt-1 block">
                          <Chip tone="neutral">{r.waitingCount} new</Chip>
                        </span>
                      )}
                    </span>
                  </button>
                  {onClose && r.canClose && <CloseRowButton name={name} onClick={() => onClose(r.project.id)} />}
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </div>
  );
}

export function ProjectList({
  rows,
  selected,
  meId,
  onOpen,
  side = null,
}: {
  rows: ListRow[];
  selected: string | null;
  meId: string | undefined;
  onOpen: (r: ListRow) => void;
  side?: Side | null;
}) {
  if (rows.length === 0) return <p className="px-4 py-8 text-center text-[14px] text-ink-2">No projects here.</p>;
  return (
    <ul>
      {rows.map((r) => {
        const l = r.lastLine;
        const preview = l ? `${l.byId === meId ? 'You' : firstName({ id: l.byId, fullName: l.byName })}: ${l.text}` : 'No updates yet';
        return (
          <li key={r.id}>
            <button
              type="button"
              onClick={() => onOpen(r)}
              className={cn('flex w-full items-center gap-3 border-b border-line px-4 py-2.5 text-left hover:bg-surface', selected === r.id && 'bg-brand-soft')}
            >
              <RowAvatar p={r} />
              <span className="min-w-0 flex-1">
                <RowTitle p={r} bold={r.unread} />
                <ProjectChips p={r} side={side} className="mb-[2px]" />
                <span className="flex items-center gap-2">
                  {r.newCount > 0 && <Chip tone="new">New</Chip>}
                  <span className="min-w-0 flex-1 truncate text-[13px] text-ink-2">{preview}</span>
                  <TeamName p={r} />
                  <span className="flex shrink-0 items-center gap-1.5">
                    {l && <span className="text-[12px] text-ink-3">{waited(l.at)}</span>}
                    {r.unread && <span aria-label="New activity" className="h-2 w-2 rounded-full bg-accent-bar" />}
                  </span>
                </span>
              </span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}
