'use client';

import { useEffect, useState } from 'react';
import { useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { ListFooter } from '@/components/work/list-footer';
import { useNow } from '@/components/work/ticket-card';
import { onWorkNotice } from '@/lib/realtime/work-notice';
import { Archive, ArrowLeft, Users } from 'lucide-react';
import { PickPill } from '@/components/ui/pick-pill';
import { cn } from '@/lib/utils';
import { onListSync } from '@/lib/work/paging';
import { COUNTS_KEY } from '@/lib/work/v2';
import {
  FILTER_COUNT,
  MY_TICKET_LIST_KEY,
  TICKET_TABS,
  fetchMyTicketList,
  filterEmpty,
  filterLabel,
  filterShortLabel,
  defaultScope,
  hasScopeToggle,
  scopeFlags,
  scopeHint,
  setThreadArchived,
  groupHeading,
  groupRows,
  joinTicketPages,
  myTicketListKey,
  remindersText,
  rowPreview,
  shortAge,
  ticketRowTitle,
  type MyTicketList,
  type MyTicketRow,
  type RowGroup,
  type TicketFilter,
  type TicketScope,
  type TicketScopeRole,
  type TicketSide,
} from '@/lib/work/ops-thread';

// T-333 / ADR 0070: the My tickets list, one row per project thread, for Operation and Sales alike. The server's
// scope decides the rows (my orders or held profiles, my teams, my line), so the counts equal the sidebar badge.
// T-339 / ADR 0073: Waiting on me and Waiting on Sales / Ops (follow-up, not in the badge).
// ADR 0085: Projects (every thread of the scope, the default) and Archived (threads the person hid for themselves);
// a row in those two tabs has a small Archive / Unarchive button next to it. No Clear tab.

const FOCUS = 'focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-accent-bar/35';
const DOT: Record<RowGroup, string> = { PROJECTS: 'bg-ink-3', WAITING_ON_ME: 'bg-chip-danger-ink', WAITING_ON_THEM: 'bg-ink-3', ARCHIVED: 'bg-ink-3' };
const HEAD_INK: Record<RowGroup, string> = { PROJECTS: 'text-ink-2', WAITING_ON_ME: 'text-chip-danger-ink', WAITING_ON_THEM: 'text-ink-2', ARCHIVED: 'text-ink-2' };

/** ADR 0085: Archive (or Unarchive) one thread for me only; the lists and the badge ask again. */
function ArchiveButton({ row, archived }: { row: MyTicketRow; archived: boolean }) {
  const qc = useQueryClient();
  const m = useMutation({
    mutationFn: () => setThreadArchived(row.projectId, !archived),
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: MY_TICKET_LIST_KEY });
      void qc.invalidateQueries({ queryKey: COUNTS_KEY });
    },
  });
  const label = archived ? 'Unarchive' : 'Archive';
  return (
    <button
      type="button"
      data-archive
      disabled={m.isPending}
      aria-label={`${label} ${ticketRowTitle(row)}`}
      title={m.isError ? "Couldn't save. Try again." : label}
      onClick={() => m.mutate()}
      className={cn('mt-2 mr-2 h-6 shrink-0 rounded-full border border-line bg-paper px-2.5 text-[11px] font-medium text-ink-2 hover:text-ink disabled:opacity-60', FOCUS)}
    >
      {label}
    </button>
  );
}

