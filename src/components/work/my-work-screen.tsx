'use client';

import { BrowserNotifyPrompt } from '@/components/notifications/browser-notify-prompt';
import { useCallback, useEffect, useRef, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient, type InfiniteData } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { useSession } from '@/lib/auth/session';
import { MyTicketCount } from '@/components/work/ticket-card';
import { TEXT as SHIFT_TEXT, useShiftStatus } from '@/lib/shifts';
import { cn } from '@/lib/utils';
import { ListHeader, ListSkeleton, MutedProjects, OpenProjectList, ProjectList, type TabKey } from '@/components/work/work-list';
import { FilterChips, FilterPopover, SortMenu } from '@/components/work/work-filters';
import { QUICK_LABEL, buildChips, useOpenSort, useQuickFilters } from '@/lib/work/quick-filters';
import { SIDEBAR_DEFAULT, SIDEBAR_MAX, SIDEBAR_MIN, clampWidth, readWidth, writeWidth } from '@/lib/work/sidebar';
import { useIsSuperAdmin, useSyncStatus } from '@/components/work/kam-parts';
import { useWorkFilters } from '@/lib/work/filters';
import { projectsUpdatedText, useWorkUpdates } from '@/lib/work/updates';
import { fetchPage, fetchSince, mergeSince, onListSync, type Page } from '@/lib/work/paging';
import { ListFooter } from '@/components/work/list-footer';
import { SearchGroups } from '@/components/work/search-groups';
import { readRecent, recordRecent, type RecentProject } from '@/lib/work/recent';
import { MaintenanceForm } from '@/components/work/maintenance-form';
import { KamImportDialog, SYNC_STATUS_QUERY_KEY, SyncStatusNow } from '@/components/work/kam-import';
import { RowMenu, type MenuItem } from '@/components/ui/menu';
import type { SyncStatus } from '@/lib/sync/types';
import { KAM_TEXT, statusDoneText, statusLabel, type SyncStatusNowResult } from '@/lib/work/kam-import';
import { SEARCH_PAUSE_MS } from '@/components/work/work-search';
import { mergeOwn } from '@/lib/work/history';
import { useMutedProjects } from '@/lib/work/mutes';
import { Button } from '@/components/ui/button';
import { ProjectPane, projectKey, type Notify } from '@/components/work/work-project';
import { MyTicketsList, TicketFilterRow, TicketScopeToggle, useTicketList } from '@/components/work/my-tickets-list';
import { MY_TICKET_LIST_KEY, ticketRowTitle, type MyTicketRow } from '@/lib/work/ops-thread';
import {
  COUNTS_KEY,
  SIDE_NAME,
  TAB_COUNTS_KEY,
  type TabCounts,
  SYNC_STATUS_KEY,
  UNDO_MS,
  syncedLabel,
  projectName,
  type ListRow,
  type OpenProjectRow,
  type ProjectHead,
  type ProjectView,
  type Side,
} from '@/lib/work/v2';

/**
 * T-323, T-333: an Operation or Sales user's My Work is "My tickets": one list of threads, waiting first. Operation
 * has no other tab; Sales keeps WIP, Maintenance and Delivered next to it.
 */
export const TICKETS_TEXT = {
  title: 'My tickets',
  subtitle: 'Your projects · waiting first',
} as const;

type ToastItem = {
  key: number;
  text: string;
  undoItemId?: string;
  error?: boolean;
};

/**
 * My Work v2 (ADR 0033): the project list on the left, one project's history on the right.
 * `side` is the person's own side from the inbox probe (null for a Viewer or Super Admin); it only words the empty state.
 * The lists load once and change only on "Refresh all", so rows do not move under the cursor.
 */
