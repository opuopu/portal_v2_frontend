'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Centrifuge } from 'centrifuge';
import { api } from '@/lib/api';
import { useSession } from '@/lib/auth/session';
import { UNREAD_KEY, URGENT_KEY, UnreadContext, UrgentContext, WorkBadgeContext, WorkCountsContext } from './unread';
import { BDT_UPDATES_KEY } from '@/lib/bdt-updates/api';
import { COUNTS_KEY, POLL_MS, TAB_COUNTS_KEY, type WorkCounts } from '@/lib/work/v2';
import { CHAT_ENABLED, WS_URL } from '@/lib/env';
import { createTokenKeeper } from '@/lib/realtime/token-keeper';
import { createEventBus, isChatEvent, RealtimeContext, type ConnectionState } from '@/lib/realtime/chat-events';
import { useSeenHeartbeat } from '@/lib/chat/live';
import { describeNotification, notificationFromEvent, playBeep, unlockSoundOnGesture } from '@/lib/realtime/notifications';
import { emitWorkNotice, isPopup, noticeHref, noticeProject } from '@/lib/realtime/work-notice';
import { browserAllowed, createGrouper, groupedText, showBrowser as defaultShowBrowser, tabHidden, titleWithCount, type ShowBrowser } from '@/lib/realtime/browser-notice';
import { SETTINGS_KEY, type MySettings } from '@/components/account/account-view';
import { safeDeepLink } from '@/lib/notifications/deep-link';
import { catchUpLists, insertLive, isSystemNotice } from '@/lib/notifications/live';
import { useMutedProjects } from '@/lib/notifications/mute';
import { createDebouncedRefetch, createSeenEvents } from '@/lib/notifications/throttle';
import { addCard, cardFromNotice, createSoundGate, ORDER_MENTION, POP_MS, type PopCard } from '@/lib/notifications/popup';
import { PopupStack } from './popup-stack';
import { invalidateFlow } from '@/lib/flow/keys';
import { emitAiResult } from '@/lib/ai/ai';
import { STAGE_CHANGED, invalidateStageChange } from '@/lib/realtime/holder-events';
import { HOLDER_CHANGED, ORDER_CREATED, SLA_ALERT, TICKET_CLOSED, TICKET_OPENED, invalidateHolderChange, invalidateOrderCreated, invalidateTicketChange, isSilentFor, isTicketLive } from '@/lib/realtime/holder-events';

/** The small part of the realtime client this app uses, so tests can stand in for it. */
export type RealtimeClient = {
  on(event: 'publication', cb: (ctx: { data: unknown }) => void): unknown;
  on(event: 'connected' | 'connecting' | 'disconnected', cb: () => void): unknown;
  connect(): void;
  disconnect(): void;
};
export type CreateClient = (getToken: () => Promise<string>) => RealtimeClient;

// The token names the channel; the client never subscribes to anything by name.
const defaultCreateClient: CreateClient = (getToken) => new Centrifuge(WS_URL, { getToken }) as unknown as RealtimeClient;

export const CHAT_UNREAD_KEY = ['chat', 'unread'] as const;

/** The on-screen notification stays seven seconds (it was six, ADR 0037). */
export const TOAST_MS = POP_MS;


const fetchToken = () => api.request<{ token: string }>('/chat/token').then((r) => r.token);


