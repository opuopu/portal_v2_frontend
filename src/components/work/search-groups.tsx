'use client';

import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { shiftError, useShiftActions } from '@/lib/shifts';
import { Dialog } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { rowFullName, rowTitle } from '@/lib/work/sidebar';
import { cn } from '@/lib/utils';
import {
  GROUP_LABEL,
  GROUP_ORDER,
  SEARCH_TEXT,
  askSalesError,
  groupsPath,
  heldByMark,
  heldLineText,
  holderTipText,
  nothingFoundText,
  nowHoldText,
  searchError,
  takeOverBody,
  takeOverTitle,
  type GroupKey,
  type Holding,
  type SearchGroup,
  type SearchGroups as SearchGroupsData,
  type SearchKamRow,
  type SearchProjectRow,
} from '@/lib/work/search-groups';
import type { ProjectView } from '@/lib/work/v2';

// T-285 (ADR 0060 §3.2, §5.3): grouped search results, Ask Sales to add, and the held-by line of a project.
// holder.changed events arrive with T-282; until then these refetch on window focus and after each action.

const FIELD =
  'w-full rounded-lg border border-input bg-background px-3 py-2 text-sm text-ink placeholder:text-ink-3 focus-visible:border-brand focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-accent-bar/35';

type Notify = (t: { text: string; error?: boolean }) => void;
type More = { rows: unknown[]; nextCursor: string | null; hasMore: boolean };

/**
 * The results of the search box, in groups: My projects, My team, Closed, From KAM. The server leaves out the groups
 * that do not apply to the person; a group with no rows is not shown. Every row opens with one click.
 */
