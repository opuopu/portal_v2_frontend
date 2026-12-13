'use client';

import { createContext, useContext, type ReactNode } from 'react';
import { BellOff, RefreshCw } from 'lucide-react';
import { Segmented } from '@/components/ui/controls';
import { Chip } from '@/components/ui/display';
import { Avatar } from '@/components/work/work-history';
import { rowAmount, rowFullName, rowLetter, rowTitle } from '@/lib/work/sidebar';
import { ProjectChips } from '@/components/work/kam-parts';
import { WorkSearch, type SearchSuggest } from '@/components/work/work-search';
import { cn } from '@/lib/utils';
import { firstName, waited, type ListRow, type OpenProjectRow, type ProjectHead, type Side } from '@/lib/work/v2';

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
  title = 'Updates',
  showTabs = true,
  teamName,
  tab,
  onTab,
  openCount,
  tabCounts,
  search,
  onSearch,
  onRefresh,
  refreshing,
  hasNews = false,
  syncedText = '',
  refreshTitle,
  cooldown = 0,
  suggest,
  filter,
  sort,
  chips,
  titleExtra,
  menu,
  belowSearch,
}: {
  /** T-323: the heading; "My tickets" for an Operation user. */
  title?: string;
  /** T-323: false hides the Open / WIP / Maintenance / Delivered switch and shows the open count as one plain line. */
  showTabs?: boolean;
  teamName: string;
  tab: TabKey;
  onTab: (t: TabKey) => void;
  openCount: number | null;
  /** The count of every tab (Open, WIP, Maintenance, Delivered); null while loading. */
  tabCounts?: Record<TabKey, number | null>;
  search: string;
  onSearch: (s: string) => void;
  /** Left out: no refresh button (the list updates live). */
  onRefresh?: () => void;
  refreshing: boolean;
  /** Other projects changed since the list loaded: a small dot on the Refresh icon. */
  hasNews?: boolean;
  syncedText?: string;
  /** T-326: the tooltip of the refresh icon, when it is the only sync indicator. */
  refreshTitle?: string;
  /** Seconds left before the next sync may start; 0 when it may. */
  cooldown?: number;
  suggest?: SearchSuggest;
  /** The Filter button next to the search box, and the active filter chips under it. */
  filter?: ReactNode;
  /** The Sort icon button (Open tab only). */
  sort?: ReactNode;
  chips?: ReactNode;
  /** T-333: a small control on the title row, before the refresh icon (a Lead's Mine / Team toggle). */
  titleExtra?: ReactNode;
  /** T-333: the "..." menu after the refresh icon (Import from KAM, Sync status now, the other lists). */
  menu?: ReactNode;
  /** T-333: a row under the search box inside the same stack (the My tickets filter row). */
  belowSearch?: ReactNode;
}) {
  return (
    // T-333: one stack with one 12px gap and the rows' side padding, so no part touches or overlaps another.
    <div data-list-header className="flex shrink-0 flex-col gap-3 px-4 pb-3 pt-4">
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          <h1 className="text-[16px] font-bold text-ink">{title}</h1>
          <p className="text-[12px] text-ink-2">{teamName}</p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {titleExtra}
          {syncedText && <span className="text-[12px] text-ink-3">{syncedText}</span>}
          {!onRefresh ? null : cooldown > 0 ? (
            <span role="status" className="flex h-10 items-center rounded-full bg-subtle px-3 text-[12px] text-ink-3">
              Sync again in {cooldown}s
            </span>
          ) : (
            <button
              type="button"
              aria-label={hasNews ? 'Refresh all (projects updated)' : 'Refresh all'}
              onClick={onRefresh}
              title={refreshTitle || undefined}
              className="relative flex h-10 w-10 items-center justify-center rounded-full bg-subtle text-ink-2 focus-visible:outline-2 focus-visible:outline-ring"
            >
              <RefreshCw aria-hidden className={cn('h-4 w-4', refreshing && 'animate-spin')} />
              {hasNews && <span aria-hidden className="absolute right-2 top-2 h-2 w-2 rounded-full border border-paper bg-brand" />}
            </button>
          )}
          {menu}
        </div>
      </div>
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <WorkSearch search={search} onSearch={onSearch} suggest={suggest} />
        </div>
        {sort}
        {filter}
      </div>
      {belowSearch && <div data-below-search>{belowSearch}</div>}
      {/* An empty chips row takes no gap. */}
      {chips && <div className="[&:empty]:hidden">{chips}</div>}
      {showTabs ? (
        <div>
          <Segmented
            fit
            label="Projects"
            value={tab}
            onChange={onTab}
            options={TABS.map((t) => {
              // Every tab shows its count; Open falls back to openCount for callers that pass only that.
              const n = tabCounts ? tabCounts[t.value] : t.value === 'OPEN' ? openCount : null;
              return { ...t, count: n ?? undefined };
            })}
          />
        </div>
      ) : openCount !== null ? (
        <p role="status" aria-label="Open count" className="flex h-5 items-center gap-1 text-[12px] text-ink-2">
          <span className="font-semibold tabular-nums text-ink">{openCount}</span>
          <span>open</span>
        </p>
      ) : null}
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
  const amount = rowAmount(p);
  return (
    <span className="flex items-baseline gap-2">
      <span title={rowFullName(p)} className={cn('flex min-w-0 flex-1 items-baseline text-[14px] text-ink', bold ? 'font-bold' : 'font-semibold')}>
        <span className="min-w-0 truncate">{rowTitle(p)}</span>
        {amount && <span className="ml-1 shrink-0 whitespace-nowrap">| {amount}</span>}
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
      className="m-2 h-7 self-start rounded-full border border-line bg-paper px-3 text-[12px] font-medium text-ink focus-visible:outline-2 focus-visible:outline-ring"
    >
      Close
    </button>
  );
}

/**
 * ADR 0056: the Open tab is one list of every open project, latest activity first (the server's order, the same for
 * both sides). Calm rows (ADR 0045, no chips): the latest line, the New chip, the new-activity dot, Close when allowed.
 * `byTeam` groups the rows under team headings, keeping the order inside each group.
 */
export function OpenProjectList({
  rows,
  selected,
  meId,
  byTeam = false,
  onOpen,
  onClose,
  emptyText = 'No open projects.',
}: {
  /** T-283: a Sales member off shift, or on shift with nothing open, gets another line. */
  emptyText?: string;
  rows: OpenProjectRow[];
  selected: string | null;
  meId?: string;
  byTeam?: boolean;
  onOpen: (r: OpenProjectRow) => void;
  /** T-320: no longer passed by My Work (Close lives in the project's menu); kept for other lists. */
  onClose?: (projectId: string) => void;
}) {
  if (rows.length === 0) return <p className="px-4 py-8 text-center text-[14px] text-ink-2">{emptyText}</p>;
  const groups = byTeam
    ? [...new Set(rows.map((r) => teamOf(r)))].sort((a, b) => a.localeCompare(b)).map((label) => ({ label, rows: rows.filter((r) => teamOf(r) === label) }))
    : [{ label: '', rows }];
  return (
    <div>
      {groups.map((g) => (
        <div key={g.label}>
          {byTeam && <h3 className="bg-subtle px-4 py-1 text-[12px] font-semibold text-ink-2">{g.label}</h3>}
          <ul>
            {g.rows.map((r) => {
              const l = r.lastLine;
              const preview = l ? `${l.byId === meId ? 'You' : firstName({ id: l.byId, fullName: l.byName })}: ${l.text}` : 'No messages yet';
              return (
                <li key={r.id} className={cn('flex items-stretch border-b border-b-line', selected === r.id && 'bg-brand-soft')}>
                  <button type="button" onClick={() => onOpen(r)} className="flex min-h-[64px] min-w-0 flex-1 items-center gap-3 px-4 py-2.5 text-left hover:bg-surface">
                    <RowAvatar p={r} />
                    <span className="min-w-0 flex-1">
                      <RowTitle p={r} bold={r.unread} />
                      <span className="flex h-[22px] items-center gap-2">
                        {r.newCount > 0 && <Chip tone="new">New</Chip>}
                        <span className="min-w-0 flex-1 truncate text-[13px] text-ink-2">{preview}</span>
                        <TeamName p={r} />
                        <span className="flex shrink-0 items-center gap-1.5">
                          {l && <span className={cn('text-[12px] tabular-nums', r.late ? 'font-semibold text-chip-danger-ink' : 'text-ink-3')}>{waited(l.at)}</span>}
                          {r.unread && <span aria-label="New activity" className="h-2 w-2 rounded-full bg-mine" />}
                        </span>
                      </span>
                    </span>
                  </button>
                  {r.canClose && onClose && <CloseRowButton name={rowTitle(r)} onClick={() => onClose(r.id)} />}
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
  emptyText = 'No projects here.',
}: {
  emptyText?: string;
  rows: ListRow[];
  selected: string | null;
  meId: string | undefined;
  onOpen: (r: ListRow) => void;
  side?: Side | null;
}) {
  if (rows.length === 0) return <p className="px-4 py-8 text-center text-[14px] text-ink-2">{emptyText}</p>;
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
              className={cn('flex min-h-[64px] w-full items-center gap-3 border-b border-line px-4 py-2.5 text-left hover:bg-surface', selected === r.id && 'bg-brand-soft')}
            >
              <RowAvatar p={r} />
              <span className="min-w-0 flex-1">
                <RowTitle p={r} bold={r.unread} />
                <ProjectChips p={r} side={side} className="mb-[2px]" />
                <span className="flex h-[22px] items-center gap-2">
                  {r.newCount > 0 && <Chip tone="new">New</Chip>}
                  <span className="min-w-0 flex-1 truncate text-[13px] text-ink-2">{preview}</span>
                  <TeamName p={r} />
                  <span className="flex shrink-0 items-center gap-1.5">
                    {l && <span className="text-[12px] text-ink-3">{waited(l.at)}</span>}
                    {r.unread && <span aria-label="New activity" className="h-2 w-2 rounded-full bg-mine" />}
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
