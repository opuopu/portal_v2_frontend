'use client';

import { useCallback, useContext, useEffect, useRef, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { useSession } from '@/lib/auth/session';
import { conversationTitle, isMuted } from '@/lib/chat/format';
import { trackNotification } from '@/lib/chat/forget';
import type { Conversation } from '@/lib/chat/types';
import { playBeep } from '@/lib/realtime/notifications';
import { HIDDEN_TEXT } from '@/lib/notifications/popup';
import { RealtimeContext, type ChatEvent } from '@/lib/realtime/chat-events';

type Show = (title: string, options: { body: string; tag: string }, onClick: () => void) => void;

const browserNotify: Show = (title, options, onClick) => {
  const n = new Notification(title, options);
  trackNotification(options.tag, n);
  n.onclick = () => {
    window.focus();
    onClick();
    n.close();
  };
};

const canNotify = () => typeof Notification !== 'undefined' && Notification.permission === 'granted';
const looking = () => typeof document !== 'undefined' && document.visibilityState === 'visible' && document.hasFocus();

type Incoming = { sender: { id: string; fullName: string }; body: string | null; mentionIds?: string[]; attachments?: unknown[] };

/**
 * Tells the person about new chat messages when they are not already looking at that chat:
 * a small in-app notice while the portal is in front, a desktop notification when it is not.
 * A muted chat is silent unless the message mentions them (a mention also arrives as a
 * notification of its own, which the portal already shows in-app).
 */
export function ChatNotifier({ show = browserNotify, beep = playBeep }: { show?: Show; beep?: () => void }) {
  const { bus, toast, notify, popSound, showText } = useContext(RealtimeContext);
  const { user } = useSession();
  const params = useParams<{ id?: string }>();
  const router = useRouter();
  const qc = useQueryClient();
  const me = user?.id ?? '';
  const openId = params?.id ?? null;
  const latest = useRef({ me, openId });
  useEffect(() => {
    latest.current = { me, openId };
  }, [me, openId]);

  const conversationOf = useCallback(
    async (id: string): Promise<Conversation | null> => {
      const lists = qc.getQueriesData<Conversation[]>({ queryKey: ['chat', 'conversations'] });
      for (const [, data] of lists) {
        const found = data?.find((c) => c.id === id);
        if (found) return found;
      }
      try {
        return await qc.fetchQuery({ queryKey: ['chat', 'conversation', id], queryFn: () => api.request<Conversation>(`/conversations/${id}`), staleTime: 60_000 });
      } catch {
        return null;
      }
    },
    [qc],
  );

  useEffect(() => {
    const onEvent = async (e: ChatEvent) => {
      if (e.type !== 'message' || e.action !== 'new') return;
      const m = e.message as Incoming;
      const { me: myId, openId: open } = latest.current;
      if (!m || m.sender.id === myId) return;
      const cid = String(e.conversationId);
      const mentioned = m.mentionIds?.includes(myId) ?? false;
      if (looking() && open === cid) return; // they are reading it right now

      const c = await conversationOf(cid);
      if (!c) return;
      if (isMuted(c) && !mentioned) return;

      const title = conversationTitle(c);
      const text = m.body?.trim() ? m.body.trim().slice(0, 120) : 'Sent a file';
      const line = `${m.sender.fullName}: ${text}`;
      if (looking()) {
        if (!mentioned) {
          if (notify) {
            notify({
              kind: 'message',
              name: m.sender.fullName,
              role: null,
              system: false,
              at: Date.now(),
              context: title,
              text: showText === false ? HIDDEN_TEXT : text,
              count: 1,
              href: `/chat/${cid}`,
              openLabel: 'Open chat',
              group: `c:${cid}`,
              reply: { to: 'chat', conversationId: cid },
            });
            (popSound ?? beep)();
          } else {
            toast?.(`${title} · ${line}`, `/chat/${cid}`);
            beep();
          }
        }
      } else if (canNotify()) {
        show(title, { body: line, tag: cid }, () => router.push(`/chat/${cid}`));
      }
    };
    return bus.subscribe((e) => void onEvent(e));
  }, [bus, toast, notify, popSound, showText, show, beep, router, conversationOf]);

  return null;
}

/** The button that asks for desktop notifications. The browser only allows asking after a click. */
export function EnableDesktopNotifications() {
  // This renders only after the session has loaded in the browser, so reading the permission here is safe.
  const [permission, setPermission] = useState<NotificationPermission | 'unsupported'>(() =>
    typeof Notification === 'undefined' ? 'unsupported' : Notification.permission,
  );
  if (permission !== 'default') return null;
  return (
    <div className="border-b border-line px-3 py-2 text-sm">
      <button
        type="button"
        className="underline underline-offset-2 focus-visible:outline-2 focus-visible:outline-ring"
        onClick={() => void Notification.requestPermission().then((p) => setPermission(p))}
      >
        Turn on desktop notifications
      </button>
    </div>
  );
}