export function SearchGroups({
  term,
  who,
  selected,
  onOpen,
  onKam,
  onMaintenance,
  notify,
  only,
}: {
  /** The text searched for (already trimmed and paused). */
  term: string;
  /** Words the "nothing found" state: SALES may create a maintenance project, OPS may ask Sales to add. */
  who: 'SALES' | 'OPS' | null;
  selected: string | null;
  onOpen: (p: SearchProjectRow) => void;
  /** A From KAM row: opens the import cards for that client. */
  onKam: (row: SearchKamRow) => void;
  onMaintenance: () => void;
  notify: Notify;
  /**
   * Shows only these groups, under another list (Sales on My tickets: the ticket list answers the typed text, these
   * groups add what it cannot hold). Searching and nothing found then show nothing, so the list above speaks alone.
   */
  only?: GroupKey[];
}) {
  const q = useQuery({
    queryKey: ['work', 'search-groups', term],
    queryFn: ({ signal }) => api.request<SearchGroupsData>(groupsPath(term), { signal }),
    enabled: term.length > 0,
    staleTime: 0,
    refetchOnWindowFocus: true,
    retry: false,
  });
  // "Show more" pages, kept per group until the first page is loaded again.
  const stamp = `${term}:${q.dataUpdatedAt}`;
  const [more, setMore] = useState<{ stamp: string; by: Partial<Record<GroupKey, More>> }>({ stamp, by: {} });
  const by = more.stamp === stamp ? more.by : {};
  const [busy, setBusy] = useState<GroupKey | null>(null);
  const [moreError, setMoreError] = useState('');
  const [asking, setAsking] = useState(false);

  const showMore = async (g: SearchGroup) => {
    const cursor = by[g.key]?.nextCursor ?? g.nextCursor;
    if (!cursor || busy) return;
    setBusy(g.key);
    setMoreError('');
    try {
      const r = await api.request<SearchGroupsData>(groupsPath(term, g.key, cursor));
      const page = r.groups.find((x) => x.key === g.key);
      setMore((m) => {
        const cur = m.stamp === stamp ? m.by : {};
        const before = cur[g.key]?.rows ?? [];
        return { stamp, by: { ...cur, [g.key]: { rows: [...before, ...(page?.rows ?? [])], nextCursor: page?.nextCursor ?? null, hasMore: page?.hasMore ?? false } } };
      });
    } catch (e) {
      setMoreError(searchError(e));
    } finally {
      setBusy(null);
    }
  };

  if (only && (q.isPending || (q.isError && !q.data))) return null;
  if (q.isPending) return <p className="px-4 py-8 text-center text-sm text-ink-2">Searching…</p>;
  if (q.isError && !q.data)
    return (
      <p role="alert" className="px-4 py-8 text-center text-sm text-ink-2">
        {searchError(q.error)}
      </p>
    );

  const groups = GROUP_ORDER.filter((k) => !only || only.includes(k))
    .map((k) => (q.data?.groups ?? []).find((g) => g.key === k))
    .filter((g): g is SearchGroup => !!g && g.rows.length > 0);

  if (only && groups.length === 0) return null;

  if (groups.length === 0)
    return (
      <div className="flex flex-col items-center gap-3 px-4 py-8 text-center text-sm text-ink-2">
        <p>{nothingFoundText(term, who)}</p>
        {who === 'SALES' && (
          <Button type="button" variant="outline" size="sm" onClick={onMaintenance}>
            {SEARCH_TEXT.createMaintenance}
          </Button>
        )}
        {who === 'OPS' && (
          <Button type="button" variant="outline" size="sm" onClick={() => setAsking(true)}>
            {SEARCH_TEXT.askSales}
          </Button>
        )}
        {asking && (
          <AskSalesDialog
            client={term}
            onClose={() => setAsking(false)}
            onDone={(text) => {
              setAsking(false);
              notify({ text });
            }}
          />
        )}
      </div>
    );

  return (
    <div>
      {groups.map((g) => {
        const extra = by[g.key];
        const hasMore = extra ? extra.hasMore : g.hasMore;
        const label = GROUP_LABEL[g.key];
        return (
          <section key={g.key} aria-label={label}>
            <h3 className="bg-subtle px-4 py-1 text-xs font-semibold text-ink-2">{label}</h3>
            <ul>
              {g.key === 'kam'
                ? [...g.rows, ...((extra?.rows ?? []) as SearchKamRow[])].map((r) => (
                    <li key={r.projectKey}>
                      <button type="button" onClick={() => onKam(r)} className="flex w-full flex-col border-b border-line px-4 py-2.5 text-left hover:bg-surface">
                        <span className="truncate text-sm font-semibold text-ink">
                          {r.clientUserId} | {r.profileName}
                        </span>
                        <span className="truncate text-sm text-ink-2">{r.orderNumbers.length > 0 ? r.orderNumbers.map((o) => `#${o}`).join(', ') : 'In the KAM sheet'}</span>
                      </button>
                    </li>
                  ))
                : [...g.rows, ...((extra?.rows ?? []) as SearchProjectRow[])].map((r) => (
                    <li key={r.id}>
                      <button
                        type="button"
                        onClick={() => onOpen(r)}
                        className={cn('flex w-full flex-col border-b border-line px-4 py-2.5 text-left hover:bg-surface', selected === r.id && 'bg-brand-soft')}
                      >
                        <span title={rowFullName(r)} className="truncate text-sm font-semibold text-ink">
                          {rowTitle(r)}
                        </span>
                        <span className="flex items-center gap-2 text-sm text-ink-2">
                          <span className="min-w-0 flex-1 truncate">
                            {g.key === 'team' ? heldByMark(r.heldBy) : g.key === 'closed' ? SEARCH_TEXT.closedNote : (r.orderNumber ?? '')}
                          </span>
                          <span className="max-w-[40%] shrink-0 truncate text-xs text-ink-3">{r.operationTeam ?? 'No team yet'}</span>
                        </span>
                      </button>
                    </li>
                  ))}
            </ul>
            {hasMore && (
              <button
                type="button"
                disabled={busy === g.key}
                onClick={() => void showMore(g)}
                aria-label={`${SEARCH_TEXT.showMore}: ${label}`}
                className="w-full border-b border-line px-4 py-2 text-left text-sm font-semibold text-brand hover:bg-surface disabled:text-ink-3"
              >
                {busy === g.key ? 'Loading…' : SEARCH_TEXT.showMore}
              </button>
            )}
          </section>
        );
      })}
      {moreError && (
        <p role="alert" className="px-4 py-2 text-sm text-chip-danger-ink">
          {moreError}
        </p>
      )}
    </div>
  );
}

type ProfileOpt = { id: string; name: string };

