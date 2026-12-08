'use client';

import { requestListSync, withParam } from '@/lib/work/paging';
import { onWorkNotice } from '@/lib/realtime/work-notice';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowDown, ArrowLeft, Bell, BellOff, Calendar, Flag } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useProjectMute } from '@/lib/work/mutes';
import { rowLetter } from '@/lib/work/sidebar';
import { Segmented } from '@/components/ui/controls';
import { Chip } from '@/components/ui/display';
import { ChangeTeamDialog, syncError } from '@/components/work/kam-parts';
import { api, ApiError } from '@/lib/api';
import { HeldByLine } from '@/components/work/search-groups';
import { SEARCH_TEXT } from '@/lib/work/search-groups';
import { cn } from '@/lib/utils';
import { Avatar, FullLog, History, PageButton, type BubbleActions } from '@/components/work/work-history';
import { mergeChanges, mergeOwn, mergePage, mergePosted, replaceWindow, type Changes, type HistoryPage, type PostReply } from '@/lib/work/history';
import { KAM_TEXT, type KamFillResult } from '@/lib/work/kam-import';
import { MeetingForm, RaiseIssueForm } from '@/components/work/work-dialogs';
import { BottomBar, PostPanel, filterFiles } from '@/components/work/work-composer';
import { OrderChips, OrderThread, OrderedHistory, OrdersSection } from '@/components/work/work-orders';
import { OpenTickets, TicketsProvider } from '@/components/work/ticket-card';
import { WorkStageSection } from '@/components/work/sales-desk';
import { ClientUpdatePanel } from '@/components/work/client-update-panel';
import { AskThreadPanel } from '@/components/ai/ask-thread';
import { DeliveryProofPanel } from '@/components/ai/delivery-proof';
import { orderTitle, ordersKey, waitingText, type OrdersView } from '@/lib/work/orders';
import {
  AMOUNT_HINT,
  COUNTS_KEY,
  KAM_LABEL,
  POLL_MS,
  SIDE_NAME,
  dateTime,
  otherSide,
  projectName,
  shortDate,
  toastFor,
  type Item,
  type MeetingPerson,
  type Phrases,
  type PostInput,
  type ProjectView,
} from '@/lib/work/v2';

export type Notify = (t: { text: string; undoItemId?: string; error?: boolean }) => void;

export const projectKey = (id: string) => ['work', 'project', id] as const;

function Skeleton() {
  return (
    <div aria-label="Loading" className="flex flex-col gap-3 p-4">
      <div className="h-16 w-[60%] animate-pulse rounded-xl bg-white/70" />
      <div className="ml-auto h-16 w-[50%] animate-pulse rounded-xl bg-white/70" />
      <div className="h-16 w-[55%] animate-pulse rounded-xl bg-white/70" />
    </div>
  );
}

const post = <T,>(path: string, body?: unknown) => api.request<T>(path, { method: 'POST', body: body ?? {} });