/** One thread: the client and the age, then the latest message (or the open Client issue), and LATE under the age. */
export function TicketRow({
  row,
  role,
  selected,
  meId,
  now,
  onOpen,
  filter,
}: {
  row: MyTicketRow;
  role: TicketScopeRole;
  selected: boolean;
  meId?: string;
  now: number;
  onOpen: (r: MyTicketRow) => void;
  /** The tab shown: Projects and Archived add the Archive / Unarchive button. */
  filter?: TicketFilter;
}) {
  const mineNow = row.group === 'WAITING_ON_ME';
  const p = rowPreview(row, meId);
  const age = shortAge(row.openedAt, now);
  const title = ticketRowTitle(row);
  const archivable = filter === 'PROJECTS' || filter === 'ARCHIVED';
  return (
    <li data-ticket-row={row.id} data-group={row.group} className={cn('flex items-start rounded-lg border-2 bg-paper shadow-card', selected ? 'border-ink' : 'border-transparent')}>
      <button
        type="button"
        onClick={() => onOpen(row)}
        className={cn('flex min-w-0 flex-1 items-start gap-3 rounded-lg px-3 py-2.5 text-left hover:bg-surface-2', FOCUS)}
      >
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="truncate text-[14px] font-bold text-ink" title={title}>
            {row.client ?? row.projectName ?? title}
          </span>
          <span data-preview className="truncate text-[13px] text-ink-2">
            {p.issue && <span className="font-semibold text-chip-danger-ink">Client issue</span>}
            {p.issue && ' · '}
            {p.text}
          </span>
          {/* A Lead sees whose thread it is; a Manager also sees the team. */}
          {role !== 'MEMBER' && (
            <span className="truncate text-[12px] text-ink-3">
              <span data-assignee>{row.assignee?.name ?? 'Not assigned'}</span>
              {role === 'MANAGER' && row.team?.name && <span data-team> · {row.team.name}</span>}
            </span>
          )}
        </span>
        <span className="flex shrink-0 flex-col items-end gap-0.5">
          <span data-age className={cn('text-[12px] tabular-nums', mineNow ? 'font-semibold text-chip-danger-ink' : 'text-ink-3')} title={`${row.name} · ${age}`}>
            {age}
          </span>
          {row.late && (
            <span data-late className="rounded-full bg-late-tint px-1.5 text-[10px] leading-4 font-bold text-late-text">
              LATE
            </span>
          )}
        </span>
      </button>
      {archivable && <ArchiveButton row={row} archived={row.archived ?? filter === 'ARCHIVED'} />}
    </li>
  );
}

/**
 * The three tabs as one compact segmented row that never wraps. The full words show while the row has room (400px or
 * more); a narrower row reads "Projects · On me · On Sales". Each option's accessible name is the full label and count.
 * Archived is not a tab: a small link under the row opens it (ArchivedLink).
 */
