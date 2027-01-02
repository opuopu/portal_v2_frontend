'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, AtSign, Bell, CheckCheck, MessageCircle, Ticket, Users, X } from 'lucide-react';
import { api, ApiError } from '@/lib/api';
import { initialsOf, avatarTint } from '@/components/ui/display';
import { dcKeys, sendMessage as sendDcMessage } from '@/lib/direct-clients/chat-api';
import type { DcChatHeader } from '@/lib/direct-clients/types';
import { markReadLocally } from '@/lib/notifications/live';
import { POP_MS, timeAgo, visibleCards, type PopCard, type PopKind, type ReplyTarget } from '@/lib/notifications/popup';
import { readPath } from '@/lib/realtime/notifications';
import { useSession } from '@/lib/auth/session';
import { cn } from '@/lib/utils';

// The on-screen notification: bottom right, newest at the bottom, at most three cards and a "more" line.

const STRIP: Record<PopKind, string> = {
  mention: 'border-l-[var(--pop-mention)]',
  message: 'border-l-[var(--pop-message)]',
  whatsapp: 'border-l-[var(--pop-wa)]',
  ticket: 'border-l-[var(--pop-ticket)]',
  issue: 'border-l-[var(--pop-issue)]',
  qc: 'border-l-[var(--pop-qc)]',
  team: 'border-l-[var(--pop-team)]',
  other: 'border-l-[var(--pop-other)]',
};
const LINE2: Record<PopKind, string> = {
  mention: 'text-[var(--pop-mention)]',
  message: 'text-[var(--pop-message-text)]',
  whatsapp: 'text-[var(--pop-wa-text)]',
  ticket: 'text-[var(--pop-ticket-text)]',
  issue: 'text-[var(--pop-issue-text)]',
  qc: 'text-[var(--pop-qc-text)]',
  team: 'text-[var(--pop-team-text)]',
  other: 'text-[var(--pop-other-text)]',
};
const BAR: Record<PopKind, string> = {
  mention: 'bg-[var(--pop-mention)]',
  message: 'bg-[var(--pop-message)]',
  whatsapp: 'bg-[var(--pop-wa)]',
  ticket: 'bg-[var(--pop-ticket)]',
  issue: 'bg-[var(--pop-issue)]',
  qc: 'bg-[var(--pop-qc)]',
  team: 'bg-[var(--pop-team)]',
  other: 'bg-[var(--pop-other)]',
};
const ICON_TINT: Record<PopKind, string> = {
  mention: 'text-[var(--pop-mention)]',
  message: 'text-[var(--pop-message)]',
  whatsapp: 'text-[var(--pop-wa)]',
  ticket: 'text-[var(--pop-ticket-text)]',
  issue: 'text-[var(--pop-issue)]',
  qc: 'text-[var(--pop-qc)]',
  team: 'text-[var(--pop-team)]',
  other: 'text-[var(--pop-other-text)]',
};
const ICON: Record<PopKind, typeof Bell> = { mention: AtSign, message: MessageCircle, whatsapp: MessageCircle, ticket: Ticket, issue: AlertTriangle, qc: CheckCheck, team: Users, other: Bell };
const KIND_NAME: Record<PopKind, string> = { mention: 'Mention', message: 'Message', whatsapp: 'WhatsApp client', ticket: 'Ticket', issue: 'Issue', qc: 'Ready for QC', team: 'Needs a team', other: 'Notification' };

/** Posts Reply through the same routes the chat composers use; the server keeps its own permission checks. */
export async function sendReply(target: ReplyTarget, body: string): Promise<void> {
  if (target.to === 'project') {
    await api.request(`/work/projects/${target.projectId}/items`, {
      method: 'POST',
      body: { kind: 'WORK_UPDATE', updateType: 'UPDATE', body, readyToShare: false, attachments: [], ...(target.orderId ? { orderId: target.orderId } : {}) },
    });
    return;
  }
  if (target.to === 'dc') {
    await sendDcMessage(target.clientId, { clientKey: crypto.randomUUID(), body });
    return;
  }
  await api.request(`/conversations/${target.conversationId}/messages`, { method: 'POST', body: { clientId: crypto.randomUUID(), body } });
}

