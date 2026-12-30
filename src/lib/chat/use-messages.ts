'use client';

import { useCallback, useEffect, useReducer, useRef, useState } from 'react';
import { api } from '@/lib/api';
import { useChatEvents, type ChatEvent } from '@/lib/realtime/chat-events';
import { initialState, newClientId, reducer, rowsOf, type Message, type SendOptions } from './messages';

type Page = { messages: Message[]; hasMoreBefore: boolean; hasMoreAfter: boolean };

const PAGE = 50;
const READ_DELAY_MS = 400;
const CATCH_UP_PAGE = 100;
// The browser clock may differ a little from the server's, so changes are asked for from slightly earlier.
const CLOCK_MARGIN_MS = 15_000;

/**
 * One open conversation: the newest page, history upwards, live events, sending with a visible
 * pending state, and catching up from the database after a gap. PostgreSQL is the source of truth,
 * so any gap is closed by cursor (`after=<lastId>`), never by trusting the push.
 */
export function useMessages(conversationId: string, myId: string, aroundId: string | null = null) {
  const [state, dispatch] = useReducer(reducer, initialState);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [failure, setFailure] = useState<{ id: string; text: string } | null>(null);
  const loadError = failure?.id === conversationId ? failure.text : '';
  const setLoadError = useCallback((text: string) => setFailure({ id: conversationId, text }), [conversationId]);
  const stateRef = useRef(state);
  useEffect(() => {
    stateRef.current = state;
  }, [state]);
  const lastSync = useRef(0);
  const readTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const catching = useRef(false);

  const markReadSoon = useCallback(() => {
    if (readTimer.current) clearTimeout(readTimer.current);
    readTimer.current = setTimeout(() => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      void api.request(`/conversations/${conversationId}/read`, { method: 'POST', body: {} }).catch(() => undefined);
    }, READ_DELAY_MS);
  }, [conversationId]);

  // Open: load the newest page.
  useEffect(() => {
    let cancelled = false;
    dispatch({ type: 'reset' });
    api
      .request<Page>(`/conversations/${conversationId}/messages?${aroundId ? `around=${aroundId}` : `limit=${PAGE}`}`)
      .then((page) => {
        if (cancelled) return;
        lastSync.current = Date.now();
        dispatch({ type: 'loaded', messages: page.messages, hasMoreBefore: page.hasMoreBefore, hasMoreAfter: page.hasMoreAfter });
        if (!page.hasMoreAfter) markReadSoon();
      })
      .catch(() => !cancelled && setLoadError('Could not load messages. Check your connection and try again.'));
    return () => {
      cancelled = true;
      if (readTimer.current) clearTimeout(readTimer.current);
    };
  }, [conversationId, aroundId, markReadSoon, setLoadError]);

  const loadOlder = useCallback(async () => {
    const first = stateRef.current.items[0];
    if (!first || loadingOlder || !stateRef.current.hasMoreBefore) return;
    setLoadingOlder(true);
    try {
      const page = await api.request<Page>(`/conversations/${conversationId}/messages?before=${first.id}&limit=${PAGE}`);
      dispatch({ type: 'older', messages: page.messages, hasMoreBefore: page.hasMoreBefore });
    } catch {
      setLoadError('Could not load earlier messages.');
    } finally {
      setLoadingOlder(false);
    }
  }, [conversationId, loadingOlder, setLoadError]);

  /** After a reconnect, a wake or a focus: fetch everything newer than what is held, plus edits and deletes. */
  const catchUp = useCallback(async () => {
    const items = stateRef.current.items;
    if (!stateRef.current.loaded || catching.current || stateRef.current.hasMoreAfter) return;
    catching.current = true;
    const startedAt = Date.now();
    try {
      let lastId = items.length > 0 ? items[items.length - 1].id : null;
      for (let i = 0; i < 20; i++) {
        const q: string = lastId ? `after=${lastId}&limit=${CATCH_UP_PAGE}` : `limit=${PAGE}`;
        const page = await api.request<Page>(`/conversations/${conversationId}/messages?${q}`);
        dispatch({ type: 'merge', messages: page.messages });
        if (page.messages.length > 0) lastId = page.messages[page.messages.length - 1].id;
        if (!page.hasMoreAfter || lastId === null) break;
      }
      const since = new Date(lastSync.current - CLOCK_MARGIN_MS).toISOString();
      const changed = await api.request<Page>(`/conversations/${conversationId}/messages?changedSince=${encodeURIComponent(since)}`);
      dispatch({ type: 'merge', messages: changed.messages });
      if (changed.hasMoreAfter) {
        // More edits and deletes than one answer holds: load the newest messages again instead.
        const fresh = await api.request<Page>(`/conversations/${conversationId}/messages?limit=${PAGE}`);
        dispatch({ type: 'reset' });
        dispatch({ type: 'loaded', messages: fresh.messages, hasMoreBefore: fresh.hasMoreBefore, hasMoreAfter: false });
      }
      lastSync.current = startedAt;
      markReadSoon();
    } catch {
      // The next trigger tries again; nothing is lost in the meantime.
    } finally {
      catching.current = false;
    }
  }, [conversationId, markReadSoon]);

  const onEvent = useCallback(
    (e: ChatEvent) => {
      if (e.type === 'reconnected') {
        void catchUp();
        return;
      }
      if (e.conversationId !== conversationId) return;
      if (e.type === 'message' && e.message) {
        const m = e.message as Message;
        if (stateRef.current.hasMoreAfter) {
          // Opened on an older message: newer ones load when the reader scrolls down or jumps to the latest.
          if (e.action !== 'new') dispatch({ type: 'updateExisting', message: m });
          return;
        }
        dispatch({ type: 'merge', messages: [m] });
        if (e.action === 'new' && m.sender.id !== myId) markReadSoon();
      } else if (e.type === 'reaction') {
        dispatch({ type: 'reaction', messageId: String(e.messageId), userId: String(e.userId), emoji: String(e.emoji), active: e.active === true });
      } else if (e.type === 'hidden' && Array.isArray(e.messageIds)) {
        // "Delete for me" done in another tab of mine.
        dispatch({ type: 'hide', ids: e.messageIds.map(String) });
      } else if (e.type === 'pin') {
        dispatch({ type: 'pin', messageId: String(e.messageId), pinned: e.pinned === true });
      }
    },
    [conversationId, myId, catchUp, markReadSoon],
  );
  useChatEvents(onEvent);

  // Waking the tab, coming back online or focusing the window all close any gap.
  useEffect(() => {
    const wake = () => {
      if (document.visibilityState === 'visible') void catchUp();
    };
    document.addEventListener('visibilitychange', wake);
    window.addEventListener('focus', wake);
    window.addEventListener('online', wake);
    return () => {
      document.removeEventListener('visibilitychange', wake);
      window.removeEventListener('focus', wake);
      window.removeEventListener('online', wake);
    };
  }, [catchUp]);

  const loadNewer = useCallback(async () => {
    const items = stateRef.current.items;
    const last = items[items.length - 1];
    if (!last || !stateRef.current.hasMoreAfter) return;
    try {
      const page = await api.request<Page>(`/conversations/${conversationId}/messages?after=${last.id}&limit=${PAGE}`);
      dispatch({ type: 'newer', messages: page.messages, hasMoreAfter: page.hasMoreAfter });
      if (!page.hasMoreAfter) markReadSoon();
    } catch {
      setLoadError('Could not load newer messages.');
    }
  }, [conversationId, markReadSoon, setLoadError]);

  /** Back to the newest messages after reading older context. */
  const jumpToLatest = useCallback(async () => {
    try {
      const page = await api.request<Page>(`/conversations/${conversationId}/messages?limit=${PAGE}`);
      dispatch({ type: 'reset' });
      dispatch({ type: 'loaded', messages: page.messages, hasMoreBefore: page.hasMoreBefore, hasMoreAfter: false });
      markReadSoon();
    } catch {
      setLoadError('Could not load the latest messages.');
    }
  }, [conversationId, markReadSoon, setLoadError]);

  const post = useCallback(
    (clientId: string, body: string, options?: SendOptions) =>
      api
        .request<Message>(`/conversations/${conversationId}/messages`, {
          method: 'POST',
          body: { clientId, ...(body ? { body } : {}), ...(options?.attachments?.length ? { attachments: options.attachments } : {}), ...(options?.replyToId ? { replyToId: options.replyToId } : {}), ...(options?.mentionIds?.length ? { mentionIds: options.mentionIds } : {}), ...(options?.mentionAll ? { mentionAll: true } : {}) },
        })
        .then((m) => dispatch({ type: 'merge', messages: [m] }))
        .catch(() => dispatch({ type: 'pendingFailed', clientId })),
    [conversationId],
  );

  /** Shows the message at once as "sending", then confirms in the background. */
  const send = useCallback(
    (body: string, options?: SendOptions) => {
      if (stateRef.current.hasMoreAfter) void jumpToLatest();
      const clientId = newClientId();
      dispatch({ type: 'addPending', pending: { clientId, body, status: 'sending', createdAt: new Date().toISOString(), options } });
      return post(clientId, body, options);
    },
    [post, jumpToLatest],
  );

  /** Same clientId, so a message that did arrive is never duplicated. */
  const retry = useCallback(
    (clientId: string) => {
      const p = stateRef.current.pending.find((x) => x.clientId === clientId);
      if (!p) return;
      dispatch({ type: 'pendingSending', clientId });
      void post(clientId, p.body, p.options);
    },
    [post],
  );

  const discard = useCallback((clientId: string) => dispatch({ type: 'discardPending', clientId }), []);

  // Actions on a saved message. The server's answer is the full message, so it replaces the local copy.
  const [actionError, setActionError] = useState('');
  const run = useCallback(async (call: () => Promise<Message | undefined>) => {
    setActionError('');
    try {
      const m = await call();
      if (m) dispatch({ type: 'merge', messages: [m] });
      return true;
    } catch (e) {
      setActionError(e instanceof Error ? e.message : 'That did not work. Try again.');
      return false;
    }
  }, []);

  const edit = useCallback(
    (id: string, body: string, mentionIds: string[]) => run(() => api.request<Message>(`/messages/${id}`, { method: 'PATCH', body: { body, mentionIds } })),
    [run],
  );
  const remove = useCallback((id: string) => run(() => api.request<Message>(`/messages/${id}`, { method: 'DELETE' })), [run]);
  /** "Delete for me": the messages leave my view only. */
  const hide = useCallback(
    async (ids: string[]) => {
      setActionError('');
      try {
        await api.request('/messages/hide', { method: 'POST', body: { messageIds: ids } });
        dispatch({ type: 'hide', ids });
        return true;
      } catch (e) {
        setActionError(e instanceof Error ? e.message : 'That did not work. Try again.');
        return false;
      }
    },
    [],
  );
  const pin = useCallback(
    (id: string, pinned: boolean) => run(() => api.request<Message>(`/messages/${id}/pin`, { method: pinned ? 'PUT' : 'DELETE' })),
    [run],
  );
  /** Shows the reaction at once; if the server refuses, it is taken back. */
  const react = useCallback(
    async (id: string, emoji: string, active: boolean) => {
      dispatch({ type: 'reaction', messageId: id, userId: myId, emoji, active });
      try {
        if (active) await api.request(`/messages/${id}/reactions`, { method: 'PUT', body: { emoji } });
        else await api.request(`/messages/${id}/reactions?emoji=${emoji}`, { method: 'DELETE' });
      } catch {
        dispatch({ type: 'reaction', messageId: id, userId: myId, emoji, active: !active });
        setActionError('Could not save your reaction.');
      }
    },
    [myId],
  );

  return { state, rows: rowsOf(state), loadError, loadingOlder, loadOlder, send, retry, discard, catchUp, markReadSoon, loadNewer, jumpToLatest, edit, remove, hide, pin, react, actionError };
}