/** Ops, nothing found: ask the Sales Lead of the profile's team to add the client. */
export function AskSalesDialog({ client, onClose, onDone }: { client: string; onClose: () => void; onDone: (text: string) => void }) {
  const profiles = useQuery({ queryKey: ['profiles', 'active'], queryFn: () => api.request<ProfileOpt[]>('/profiles'), staleTime: 60_000, retry: false });
  const [clientUserId, setClientUserId] = useState(client);
  const [profileId, setProfileId] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    const id = clientUserId.trim();
    if (!id) return setError(SEARCH_TEXT.needClient);
    if (!profileId) return setError(SEARCH_TEXT.needProfile);
    setBusy(true);
    setError('');
    try {
      await api.request('/work/search/ask-sales', { method: 'POST', body: { clientUserId: id, profileId } });
      onDone(SEARCH_TEXT.asked);
    } catch (err) {
      setError(askSalesError(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog title={SEARCH_TEXT.askSales} onClose={onClose}>
      <form onSubmit={(e) => void send(e)} className="flex flex-col gap-3 text-left text-sm text-ink" noValidate>
        <div className="flex flex-col gap-1">
          <label htmlFor="ask-client">Client User ID</label>
          <input id="ask-client" className={FIELD} autoComplete="off" maxLength={200} value={clientUserId} onChange={(e) => setClientUserId(e.target.value)} />
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor="ask-profile">Profile</label>
          <select id="ask-profile" className={FIELD} value={profileId} onChange={(e) => setProfileId(e.target.value)}>
            <option value="">{profiles.isPending ? 'Loading…' : 'Choose a profile'}</option>
            {(Array.isArray(profiles.data) ? profiles.data : []).map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </div>
        {profiles.isError && (
          <p role="alert" className="text-sm text-chip-danger-ink">
            Could not load this page. Reload to try again.
          </p>
        )}
        {error && (
          <p role="alert" className="text-sm text-chip-danger-ink">
            {error}
          </p>
        )}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" disabled={busy}>
            {busy ? 'Sending…' : SEARCH_TEXT.askSales}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

/** The live holder of a project's Sales profile, and taking it over. */
function useHeldBy(projectId: string, initial: Holding | null | undefined, notify: Notify, onError?: (text: string) => void) {
  const qc = useQueryClient();
  const { takeOver } = useShiftActions();
  const [confirm, setConfirm] = useState(false);
  const [error, setError] = useState('');
  // Its own light reader of the project head, so the line follows the holder on window focus and after actions
  // without moving the thread. peek=1 marks nothing read.
  const q = useQuery({
    queryKey: ['work', 'project', projectId, 'holding'],
    queryFn: async () => (await api.request<ProjectView>(`/work/projects/${projectId}?peek=1`)).holding ?? null,
    initialData: initial ?? null,
    staleTime: 30_000,
    refetchOnWindowFocus: true,
    retry: false,
  });
  const h = q.data;
  const run = () => {
    if (!h) return;
    setError('');
    takeOver.mutate(h.profileId, {
      onSuccess: () => {
        setConfirm(false);
        const mine: Holding = { ...h, youHold: true, canTakeOver: false, canTakeProfile: false };
        qc.setQueryData<Holding | null>(['work', 'project', projectId, 'holding'], mine);
        notify({ text: nowHoldText(h.profileName) });
      },
      onError: (e) => {
        setConfirm(false);
        setError(shiftError(e));
        onError?.(shiftError(e));
      },
    });
  };

  return { h, run, confirm, setConfirm, error, pending: takeOver.isPending };
}

/**
 * The one line at the top of a team project the person does not hold. Sales members of the profile's team get
 * Take over (with a confirm) or, when nobody holds it, Take profile. Posting stays possible.
 */
export function HeldByLine({ projectId, initial, notify }: { projectId: string; initial: Holding | null | undefined; notify: Notify }) {
  const { h, run, confirm, setConfirm, error, pending } = useHeldBy(projectId, initial, notify);
  if (!h || h.youHold) return null;

  return (
    <div className="shrink-0 border-b border-line bg-brand-soft px-5 py-2 text-sm text-ink">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <p role="status" className="min-w-0 flex-1">
          {heldLineText(h)}
        </p>
        {h.holder && h.canTakeOver && (
          <Button type="button" variant="outline" size="sm" disabled={pending} onClick={() => setConfirm(true)}>
            {SEARCH_TEXT.takeOver}
          </Button>
        )}
        {!h.holder && h.canTakeProfile && (
          <Button type="button" variant="outline" size="sm" disabled={pending} onClick={run}>
            {SEARCH_TEXT.takeProfile}
          </Button>
        )}
      </div>
      {error && (
        <p role="alert" className="mt-1 text-chip-danger-ink">
          {error}
        </p>
      )}
      {confirm && h.holder && (
        <Dialog title={takeOverTitle(h.profileName)} onClose={() => setConfirm(false)}>
          <p className="text-sm text-ink-2">{takeOverBody(h.holder.name)}</p>
          <div className="mt-4 flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setConfirm(false)}>
              Cancel
            </Button>
            <Button type="button" disabled={pending} onClick={run}>
              {SEARCH_TEXT.takeOver}
            </Button>
          </div>
        </Dialog>
      )}
    </div>
  );
}

/**
 * The chat header's form of the line above: a small pill with the holder. It stays on my own profile too. Take over
 * and Take profile sit beside it for those who may.
 */
export function HolderPill({ projectId, initial, notify }: { projectId: string; initial: Holding | null | undefined; notify: Notify }) {
  const { h, run, confirm, setConfirm, pending } = useHeldBy(projectId, initial, notify, (text) => notify({ text, error: true }));
  if (!h) return null;
  const tip = holderTipText(h);
  const action = !h.youHold && (h.holder ? h.canTakeOver : h.canTakeProfile);
  return (
    <div data-holder-pill className="ml-auto flex min-w-0 items-center justify-end gap-2 max-[700px]:order-last max-[700px]:basis-full">
      <span
        role="status"
        title={tip}
        aria-label={tip}
        className={cn('inline-flex h-7 min-w-0 items-center gap-1.5 rounded-full border px-2.5 text-[13px]', h.holder ? 'border-done-tint bg-brand-soft text-ink' : 'border-line bg-subtle text-ink-2')}
      >
        {/* 2026-12-30: a live dot that keeps pulsing while someone holds the profile (off with reduced motion). */}
        {h.holder ? (
          <span aria-hidden data-live-dot className="relative flex h-2 w-2 shrink-0">
            <span className="absolute inline-flex h-full w-full rounded-full bg-done opacity-60 motion-safe:animate-ping" />
            <span className="relative inline-flex h-2 w-2 rounded-full bg-done" />
          </span>
        ) : (
          <span aria-hidden className="h-2 w-2 shrink-0 rounded-full bg-[var(--nobody-line)]" />
        )}
        {h.holder ? (
          <span className="truncate">
            Sales · <b className="font-semibold">{h.holder.name}</b>
          </span>
        ) : (
          <span className="truncate">No holder</span>
        )}
      </span>
      {action && (
        <Button size="sm" variant="ghost" className="shrink-0 max-[700px]:h-10" disabled={pending} onClick={() => (h.holder ? setConfirm(true) : run())}>
          {pending ? 'Taking…' : h.holder ? SEARCH_TEXT.takeOver : SEARCH_TEXT.takeProfile}
        </Button>
      )}
      {confirm && h.holder && (
        <Dialog title={takeOverTitle(h.profileName)} onClose={() => setConfirm(false)}>
          <p className="text-sm text-ink-2">{takeOverBody(h.holder.name)}</p>
          <div className="mt-4 flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setConfirm(false)}>
              Cancel
            </Button>
            <Button type="button" disabled={pending} onClick={run}>
              {SEARCH_TEXT.takeOver}
            </Button>
          </div>
        </Dialog>
      )}
    </div>
  );
}

/**
 * T-320: for the Operation side, who holds the project's Sales profile right now, as one small chip in the project
 * header: a green dot and "Sales: <name>", or an amber dot and "Sales: nobody holding". Shares the held-by line's
 * query and asks again every 30 seconds and on window focus, so it follows a take over or a release.
 */
export function HolderChip({ projectId, initial }: { projectId: string; initial: Holding | null | undefined }) {
  const q = useQuery({
    queryKey: ['work', 'project', projectId, 'holding'],
    queryFn: async () => (await api.request<ProjectView>(`/work/projects/${projectId}?peek=1`)).holding ?? null,
    initialData: initial ?? null,
    staleTime: 30_000,
    refetchInterval: 30_000,
    refetchOnWindowFocus: true,
    retry: false,
  });
  const h = q.data;
  if (!h) return null;
  return (
    <span
      role="status"
      data-holder-chip
      title={heldLineText(h)}
      className="inline-flex h-6 max-w-[260px] shrink-0 items-center gap-1.5 self-center rounded-full border border-line bg-paper px-2 text-xs text-ink"
    >
      <span aria-hidden className={cn('h-2 w-2 shrink-0 rounded-full', h.holder ? 'bg-accent' : 'bg-chip-warn-ink')} />
      <span className="truncate">{h.holder ? `Sales: ${h.holder.name}` : 'Sales: nobody holding'}</span>
    </span>
  );
}