const windowOpen = (h: DcChatHeader, now: number) => h.canSend && h.windowOpen && (!h.windowClosesAt || new Date(h.windowClosesAt).getTime() > now);

/** WhatsApp: Reply shows only when this person may send and the client's reply window is open. */
function useCanReply(target: ReplyTarget | undefined): boolean {
  const clientId = target?.to === 'dc' ? target.clientId : '';
  // The moment the card appeared; a window that closes while it is shown is caught by the server.
  const [shownAt] = useState(() => Date.now());
  const header = useQuery({
    queryKey: dcKeys.header(clientId),
    queryFn: () => api.request<DcChatHeader>(`/direct-clients/${encodeURIComponent(clientId)}/chat`),
    enabled: !!clientId,
    retry: false,
    staleTime: 30_000,
  });
  if (!target) return false;
  if (target.to !== 'dc') return true;
  return !!header.data && windowOpen(header.data, shownAt);
}

const SHOWN_ERRORS = new Set([400, 403, 409, 422]);

function Card({ card, now, onClose, onOpen }: { card: PopCard; now: number; onClose: () => void; onOpen: (href: string) => void }) {
  const qc = useQueryClient();
  const [hover, setHover] = useState(false);
  const [replying, setReplying] = useState(false);
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const canReply = useCanReply(card.reply);
  const paused = hover || replying;
  const remaining = useRef(POP_MS);

  // Seven seconds; hovering or writing a reply pauses it. A mention stays until closed.
  const stays = card.kind === 'mention';
  useEffect(() => {
    if (paused || stays) return;
    const started = Date.now();
    const t = setTimeout(onClose, remaining.current);
    return () => {
      clearTimeout(t);
      remaining.current = Math.max(0, remaining.current - (Date.now() - started));
    };
  }, [paused, stays, onClose]);

  const markRead = async () => {
    const id = card.notificationId;
    if (!id) return onClose();
    try {
      await api.request(readPath({ id }), { method: 'POST' });
      markReadLocally(qc, id, true);
      onClose();
    } catch {
      setError("Couldn't mark it read. Try again.");
    }
  };

  const send = async () => {
    const body = draft.trim();
    if (!body || !card.reply || busy) return;
    setBusy(true);
    setError(null);
    try {
      await sendReply(card.reply, body);
      onClose();
    } catch (e) {
      setError(e instanceof ApiError && SHOWN_ERRORS.has(e.status) && e.message ? e.message : "Couldn't send. Try again.");
    } finally {
      setBusy(false);
    }
  };

  if (stays) return <MentionCard card={card} now={now} onClose={onClose} onOpen={onOpen} />;
  const Icon = ICON[card.kind];
  const stop = (e: React.SyntheticEvent) => e.stopPropagation();
  const btn = 'inline-flex h-9 items-center rounded-lg border border-line bg-card px-3 text-sm font-medium text-ink hover:bg-wash focus-visible:outline-2 focus-visible:outline-ring max-[599px]:h-10 max-[599px]:px-2.5';
  const chatty = card.kind === 'message' || card.kind === 'whatsapp';
  const firstName = card.name.split(/\s+/)[0];

  return (
    <div
      role="group"
      aria-label={card.system ? KIND_NAME[card.kind] : `${KIND_NAME[card.kind]} from ${card.name}`}
      data-kind={card.kind}
      data-paused={paused}
      style={{ ['--pop-ms' as string]: `${POP_MS}ms` }}
      className={cn('pop-card pop-in group relative cursor-pointer overflow-hidden rounded-xl border-l-4 bg-card shadow-[var(--pop-shadow)]', STRIP[card.kind])}
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
      onClick={() => onOpen(card.href)}
      onKeyDown={(e) => {
        if (e.key !== 'Escape') return;
        e.stopPropagation();
        if (replying) setReplying(false);
        else onClose();
      }}
    >
      <div className="flex gap-3 px-3.5 pt-3 pb-3.5">
        <span className="relative h-10 w-10 shrink-0">
          <span aria-hidden className={cn('flex h-10 w-10 items-center justify-center rounded-full font-display text-sm font-semibold', card.system ? cn('text-primary-foreground', BAR[card.kind]) : avatarTint(card.name))}>
            {card.system ? card.name.slice(0, 1).toUpperCase() : initialsOf(card.name.replace(/[^\p{L}\p{N}\s]/gu, ' '))}
          </span>
          <span aria-hidden className="absolute -right-1 -bottom-1 flex h-5 w-5 items-center justify-center rounded-full bg-card shadow-[0_0_0_1px_var(--line)]">
            <Icon className={cn('h-3 w-3', ICON_TINT[card.kind])} strokeWidth={2.25} />
          </span>
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex items-baseline gap-1.5 pr-7">
            <span className="truncate text-[15px] font-semibold text-ink">{card.name}</span>
            {card.role && <span className="shrink-0 text-xs text-ink-2">· {card.role}</span>}
            <span className="ml-auto shrink-0 text-xs text-ink-2">{timeAgo(card.at, now)}</span>
          </div>
          {card.context && <p className={cn('truncate text-[13px] font-medium', LINE2[card.kind])}>{card.context}</p>}
          <p className="mt-1 line-clamp-2 text-sm text-ink" data-testid="pop-text">
            {card.text}
          </p>
          <div className="mt-2.5 flex flex-wrap gap-2 max-[599px]:gap-1.5" onClick={stop}>
            {chatty && canReply && (
              <button type="button" className={cn(btn, 'bg-mint')} aria-expanded={replying} onClick={() => setReplying((r) => !r)}>
                Reply
              </button>
            )}
            <Link
              href={card.href}
              className={btn}
              onClick={(e) => {
                e.preventDefault();
                onOpen(card.href);
              }}
            >
              {card.openLabel}
            </Link>
            {card.notificationId && (
              <button type="button" className={btn} onClick={() => void markRead()}>
                Mark read
              </button>
            )}
          </div>
          {replying && (
            <form
              className="mt-2.5 flex gap-2"
              onClick={stop}
              onSubmit={(e) => {
                e.preventDefault();
                void send();
              }}
            >
              <input
                autoFocus
                aria-label={`Reply to ${card.name}`}
                placeholder={`Reply to ${firstName}…`}
                value={draft}
                maxLength={4000}
                onChange={(e) => setDraft(e.target.value)}
                className="h-9 min-w-0 flex-1 rounded-lg border border-[var(--field-line)] bg-paper px-3 text-sm text-ink placeholder:text-ink-3 focus-visible:border-leaf focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-accent-bar/35 max-[599px]:h-10"
              />
              <button type="submit" disabled={busy || !draft.trim()} className="inline-flex h-9 shrink-0 items-center rounded-lg bg-primary px-3.5 text-sm font-medium text-primary-foreground hover:bg-[var(--primary-hover)] disabled:opacity-50 max-[599px]:h-10">
                Send
              </button>
            </form>
          )}
          {error && (
            <p role="alert" className="mt-1.5 text-xs text-[var(--late-text)]">
              {error}
            </p>
          )}
        </div>
      </div>
      <button
        type="button"
        aria-label="Close"
        className="absolute top-2 right-2 flex h-7 w-7 items-center justify-center rounded-full text-ink-2 opacity-0 transition-opacity group-hover:opacity-100 hover:bg-wash focus-visible:opacity-100 focus-visible:outline-2 focus-visible:outline-ring max-[599px]:h-10 max-[599px]:w-10 max-[599px]:opacity-100"
        onClick={(e) => {
          e.stopPropagation();
          onClose();
        }}
      >
        <X className="h-4 w-4" />
      </button>
      <span aria-hidden className={cn('pop-bar absolute bottom-0 left-0 h-[3px] w-full opacity-40', BAR[card.kind])} />
    </div>
  );
}

