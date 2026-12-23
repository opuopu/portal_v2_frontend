'use client';

import { requestListSync, withParam } from '@/lib/work/paging';
import { onWorkNotice } from '@/lib/realtime/work-notice';
import { useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowDown, ArrowLeft, BellOff, Calendar, ChevronDown, Flag } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { RowMenu, type MenuItem } from '@/components/ui/menu';
import { useProjectMute } from '@/lib/work/mutes';
import { rowLetter } from '@/lib/work/sidebar';
import { Chip } from '@/components/ui/display';
import { ChangeTeamDialog, syncError } from '@/components/work/kam-parts';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { chatPath, orderPath } from '@/lib/flow/old-links';
import { api, ApiError } from '@/lib/api';
import { HeldByLine, HolderChip } from '@/components/work/search-groups';
import { SEARCH_TEXT } from '@/lib/work/search-groups';
import { cn } from '@/lib/utils';
import { AutoPageButton, Avatar, FullLog, History, PageButton, type BubbleActions } from '@/components/work/work-history';
import { mergeChanges, mergeOwn, mergePage, mergePosted, replaceWindow, type Changes, type HistoryPage, type PostReply } from '@/lib/work/history';
import { KAM_TEXT, NO_TEAM_HELP, dhakaTime, noTeamLine, type KamFillResult } from '@/lib/work/kam-import';
import { MeetingForm, RaiseIssueForm } from '@/components/work/work-dialogs';
import { BottomBar, PostPanel, ProgressSlider, filterFiles, type PickerType, type QcAction } from '@/components/work/work-composer';
import { OpsThreadHeader, ReopenDialog, ThreadTurnLine, TurnPanel, useTurnDone, useWorkStage } from '@/components/work/ops-header';
import { Dialog } from '@/components/ui/dialog';
import { MY_TICKET_LIST_KEY, phrasesFor, shownPhrases, postTurn, type QuickPhrase } from '@/lib/work/ops-thread';
import { WORK_STAGE_KEY, workStageKey } from '@/lib/work/sales-desk';
import { invalidateTickets } from '@/lib/work/tickets';
import { OrderChips, OrderThread, OrderedHistory, OrdersSection } from '@/components/work/work-orders';
import { TicketsProvider } from '@/components/work/ticket-card';
import { WorkStageChip } from '@/components/work/sales-desk';
import { ThreadBot } from '@/components/ai/thread-bot';
import { InboxContext } from '@/components/flow/order/inbox';
import { OrderFrame } from '@/components/flow/order/order-frame';
import { useFeatures } from '@/lib/auth/features';
import { invalidateFlow, MESSAGES_KEY } from '@/lib/flow/keys';
import type { OrderPage } from '@/lib/flow/types';
import { orderTitle, ordersKey, waitingText, type OrdersView } from '@/lib/work/orders';
import {
  AMOUNT_HINT,
  COUNTS_KEY,
  KAM_LABEL,
  KAM_TONE,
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

const HEAD_LINK =
  'inline-flex h-9 shrink-0 items-center gap-1 rounded-md px-2 text-sm font-semibold text-link hover:bg-brand-soft focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-accent-bar/35';

export type Notify = (t: { text: string; undoItemId?: string; error?: boolean }) => void;

export const projectKey = (id: string) => ['work', 'project', id] as const;

function Skeleton() {
  return (
    <div aria-label="Loading" className="flex flex-col gap-3 p-4">
      <div className="h-16 w-[60%] animate-pulse rounded-xl bg-paper/70" />
      <div className="ml-auto h-16 w-[50%] animate-pulse rounded-xl bg-paper/70" />
      <div className="h-16 w-[55%] animate-pulse rounded-xl bg-paper/70" />
    </div>
  );
}

const post = <T,>(path: string, body?: unknown) => api.request<T>(path, { method: 'POST', body: body ?? {} });

/** `onClosed`: where to go after Close ticket (2026-12-14: the list's Projects tab); Back when not given. */
export function ProjectPane({
  projectId,
  focusId,
  notify,
  offline,
  onBack,
  onClosed,
  order,
}: {
  projectId: string;
  focusId: string | null;
  notify: Notify;
  offline: boolean;
  onBack: () => void;
  onClosed?: () => void;
  /** ADR 0102: the order page's header. With it the pane is drawn as the version 2 order page (OrderFrame). */
  order?: OrderPage;
}) {
  const qc = useQueryClient();
  const key = projectKey(projectId);
  // The order page has no messages on it, so it only peeks: reading is done in the chat, which asks again each time it
  // opens, because the order page may have left its answer in the cache.
  const inbox = useContext(InboxContext);
  const router = useRouter();
  // ADR 0106: an order given to another team lives in that team's thread.
  const follow = (id: string | undefined): boolean => {
    if (!id || id === projectId) return false;
    void qc.invalidateQueries({ queryKey: MESSAGES_KEY });
    router.replace(inbox ? chatPath(id) : orderPath(id));
    return true;
  };
  const chat = inbox || !order;
  const q = useQuery({
    queryKey: key,
    queryFn: () => api.request<ProjectView>(`/work/projects/${projectId}${chat ? '' : '?peek=1'}`),
    staleTime: Infinity,
    refetchOnMount: chat ? 'always' : true,
    refetchOnWindowFocus: false,
    // T-334: a 403 or 404 does not change on a retry.
    retry: (count, e) => !(e instanceof ApiError && (e.status === 403 || e.status === 404)) && count < 1,
  });
  const phrases = useQuery({
    queryKey: ['work', 'phrases'],
    queryFn: () => api.request<Phrases>('/work/quick-phrases'),
    staleTime: Infinity,
  });
  const view = q.data;
  // ADR 0102 §15: the delivery itself says it is ready to send, so the automatic "Request delivery" message under it is left out.
  const shown = useMemo(() => {
    if (!view) return view;
    const delivered = new Set(view.items.filter((i) => i.kind === 'WORK_UPDATE' && i.updateType === 'DELIVERY').map((i) => i.orderId));
    const items = view.items.filter((i) => i.kind !== 'REQUEST_DELIVERY' || !delivered.has(i.orderId));
    return items.length === view.items.length ? view : { ...view, items };
  }, [view]);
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
  // ADR 0102: the order page shows an older order on its own; the current one keeps the whole conversation.
  const shownOrder = order && Array.isArray(ordersQ.data?.orders) ? ordersQ.data.orders.find((o) => o.id === order.orderId) : undefined;
  const olderOrder = shownOrder && !shownOrder.isCurrent ? shownOrder.id : undefined;
  // Until the orders have loaded, a post names the order on the screen, so it never lands on another one.
  const postOrderId = order ? (shownOrder ? (olderOrder ?? null) : order.orderId) : pickedOrder;
  const mute = useProjectMute(projectId);
  const [mode, setMode] = useState<'updates' | 'log'>('updates');
  const [panel, setPanel] = useState<File[] | null>(null);
  // T-326: a quick reply with the Request info action opens the panel on that type with its text.
  const [panelInit, setPanelInit] = useState<{ type: PickerType; text: string } | null>(null);
  // T-326: the Daily log being edited by its author (15 minutes after sending).
  const [deleting, setDeleting] = useState<Item | null>(null);
  const [reopening, setReopening] = useState<string | null>(null);
  const [editing, setEditing] = useState<{ item: Item; text: string; progress: number; saving: boolean; error: string | null } | null>(null);
  // The order's stage, ticket counts and what this person may do; shared with the header (one request).
  const stageQ = useWorkStage(projectId, !!view);
  // New messages that arrived live while the person was scrolled up: the "↓ n new messages" button.
  const [unseen, setUnseen] = useState(0);
  const counted = useRef<Set<string>>(new Set());
  const atBottom = useRef(true);
  const forceBottom = useRef(false);
  const [pageState, setPageState] = useState<{
    dir: 'older' | 'newer' | null;
    failed: 'older' | 'newer' | null;
  }>({ dir: null, failed: null });
  const [busy, setBusy] = useState(false);
  const [dialog, setDialog] = useState<'issue' | 'meeting' | 'team' | 'maintenance' | 'leave' | 'followers' | null>(null);
  const [removing, setRemoving] = useState<string | null>(null);
  const [leaving, setLeaving] = useState(false);
  // T-320: Orders sit behind "Details" (ADR 0091: no Open tickets list), closed by default, so the messages keep the room.
  const [details, setDetails] = useState(false);
  const features = useFeatures();
  const scroller = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);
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
    setPanelInit(null);
    setEditing(null);
    setMode('updates');
    setDialog(null);
    setPageState({ dir: null, failed: null });
    setPickedOrder(null);
    setDetails(false);
  }

  // A different project: its counted messages and scroll state start clean too.
  useEffect(() => {
    counted.current = new Set();
    atBottom.current = true;
  }, [projectId]);

  const apply = useCallback(
    (next: ProjectView, removedIds?: string[]) => {
      qc.setQueryData(key, mergeOwn(qc.getQueryData<ProjectView>(key), next, removedIds));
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
        const following = chat && atBottom.current && document.visibilityState === 'visible';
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
        // The other side answered or something changed: the turn line ("Waiting on Ops") and the stage move with it.
        void qc.invalidateQueries({ queryKey: workStageKey(projectId) });
        invalidateFlow(qc);
        if (!atBottom.current || now.hasNewer) {
          fresh.forEach((i) => counted.current.add(i.id));
          if (fresh.length) setUnseen((n) => n + fresh.length);
        }
      } catch (e) {
        // The thread went to another team (ADR 0106): nothing of it stays on screen. Any other failure: the next poll tries again.
        if (e instanceof ApiError && e.status === 404) void refetch();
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
  }, [knownId, projectId, qc, key, refetch, chat]);

  // ADR 0102: opening the order, or reading a new message in it, marks it read; the Messages count and list follow.
  const loadedAt = q.dataUpdatedAt;
  useEffect(() => {
    if (!loadedAt) return;
    void qc.invalidateQueries({ queryKey: COUNTS_KEY });
    void qc.invalidateQueries({ queryKey: MESSAGES_KEY });
  }, [loadedAt, projectId, qc]);

  // ADR 0037: opening the project (or the linked item) marks the caller's notifications about it read.
  useEffect(() => {
    let live = true;
    void api
      .request<{ count: number }>('/notifications/read-item', {
        method: 'POST',
        body: focusId ? { projectId, itemId: focusId } : { projectId },
      })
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
  const hasView = !!view && !q.isFetching;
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
    if (cur)
      qc.setQueryData(key, {
        ...cur,
        items: cur.items.map((i) => (i.id === itemId ? { ...i, ...patch } : i)),
      });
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
          apply(
            await post<ProjectView>(`/work/items/${item.id}/status`, {
              status,
              ...(copied ? { copied: true } : {}),
            }),
          );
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
    // ADR 0079: Delete asks first; it also closes the tickets the message opened.
    onCancel: (item) => setDeleting(item),
    onEdit: (item) => setEditing({ item, text: item.body, progress: typeof item.progress === 'number' ? item.progress : 0, saving: false, error: null }),
  };

  // T-326: the header, the list and the badge read one ticket count; anything that may change it asks them again.
  const refreshTickets = () => {
    void qc.invalidateQueries({ queryKey: WORK_STAGE_KEY });
    void qc.invalidateQueries({ queryKey: MY_TICKET_LIST_KEY });
    void qc.invalidateQueries({ queryKey: COUNTS_KEY });
    invalidateTickets(qc);
    invalidateFlow(qc);
  };

  const saveEdit = async () => {
    if (!editing || editing.saving) return;
    setEditing({ ...editing, saving: true, error: null });
    try {
      apply(await post<ProjectView>(`/work/items/${editing.item.id}/edit`, { body: editing.text.trim(), progress: editing.progress }));
      setEditing(null);
      notify({ text: editing.item.kind === 'DAILY_LOG' ? 'Daily log updated' : 'Message updated' });
      void qc.invalidateQueries({ queryKey: WORK_STAGE_KEY });
    } catch (e) {
      const text = e instanceof ApiError && e.status >= 400 && e.status < 500 && e.message ? e.message : "Couldn't save. Try again.";
      setEditing((cur) => (cur ? { ...cur, saving: false, error: text } : cur));
    }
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

  // The yellow turn bar and Details make the list shorter after it has loaded, and the buttons and status lines under
  // messages arrive later and make its content longer: someone at the newest message stays there.
  const hasList = !!q.data;
  useEffect(() => {
    const el = scroller.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const o = new ResizeObserver(() => {
      if (atBottom.current) el.scrollTop = el.scrollHeight;
    });
    o.observe(el);
    if (content.current) o.observe(content.current);
    return () => o.disconnect();
  }, [hasList]);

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
    // T-325: the post names the order picked in the chips; none picked, the server uses the current order.
    const reply = await post<PostReply>(`/work/projects/${projectId}/items`, postOrderId ? { ...input, orderId: postOrderId } : input);
    await applyPosted(reply);
    // T-338 / ADR 0072: a member's Draft or Delivery went to the Lead for QC; say so, since Sales does not see it yet.
    const heldText = reply.held && reply.message ? reply.message : null;
    setPanel(null);
    setPanelInit(null);
    refreshTickets();
    // The list skips the open project in "projects updated", so a post of mine must move or add its row itself
    // (a closed project reopened by my message, or a new ticket, shows in Open without a reload).
    requestListSync();
    if (heldText) notify({ text: heldText });
    else if (view?.mySide) notify({ text: `Sent to ${order?.bdt && view.mySide === 'SALES' ? 'BDT' : SIDE_NAME[otherSide(view.mySide)]}` });
  };

  const run = async (path: string, body: unknown, text: string) => {
    setBusy(true);
    try {
      const r = await post<{ project: ProjectView } | ProjectView | PostReply>(path, body);
      if ('itemId' in r && 'reopened' in r) await applyPosted(r);
      else apply('mySide' in r ? r : (r as { project: ProjectView }).project);
      requestListSync();
      refreshTickets();
      notify({ text });
    } catch (e) {
      // The API's own 409 is written for people ("This quick reply does not fit an order in QC.").
      if (e instanceof ApiError && (e.status === 409 || e.status === 429) && e.message) notify({ text: e.message, error: true });
      else fail();
    } finally {
      setBusy(false);
    }
  };

  // T-326: Submit for QC, QC pass and QC fail move the order through their own routes; the thread then pulls the lines they wrote.
  const qcAction = async (a: QcAction) => {
    const orderId = order?.orderId ?? pickedOrder ?? stageQ.data?.orderId ?? stageQ.data?.workStage?.orderId;
    if (!orderId) throw new ApiError(409, 'This project has no order yet.');
    const path = a.type === 'SUBMIT_QC' ? 'submit-qc' : a.type === 'QC_PASS' ? 'qc-pass' : 'send-back';
    const body = a.type === 'QC_PASS' ? { checklist: a.checklist } : a.type === 'QC_FAIL' ? { notes: a.notes } : {};
    const r = await post<{ message?: string }>(`/work/orders/${orderId}/${path}`, body);
    setPanel(null);
    setPanelInit(null);
    forceBottom.current = true;
    await pull(false).catch(() => undefined);
    requestListSync();
    refreshTickets();
    notify({ text: r?.message || (a.type === 'SUBMIT_QC' ? 'Submitted for QC' : a.type === 'QC_PASS' ? 'QC passed' : 'Sent back') });
  };

  // T-326: each quick reply does what its action says. Request info opens the panel so the person can add detail.
  const quick = (ph: QuickPhrase) => {
    if (ph.action === 'REQUEST_INFO') {
      setPanelInit({ type: 'REQUEST_INFO', text: ph.text });
      setPanel([]);
      return;
    }
    const orderId = postOrderId ?? undefined;
    const done = ph.action === 'SUBMIT_QC' ? 'Submitted for QC' : mySide ? `Sent to ${SIDE_NAME[otherSide(mySide)]}` : 'Sent';
    void run(`/work/projects/${projectId}/quick`, { phrase: ph.index, ...(orderId ? { orderId } : {}) }, done);
  };

  // T-333 / ADR 0070, T-339 / ADR 0073: the buttons under the latest message (the receiver's Acknowledged and Done,
  // Clear for either side).
  const turn = stageQ.data?.turn;
  // ADR 0100: whose turn it is sits in one yellow bar above the reply box, not under the message.
  // Close ticket is in the ⋯ menu for anyone who works on the thread, whoever it waits on, but only while the ticket
  // is open (waiting on Operation or Sales; ADR 0095 §6), so nobody has to reply first.
  const turnDone = useTurnDone(projectId);
  const [closing, setClosing] = useState(false);
  const closeTicket = async () => {
    setClosing(true);
    try {
      const r = await postTurn(projectId, 'CLEAR');
      turnDone(r?.turn);
      notify({ text: 'Ticket closed' });
      // 2026-12-14: a closed ticket is done with, so leave the thread for the Projects tab. The "Ticket closed by X"
      // line is in the thread for the next time it opens.
      (onClosed ?? onBack)();
    } catch (e) {
      notify({ text: e instanceof ApiError && e.status >= 400 && e.status < 500 && e.message ? e.message : "Couldn't close the ticket. Try again.", error: true });
    } finally {
      setClosing(false);
    }
  };

  // A header count jumps to the first ticket of its bucket; a system ticket has no message, so Details opens instead.
  const jumpToTicket = (itemId: string | null) => {
    const el = itemId ? document.getElementById(`item-${itemId}`) : null;
    if (el?.scrollIntoView) {
      setMode('updates');
      el.scrollIntoView({ block: 'center' });
      el.querySelector<HTMLElement>('[data-kind]')?.animate?.([{ outline: '2px solid var(--brand)' }, { outline: '2px solid transparent' }], { duration: 1800 });
      return;
    }
    setDetails(true);
  };

  // ADR 0058: fill empty fields (mainly the Operation team) from the KAM sheet. The reply's message is shown as-is.
  const [kamFilling, setKamFilling] = useState(false);
  const [kamSyncedAt, setKamSyncedAt] = useState<string | null>(null);
  /** The client's orders with an empty Delivered By, named after a sync (ADR 0106). */
  const [noTeam, setNoTeam] = useState<string[]>([]);
  const kamFill = async () => {
    setKamFilling(true);
    try {
      const r = await post<KamFillResult>(`/work/projects/${projectId}/kam-fill`);
      setKamSyncedAt(new Date().toISOString());
      if (r.noTeam?.length) setNoTeam(r.noTeam);
      else notify({ text: r.message });
      if (follow(r.projectId)) return;
      // The orders may have changed even when the project did not: Details, the steps and the lists ask again.
      await pull(false).catch(() => undefined);
      void qc.invalidateQueries({ queryKey: ordersKey(projectId) });
      refreshTickets();
      requestListSync();
    } catch (e) {
      notify({ text: syncError(e), error: true });
    } finally {
      setKamFilling(false);
    }
  };

  // ADR 0090: Sales moves a delivered project to Maintenance from the More actions menu.
  const [marking, setMarking] = useState(false);
  const markMaintenance = async () => {
    setMarking(true);
    try {
      await post(`/work/projects/${projectId}/maintenance`);
      setDialog(null);
      notify({ text: 'Project moved to Maintenance' });
      requestListSync();
      void pull(false).catch(() => undefined);
      void qc.invalidateQueries({ queryKey: COUNTS_KEY });
      void qc.invalidateQueries({ queryKey: ['work', 'list'] });
    } catch (e) {
      setDialog(null);
      notify({ text: e instanceof Error ? e.message : 'Could not move the project to Maintenance', error: true });
    } finally {
      setMarking(false);
    }
  };

  const mySide = view?.mySide ?? null;
  // T-326: only the quick replies that fit the order's stage (the server refuses the others with 409).
  // T-338 / ADR 0072: no Submit for QC reply (a Draft or Delivery goes to QC now), and no Daily log reply while off.
  const mine = shownPhrases(phrasesFor(phrases.data, mySide, stageQ.data?.workStage?.stage), mySide).filter((ph) => ph.action !== 'SUBMIT_QC' && (features.dailyLog || ph.action !== 'DAILY_LOG'));

  if (q.isLoading)
    return (
      <div className="flex min-h-0 flex-1 flex-col bg-surface">
        <Skeleton />
      </div>
    );
  if (q.isError && isNotHeld(q.error)) return <NotHeld message={q.error.message} />;
  if (q.isError || !view)
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-3 bg-surface p-6 text-center text-sm text-ink-2">
        <p>{q.error instanceof ApiError && q.error.status === 404 ? SEARCH_TEXT.notFound : 'This project could not be loaded.'}</p>
        <button type="button" onClick={() => void q.refetch()} className="rounded-full border border-line bg-paper px-4 py-2">
          Try again
        </button>
      </div>
    );

  const afterDialog = (text: string) => {
    setDialog(null);
    notify({ text });
    requestListSync();
    void pull(false).catch(() => undefined);
    void qc.invalidateQueries({ queryKey: COUNTS_KEY });
    void qc.invalidateQueries({ queryKey: ['work', 'issues'] });
    void qc.invalidateQueries({ queryKey: ['work', 'meetings'] });
    invalidateFlow(qc);
  };

  const p = view.project;
  const ordersData = ordersQ.data && Array.isArray(ordersQ.data.orders) ? ordersQ.data : undefined;
  const orders = ordersData?.orders ?? [];
  // Chips only when there is more than one order; one order reads as before.
  const chips = orders.length > 1;
  const picked = chips ? (orders.find((o) => o.id === postOrderId) ?? null) : null;
  const title = orderTitle(p, ordersData?.orders, projectName(p));
  const kamMeta = kamFilling ? 'Syncing from KAM…' : kamSyncedAt ? `KAM synced ${dhakaTime(kamSyncedAt)}` : null;
  const empty = view.items.length === 0 && view.events.length === 0;
  // T-320: Sync from KAM and Mute live in the "More actions" menu (ADR 0085: no Close project). A press while one is running is ignored.
  const moreItems: MenuItem[] = [
    ...(mySide && turn?.canClear ? [{ label: closing ? 'Closing…' : 'Close ticket', onSelect: () => void (closing || closeTicket()) }] : []),
    ...(view.canKamFill
      ? [
          {
            label: kamFilling ? 'Syncing from KAM…' : KAM_TEXT.projectButton,
            onSelect: () => void (kamFilling || kamFill()),
          },
        ]
      : []),
    ...(view.canMarkMaintenance && p.status === 'DELIVERED' ? [{ label: 'Mark as maintenance', onSelect: () => setDialog('maintenance') }] : []),
    // A resolved Client issue leaves the header; reopening it lives here (ADR 0079).
    ...(stageQ.data?.turn?.reopenable && !stageQ.data.turn.clientIssue
      ? [{ label: 'Reopen client issue', onSelect: () => setReopening(stageQ.data?.turn?.reopenable?.ticketId ?? null) }]
      : []),
    // ADR 0096: kept after the project moved to another team; leaving is the person's own choice.
    ...(view.canLeave ? [{ label: 'Leave thread', onSelect: () => setDialog('leave') }] : []),
    ...(view.canRemoveFollowers && view.followers?.length ? [{ label: 'People from the old team', onSelect: () => setDialog('followers') }] : []),
    ...(mute.ready
      ? [
          {
            label: mute.muted ? 'Unmute notifications' : 'Mute notifications',
            onSelect: () => void (mute.busy || mute.toggle()),
          },
        ]
      : []),
  ];

  // ADR 0078: the bot floats at the bottom right of the thread, outside the scrolling list.
  const conversation = (
      <div className="relative flex min-h-0 flex-1 flex-col">
      <div ref={scroller} onScroll={onScroll} className="wa-wallpaper relative min-h-0 flex-1 overflow-y-auto pr-4 pb-16 pl-4 min-[700px]:pr-[68px] min-[700px]:pb-4">
        <div ref={content}>
          {mode === 'log' ? (
            <FullLog projectId={projectId} lastEventId={view.lastEventId} />
          ) : empty ? (
            <p className="py-10 text-center text-sm text-ink-2">{mySide ? 'No updates yet. Send the first one below.' : 'No updates yet.'}</p>
          ) : picked ? (
            <TicketsProvider projectId={projectId}>
              <OrderThread projectId={projectId} order={picked} view={shown ?? view} focusId={focusId} actions={actions} />
            </TicketsProvider>
          ) : (
            <>
              {/* Only log entries so far: say so, instead of an empty page. */}
              {view.items.length === 0 && !view.hasOlder && <p className="pt-10 text-center text-sm text-ink-2">No messages yet. Changes to this project are in the Full log.</p>}
              {view.hasOlder && (
                <AutoPageButton
                  root={scroller}
                  label="Load earlier messages"
                  loading={pageState.dir === 'older'}
                  failed={pageState.failed === 'older'}
                  onClick={() => void loadPage('older')}
                />
              )}
              <TicketsProvider projectId={projectId}>
                {chips ? <OrderedHistory view={shown ?? view} orders={orders} focusId={focusId} actions={actions} /> : <History view={shown ?? view} focusId={focusId} actions={actions} />}
              </TicketsProvider>
              {view.hasNewer && (
                <PageButton label="Load newer messages" loading={pageState.dir === 'newer'} failed={pageState.failed === 'newer'} onClick={() => void loadPage('newer')} />
              )}
            </>
          )}
        </div>
        {unseen > 0 && mode === 'updates' && (
          <div className="pointer-events-none sticky bottom-2 mt-3 flex justify-center">
            <button
              type="button"
              onClick={() => void jumpToNewest()}
              className="pointer-events-auto inline-flex items-center gap-1.5 rounded-full border border-line bg-paper px-3 py-1.5 text-sm font-medium text-brand hover:bg-surface focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-accent-bar/35"
            >
              <ArrowDown aria-hidden className="h-4 w-4" />
              {unseen} new {unseen === 1 ? 'message' : 'messages'}
            </button>
          </div>
        )}
      </div>
        {features.ai && (
          <ThreadBot
            key={projectId}
            projectId={projectId}
            side={mySide}
            canWrite={!!mySide && !view.archived}
            currentOrderId={currentOrderId}
            lead={!!stageQ.data?.canQc}
            projectKey={key}
            onUseDraft={(text) => {
              setPanelInit({ type: 'MESSAGE', text });
              setPanel([]);
            }}
          />
        )}
      </div>
  );
  const dialogs = (
    <>
      {dialog === 'team' && (
        <ChangeTeamDialog
          projectId={projectId}
          currentId={p.operationTeamId}
          onClose={() => setDialog(null)}
          onDone={(r) => {
            setDialog(null);
            const moved = follow(r.projectId);
            if (moved) notify({ text: `Team changed to ${r.teamName}` });
            else if (r.project) apply(r.project);
            else void pull(false).catch(() => undefined);
            // The order's team and assignee change too (ADR 0075), and the list shows the team.
            void qc.invalidateQueries({ queryKey: workStageKey(projectId) });
            void qc.invalidateQueries({ queryKey: ['work', 'list'] });
            void qc.invalidateQueries({ queryKey: ['work', 'open-tab'] });
            void qc.invalidateQueries({ queryKey: ['work', 'search-groups'] });
            if (!moved) notify({ text: `Team changed to ${r.teamName}` });
          }}
        />
      )}
      {noTeam.length > 0 && (
        <Dialog title="Orders without a team" onClose={() => setNoTeam([])}>
          <p className="text-sm text-ink">{noTeamLine(noTeam)}</p>
          <p className="mt-2 text-sm text-ink-2">{NO_TEAM_HELP}</p>
          <div className="mt-5 flex justify-end">
            <Button type="button" onClick={() => setNoTeam([])}>
              OK
            </Button>
          </div>
        </Dialog>
      )}
      {dialog === 'maintenance' && (
        <Dialog title="Move this delivered project to Maintenance?" onClose={() => setDialog(null)}>
          <div className="mt-4 flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setDialog(null)}>
              Cancel
            </Button>
            <Button type="button" disabled={marking} onClick={() => void markMaintenance()}>
              {marking ? 'Moving…' : 'Mark as maintenance'}
            </Button>
          </div>
        </Dialog>
      )}
      {dialog === 'followers' && (
        <Dialog title="People from the old team" onClose={() => setDialog(null)}>
          <p className="mt-1 text-sm leading-5 text-ink-2">They kept this thread after the project moved to your team. Remove anyone who no longer needs it.</p>
          <ul className="mt-3 flex flex-col gap-2">
            {(view.followers ?? []).map((f) => (
              <li key={f.userId} data-follower={f.userId} className="flex items-center justify-between gap-3 rounded-xl bg-surface px-3 py-2">
                <span className="text-sm text-ink">{f.name}</span>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={removing !== null}
                  onClick={() => {
                    setRemoving(f.userId);
                    void api.request<{ message: string }>(`/work/projects/${projectId}/followers/${f.userId}`, { method: 'DELETE' }).then(
                      () => {
                        setRemoving(null);
                        notify({ text: `${f.name} was removed from the thread` });
                        void q.refetch();
                        if ((view.followers?.length ?? 0) <= 1) setDialog(null);
                      },
                      (e: unknown) => {
                        setRemoving(null);
                        notify({ text: e instanceof ApiError && e.message ? e.message : "Couldn't remove. Try again.", error: true });
                      },
                    );
                  }}
                >
                  {removing === f.userId ? 'Removing…' : 'Remove'}
                </Button>
              </li>
            ))}
          </ul>
        </Dialog>
      )}
      {dialog === 'leave' && (
        <Dialog title="Leave this thread?" subtitle="The project moved to another team. You stop seeing it, and the thread shows that you left." onClose={() => setDialog(null)}>
          <div className="mt-4 flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setDialog(null)}>
              Keep it
            </Button>
            <Button
              type="button"
              disabled={leaving}
              onClick={() => {
                setLeaving(true);
                void post(`/work/projects/${projectId}/leave`).then(
                  () => {
                    setDialog(null);
                    setLeaving(false);
                    void qc.invalidateQueries({ queryKey: ['work'] });
                    notify({ text: 'You left the thread' });
                    (onClosed ?? onBack)();
                  },
                  (e: unknown) => {
                    setLeaving(false);
                    notify({ text: e instanceof ApiError && e.message ? e.message : "Couldn't leave. Try again.", error: true });
                  },
                );
              }}
            >
              {leaving ? 'Leaving…' : 'Leave thread'}
            </Button>
          </div>
        </Dialog>
      )}
      {reopening && <ReopenDialog projectId={projectId} ticketId={reopening} onClose={() => setReopening(null)} />}
      {deleting && (
        <Dialog title="Delete message?" subtitle="Removed for everyone. Its open ticket closes." onClose={() => setDeleting(null)}>
          <div className="mt-4 flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setDeleting(null)}>
              Keep it
            </Button>
            <Button
              type="button"
              variant="destructive"
              onClick={() => {
                const item = deleting;
                setDeleting(null);
                void post<ProjectView>(`/work/items/${item.id}/cancel`).then((v) => {
                  apply(v, [item.id]);
                  refreshTickets();
                  notify({ text: 'Message deleted' });
                }, fail);
              }}
            >
              Delete
            </Button>
          </div>
        </Dialog>
      )}
      {editing && (
        <Dialog
          title={editing.item.kind === 'DAILY_LOG' ? 'Edit Daily log' : 'Edit message'}
          subtitle={editing.item.kind === 'DAILY_LOG' ? 'You can edit a Daily log for 15 minutes after sending it.' : 'You can edit a message for 20 minutes after sending it.'}
          onClose={() => setEditing(null)}
        >
          {editing.item.kind === 'DAILY_LOG' && (
            <ProgressSlider value={editing.progress} onChange={(n) => setEditing((cur) => (cur ? { ...cur, progress: n } : cur))} />
          )}
          <textarea
            rows={editing.item.kind === 'DAILY_LOG' ? 2 : 4}
            value={editing.text}
            aria-label={editing.item.kind === 'DAILY_LOG' ? 'Daily log text' : 'Message text'}
            onChange={(e) => setEditing((cur) => (cur ? { ...cur, text: e.target.value } : cur))}
            className="w-full resize-none rounded-lg border border-input bg-background p-3 text-sm leading-normal text-ink placeholder:text-ink-3 focus-visible:border-brand focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-accent-bar/35"
          />
          {editing.error && (
            <p role="alert" className="mt-2 text-sm text-chip-danger-ink">
              {editing.error}
            </p>
          )}
          <div className="mt-4 flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setEditing(null)}>
              Close
            </Button>
            <Button type="button" disabled={editing.saving || editing.text.trim().length < (editing.item.kind === 'DAILY_LOG' ? 3 : 1)} onClick={() => void saveEdit()}>
              {editing.saving ? 'Saving…' : 'Save'}
            </Button>
          </div>
        </Dialog>
      )}
      {dialog === 'issue' && (
        <RaiseIssueForm projectId={projectId} projectName={title} onClose={() => setDialog(null)} onDone={() => afterDialog("Issue raised · it's on the Issues page")} />
      )}
      {dialog === 'meeting' && <MeetingForm projectId={projectId} projectName={title} onClose={() => setDialog(null)} onDone={() => afterDialog('Meeting scheduled')} />}
    </>
  );
  // Files dropped anywhere on the thread go to the box. In the chat it is always open, so it takes more at any time.
  const takesFiles = chat && !!mySide && !view.archived && (!!order || !panel);
  const drop = {
    onDragOver: (e: React.DragEvent) => {
      if (takesFiles && e.dataTransfer.types.includes('Files')) e.preventDefault();
    },
    onDrop: (e: React.DragEvent) => {
      if (!takesFiles || e.defaultPrevented) return;
      const dropped = Array.from(e.dataTransfer.files);
      if (dropped.length === 0) return;
      e.preventDefault();
      void filterFiles(dropped).then(({ ok }) => {
        if (ok.length) setPanel(ok);
      });
    },
  };

  if (order)
    return (
      <div className="flex min-h-0 min-w-0 flex-1 flex-col" {...drop}>
        <OrderFrame
          order={order}
          view={view}
          orders={ordersData}
          older={!!picked}
          stage={stageQ.data}
          menu={moreItems}
          muted={mute.muted}
          syncNote={kamMeta}
          log={mode === 'log'}
          onLog={(on) => setMode(on ? 'log' : 'updates')}
          conversation={conversation}
          phrases={mine}
          busy={busy || offline}
          files={panel}
          seed={panelInit}
          onSeed={(type, text) => setPanelInit({ type, text })}
          onQuick={quick}
          onSend={send}
          onQc={qcAction}
          onAskUpdate={() => void run(`/work/projects/${projectId}/items`, { kind: 'CLIENT_WANTS_UPDATE' }, 'Sent to Operation')}
          onIssue={() => setDialog('issue')}
          onMeeting={() => setDialog('meeting')}
          onTeam={() => setDialog('team')}
          onCopyForClient={(item) => actions.onStatus(item, 'DONE', true)}
          onTurn={() => void pull(false).catch(() => undefined)}
          onJump={jumpToTicket}
          loadPeople={loadPeople}
          notify={notify}
        />
        {dialogs}
      </div>
    );

  return (
    <div
      className="flex min-h-0 min-w-0 flex-1 flex-col"
      {...drop}
    >
      {/* ADR 0100: a short header. Line 1: the client, the profile and the due date, with the daily actions. Line 2: the orders,
          Full log and Details. Teams, sheet status, stage, people and amounts are in Details; an open Client issue stays in sight. */}
      <header className="shrink-0 border-b border-line bg-paper px-5 py-3">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <button
            type="button"
            aria-label="Back to the list"
            onClick={onBack}
            className="flex h-10 w-8 items-center justify-center min-[800px]:hidden focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-accent-bar/35"
          >
            <ArrowLeft aria-hidden className="h-5 w-5" />
          </button>
          <Avatar name={p.clientName ?? title} letter={rowLetter(p)} size={44} square className="max-[799px]:hidden" />
          <div className="min-w-0 flex-1">
            <h2 title={title} className="flex min-w-0 items-center gap-1.5 text-xl leading-tight font-semibold text-ink">
              <span className="truncate">
                {p.clientName ?? title}
                {p.clientName && p.profileName && <span className="font-normal text-ink-2"> || {p.profileName}</span>}
              </span>
              {mute.muted && <BellOff aria-label="Notifications muted" role="img" className="h-4 w-4 shrink-0 text-ink-3" />}
            </h2>
            <p data-thread-meta className="flex min-w-0 flex-wrap items-center gap-x-3 text-sm text-ink-2">
              <span>{p.dueAt ? `Due ${shortDate(p.dueAt)}` : 'No due date'}</span>
              {view.issueOpen && (
                <span className="inline-flex items-center gap-1 font-semibold text-chip-danger-ink">
                  <Flag aria-hidden className="h-3.5 w-3.5" />
                  Issue open
                </span>
              )}
              {view.nextMeeting && (
                <span className="inline-flex items-center gap-1">
                  <Calendar aria-hidden className="h-3.5 w-3.5" />
                  Meeting {dateTime(view.nextMeeting.scheduledAt)}
                </span>
              )}
            </p>
          </div>
          <div className="order-last flex basis-full items-center justify-end gap-1 min-[800px]:order-none min-[800px]:basis-auto">
          <button type="button" aria-pressed={mode === 'log'} onClick={() => setMode(mode === 'log' ? 'updates' : 'log')} className={HEAD_LINK}>
            {mode === 'log' ? 'Back to messages' : 'Full log'}
          </button>
          <button type="button" aria-expanded={details} onClick={() => setDetails((d) => !d)} className={HEAD_LINK}>
            Details
            <ChevronDown aria-hidden className={cn('h-4 w-4 transition-transform', details && 'rotate-180')} />
          </button>
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            {mySide === 'SALES' && (
              <>
                <Button type="button" variant="outline" size="sm" aria-label="Schedule meeting" onClick={() => setDialog('meeting')}>
                  <Calendar aria-hidden className="h-4 w-4" />
                  <span className="hidden min-[1000px]:inline">Meeting</span>
                </Button>
                <Button type="button" variant="outline" size="sm" aria-label="Raise issue" onClick={() => setDialog('issue')}>
                  <Flag aria-hidden className="h-4 w-4" />
                  <span className="hidden min-[1000px]:inline">Issue</span>
                </Button>
              </>
            )}
            {/* T-320: the less used actions in one menu. */}
            {moreItems.length > 0 && <RowMenu label="More actions" items={moreItems} />}
          </div>
        </div>

        {chips && mode === 'updates' && <OrderChips orders={orders} value={picked?.id ?? null} onChange={setPickedOrder} className="mt-2.5 min-w-0 pb-0" />}
        {/* An open Client issue stays in sight for both sides (Operation resolves it here). */}
        {mySide && !(details && mySide === 'OPERATION') && <ThreadTurnLine projectId={projectId} onJump={jumpToTicket} />}
        {mySide === 'SALES' &&
          (ordersData?.waiting ?? []).map((w) => (
            <p key={w.orderNumber} role="status" className="mt-2 rounded-lg bg-chip-warn-bg px-3 py-2 text-sm text-chip-warn-ink">
              {waitingText(w)}
            </p>
          ))}
        {details && (
          <div data-thread-details className="mt-3 max-h-[45vh] overflow-y-auto rounded-lg bg-surface p-4">
            <div className="flex flex-wrap items-center gap-1.5" aria-label="Status">
              <Chip tone={p.operationTeam ? 'neutral' : 'warn'}>
                <span title="Operation team">
                  Operation · <span>{p.operationTeam ?? 'Not assigned yet'}</span>
                </span>
              </Chip>
              {view.canChangeTeam && (
                <button type="button" onClick={() => setDialog('team')} className={cn(HEAD_LINK, 'h-7')}>
                  Change team
                </button>
              )}
              <Chip tone={KAM_TONE[p.status] ?? 'neutral'}>
                <span title="From the KAM sheet">{KAM_LABEL[p.status] ?? p.status}</span>
              </Chip>
              {/* T-326: Operation reads the stage in its own line below. */}
              {mySide !== 'OPERATION' && <WorkStageChip projectId={projectId} />}
              {/* T-326: a viewer with no side reads the holder here. */}
              {mySide === null && <HolderChip projectId={projectId} initial={view.holding} />}
              {kamMeta && <span className="text-xs text-ink-2">{kamMeta}</span>}
            </div>
            {mySide === 'OPERATION' && <OpsThreadHeader projectId={projectId} project={p} holding={view.holding} onJump={jumpToTicket} />}
            {p.amountMissing && mySide === 'SALES' && (
              <p className="mt-2 text-xs text-ink-2">
                <Chip tone="warn" className="mr-1.5">
                  Amount missing in KAM sheet
                </Chip>
                {AMOUNT_HINT}
              </p>
            )}
            {ordersData && <OrdersSection data={ordersData} />}
          </div>
        )}
      </header>
      {/* T-285: a team project this person does not hold says who holds it. */}
      {mySide === 'SALES' && <HeldByLine projectId={projectId} initial={view.holding} notify={notify} />}

      {conversation}

      {dialogs}

      {mySide && view.archived && (
        // ADR 0078: read-only 14 days after delivery; reading and meetings stay.
        <p role="status" className="shrink-0 border-t border-line bg-paper px-4 py-3 text-center text-sm text-ink-2">
          This thread is read-only. The project was delivered more than 14 days ago.
        </p>
      )}
      {mySide && !view.archived && (
        // T-320: one footer the width of the chat, same side padding as the messages, one divider line.
        <div className="shrink-0 border-t border-line bg-paper px-4 py-3.5">
          {turn?.canAct && !panel && (
            <TurnPanel projectId={projectId} turn={turn} closing={closing} onClose={() => void (closing || closeTicket())} onDone={() => void pull(false).catch(() => undefined)} />
          )}
          {panel ? (
            <PostPanel
              key={panelInit ? `${panelInit.type}:${panelInit.text}` : 'plain'}
              side={mySide}
              order={title}
              initialFiles={panel}
              initialType={panelInit?.type}
              initialText={panelInit?.text}
              lead={!!stageQ.data?.canQc}
              qcWaiting={stageQ.data?.workStage?.stage === 'QC'}
              onAction={mySide === 'OPERATION' && stageQ.data?.workStage ? qcAction : undefined}
              onClose={() => {
                setPanel(null);
                setPanelInit(null);
              }}
              onPost={send}
              loadPeople={loadPeople}
            />
          ) : (
            <div className="flex flex-col gap-2">
              <div className="flex items-center gap-2">
                <div className="min-w-0 flex-1">
              <BottomBar
                side={mySide}
                phrases={mine.map((ph) => ph.text)}
                busy={busy || offline}
                onOpenPanel={() => setPanel([])}
                onRequest={() =>
                  void run(
                    `/work/projects/${projectId}/items`,
                    {
                      kind: mySide === 'OPERATION' ? 'ASK_FEEDBACK' : 'CLIENT_WANTS_UPDATE',
                    },
                    `Sent to ${SIDE_NAME[otherSide(mySide)]}`,
                  )
                }
                onQuick={(i) => mine[i] && quick(mine[i])}
              />
                </div>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/** T-334 / ADR 0071 §6: the server refused because a Sales member does not hold the project's profile now. */
export const isNotHeld = (e: unknown): e is ApiError => e instanceof ApiError && e.status === 403 && e.code === SEARCH_TEXT.notHeldCode;

/** The server's sentence (it names nobody) and the way to My shift, in place of an error. */
export function NotHeld({ message }: { message: string }) {
  return (
    <div role="status" className="flex flex-1 flex-col items-center justify-center gap-3 bg-surface p-6 text-center text-sm text-ink-2">
      <p className="text-ink">{message || SEARCH_TEXT.notHeldFallback}</p>
      <Button asChild>
        <Link href="/my-shift">{SEARCH_TEXT.openMyShift}</Link>
      </Button>
    </div>
  );
}