export function MyWorkScreen({
  side,
  initialProject = null,
  initialItem = null,
  initialProfile = null,
  deskCards = null,
}: {
  side: Side | null;
  /** T-320: the Sales desk counters, shown above the list only while no project is open. */
  deskCards?: React.ReactNode;
  /** From ?project=<id>: open this project first. */
  initialProject?: string | null;
  /** From ?item=<id> (a notification link): scroll to this item and outline it. */
  initialItem?: string | null;
  /** T-334: a profile id from the Live profiles board (/my-work?profile=): the list starts filtered to it. */
  initialProfile?: string | null;
}) {
  const qc = useQueryClient();
  const { user } = useSession();
  // T-283: a Sales member who is not on shift holds no profiles, so the list says why it is empty.
  const shiftStatus = useShiftStatus();
  // T-323: no list switch for Operation, so the list stays on Open; a linked project still opens in the pane.
  // T-333: the Open tab of Operation and Sales is the one My tickets list.
  const tickets = side === 'OPERATION' || side === 'SALES';
  const [tab, setTab] = useState<TabKey>('OPEN');
  const ticketView = tickets && tab === 'OPEN';
  const [search, setSearch] = useState('');
  const [term, setTerm] = useState('');
  const [selected, setSelected] = useState<string | null>(initialProject);
  const [sort, setSort] = useOpenSort(user?.id);
  const quick = useQuickFilters(user?.id);
  const mutedIds = new Set(useMutedProjects().data ?? []);
  // "<n> projects updated · Refresh": other projects that changed; the open one updates live on the right.
  const updates = useWorkUpdates(selected);
  // Recent projects for this person, loaded when the user is known (state adjusted during render, not in an effect).
  const [recent, setRecent] = useState<RecentProject[]>([]);
  const [recentFor, setRecentFor] = useState<string | null>(null);
  if ((user?.id ?? '') !== recentFor) {
    setRecentFor(user?.id ?? '');
    setRecent(readRecent(user?.id));
  }
  const superAdmin = useIsSuperAdmin();
  const syncStatus = useSyncStatus();
  const f = useWorkFilters('mywork', undefined, initialProfile ? [initialProfile] : undefined);
  const [focus, setFocus] = useState<string | null>(initialItem);
  // A notification clicked while My Work is open changes the URL: follow it (state adjusted during render).
  const [linked, setLinked] = useState(`${initialProject ?? ''}:${initialItem ?? ''}`);
  const linkKey = `${initialProject ?? ''}:${initialItem ?? ''}`;
  if (linked !== linkKey) {
    setLinked(linkKey);
    if (initialProject) {
      setSelected(initialProject);
      setFocus(initialItem);
    }
  }
  const [adding, setAdding] = useState(false);
  const [importing, setImporting] = useState(false);
  // T-285: a From KAM search result opens the import cards of that client.
  const [importFor, setImportFor] = useState('');
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [offline, setOffline] = useState(() => typeof navigator !== 'undefined' && !navigator.onLine);
  const seq = useRef(0);
  // Sidebar width: 380 px by default, dragged between 320 and 520 px, remembered per user.
  const [width, setWidth] = useState(SIDEBAR_DEFAULT);
  const [widthFor, setWidthFor] = useState<string | null>(null);
  if ((user?.id ?? '') !== widthFor) {
    setWidthFor(user?.id ?? '');
    setWidth(readWidth(user?.id));
  }
  // T-333: the list's state lives here so its filter row and the Lead toggle sit in the header stack.
  const ticketList = useTicketList({ side, q: term, enabled: ticketView });
  // T-333: Sales on My tickets reaches Import from KAM, the status sync and the other lists through the "..." menu.
  const salesMenu = ticketView && side === 'SALES';
  const kamSync = useQuery({ queryKey: SYNC_STATUS_QUERY_KEY, queryFn: () => api.request<SyncStatus>('/sync/status'), enabled: salesMenu, retry: false, refetchInterval: 60_000 });
  const syncNow = useMutation({
    mutationFn: () => api.request<SyncStatusNowResult>('/sync/status-now', { method: 'POST', body: {} }),
    onSuccess: (r) => {
      notify({ text: statusDoneText(r.changed) });
      void qc.invalidateQueries({ queryKey: SYNC_STATUS_QUERY_KEY });
      if (r.changed > 0) for (const k of ['project', 'list', 'open-tab']) void qc.invalidateQueries({ queryKey: ['work', k] });
    },
    onError: (e) => notify({ text: e instanceof Error && e.message ? e.message : "Couldn't reach the server. Try again.", error: true }),
  });
  const startResize = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    const left = (e.currentTarget.parentElement as HTMLElement).getBoundingClientRect().left;
    let last = width;
    const move = (ev: PointerEvent) => {
      last = clampWidth(ev.clientX - left);
      setWidth(last);
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      writeWidth(user?.id, last);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };
  const keyResize = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const d = e.key === 'ArrowLeft' ? -16 : e.key === 'ArrowRight' ? 16 : 0;
    if (!d) return;
    e.preventDefault();
    const w = clampWidth(width + d);
    setWidth(w);
    writeWidth(user?.id, w);
  };

  useEffect(() => {
    const t = setTimeout(() => setTerm(search.trim()), SEARCH_PAUSE_MS);
    return () => clearTimeout(t);
  }, [search]);

  useEffect(() => {
    const on = () => setOffline(false);
    const off = () => setOffline(true);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    return () => {
      window.removeEventListener('online', on);
      window.removeEventListener('offline', off);
    };
  }, []);

  // Quick filters this person may use: Missing amount for Sales, No team assigned for Super Admin and Operation managers.
  const canMissing = side === 'SALES';
  const canNoTeam = superAdmin || (!!f.me.data?.isManager && f.me.data.sides.includes('OPERATION'));
  const showUnread = quick.has('unread');
  const showMissing = quick.has('missingAmount') && canMissing;
  const showNoTeam = quick.has('noTeam') && canNoTeam;
  const showMuted = quick.has('muted');
  const qsOf = (extra: Record<string, string>, withProfiles = true) => {
    // T-285: the search text no longer filters the tabs; its results show in groups in place of the list.
    const sp = new URLSearchParams(extra);
    f.apply(sp, withProfiles);
    if (showMissing) sp.set('missingAmount', '1');
    if (showNoTeam) sp.set('noTeam', '1');
    if (showUnread) sp.set('unread', '1');
    if (showMuted) sp.set('muted', '1');
    const s = sp.toString();
    return s ? `?${s}` : '';
  };
  // Every list waits for /work/me and the restored selection, so no unfiltered data flashes.
  // ADR 0041: every list loads 30 rows at a time. ADR 0056: the Open tab is one list, latest activity first.
  const filterKey = [f.teamKey, f.profileKey, showMissing, showNoTeam, showUnread, showMuted] as const;
  const openTabKey = ['work', 'open-tab', ...filterKey] as const;
  const listKey = ['work', 'list', tab, ...filterKey] as const;
  const openTab = useInfiniteQuery({
    queryKey: openTabKey,
    queryFn: ({ pageParam }) => fetchPage<OpenProjectRow>(`/work/open-projects${qsOf({})}`, pageParam),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    enabled: f.ready && !ticketView,
    staleTime: Infinity,
    refetchOnWindowFocus: false,
  });
  const list = useInfiniteQuery({
    queryKey: listKey,
    queryFn: ({ pageParam }) => fetchPage<ListRow>(`/work/projects${qsOf({ tab })}`, pageParam),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    enabled: f.ready && tab !== 'OPEN',
    staleTime: Infinity,
    refetchOnWindowFocus: false,
  });
  // Full totals for the tabs and "Showing X of Y" (Y: the same view without the profile filter, only while profiles are picked).
  const tabCounts = useQuery({
    queryKey: [...TAB_COUNTS_KEY, ...filterKey],
    queryFn: () => api.request<TabCounts>(`/work/tab-counts${qsOf({})}`),
    enabled: f.ready,
    staleTime: Infinity,
    refetchOnWindowFocus: false,
  });
  const openRows = (openTab.data?.pages ?? []).flatMap((pg) => pg.rows);
  const listRows = (list.data?.pages ?? []).flatMap((pg) => pg.rows);
  const countOf = (c: TabCounts | undefined, t: TabKey) => (c ? (t === 'OPEN' ? c.open : t === 'WIP' ? c.wip : t === 'MAINTENANCE' ? c.maintenance : c.delivered) : null);

  /**
   * ADR 0041: new or moved rows go to the top without reloading the list or moving the scroll. Asks each loaded
   * list for rows changed since its last answer and merges them in; the counts are refetched (cheap).
   */
  const syncLists = async () => {
    void qc.invalidateQueries({ queryKey: TAB_COUNTS_KEY });
    void qc.invalidateQueries({ queryKey: COUNTS_KEY });
    const merge = async <T extends { id: string }, P extends Page<T>>(key: readonly unknown[], paths: { path: string; pick: (pg: P) => boolean }[]) => {
      const data = qc.getQueryData<InfiniteData<P>>(key);
      const since = data?.pages[0]?.at;
      if (!data || !since) return;
      const results = await Promise.all(paths.map((x) => fetchSince<T>(x.path, since)));
      qc.setQueryData<InfiniteData<P>>(key, (cur) => {
        if (!cur) return cur;
        const pages = cur.pages.map((pg) => ({ ...pg }));
        paths.forEach((x, n) => {
          const idx = pages.map((pg, i) => (x.pick(pg) ? i : -1)).filter((i) => i >= 0);
          if (idx.length === 0) return;
          const merged = mergeSince(
            idx.map((i) => pages[i].rows as T[]),
            results[n].rows,
            results[n].changedIds,
          );
          idx.forEach((i, k) => (pages[i] = { ...pages[i], rows: merged[k] }));
        });
        const at = results
          .map((r) => r.at)
          .filter((x): x is string => !!x)
          .sort()[0];
        pages[0] = { ...pages[0], at: at ?? pages[0].at };
        return { ...cur, pages };
      });
    };
    try {
      await Promise.all([
        merge<OpenProjectRow, Page<OpenProjectRow>>(openTabKey, [{ path: `/work/open-projects${qsOf({})}`, pick: () => true }]),
        ...(tab !== 'OPEN' ? [merge<ListRow, Page<ListRow>>(listKey, [{ path: `/work/projects${qsOf({ tab })}`, pick: () => true }])] : []),
      ]);
    } catch {
      // The next Show or action tries again.
    }
  };
  const syncRef = useRef(syncLists);
  useEffect(() => {
    syncRef.current = syncLists;
  });
  useEffect(() => onListSync(() => void syncRef.current()), []);

  const notify: Notify = useCallback((t) => {
    const key = ++seq.current;
    setToasts((l) => [...l.slice(-2), { key, ...t }]);
    setTimeout(() => setToasts((l) => l.filter((x) => x.key !== key)), UNDO_MS);
  }, []);

  const undo = async (t: ToastItem) => {
    setToasts((l) => l.filter((x) => x.key !== t.key));
    try {
      const v = await api.request<ProjectView>(`/work/items/${t.undoItemId}/undo`, { method: 'POST', body: {} });
      if (selected) qc.setQueryData(projectKey(selected), mergeOwn(qc.getQueryData<ProjectView>(projectKey(selected)), v));
      notify({ text: 'Undone' });
    } catch {
      notify({ text: "Couldn't save. Try again.", error: true });
    }
  };

  // ADR 0058: the full sheet sync is gone (POST /work/sync removed). Refresh all reloads the saved lists only;
  // the sheet's status comes in through "Sync status now" and the status job.
  const refreshAll = () => {
    updates.clear();
    void qc.invalidateQueries({ queryKey: SYNC_STATUS_KEY });
    void qc.invalidateQueries({ queryKey: MY_TICKET_LIST_KEY });
    void qc.invalidateQueries({ queryKey: ['work', 'project'] });
    void qc.invalidateQueries({ queryKey: ['work', 'open-tab'] });
    void qc.invalidateQueries({ queryKey: ['work', 'list'] });
    void qc.invalidateQueries({ queryKey: TAB_COUNTS_KEY });
    void qc.invalidateQueries({ queryKey: COUNTS_KEY });
  };

  // The bar's Refresh: fetch the current tab and filters again so every change applies at once (closed rows leave
  // Open, new ones appear, the order updates). Until then no row moves or disappears under the cursor.
  const showUpdates = () => {
    updates.clear();
    void qc.invalidateQueries({ queryKey: MY_TICKET_LIST_KEY });
    void qc.invalidateQueries({ queryKey: ['work', 'open-tab'] });
    void qc.invalidateQueries({ queryKey: ['work', 'list'] });
    void qc.invalidateQueries({ queryKey: TAB_COUNTS_KEY });
    void qc.invalidateQueries({ queryKey: COUNTS_KEY });
  };
  // T-326: a ticket row opens its project on the ticket's message.
  const openTicket = (r: MyTicketRow) => {
    setSelected(r.projectId);
    setFocus(r.itemId);
    setRecent(recordRecent(user?.id, { id: r.projectId, name: r.projectName ?? ticketRowTitle(r) }));
  };
  const open = (p: ProjectHead, itemId: string | null = null) => {
    setSelected(p.id);
    setFocus(itemId);
    setRecent(recordRecent(user?.id, { id: p.id, name: projectName(p) }));
  };
  // ADR 0040: opening a project from the form creates nothing.
  const openById = (id: string, name: string) => {
    setAdding(false);
    setSelected(id);
    setFocus(null);
    setRecent(recordRecent(user?.id, { id, name }));
  };
  const created = (id: string) => {
    openById(id, 'Maintenance project');
    void syncLists();
  };
  // ADR 0058: toast, then open the new project when this person's teams can see it.
  const importedFromKam = (text: string, project: { id: string; name: string }, visible: boolean) => {
    setImporting(false);
    notify({ text });
    if (visible) openById(project.id, project.name);
    void syncLists();
  };

  // T-333: nothing is removed from Sales, only moved: the other lists, Import from KAM and the status sync.
  const salesMenuItems: MenuItem[] = [
    {
      label: KAM_TEXT.menu,
      onSelect: () => {
        setImportFor('');
        setImporting(true);
      },
    },
    ...(kamSync.data?.canSyncStatus
      ? [{ label: `Sync status now · ${statusLabel(kamSync.data.lastSyncAt).replace('Status last synced: ', 'last ')}`, onSelect: () => !syncNow.isPending && syncNow.mutate() }]
      : []),
    { label: 'Show WIP', onSelect: () => setTab('WIP') },
    { label: 'Show Maintenance', onSelect: () => setTab('MAINTENANCE') },
    { label: 'Show Delivered', onSelect: () => setTab('DELIVERED') },
  ];
  const quickOptions = (['unread', 'missingAmount', 'noTeam', 'muted'] as const)
    .filter((q) => q === 'unread' || q === 'muted' || (q === 'missingAmount' && canMissing) || (q === 'noTeam' && canNoTeam))
    .map((id) => ({ id, label: QUICK_LABEL[id] }));
  const activeQuick = quick.list.filter((q) => quickOptions.some((o) => o.id === q));
  const chips = buildChips({
    quick: activeQuick,
    onQuick: quick.remove,
    teams: f.teams.length > 1 ? f.teams : [],
    teamIds: f.teamIds,
    onTeams: f.setTeamIds,
    profiles: f.profiles,
    profileIds: f.profileIds,
    onProfiles: f.setProfileIds,
  });
  const clearFilters = () => {
    quick.clear();
    f.setTeamIds([]);
    f.setProfileIds([]);
  };
  const shownQuery = tab === 'OPEN' ? openTab : list;
  const loading = !f.ready || shownQuery.isLoading;
  const failed = shownQuery.isError && !shownQuery.data;

  return (
    <div className="flex h-[calc(100dvh-var(--shell-top))] min-h-[420px] flex-col bg-subtle text-ink">
      <BrowserNotifyPrompt />
      {offline && (
        <div role="status" className="shrink-0 bg-chip-warn-bg px-4 py-1 text-center text-[13px] text-ink">
          You&apos;re offline. Changes will send when you&apos;re back.
        </div>
      )}
      {!selected && deskCards}
      <div className="flex min-h-0 flex-1">
        <aside
          style={{ '--sidebar-w': `${width}px` } as React.CSSProperties}
          className={cn('relative min-h-0 w-full shrink-0 flex-col border-r border-line bg-paper min-[800px]:w-[var(--sidebar-w)]', selected ? 'hidden min-[800px]:flex' : 'flex')}
        >
          <div
            role="separator"
            aria-orientation="vertical"
            aria-label="Resize the project list"
            aria-valuemin={SIDEBAR_MIN}
            aria-valuemax={SIDEBAR_MAX}
            aria-valuenow={width}
            tabIndex={0}
            onPointerDown={startResize}
            onKeyDown={keyResize}
            className="absolute inset-y-0 -right-1 z-20 hidden w-2 cursor-col-resize hover:bg-brand/20 focus-visible:bg-brand/30 focus-visible:outline-none min-[800px]:block"
          />
          {/* T-301: my open tickets (and my team's, for a Lead), from /tickets/mine. */}
          {/* T-306: Sales reads the same counts on the Home card "Open tickets". */}
          {/* T-326: Operation reads the one ticket count on the filters of its list instead. */}
          {side !== 'SALES' && !tickets && <MyTicketCount className="px-4 pt-2" />}
          <ListHeader
            title={tickets ? TICKETS_TEXT.title : undefined}
            showTabs={side !== 'OPERATION' && !ticketView}
            teamName={ticketView ? TICKETS_TEXT.subtitle : side ? `${SIDE_NAME[side]} team` : 'All projects'}
            tab={tab}
            onTab={setTab}
            openCount={ticketView ? null : countOf(tabCounts.data, 'OPEN')}
            tabCounts={{
              OPEN: countOf(tabCounts.data, 'OPEN'),
              WIP: countOf(tabCounts.data, 'WIP'),
              MAINTENANCE: countOf(tabCounts.data, 'MAINTENANCE'),
              DELIVERED: countOf(tabCounts.data, 'DELIVERED'),
            }}
            search={search}
            onSearch={setSearch}
            // 2026-12-11: My tickets updates live and shows "N updated · Refresh"; it has no refresh button of its own.
            onRefresh={ticketView ? undefined : refreshAll}
            hasNews={updates.count > 0}
            refreshing={(openTab.isFetching && !openTab.isFetchingNextPage) || (list.isFetching && !list.isFetchingNextPage)}
            // T-326: My tickets has one sync indicator, the refresh icon; the last sync time is its tooltip.
            syncedText={tickets ? '' : syncedLabel(syncStatus.data?.lastSuccessAt)}
            refreshTitle={tickets ? syncedLabel(syncStatus.data?.lastSuccessAt) : undefined}
            filter={
              ticketView ? undefined : (
                <FilterPopover
                  count={chips.length}
                  quickOptions={quickOptions}
                  quick={quick.list}
                  onQuick={quick.toggle}
                  teams={f.teams}
                  teamIds={f.teamIds}
                  onTeams={f.setTeamIds}
                  profiles={f.profiles}
                  profileIds={f.profileIds}
                  onProfiles={f.setProfileIds}
                />
              )
            }
            sort={tab === 'OPEN' && f.multiTeam && !ticketView ? <SortMenu value={sort} onChange={setSort} /> : undefined}
            chips={ticketView ? undefined : <FilterChips chips={chips} onClear={clearFilters} />}
            titleExtra={ticketView ? <TicketScopeToggle list={ticketList} /> : undefined}
            belowSearch={ticketView ? <TicketFilterRow list={ticketList} /> : undefined}
            menu={
              salesMenu ? (
                <span className="flex items-center gap-1">
                  {/* E2E finding: Import from KAM was only in the "..." menu; Sales looks for "Add project". */}
                  <Button
                    type="button"
                    size="sm"
                    className="h-7 px-2.5 text-[12px]"
                    onClick={() => {
                      setImportFor('');
                      setImporting(true);
                    }}
                  >
                    Add project
                  </Button>
                  <RowMenu label="More list actions" items={salesMenuItems} />
                </span>
              ) : undefined
            }
            // T-333: on My tickets the typed text filters the list itself (client, project, profile); recent projects stay.
            suggest={{
              grouped: true,
              recent,
              onPick: (p) => {
                setSearch('');
                setSelected(p.id);
                setFocus(null);
                setRecent(recordRecent(user?.id, p));
              },
            }}
          />
          {(side === 'SALES' || superAdmin) && !ticketView && (
            <div className="flex shrink-0 flex-wrap items-center gap-1.5 border-b border-line px-4 py-2">
              <div role="group" aria-label="Add project" className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-7 px-2 text-[12px]"
                  onClick={() => {
                    setImportFor('');
                    setImporting(true);
                  }}
                >
                  {KAM_TEXT.menu}
                </Button>
                {tab === 'MAINTENANCE' && side === 'SALES' && (
                  <Button type="button" variant="outline" size="sm" onClick={() => setAdding(true)}>
                    Add maintenance project
                  </Button>
                )}
              </div>
              <SyncStatusNow notify={notify} compact />
            </div>
          )}
          {!(side === 'SALES' || superAdmin) && !tickets && <SyncStatusNow notify={notify} className="shrink-0 border-b border-line px-4 py-2" />}
          {updates.count > 0 && (
            <button
              type="button"
              onClick={showUpdates}
              className="flex w-full shrink-0 items-center justify-center gap-1.5 border-b border-line bg-brand-soft px-4 py-1.5 text-[13px] text-brand hover:bg-chip-done-bg focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-inset focus-visible:ring-accent-bar/35"
            >
              <span role="status">{projectsUpdatedText(updates.count)}</span>
              <span aria-hidden>·</span>
              <span className="inline-flex items-center gap-1 font-semibold">
                <RefreshCw aria-hidden className="h-3.5 w-3.5" />
                Refresh
              </span>
            </button>
          )}
          <MutedProjects.Provider value={mutedIds}>
            <div className="min-h-0 flex-1 overflow-y-auto">
              {ticketView ? (
                <>
                  <MyTicketsList selected={selected} meId={user?.id} list={ticketList} controls={false} onOpen={openTicket} />
                  {/* The typed text filters My tickets; for Sales the Closed and From KAM search groups stay under it
                      (T-285). The server keeps a member to the profiles they hold (T-334). */}
                  {term && side === 'SALES' && (
                    <SearchGroups
                      term={term}
                      who="SALES"
                      only={['closed', 'kam']}
                      selected={selected}
                      onOpen={(r) => open(r)}
                      onKam={(r) => {
                        setImportFor(r.clientUserId);
                        setImporting(true);
                      }}
                      onMaintenance={() => setAdding(true)}
                      notify={notify}
                    />
                  )}
                </>
              ) : term ? (
                <SearchGroups
                  term={term}
                  who={side === 'SALES' ? 'SALES' : side === 'OPERATION' && !f.me.data?.readOnly && !f.me.data?.sides.includes('SALES') ? 'OPS' : null}
                  selected={selected}
                  onOpen={(r) => open(r)}
                  onKam={(r) => {
                    setImportFor(r.clientUserId);
                    setImporting(true);
                  }}
                  onMaintenance={() => setAdding(true)}
                  notify={notify}
                />
              ) : loading ? (
                <ListSkeleton />
              ) : failed ? (
                <p className="px-4 py-8 text-center text-[14px] text-ink-2">The list could not be loaded. Use Refresh all.</p>
              ) : tab === 'OPEN' ? (
                <>
                  <OpenProjectList
                    rows={openRows}
                    selected={selected}
                    meId={user?.id}
                    byTeam={sort === 'team' && f.multiTeam}
                    onOpen={(r) => open(r)}
                    emptyText={shiftStatus === 'off' ? SHIFT_TEXT.noShiftList : shiftStatus === 'on' ? SHIFT_TEXT.nothingOpenList : undefined}
                  />
                  <ListFooter
                    hasMore={openTab.hasNextPage}
                    loading={openTab.isFetchingNextPage}
                    failed={openTab.isFetchNextPageError}
                    onMore={() => void openTab.fetchNextPage()}
                  />
                </>
              ) : (
                <>
                  <ProjectList
                    rows={listRows}
                    selected={selected}
                    meId={user?.id}
                    side={side}
                    onOpen={(r) => open(r)}
                    emptyText={shiftStatus === 'off' ? SHIFT_TEXT.noShiftList : undefined}
                  />
                  <ListFooter hasMore={list.hasNextPage} loading={list.isFetchingNextPage} failed={list.isFetchNextPageError} onMore={() => void list.fetchNextPage()} />
                </>
              )}
            </div>
          </MutedProjects.Provider>
        </aside>

        <section className={cn('min-w-0 flex-1 flex-col', selected ? 'flex' : 'hidden min-[800px]:flex')}>
          {selected ? (
            <ProjectPane key={selected} projectId={selected} focusId={focus} notify={notify} offline={offline} onBack={() => setSelected(null)} />
          ) : (
            <div className="flex flex-1 items-center justify-center bg-surface text-[14px] text-ink-2">Pick a project to see its history.</div>
          )}
        </section>
      </div>

      {importing && (
        <KamImportDialog
          initialQuery={importFor}
          onClose={() => setImporting(false)}
          onOpen={(id, name) => {
            setImporting(false);
            openById(id, name);
          }}
          onCreated={importedFromKam}
          canAddOrder={superAdmin || (side === 'SALES' && !f.me.data?.readOnly)}
          onOrderAdded={(text, project) => importedFromKam(text, project, true)}
          onMaintenance={
            side === 'SALES'
              ? () => {
                  setImporting(false);
                  setAdding(true);
                }
              : undefined
          }
        />
      )}
      {adding && <MaintenanceForm onClose={() => setAdding(false)} onOpen={openById} onCreated={created} />}
      <div aria-live="polite" className="pointer-events-none fixed inset-x-0 bottom-[84px] z-40 flex flex-col items-center gap-2">
        {toasts.map((t) => (
          <div
            key={t.key}
            role={t.error ? 'alert' : 'status'}
            className={cn('pointer-events-auto flex items-center gap-3 rounded-full px-4 py-2 text-[14px] text-white', t.error ? 'bg-chip-danger-ink' : 'bg-ink')}
          >
            {t.text}
            {t.undoItemId && (
              <button type="button" onClick={() => void undo(t)} className="font-bold underline">
                Undo
              </button>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