/** Splits the text so "@<my name>" can be marked. */
export function markOwnName(text: string, name: string | undefined): { text: string; own: boolean }[] {
  const tag = name?.trim() ? `@${name.trim()}` : '';
  if (!tag || !text.includes(tag)) return [{ text, own: false }];
  const out: { text: string; own: boolean }[] = [];
  text.split(tag).forEach((t, i) => {
    if (i > 0) out.push({ text: tag, own: true });
    if (t) out.push({ text: t, own: false });
  });
  return out;
}

/** The mention card: dark, an amber strip and @ badge, "mentioned you", and one Open button. It has no timer. */
function MentionCard({ card, now, onClose, onOpen }: { card: PopCard; now: number; onClose: () => void; onOpen: (href: string) => void }) {
  const user = useSafeUser();
  return (
    <div
      role="group"
      aria-label={`${card.name} mentioned you`}
      data-kind="mention"
      className="pop-card pop-in group relative overflow-hidden rounded-xl border-l-4 border-l-[var(--pop-mention)] bg-[var(--pop-mention-bg)] text-[var(--pop-mention-ink)] shadow-[var(--pop-shadow)]"
      onKeyDown={(e) => {
        if (e.key !== 'Escape') return;
        e.stopPropagation();
        onClose();
      }}
    >
      <div className="flex gap-3 px-3.5 pt-3 pb-3.5">
        <span className="relative h-10 w-10 shrink-0">
          <span aria-hidden className={cn('flex h-10 w-10 items-center justify-center rounded-full font-display text-sm font-semibold', avatarTint(card.name))}>
            {initialsOf(card.name.replace(/[^\p{L}\p{N}\s]/gu, ' '))}
          </span>
          <span aria-hidden className="absolute -right-1 -bottom-1 flex h-5 w-5 items-center justify-center rounded-full bg-[var(--pop-mention)] text-[11px] font-bold text-[var(--pop-mention-pill-ink)]">
            @
          </span>
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex items-baseline gap-1.5 pr-7 max-[599px]:pr-9">
            <span className="truncate text-[15px] font-semibold">{card.name}</span>
            <span className="shrink-0 text-xs text-[var(--pop-mention-muted)]">mentioned you</span>
            <span className="ml-auto shrink-0 text-xs text-[var(--pop-mention-muted)]">{timeAgo(card.at, now)}</span>
          </div>
          {card.context && <p className="truncate text-[13px] font-medium text-[var(--pop-mention)]">{card.context}</p>}
          <p className="mt-1 line-clamp-3 text-sm" data-testid="pop-text">
            {markOwnName(card.text, user?.name).map((part, i) =>
              part.own ? (
                <mark key={i} className="rounded-md bg-[var(--pop-mention)] px-1 font-semibold text-[var(--pop-mention-pill-ink)]">
                  {part.text}
                </mark>
              ) : (
                <span key={i}>{part.text}</span>
              ),
            )}
          </p>
          <div className="mt-2.5 flex">
            <Link
              href={card.href}
              className="inline-flex h-9 items-center rounded-lg bg-primary px-4 text-sm font-semibold text-primary-foreground hover:bg-[var(--primary-hover)] focus-visible:outline-2 focus-visible:outline-[var(--pop-mention)] max-[599px]:h-10"
              onClick={(e) => {
                e.preventDefault();
                onOpen(card.href);
              }}
            >
              {card.openLabel}
            </Link>
          </div>
        </div>
      </div>
      <button
        type="button"
        aria-label="Close"
        className="absolute top-2 right-2 flex h-7 w-7 items-center justify-center rounded-full text-[var(--pop-mention-muted)] hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-[var(--pop-mention)] max-[599px]:h-10 max-[599px]:w-10"
        onClick={onClose}
      >
        <X className="h-4 w-4" />
      </button>
    </div>
  );
}