export function FilterRow({ value, onChange, count, side }: { value: TicketFilter; onChange: (f: TicketFilter) => void; count: (f: TicketFilter) => number | undefined; side?: TicketSide | null }) {
  return (
    <div className="@container">
      <div role="radiogroup" aria-label="Ticket filter" data-filter-row className="flex w-full flex-nowrap gap-1 overflow-hidden whitespace-nowrap rounded-full bg-subtle p-1">
        {TICKET_TABS.map((f) => {
          const on = value === f;
          const n = count(f);
          const full = filterLabel(f, side);
          return (
            <button
              key={f}
              type="button"
              role="radio"
              aria-checked={on}
              aria-label={typeof n === 'number' ? `${full} ${n}` : full}
              title={full}
              onClick={() => onChange(f)}
              className={cn(
                'inline-flex h-7 min-w-0 flex-1 items-center justify-center gap-1 rounded-full px-2 text-[12px]',
                FOCUS,
                on ? 'border border-line bg-paper font-semibold text-ink' : 'border border-transparent text-ink-2 hover:text-ink',
              )}
            >
              <span data-short className="truncate @min-[400px]:hidden">
                {filterShortLabel(f, side)}
              </span>
              <span data-full className="hidden truncate @min-[400px]:inline">
                {full}
              </span>
              {typeof n === 'number' && (
                <span
                  data-count
                  className={cn(
                    'inline-flex h-4 min-w-4 shrink-0 items-center justify-center rounded-full px-1 text-[10px] font-semibold tabular-nums',
                    f === 'WAITING_ON_ME' && n > 0 ? 'bg-chip-danger-ink text-white' : 'bg-line text-ink-2',
                  )}
                >
                  {n}
                </span>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}

/** A Lead's (or an Ops Manager's) small Mine | Team toggle for the title row, each option's cover as its tooltip. */
export function ScopeToggle({ value, onChange, side, role }: { value: TicketScope; onChange: (s: TicketScope) => void; side: TicketSide | null | undefined; role?: TicketScopeRole | null }) {
  return (
    <div role="radiogroup" aria-label="Threads shown" className="flex shrink-0 rounded-full bg-subtle p-0.5">
      {(['MINE', 'TEAM'] as const).map((s) => (
        <button
          key={s}
          type="button"
          role="radio"
          aria-checked={value === s}
          title={scopeHint(s, side, role)}
          onClick={() => onChange(s)}
          className={cn('h-6 rounded-full px-2 text-[12px]', FOCUS, value === s ? 'border border-line bg-paper font-semibold text-ink' : 'border border-transparent text-ink-2 hover:text-ink')}
        >
          {s === 'MINE' ? 'Mine' : 'Team'}
        </button>
      ))}
    </div>
  );
}

/**
 * The My tickets answer and its controls (filter, Manager team, Lead scope). The page calls it so the filter row and
 * the Lead toggle can sit in its header stack; MyTicketsList calls it itself when used alone.
 */
export function useTicketList({ side = null, q = '', enabled = true }: { side?: TicketSide | null; q?: string; enabled?: boolean } = {}) {
  const qc = useQueryClient();
  const [filter, setFilter] = useState<TicketFilter>('PROJECTS');
  const [teamId, setTeamId] = useState<string | null>(null);
  // T-333: a Lead starts on Mine; T-339: a Manager on Team. Until the person picks, the role decides.
  const [picked, setScope] = useState<TicketScope | null>(null);
  // The role is known from the last answer; until then no scope flag is sent.
  const [known, setKnown] = useState<{ role: TicketScopeRole; side: TicketSide | null } | null>(null);
  const scope = picked ?? defaultScope(known?.role);
  const { mine, team } = scopeFlags(scope, known?.role, known?.side ?? side);
  // ADR 0079: 30 threads a page; the next page loads when the end of the list scrolls into view.
  const query = useInfiniteQuery({
    queryKey: [...myTicketListKey(filter, teamId, mine, { team, q }), 'pages'],
    queryFn: ({ pageParam }) => fetchMyTicketList(filter, teamId, mine, { team, q, page: pageParam }),
    initialPageParam: 1,
    getNextPageParam: (last, all) => (last && typeof last === 'object' && last.hasMore ? all.length + 1 : undefined),
    enabled,
    staleTime: 30_000,
    refetchInterval: 60_000,
    retry: false,
    placeholderData: (prev) => prev,
  });
  // A post, a turn action or a live notice may move a thread: ask again.
  useEffect(() => {
    const again = () => void qc.invalidateQueries({ queryKey: MY_TICKET_LIST_KEY });
    const offSync = onListSync(again);
    const offNotice = onWorkNotice(again);
    return () => {
      offSync();
      offNotice();
    };
  }, [qc]);
  // An answer in another shape (an older server) reads as not loaded.
  const data = query.data ? joinTicketPages(query.data.pages as MyTicketList[]) : undefined;
  // Adjusted during render (own state only): the scope flags follow the role once it is known.
  if (data && (known?.role !== data.role || known?.side !== (data.side ?? null))) setKnown({ role: data.role, side: data.side ?? null });
  const countOf = (f: TicketFilter): number | undefined => {
    if (!data) return undefined;
    const n = data.counts[FILTER_COUNT[f]];
    return typeof n === 'number' ? n : undefined;
  };
  return {
    query,
    data,
    q,
    role: (data?.role ?? 'MEMBER') as TicketScopeRole,
    who: (data?.side ?? side ?? null) as TicketSide | null,
    filter,
    setFilter,
    teamId,
    setTeamId,
    scope,
    setScope,
    countOf,
  };
}
export type TicketListState = ReturnType<typeof useTicketList>;

/** The filter row for a page header, bound to the list state. */
export const TicketFilterRow = ({ list }: { list: TicketListState }) => {
  const teams = list.data?.teams ?? [];
  return (
    <div className="flex flex-col gap-1">
      <FilterRow value={list.filter} onChange={list.setFilter} count={list.countOf} side={list.who} />
      <div className="flex items-center justify-between gap-2">
        {list.role === 'MANAGER' && teams.length > 1 ? <TeamPicker teams={teams} value={list.teamId ?? null} onChange={list.setTeamId} /> : <span />}
        <ArchivedLink value={list.filter} onChange={list.setFilter} count={list.countOf('ARCHIVED')} />
      </div>
    </div>
  );
};

/** The Manager's team filter: a small pill beside Archived, not a full-width form field. */
export const TeamPicker = ({ teams, value, onChange }: { teams: { id: string; name: string }[]; value: string | null; onChange: (id: string | null) => void }) => (
  <PickPill label="Team" allLabel="All teams" icon={Users} options={teams} value={value} onChange={onChange} />
);

/** The way into Archived, kept out of the tabs: a small link; inside Archived it reads "Back to projects". */
export function ArchivedLink({ value, onChange, count }: { value: TicketFilter; onChange: (f: TicketFilter) => void; count?: number }) {
  const inside = value === 'ARCHIVED';
  return (
    <div className="flex justify-end">
      <button
        type="button"
        onClick={() => onChange(inside ? 'PROJECTS' : 'ARCHIVED')}
        aria-pressed={inside}
        className={cn('inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[12px] text-ink-2 hover:text-ink', FOCUS)}
      >
        {inside ? (
          <>
            <ArrowLeft aria-hidden strokeWidth={1.75} className="h-3.5 w-3.5" />
            Back to projects
          </>
        ) : (
          <>
            <Archive aria-hidden strokeWidth={1.75} className="h-3.5 w-3.5" />
            Archived{typeof count === 'number' ? ` ${count}` : ''}
          </>
        )}
      </button>
    </div>
  );
}

/** The Mine | Team toggle for a page's title row: a Lead's and an Ops Manager's; nothing for a Member. */
export const TicketScopeToggle = ({ list }: { list: TicketListState }) =>
  hasScopeToggle(list.role, list.who) ? <ScopeToggle value={list.scope} onChange={list.setScope} side={list.who} role={list.role} /> : null;

/**
 * The tabs (Projects first and the default, Waiting on me with its count in red, then Waiting on Sales / Ops and
 * Archived), a Lead's Mine / Team toggle, the Manager's team select, then
 * the rows under their group headings and the reminders box. `q` is the search box text (client, project, profile),
 * matched on the server. `onOpen` gets the row; the thread opens on its message when it has one. A page that shows
 * the filters and the toggle in its own header passes its `list` and `controls={false}`.
 */
export function MyTicketsList({
  selected,
  meId,
  side,
  q = '',
  list: given,
  controls = true,
  onOpen,
}: {
  selected: string | null;
  meId?: string;
  side?: TicketSide | null;
  q?: string;
  list?: TicketListState;
  /** False when the page header already shows the filter row and the Lead toggle. */
  controls?: boolean;
  onOpen: (r: MyTicketRow) => void;
}) {
  const own = useTicketList({ side, q, enabled: !given });
  const list = given ?? own;
  const { query, data, role, who, filter, teamId, setTeamId } = list;
  const now = useNow();
  const teams = data?.teams ?? [];
  const groups = data ? groupRows(data.rows, filter) : [];
  return (
    <section aria-label="My tickets" data-my-ticket-list className="flex flex-col gap-3 px-4 pb-4">
      {controls && (
        <div className="flex items-center gap-2">
          <div className="min-w-0 flex-1">
            <TicketFilterRow list={list} />
          </div>
          <TicketScopeToggle list={list} />
        </div>
      )}
      {!controls && role === 'MANAGER' && teams.length > 1 && !given && (
        <div>
          <TeamPicker teams={teams} value={teamId ?? null} onChange={setTeamId} />
        </div>
      )}
      {query.isLoading ? (
        <p className="py-2 text-center text-[13px] text-ink-2">Loading…</p>
      ) : !data ? (
        <p role="alert" className="py-2 text-center text-[13px] text-ink-2">
          The tickets could not be loaded.{' '}
          <button type="button" onClick={() => void query.refetch()} className="underline">
            Retry
          </button>
        </p>
      ) : groups.length === 0 ? (
        <p className="py-2 text-center text-[13px] text-ink-2">{list.q ? 'No thread matches the search.' : filterEmpty(filter, who)}</p>
      ) : (
        groups.map((g) => (
          <div key={g.group} data-ticket-group={g.group} className="flex flex-col gap-2">
            <h3 className={cn('flex items-center gap-2 text-[11px] font-semibold', HEAD_INK[g.group])}>
              <span aria-hidden className={cn('h-1.5 w-1.5 rounded-full', DOT[g.group])} />
              {groupHeading(g.group, data?.total ?? g.rows.length, who)}
            </h3>
            <ul className="flex flex-col gap-2">
              {g.rows.map((r) => (
                <TicketRow key={r.id} row={r} role={role} selected={selected === r.projectId} meId={meId} now={now} onOpen={onOpen} filter={filter} />
              ))}
            </ul>
          </div>
        ))
      )}
      {data && (
        <ListFooter
          hasMore={!!query.hasNextPage}
          loading={query.isFetchingNextPage}
          failed={query.isFetchNextPageError}
          onMore={() => void query.fetchNextPage()}
        />
      )}
      {data && (
        <div data-reminders className="rounded-lg border border-dashed border-ink-3/40 px-3 py-2 text-[12px] text-ink-2">
          <p className="text-[11px] font-semibold text-ink-2">REMINDERS — NOT TICKETS</p>
          <p>{remindersText(data.remindersToday ?? 0, who)}</p>
        </div>
      )}
    </section>
  );
}