const projectNameOf = (payload: unknown): string | null => {
  const p = (payload && typeof payload === 'object' ? payload : {}) as { projectName?: unknown };
  return typeof p.projectName === 'string' && p.projectName ? p.projectName : null;
};
export function NotificationsProvider({
  children,
  createClient = defaultCreateClient,
  sound = playBeep,
  showBrowser = defaultShowBrowser,
}: {
  children: React.ReactNode;
  createClient?: CreateClient;
  sound?: () => void;
  showBrowser?: ShowBrowser;
}) {
  const qc = useQueryClient();
  const { user } = useSession();
  const meId = useRef<string | null>(null);
  useEffect(() => {
    meId.current = user?.id ?? null;
  }, [user?.id]);
  const router = useRouter();
  const grouper = useMemo(() => createGrouper(), []);
  const [cards, setCards] = useState<PopCard[]>([]);
  // At most one sound every two seconds.
  const soundGate = useMemo(() => createSoundGate(), []);
  const [connection, setConnection] = useState<ConnectionState>('connecting');
  const bus = useMemo(() => createEventBus(), []);
  const nextKey = useRef(0);
  // ADR 0052: the chat "last seen" heartbeat only runs while chat is on.
  useSeenHeartbeat(CHAT_ENABLED && connection === 'connected');

  const count = useQuery({
    queryKey: UNREAD_KEY,
    // ADR 0047: its own count route; the lists are never loaded to count.
    queryFn: async () => {
      const r = await api.request<{ count?: number }>('/notifications/unread-count');
      return typeof r?.count === 'number' ? r.count : 0;
    },
    // ADR 0043, 0051: resynced every 60 seconds (live +1s can drift), and on reconnect below.
    refetchInterval: POLL_MS,
  });

  // T-327: the Activity badge counts urgent notices only. Its own count route, asked again whenever the unread
  // count moves (a live notice, a read mark), so it never drifts from the list.
  const urgent = useQuery({
    queryKey: URGENT_KEY,
    queryFn: async () => {
      const r = await api.request<{ count?: number }>('/notifications/urgent-count');
      return typeof r?.count === 'number' ? r.count : 0;
    },
    refetchInterval: POLL_MS,
    retry: false,
  });
  const unreadNow = count.data;
  const seenUnread = useRef<number | undefined>(undefined);
  useEffect(() => {
    if (seenUnread.current !== undefined && unreadNow !== undefined && seenUnread.current !== unreadNow) void qc.invalidateQueries({ queryKey: URGENT_KEY });
    seenUnread.current = unreadNow;
  }, [unreadNow, qc]);

  // ADR 0051: the person's muted projects; a live event for one of them counts but makes no toast or sound.
  const muted = useMutedProjects();
  const mutedRef = useRef(muted);
  useEffect(() => {
    mutedRef.current = muted;
  }, [muted]);

  const counts = useQuery({
    queryKey: COUNTS_KEY,
    queryFn: () => api.request<WorkCounts>('/work/counts'),
    refetchInterval: POLL_MS,
    retry: false,
  });

  // Sound on or off (ADR 0037); unknown counts as on.
  const settings = useQuery({ queryKey: SETTINGS_KEY, queryFn: () => api.request<MySettings>('/users/me/settings'), staleTime: 5 * 60_000 });
  const soundOn = useRef(true);
  const browserOn = useRef(true);
  const showText = useRef(true);
  const notifySound = settings.data?.notifySound !== false;
  const notifyBrowser = settings.data?.notifyBrowser !== false;
  // "Show message text in pop-ups"; unknown counts as on.
  const popupText = settings.data?.popupText !== false;
  useEffect(() => {
    soundOn.current = notifySound;
    browserOn.current = notifyBrowser;
    showText.current = popupText;
  }, [notifySound, notifyBrowser, popupText]);
  // The browser keeps sound locked until the first click or key press on the page; unlock it then.
  useEffect(() => unlockSoundOnGesture(), []);
  // For cards made outside this provider (chat): the sound setting and the two-second gap still apply.
  const popSound = useCallback(() => {
    if (soundOn.current && soundGate(Date.now())) sound();
  }, [sound, soundGate]);
  const routerRef = useRef(router);
  useEffect(() => {
    routerRef.current = router;
  }, [router]);

  const chatUnread = useQuery({
    queryKey: CHAT_UNREAD_KEY,
    queryFn: async () => (await api.request<{ total?: number }>('/chat/unread'))?.total ?? 0,
    enabled: CHAT_ENABLED,
  });

  const dismiss = useCallback((key: number) => setCards((t) => t.filter((x) => x.key !== key)), []);
  const dismissAll = useCallback(() => setCards([]), []);
  // A card with the same group replaces the earlier one (grouped messages); each card times itself out.
  const notify = useCallback((card: Omit<PopCard, 'key'> & { key?: number }) => setCards((t) => addCard(t, { ...card, key: nextKey.current++ })), []);
  const toast = useCallback(
    (text: string, href = '/my-work', group?: string) =>
      notify({ kind: 'other', name: 'Portal', role: null, system: true, at: Date.now(), context: null, text, count: 1, href, openLabel: 'Open', group }),
    [notify],
  );

  useEffect(() => {
    const keeper = createTokenKeeper(fetchToken);
    const client = createClient(() => keeper.get());
    let connectedBefore = false;
    // ADR 0051: a burst of events asks for /work/counts once, and one event is counted once.
    // ADR 0056: the My Work tab counts reload with it, so a Close or a reopen on either side shows without a refresh.
    const countsLater = createDebouncedRefetch(() => {
      void qc.invalidateQueries({ queryKey: COUNTS_KEY });
      void qc.invalidateQueries({ queryKey: TAB_COUNTS_KEY });
      // ADR 0102: the dashboards, the orders and the open order's header.
      invalidateFlow(qc);
    });
    const seen = createSeenEvents();

    client.on('publication', (ctx) => {
      // Chat events go to the bus; the badge reloads for any that can change it.
      // ADR 0038: a project was closed or reopened. Badges reload; the lists wait for Show.
      const d = ctx.data as { type?: unknown; projectId?: unknown; byId?: unknown } | null;
      if (d && d.type === 'work_changed') {
        countsLater.schedule();
        // My own action is not news to me: it does not count in the "new updates" bar.
        emitWorkNotice(typeof d.projectId === 'string' ? d.projectId : null, !(typeof d.byId === 'string' && d.byId === meId.current), 'changed');
        return;
      }
      // ADR 0106: an order moved to another team. Lists and an open thread load again, so the old team's page drops it at once.
      if (d && d.type === 'projects_changed') {
        void qc.invalidateQueries({ queryKey: ['work'] });
        countsLater.schedule();
        return;
      }
      // T-282: a holder changed. Shift screens, lists, counts, search and the holding line refetch at once, so a
      // person who lost the profile sees its projects leave without a refresh.
      // T-311: an AI result is ready (ids only); the open panel reads it.
      if (emitAiResult(ctx.data)) return;
      if (d && d.type === HOLDER_CHANGED) {
        invalidateHolderChange(qc);
        return;
      }
      // T-282: a new order (ids only). Counts and the project's orders reload; the list shows the "updated" bar.
      if (d && d.type === ORDER_CREATED) {
        const projectId = typeof d.projectId === 'string' ? d.projectId : null;
        invalidateOrderCreated(qc, projectId);
        countsLater.schedule();
        emitWorkNotice(projectId, true, 'changed');
        return;
      }
      // T-301: ticket cards and the ticket counts refetch. A reminder or escalation (sla.alert) is also a
      // notification and goes on below; an opened or closed ticket makes the open project pull its new log line.
      // T-306: a stage moved (ids only): the Sales desk cards and the Work stage line refetch.
      if (d && d.type === STAGE_CHANGED) invalidateStageChange(qc);
      if (d && isTicketLive(d.type)) {
        invalidateTicketChange(qc);
        if (d.type === TICKET_OPENED || d.type === TICKET_CLOSED) {
          emitWorkNotice(typeof d.projectId === 'string' ? d.projectId : null, false);
          return;
        }
      }
      // ADR 0140: Direct Clients events have nothing to do with the old chat, so the switch below does not apply.
      if (isChatEvent(ctx.data) && ctx.data.type.startsWith('dc.')) {
        bus.emit(ctx.data);
        return;
      }
      if (isChatEvent(ctx.data) && ctx.data.type !== 'notification' && ctx.data.type !== SLA_ALERT) {
        // ADR 0052: chat events are ignored while chat is hidden.
        if (!CHAT_ENABLED) return;
        const t = ctx.data.type;
        if (t === 'message' || t === 'read' || t === 'conversation') void qc.invalidateQueries({ queryKey: CHAT_UNREAD_KEY });
        bus.emit(ctx.data);
        return;
      }
      const n = notificationFromEvent(ctx.data, mutedRef.current);
      // ADR 0047 (T-218): technical notices never count, toast or join a list (the server sends none; this is a guard).
      if (!n || isSystemNotice(n)) return;
      // ADR 0051: the same event twice (a retried broadcast, history recovery) counts once.
      if (n.eventId && !seen.firstTime(n.eventId)) return;
      qc.setQueryData<number>(UNREAD_KEY, (c) => (c ?? 0) + 1);
      // ADR 0047: the row goes on top of the loaded lists; no list is fetched again.
      insertLive(qc, n);
      // ADR 0039, 0051: badges reload shortly (debounced); the lists and an open project wait for Show.
      countsLater.schedule();
      // ADR 0123: a BDT update arrived or was marked sent; its lists reload.
      if (n.type === 'BDT_UPDATE_NEW' || n.type === 'BDT_UPDATE_SENT') void qc.invalidateQueries({ queryKey: BDT_UPDATES_KEY });
      const p = n.payload as { projectId?: unknown } | null;
      if (p && typeof p.projectId === 'string') emitWorkNotice(p.projectId);
      // ADR 0043: a muted project still counts (above) but makes no toast, sound or browser notification.
      // ADR 0053: a stale (late) event only refreshes counts and lists.
      // T-281/T-282: a silent row (silentFor names me) also counts but makes no toast, sound or browser notification.
      // A mention comes even when the chat is muted; it is never grouped with other messages.
      const mention = n.type === ORDER_MENTION;
      if ((n.muted && !mention) || n.stale || isSilentFor(n.payload, meId.current)) return;
      // ADR 0037: several notifications for one project inside ten seconds read as one.
      const projectId = noticeProject(n);
      const count = projectId && !mention ? grouper(projectId, Date.now()) : 1;
      const name = projectNameOf(n.payload);
      const grouped = count > 1 && !!projectId && !!name;
      const line = grouped ? groupedText(count, name as string) : describeNotification(n);
      const href = grouped ? `/messages?project=${projectId}` : noticeHref(n);
      notify(cardFromNotice(n, { key: 0, href, count: grouped ? count : 1, group: projectId && !mention ? `p:${projectId}` : undefined, showText: showText.current }));
      // ADR 0043: quick updates and label changes (popup: false) make no sound. Grouped messages play once.
      if (count === 1 && soundOn.current && isPopup(n) && soundGate(Date.now())) sound();
      // In the background: a browser notification, never for quick updates or status changes.
      if (isPopup(n) && browserOn.current && browserAllowed() && tabHidden()) {
        showBrowser('STA PORTAL', { body: line, tag: projectId ? `work-${projectId}` : `n-${n.id}` }, () => routerRef.current.push(href));
      }
    });
    // After a reconnect, anything missed is in the database: reload the counts and the list.
    client.on('connected', () => {
      setConnection('connected');
      if (connectedBefore) {
        void qc.invalidateQueries({ queryKey: UNREAD_KEY });
        void catchUpLists(qc);
        void qc.invalidateQueries({ queryKey: COUNTS_KEY });
        invalidateFlow(qc);
        emitWorkNotice(null, false);
        // Chat catches up from the database by cursor after a gap (CHAT-10).
        void qc.invalidateQueries({ queryKey: ['chat'] });
        bus.emit({ type: 'reconnected' });
      }
      connectedBefore = true;
    });
    client.on('connecting', () => setConnection('connecting'));
    client.on('disconnected', () => setConnection('disconnected'));
    client.connect();
    return () => {
      countsLater.cancel();
      keeper.stop();
      client.disconnect();
    };
  }, [createClient, qc, sound, notify, bus, grouper, showBrowser, soundGate]);

  // ADR 0043: a push notification clicked while this tab is open; the service worker asks the tab to open the link.
  useEffect(() => {
    if (typeof navigator === 'undefined' || !('serviceWorker' in navigator) || !navigator.serviceWorker) return;
    const sw = navigator.serviceWorker;
    const onMessage = (e: MessageEvent) => {
      const d = e.data as { type?: unknown; url?: unknown } | null;
      const url = d && d.type === 'portal:navigate' ? safeDeepLink(d.url) : null;
      if (url) routerRef.current.push(url);
    };
    sw.addEventListener('message', onMessage);
    return () => sw.removeEventListener('message', onMessage);
  }, []);

  // "(3) Portal": the unread count in the tab title, kept when a page changes the title.
  const unread = count.data ?? 0;
  useEffect(() => {
    // Compare the way the browser stores titles (whitespace collapsed and trimmed). Writing a title the browser
    // then reads back differently would trigger this observer again on every write and freeze the tab.
    const norm = (s: string) => s.replace(/\s+/g, ' ').trim();
    const apply = () => {
      const next = titleWithCount(document.title, unread);
      if (norm(next) !== norm(document.title)) document.title = next;
    };
    apply();
    if (typeof MutationObserver === 'undefined') return;
    const mo = new MutationObserver(apply);
    mo.observe(document.head, { childList: true, subtree: true, characterData: true });
    return () => mo.disconnect();
  }, [unread]);

  return (
    <UnreadContext.Provider value={count.data ?? 0}>
      <UrgentContext.Provider value={Math.min(urgent.data ?? 0, count.data ?? 0)}>
      <WorkBadgeContext.Provider value={count.data ?? 0}>
      <WorkCountsContext.Provider value={counts.data ?? null}>
      <RealtimeContext.Provider value={{ bus, connection, chatUnread: chatUnread.data ?? 0, toast, notify, popSound, showText: popupText }}>{children}</RealtimeContext.Provider>
      </WorkCountsContext.Provider>
      </WorkBadgeContext.Provider>
      </UrgentContext.Provider>
      <PopupStack cards={cards} onClose={dismiss} onCloseAll={dismissAll} />
    </UnreadContext.Provider>
  );
}