const AVOID_SELECTOR = '[data-popup-avoid]';

/** How far to lift the stack so it does not cover a composer's Send button at the bottom right. */
export function liftFor(rects: Pick<DOMRect, 'top' | 'bottom' | 'right' | 'height'>[], width: number, height: number, stackWidth: number): number {
  let lift = 0;
  for (const r of rects) {
    if (r.height <= 0 || r.right < width - stackWidth || r.bottom < height - 240) continue;
    lift = Math.max(lift, Math.ceil(height - r.top));
  }
  return lift;
}

function useLift(active: boolean): number {
  const [lift, setLift] = useState(0);
  useEffect(() => {
    if (!active) return;
    const measure = () => {
      const phone = window.innerWidth < 600;
      const rects = [...document.querySelectorAll(AVOID_SELECTOR)].map((el) => el.getBoundingClientRect());
      setLift(liftFor(rects, window.innerWidth, window.innerHeight, phone ? window.innerWidth : 396));
    };
    measure();
    const t = setInterval(measure, 1000);
    window.addEventListener('resize', measure);
    return () => {
      clearInterval(t);
      window.removeEventListener('resize', measure);
    };
  }, [active]);
  return active ? lift : 0;
}

export function PopupStack({ cards, onClose, onCloseAll }: { cards: PopCard[]; onClose: (key: number) => void; onCloseAll: () => void }) {
  const router = useRouter();
  const [now, setNow] = useState(() => Date.now());
  const { shown, more } = visibleCards(cards);
  const lift = useLift(cards.length > 0);
  useEffect(() => {
    if (cards.length === 0) return;
    const t = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(t);
  }, [cards.length]);

  const open = (key: number) => (href: string) => {
    onClose(key);
    router.push(href);
  };

  return (
    <div
      aria-live="polite"
      aria-relevant="additions"
      aria-label="Notifications"
      data-testid="popup-stack"
      style={{ ['--pop-lift' as string]: `${lift}px` }}
      className="pointer-events-none fixed right-4 bottom-[calc(16px+var(--pop-lift))] z-40 flex w-[380px] flex-col gap-2.5 max-[599px]:right-3 max-[599px]:bottom-[calc(12px+var(--pop-lift))] max-[599px]:left-3 max-[599px]:w-auto"
    >
      {more > 0 && (
        <div className="pointer-events-auto flex items-center justify-between gap-3 rounded-xl bg-[var(--pop-more)] py-2 pr-2 pl-4 text-sm text-white">
          <span>
            +{more} more notification{more === 1 ? '' : 's'}
          </span>
          <button
            type="button"
            className="inline-flex h-9 items-center rounded-lg border border-white/30 px-3 font-medium hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-white max-[599px]:h-10"
            onClick={() => {
              onCloseAll();
              router.push('/activity');
            }}
          >
            Open all
          </button>
        </div>
      )}
      {shown.map((c) => (
        <div key={c.key} className="pointer-events-auto">
          <CardSlot card={c} now={now} onClose={onClose} onOpen={open(c.key)} />
        </div>
      ))}
    </div>
  );
}

/** Keeps onClose stable per card so the card's timer is not restarted on every render. */
function CardSlot({ card, now, onClose, onOpen }: { card: PopCard; now: number; onClose: (key: number) => void; onOpen: (href: string) => void }) {
  const closeRef = useRef(onClose);
  useEffect(() => {
    closeRef.current = onClose;
  }, [onClose]);
  const [close] = useState(() => () => closeRef.current(card.key));
  return <Card card={card} now={now} onClose={close} onOpen={onOpen} />;
}

/** The signed-in user, or null outside the session provider (tests, previews). */
function useSafeUser() {
  try {
    return useSession().user ?? null;
  } catch {
    return null;
  }
}