export function ProjectPane({
  projectId,
  focusId,
  notify,
  offline,
  onBack,
}: {
  projectId: string;
  focusId: string | null;
  notify: Notify;
  offline: boolean;
  onBack: () => void;
}) {
  const qc = useQueryClient();
  const key = projectKey(projectId);
  const q = useQuery({
    queryKey: key,
    queryFn: () => api.request<ProjectView>(`/work/projects/${projectId}`),
    staleTime: Infinity,
    refetchOnWindowFocus: false,
  });
  const phrases = useQuery({ queryKey: ['work', 'phrases'], queryFn: () => api.request<Phrases>('/work/quick-phrases'), staleTime: Infinity });
  const view = q.data;
  // T-272: the project's orders, for the chips, the title and the Orders list. Asked again when the thread moves on
  // (a new order or a KAM status change writes an event). A failure only hides the order parts.
  const ordersQ = useQuery({
    queryKey: [...ordersKey(projectId), view?.lastEventId ?? ''],
    queryFn: () => api.request<OrdersView>(`/work/projects/${projectId}/orders`),
    enabled: !!view,
    staleTime: Infinity,
    refetchOnWindowFocus: false,
    retry: false,
    placeholderData: (prev) => prev,
  });
  const currentOrderId = Array.isArray(ordersQ.data?.orders) ? ordersQ.data.orders.find((o) => o.isCurrent)?.id : undefined;
  const [pickedOrder, setPickedOrder] = useState<string | null>(null);
  const mute = useProjectMute(projectId);
  const [mode, setMode] = useState<'updates' | 'log'>('updates');
  const [panel, setPanel] = useState<File[] | null>(null);
  // New messages that arrived live while the person was scrolled up: the "↓ n new messages" button.
  const [unseen, setUnseen] = useState(0);
  const counted = useRef<Set<string>>(new Set());
  const atBottom = useRef(true);
  const forceBottom = useRef(false);
  const [pageState, setPageState] = useState<{ dir: 'older' | 'newer' | null; failed: 'older' | 'newer' | null }>({ dir: null, failed: null });
  const [busy, setBusy] = useState(false);
  const [dialog, setDialog] = useState<'issue' | 'meeting' | 'team' | null>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const lastId = useRef<string | null>(null);
  const anchor = useRef<{ height: number; top: number } | null>(null);
  const jumped = useRef<string | null>(null);
  const keepScroll = useRef(false);

  // A different project: start clean (state adjusted during render, not in an effect).
  const [shownProject, setShownProject] = useState(projectId);
  if (shownProject !== projectId) {
    setShownProject(projectId);
    setUnseen(0);
    setPanel(null);
    setMode('updates');
    setDialog(null);
    setPageState({ dir: null, failed: null });
    setPickedOrder(null);
  }

  // A different project: its counted messages and scroll state start clean too.
  useEffect(() => {
    counted.current = new Set();
    atBottom.current = true;
  }, [projectId]);

  const apply = useCallback(
    (next: ProjectView) => {
      qc.setQueryData(key, mergeOwn(qc.getQueryData<ProjectView>(key), next));
    },
    [qc, key],
  );
  const refetch = q.refetch;

  // Live: about once a minute, and at once on a live notification for this project (ADR 0037), new messages and
  // status changes are fetched and merged into the history like any chat. At the bottom the view follows them
  // (and they count as read while the tab is visible); scrolled up, the view stays and "↓ n new messages" shows.
  const knownId = view?.lastEventId;
  useEffect(() => {
    if (knownId === undefined) return;
    const check = async () => {
      if (!navigator.onLine) return;
      try {
        const cur = qc.getQueryData<ProjectView>(key);
        if (!cur) return;
        const following = atBottom.current && document.visibilityState === 'visible';
        const ch = await api.request<Changes>(withParam(`/work/projects/${projectId}/changes`, 'sinceEventId', cur.lastEventId) + (following ? '&read=1' : ''));
        const now = qc.getQueryData<ProjectView>(key) ?? cur;
        if (ch.items.length + ch.events.length + ch.removedItemIds.length === 0) return;
        // Each new message counts once, whatever repeats the socket, the poll or a reload send.
        const known = new Set(now.items.map((i) => i.id));
        const fresh = ch.items.filter((i) => !i.mine && !known.has(i.id) && !counted.current.has(i.id));
        // The scroll effect runs when the last item changes, so only a new item sets where it goes.
        const added = ch.items.some((i) => !known.has(i.id));
        if (added) {
          if (atBottom.current && !now.hasNewer) forceBottom.current = true;
          else keepScroll.current = true;
        }
        // Too much changed for one answer: load the latest page again.
        if (ch.hasMore) await refetch();
        else qc.setQueryData(key, mergeChanges(now, ch));
        if (!atBottom.current || now.hasNewer) {
          fresh.forEach((i) => counted.current.add(i.id));
          if (fresh.length) setUnseen((n) => n + fresh.length);
        }
      } catch {
        // The next poll tries again.
      }
    };
    const t = setInterval(() => {
      void check();
    }, POLL_MS);
    const off = onWorkNotice((id) => {
      if (id === null || id === projectId) void check();
    });
    return () => {
      clearInterval(t);
      off();
    };
  }, [knownId, projectId, qc, key, refetch]);

  // ADR 0037: opening the project (or the linked item) marks the caller's notifications about it read.
  useEffect(() => {
    let live = true;
    void api
      .request<{ count: number }>('/notifications/read-item', { method: 'POST', body: focusId ? { projectId, itemId: focusId } : { projectId } })
      .then((r) => {
        if (live && r && r.count > 0) void qc.invalidateQueries({ queryKey: ['notifications'] });
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [projectId, focusId, qc]);

  // Scroll: to the focused item when coming from the queue, otherwise to the latest.
  useEffect(() => {
    if (!view || mode !== 'updates') return;
    const last = view.items[view.items.length - 1]?.id ?? '';
    const there = !!focusId && view.items.some((i) => i.id === focusId);
    const marker = `${projectId}:${focusId ?? ''}:${there}:${last}`;
    if (lastId.current === marker) return;
    lastId.current = marker;
    if (keepScroll.current) {
      keepScroll.current = false;
      return;
    }
    // A live message while the person was at the bottom: follow it, even when the project was opened at an item.
    if (forceBottom.current) {
      forceBottom.current = false;
      if (scroller.current) scroller.current.scrollTop = scroller.current.scrollHeight;
      return;
    }
    const el = focusId ? document.getElementById(`item-${focusId}`) : null;
    if (el?.scrollIntoView) el.scrollIntoView({ block: 'center' });
    else if (scroller.current) scroller.current.scrollTop = scroller.current.scrollHeight;
  }, [view, focusId, projectId, mode]);

  // Jump: a linked item that is not in the loaded window is fetched with its neighbours (`around`).
  const hasView = !!view;
  const focusLoaded = !!view && !!focusId && view.items.some((i) => i.id === focusId);
  useEffect(() => {
    if (!hasView || !focusId || focusLoaded || jumped.current === `${projectId}:${focusId}`) return;
    jumped.current = `${projectId}:${focusId}`;
    let live = true;
    void api
      .request<HistoryPage>(withParam(`/work/projects/${projectId}/history`, 'around', focusId))
      .then((page) => {
        const cur = qc.getQueryData<ProjectView>(key);
        if (live && cur) qc.setQueryData(key, replaceWindow(cur, page));
      })
      .catch(() => undefined);
    return () => {
      live = false;
      jumped.current = null;
    };
  }, [hasView, focusId, focusLoaded, projectId, qc, key]);

  // Older messages are added above: the scroll position is kept by the height they add.
  useLayoutEffect(() => {
    const a = anchor.current;
    const el = scroller.current;
    if (!a || !el) return;
    anchor.current = null;
    el.scrollTop = a.top + (el.scrollHeight - a.height);
  }, [view?.items]);

  const loadPage = async (dir: 'older' | 'newer') => {
    const cur = qc.getQueryData<ProjectView>(key);
    const cursor = dir === 'older' ? cur?.olderCursor : cur?.newerCursor;
    if (!cur || !cursor || pageState.dir) return;
    setPageState({ dir, failed: null });
    try {
      const page = await api.request<HistoryPage>(withParam(`/work/projects/${projectId}/history`, dir === 'older' ? 'before' : 'after', cursor));
      const el = scroller.current;
      if (dir === 'older' && el) anchor.current = { height: el.scrollHeight, top: el.scrollTop };
      if (dir === 'newer') keepScroll.current = true;
      qc.setQueryData(key, mergePage(qc.getQueryData<ProjectView>(key) ?? cur, page, dir));
      setPageState({ dir: null, failed: null });
    } catch {
      setPageState({ dir: null, failed: dir });
    }
  };

  const fail = useCallback(() => notify({ text: "Couldn't save. Try again.", error: true }), [notify]);

  const patchItem = (itemId: string, patch: Partial<Item>) => {
    const cur = qc.getQueryData<ProjectView>(key);
    if (cur) qc.setQueryData(key, { ...cur, items: cur.items.map((i) => (i.id === itemId ? { ...i, ...patch } : i)) });
  };

  const actions: BubbleActions = {
    onStatus: (item, status, copied = false) => {
      const before = qc.getQueryData<ProjectView>(key);
      void (async () => {
        if (copied) {
          try {
            await navigator.clipboard.writeText(item.body);
          } catch {
            // The status still moves; the person can copy by hand.
          }
        }
        patchItem(item.id, { status, canSetStatus: true });
        try {
          apply(await post<ProjectView>(`/work/items/${item.id}/status`, { status, ...(copied ? { copied: true } : {}) }));
          notify({ text: toastFor(status, copied), undoItemId: item.id });
        } catch {
          if (before) qc.setQueryData(key, before);
          fail();
        }
      })();
    },
    onTakeOver: (item) => {
      void post<ProjectView>(`/work/items/${item.id}/take-over`).then((v) => {
        apply(v);
        notify({ text: 'Taken over' });
      }, fail);
    },
    onCancel: (item) => {
      void post<ProjectView>(`/work/items/${item.id}/cancel`).then((v) => {
        apply(v);
        notify({ text: 'Cancelled' });
      }, fail);
    },
  };

  // Show: ask for the changes again, this time marking the project read, and merge them in.
  const pull = async (read: boolean) => {
    const cur = qc.getQueryData<ProjectView>(key);
    if (!cur) {
      await q.refetch();
      return;
    }
    const ch = await api.request<Changes>(withParam(`/work/projects/${projectId}/changes`, 'sinceEventId', cur.lastEventId) + (read ? '&read=1' : ''));
    // Too much changed for one answer: load the latest page again.
    if (ch.hasMore) await q.refetch();
    else qc.setQueryData(key, mergeChanges(qc.getQueryData<ProjectView>(key) ?? cur, ch));
  };

  const toBottom = () => {
    const el = scroller.current;
    if (el) el.scrollTop = el.scrollHeight;
  };

  // "↓ n new messages": go to the newest (loading the latest page when the window is a jump away), mark read.
  const jumpToNewest = async () => {
    setUnseen(0);
    try {
      if (qc.getQueryData<ProjectView>(key)?.hasNewer) {
        forceBottom.current = true;
        await q.refetch();
      }
      toBottom();
      await pull(true);
    } catch {
      // The messages are on screen; marking read waits for the next look.
    }
  };

  // At the bottom (within 40px) the view follows new messages; reaching it clears the button and marks read.
  const onScroll = () => {
    const el = scroller.current;
    if (!el) return;
    const bottom = el.scrollHeight - el.scrollTop - el.clientHeight < 40;
    const was = atBottom.current;
    atBottom.current = bottom;
    if (bottom && !was && unseen > 0) {
      setUnseen(0);
      void pull(true).catch(() => undefined);
    }
  };

  // ADR 0054: a post answers with only what it wrote. A jumped window loads the latest page; a reopen brings the
  // header along with one `changes` call. Other header changes follow with the next live check.
  const applyPosted = async (r: PostReply) => {
    const cur = qc.getQueryData<ProjectView>(key);
    forceBottom.current = true;
    if (!cur || cur.hasNewer) {
      await q.refetch();
      return;
    }
    qc.setQueryData(key, mergePosted(cur, r));
    if (r.reopened) await pull(false).catch(() => undefined);
  };

  // T-308: who can see the project, for the Meeting's Who joins picker.
  const loadPeople = useCallback(() => api.request<MeetingPerson[]>(`/work/projects/${projectId}/people`), [projectId]);

  const send = async (input: PostInput) => {
    await applyPosted(await post<PostReply>(`/work/projects/${projectId}/items`, input));
    setPanel(null);
    if (view?.mySide) notify({ text: `Sent to ${SIDE_NAME[otherSide(view.mySide)]}` });
  };

  const run = async (path: string, body: unknown, text: string) => {
    setBusy(true);
    try {
      const r = await post<{ project: ProjectView } | ProjectView | PostReply>(path, body);
      if ('itemId' in r && 'reopened' in r) await applyPosted(r);
      else apply('mySide' in r ? r : (r as { project: ProjectView }).project);
      notify({ text });
    } catch {
      fail();
    } finally {
      setBusy(false);
    }
  };

  // ADR 0058: fill empty fields (mainly the Operation team) from the KAM sheet. The reply's message is shown as-is.
  const [kamFilling, setKamFilling] = useState(false);
  const kamFill = async () => {
    setKamFilling(true);
    try {
      const r = await post<KamFillResult>(`/work/projects/${projectId}/kam-fill`);
      notify({ text: r.message });
      if (r.filled.length > 0) {
        await pull(false).catch(() => undefined);
        requestListSync();
      }
    } catch (e) {
      notify({ text: syncError(e), error: true });
    } finally {
      setKamFilling(false);
    }
  };

  // ADR 0038: Close takes the project out of the Open tab for both sides. No confirm, no undo.
  const [closing, setClosing] = useState(false);
  const closeIt = async () => {
    setClosing(true);
    try {
      apply(await post<ProjectView>(`/work/projects/${projectId}/close`));
      notify({ text: 'Closed · it comes back to Open with the next message' });
      requestListSync();
    } catch {
      fail();
    } finally {
      setClosing(false);
    }
  };

  const mySide = view?.mySide ?? null;
  const mine = mySide ? (phrases.data?.[mySide] ?? []) : [];

  if (q.isLoading) return <div className="flex min-h-0 flex-1 flex-col bg-surface"><Skeleton /></div>;
  if (q.isError || !view)
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-3 bg-surface p-6 text-center text-[14px] text-ink-2">
        <p>{q.error instanceof ApiError && q.error.status === 404 ? SEARCH_TEXT.notFound : 'This project could not be loaded.'}</p>
        <button type="button" onClick={() => void q.refetch()} className="rounded-full border border-line bg-white px-4 py-2">
          Try again
        </button>
      </div>
    );

  const afterDialog = (text: string) => {
    setDialog(null);
    notify({ text });
    void pull(false).catch(() => undefined);
    void qc.invalidateQueries({ queryKey: COUNTS_KEY });
    void qc.invalidateQueries({ queryKey: ['work', 'issues'] });
    void qc.invalidateQueries({ queryKey: ['work', 'meetings'] });
  };

  const p = view.project;
  const ordersData = ordersQ.data && Array.isArray(ordersQ.data.orders) ? ordersQ.data : undefined;
  const orders = ordersData?.orders ?? [];
  // Chips only when there is more than one order; one order reads as before.
  const chips = orders.length > 1;
  const picked = chips ? (orders.find((o) => o.id === pickedOrder) ?? null) : null;
  const title = orderTitle(p, ordersData?.orders, projectName(p));
  const meta = [p.profileName, p.dueAt ? `Due ${shortDate(p.dueAt)}` : null].filter(Boolean).join(' · ');
  const empty = view.items.length === 0 && view.events.length === 0;

  return (
    <div
      className="flex min-h-0 min-w-0 flex-1 flex-col"
      onDragOver={(e) => {
        if (mySide && !panel && e.dataTransfer.types.includes('Files')) e.preventDefault();
      }}
      onDrop={(e) => {
        if (!mySide || panel) return;
        const { ok } = filterFiles(Array.from(e.dataTransfer.files));
        if (ok.length) {
          e.preventDefault();
          setPanel(ok);
        }
      }}
    >
      <header className="shrink-0 border-b border-line bg-paper px-5 py-3">
        {/* Line 1: avatar, title and small grey meta; the actions people use every day on the right. */}
        <div className="flex items-start gap-3">
          <button type="button" aria-label="Back to the list" onClick={onBack} className="mt-2 min-[800px]:hidden focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-accent-bar/35">
            <ArrowLeft aria-hidden className="h-5 w-5" />
          </button>
          <Avatar name={title} letter={rowLetter(p)} size={40} />
          <div className="min-w-0 flex-1">
            <h2 className="flex items-center gap-1.5 text-xl font-semibold leading-tight text-ink">
              <span className="truncate">{title}</span>
              {mute.muted && <BellOff aria-label="Notifications muted" role="img" className="h-4 w-4 shrink-0 text-ink-3" />}
            </h2>
            {meta && <p className="truncate text-xs text-ink-3">{meta}</p>}
          </div>
          <div className="flex shrink-0 flex-wrap items-center justify-end gap-1.5">
            {mySide === 'SALES' && (
              <>
                <Button type="button" variant="outline" size="sm" onClick={() => setDialog('meeting')}>
                  Schedule meeting
                </Button>
                <Button type="button" variant="outline" size="sm" onClick={() => setDialog('issue')}>
                  Raise issue
                </Button>
              </>
            )}
            {view.canKamFill && (
              <Button type="button" variant="outline" size="sm" disabled={kamFilling} onClick={() => void kamFill()} title="Fill empty fields from this month's KAM sheet">
                {KAM_TEXT.projectButton}
              </Button>
            )}
            {view.canClose && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={closing}
                onClick={() => void closeIt()}
                title="Take it out of the Open tab for both sides. The next message brings it back."
              >
                Close
              </Button>
            )}
            {mute.ready && (
              <Button type="button" variant="ghost" size="sm" disabled={mute.busy} aria-pressed={mute.muted} onClick={mute.toggle}>
                {mute.muted ? <BellOff aria-hidden className="h-4 w-4" /> : <Bell aria-hidden className="h-4 w-4" />}
                {mute.muted ? 'Unmute notifications' : 'Mute notifications'}
              </Button>
            )}
          </div>
        </div>

        {/* Line 2: small chips: teams, KAM status, sync, issue and meeting; the view switch on the right. */}
        <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-2">
          <div className="flex flex-wrap items-center gap-1.5" aria-label="Status">
            <Chip tone="neutral" className="h-6">
              <span title="Operation team">Operation · <span>{p.operationTeam ?? 'Not assigned yet'}</span></span>
            </Chip>
            {view.canChangeTeam && (
              <button type="button" onClick={() => setDialog('team')} className="text-xs text-ink-2 underline underline-offset-2 hover:text-ink focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-accent-bar/35">
                Change team
              </button>
            )}
            <Chip tone="neutral" className="h-6">
              <span title="From the KAM sheet">{KAM_LABEL[p.status] ?? p.status}</span>
            </Chip>
            {view.issueOpen && (
              <Chip tone="danger" className="h-6">
                <span className="inline-flex items-center gap-1">
                  <Flag aria-hidden className="h-3 w-3" />
                  Issue open
                </span>
              </Chip>
            )}
            {view.nextMeeting && (
              <Chip tone="ack" className="h-6">
                <span className="inline-flex items-center gap-1">
                  <Calendar aria-hidden className="h-3 w-3" />
                  Meeting {dateTime(view.nextMeeting.scheduledAt)}
                </span>
              </Chip>
            )}
          </div>
          <div className="ml-auto w-[200px] max-w-full">
            <Segmented
              label="View"
              value={mode}
              onChange={setMode}
              options={[
                { value: 'updates', label: 'Updates' },
                { value: 'log', label: 'Full log' },
              ]}
            />
          </div>
        </div>
        {p.amountMissing && mySide === 'SALES' && (
          <p className="mt-2 text-xs text-ink-2">
            <Chip tone="warn" className="mr-1.5">
              Amount missing in KAM sheet
            </Chip>
            {AMOUNT_HINT}
          </p>
        )}
        {mySide === 'SALES' &&
          (ordersData?.waiting ?? []).map((w) => (
            <p key={w.orderNumber} role="status" className="mt-2 rounded-lg border border-line bg-paper px-3 py-2 text-[13px] text-ink">
              {waitingText(w)}
            </p>
          ))}
        {chips && mode === 'updates' && <OrderChips orders={orders} value={picked?.id ?? null} onChange={setPickedOrder} />}
        {ordersData && <OrdersSection data={ordersData} />}
        <WorkStageSection projectId={projectId} />
        <OpenTickets projectId={projectId} />
      </header>
      {/* T-285: a team project this person does not hold says who holds it. */}
      <HeldByLine projectId={projectId} initial={view.holding} notify={notify} />

      <div
        ref={scroller}
        onScroll={onScroll}
        className="relative min-h-0 flex-1 overflow-y-auto bg-surface px-4 pb-4"
      >
        {mode === 'log' ? (
          <FullLog projectId={projectId} lastEventId={view.lastEventId} />
        ) : empty ? (
          <p className="py-10 text-center text-[14px] text-ink-2">{mySide ? 'No updates yet. Send the first one below.' : 'No updates yet.'}</p>
        ) : picked ? (
          <TicketsProvider projectId={projectId}>
            <OrderThread projectId={projectId} order={picked} view={view} focusId={focusId} actions={actions} />
          </TicketsProvider>
        ) : (
          <>
            {view.hasOlder && (
              <PageButton label="Load earlier messages" loading={pageState.dir === 'older'} failed={pageState.failed === 'older'} onClick={() => void loadPage('older')} />
            )}
            <TicketsProvider projectId={projectId}>
              {chips ? <OrderedHistory view={view} orders={orders} focusId={focusId} actions={actions} /> : <History view={view} focusId={focusId} actions={actions} />}
            </TicketsProvider>
            {view.hasNewer && (
              <PageButton label="Load newer messages" loading={pageState.dir === 'newer'} failed={pageState.failed === 'newer'} onClick={() => void loadPage('newer')} />
            )}
          </>
        )}
        {unseen > 0 && mode === 'updates' && (
          <div className="pointer-events-none sticky bottom-2 mt-3 flex justify-center">
            <button
              type="button"
              onClick={() => void jumpToNewest()}
              className="pointer-events-auto inline-flex items-center gap-1.5 rounded-full border border-line bg-paper px-3 py-1.5 text-[13px] font-medium text-brand hover:bg-surface focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-accent-bar/35"
            >
              <ArrowDown aria-hidden className="h-4 w-4" />
              {unseen} new {unseen === 1 ? 'message' : 'messages'}
            </button>
          </div>
        )}
      </div>

      {dialog === 'team' && (
        <ChangeTeamDialog
          projectId={projectId}
          currentId={p.operationTeamId}
          onClose={() => setDialog(null)}
          onDone={(r) => {
            setDialog(null);
            if (r.project) apply(r.project);
            else void pull(false).catch(() => undefined);
            notify({ text: `Team changed to ${r.teamName}` });
          }}
        />
      )}
      {dialog === 'issue' && <RaiseIssueForm projectId={projectId} projectName={title} onClose={() => setDialog(null)} onDone={() => afterDialog("Issue raised · it's on the Issues page")} />}
      {dialog === 'meeting' && <MeetingForm projectId={projectId} projectName={title} onClose={() => setDialog(null)} onDone={() => afterDialog('Meeting scheduled')} />}

      {mySide && (
        <div className="shrink-0 bg-surface">
          {mySide === 'SALES' && !panel && <ClientUpdatePanel projectId={projectId} />}
          {mySide === 'SALES' && !panel && !view.readOnly && currentOrderId && (
            <DeliveryProofPanel projectId={projectId} orderId={currentOrderId} />
          )}
          {!panel && <AskThreadPanel projectId={projectId} viewer={view.readOnly} projectKey={key} />}
          {panel ? (
            <div className="px-4 pb-3 pt-2">
              <PostPanel
                side={mySide}
                order={title}
                initialFiles={panel}
                onClose={() => setPanel(null)}
                onPost={send}
                loadPeople={loadPeople}
              />
            </div>
          ) : (
            <BottomBar
              side={mySide}
              phrases={mine}
              busy={busy || offline}
              onOpenPanel={() => setPanel([])}
              onRequest={() =>
                void run(`/work/projects/${projectId}/items`, { kind: mySide === 'OPERATION' ? 'ASK_FEEDBACK' : 'CLIENT_WANTS_UPDATE' }, `Sent to ${SIDE_NAME[otherSide(mySide)]}`)
              }
              onQuick={(i) => void run(`/work/projects/${projectId}/quick`, { phrase: i }, `Sent to ${SIDE_NAME[otherSide(mySide)]}`)}
            />
          )}
        </div>
      )}
    </div>
  );
}
