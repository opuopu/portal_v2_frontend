'use client';

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { dayKey, type Row } from '@/lib/chat/messages';
import { MessageItem, PendingItem } from './message-item';

type Props = {
  rows: Row[];
  myId: string;
  isGroup: boolean;
  loaded: boolean;
  hasMoreBefore: boolean;
  loadingOlder: boolean;
  loadError: string;
  firstUnreadId: string | null;
  /** A message to scroll to and highlight once loaded (from a search result). */
  focusId?: string | null;
  hasMoreAfter?: boolean;
  onLoadNewer?: () => Promise<void>;
  onJumpLatest?: () => Promise<void>;
  loadOlder: () => Promise<void>;
  onRetry: (clientId: string) => void;
  onDiscard: (clientId: string) => void;
};

const NEAR_BOTTOM = 80;
const NEAR_TOP = 120;

const dayLabel = (iso: string) => {
  const d = new Date(iso);
  const today = new Date();
  const yesterday = new Date(today.getTime() - 86_400_000);
  if (d.toDateString() === today.toDateString()) return 'Today';
  if (d.toDateString() === yesterday.toDateString()) return 'Yesterday';
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
};

/** A small centred label, like the date chips in WhatsApp. */
function DayChip({ label }: { label: string }) {
  return (
    <p className="my-3 flex justify-center">
      <span className="bubble-shadow rounded-lg bg-paper px-3 py-1 text-xs text-ink-2">{label}</span>
    </p>
  );
}

/** The full-width "N unread messages" bar. */
function UnreadBar({ count }: { count: number }) {
  return (
    <p className="my-3 flex items-center gap-3 text-xs font-medium text-brand"><span aria-hidden className="h-px flex-1 bg-brand/30" /><span className="bubble-shadow rounded-full bg-paper px-3 py-1">{count > 0 ? `${count} unread ${count === 1 ? 'message' : 'messages'}` : 'Unread messages'}</span><span aria-hidden className="h-px flex-1 bg-brand/30" /></p>
  );
}

type LaidOut = { row: Row; when: string; newDay: boolean; showSender: boolean; startsRun: boolean };

/** Which rows start a new day, and which show the sender's name (the first of a run in a group). */
function layoutRows(rows: Row[], myId: string, isGroup: boolean): LaidOut[] {
  const out: LaidOut[] = [];
  let prevDay = '';
  let prevSender = '';
  for (const row of rows) {
    const when = row.kind === 'message' ? row.message.createdAt : row.pending.createdAt;
    const day = dayKey(when);
    const newDay = day !== prevDay;
    prevDay = day;
    if (row.kind === 'pending') {
      out.push({ row, when, newDay, showSender: false, startsRun: newDay || prevSender !== myId });
      prevSender = myId;
      continue;
    }
    const m = row.message;
    const startsRun = newDay || prevSender !== m.sender.id || m.type === 'SYSTEM';
    out.push({ row, when, newDay, showSender: isGroup && startsRun, startsRun });
    prevSender = m.type === 'SYSTEM' ? '' : m.sender.id;
  }
  return out;
}

/**
 * Messages oldest to newest, anchored at the bottom. New messages keep the view at the bottom only
 * if the reader was already there; otherwise a round arrow appears, with the number of new messages from others. History loads when the
 * reader scrolls near the top, without moving what they are looking at. Long lists stay light because
 * rows outside the screen skip layout and paint (content-visibility).
 */
export function MessageList({ rows, myId, isGroup, loaded, hasMoreBefore, loadingOlder, loadError, firstUnreadId, focusId = null, hasMoreAfter = false, onLoadNewer, onJumpLatest, loadOlder, onRetry, onDiscard }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const atBottom = useRef(!focusId);
  const heightBeforeLoad = useRef<number | null>(null);
  const lastCount = useRef(0);
  const [newCount, setNewCount] = useState(0);
  const [away, setAway] = useState(false);

  const scrollToBottom = useCallback(() => {
    const el = box.current;
    if (el) el.scrollTop = el.scrollHeight;
    atBottom.current = true;
    setNewCount(0);
    setAway(false);
  }, []);

  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    if (heightBeforeLoad.current !== null) {
      // History was added above: keep the reader where they were.
      el.scrollTop += el.scrollHeight - heightBeforeLoad.current;
      heightBeforeLoad.current = null;
    } else if (atBottom.current) {
      el.scrollTop = el.scrollHeight;
    } else if (rows.length > lastCount.current) {
      // Only what other people wrote counts; my own messages are not "new" to me.
      const added = rows.slice(lastCount.current).filter((r) => r.kind === 'message' && r.message.sender.id !== myId).length;
      if (added > 0) setNewCount((c) => c + added);
    }
    lastCount.current = rows.length;
  }, [rows, myId]);

  const requestOlder = useCallback(() => {
    const el = box.current;
    if (!el || loadingOlder || !hasMoreBefore) return;
    heightBeforeLoad.current = el.scrollHeight;
    void loadOlder();
  }, [loadOlder, loadingOlder, hasMoreBefore]);

  const onScroll = () => {
    const el = box.current;
    if (!el) return;
    atBottom.current = !hasMoreAfter && el.scrollHeight - el.scrollTop - el.clientHeight < NEAR_BOTTOM;
    if (atBottom.current) setNewCount(0);
    setAway(!atBottom.current);
    if (hasMoreAfter && el.scrollHeight - el.scrollTop - el.clientHeight < NEAR_BOTTOM) void onLoadNewer?.();
    if (el.scrollTop < NEAR_TOP) requestOlder();
  };

  // Opened from a search result: show that message in the middle and mark it for a moment.
  useEffect(() => {
    if (!loaded || !focusId) return;
    const el = document.getElementById(`m-${focusId}`);
    el?.scrollIntoView?.({ block: 'center' });
    el?.classList.add('bg-accent-soft');
    const t = setTimeout(() => el?.classList.remove('bg-accent-soft'), 2500);
    return () => clearTimeout(t);
  }, [loaded, focusId]);

  const jumpToUnread = () => {
    document.getElementById(`m-${firstUnreadId}`)?.scrollIntoView({ block: 'center' });
    atBottom.current = false;
  };

  const layout = useMemo(() => layoutRows(rows, myId, isGroup), [rows, myId, isGroup]);
  const unreadCount = useMemo(() => {
    const at = layout.findIndex((l) => l.row.kind === 'message' && l.row.message.id === firstUnreadId);
    return at < 0 ? 0 : layout.slice(at).filter((l) => l.row.kind === 'message' && l.row.message.type !== 'SYSTEM' && l.row.message.sender.id !== myId).length;
  }, [layout, firstUnreadId, myId]);

  if (!loaded && !loadError) return <p className="flex-1 p-6 text-sm text-muted-foreground">Loading messages…</p>;
  if (loadError && rows.length === 0) {
    return (
      <p role="alert" className="flex-1 p-6 text-sm">
        {loadError}
      </p>
    );
  }

  return (
    <div className="relative flex min-h-0 flex-1 flex-col">
      {firstUnreadId && (
        <div className="flex justify-center border-b border-line bg-surface p-2">
          <Button type="button" size="sm" variant="outline" onClick={jumpToUnread}>
            Jump to first unread
          </Button>
        </div>
      )}
      <div ref={box} onScroll={onScroll} className="min-h-0 flex-1 overflow-y-auto px-4 py-3 md:px-[8%]" role="log" aria-label="Messages" aria-live="polite">
        {hasMoreBefore && (
          <div className="flex justify-center py-2">
            <Button type="button" size="sm" variant="ghost" onClick={requestOlder} disabled={loadingOlder}>
              {loadingOlder ? 'Loading earlier messages…' : 'Load earlier messages'}
            </Button>
          </div>
        )}
        {loadError && <p role="alert" className="text-center text-sm text-late-text">{loadError}</p>}
        {rows.length === 0 && <p className="py-10 text-center text-sm text-ink-2">No messages yet. Say hello.</p>}
        {layout.map(({ row, when, newDay, showSender, startsRun }) => {
          if (row.kind === 'pending') {
            return (
              <div key={row.pending.clientId} className={startsRun ? 'pt-3' : 'pt-0.5'}>
                {newDay && <DayChip label={dayLabel(when)} />}
                <PendingItem pending={row.pending} startsRun={startsRun} onRetry={onRetry} onDiscard={onDiscard} />
              </div>
            );
          }
          const m = row.message;
          return (
            <div key={m.id} id={`m-${m.id}`} className={startsRun ? 'pt-3' : 'pt-0.5'} style={{ contentVisibility: 'auto', containIntrinsicSize: 'auto 56px' }}>
              {newDay && <DayChip label={dayLabel(when)} />}
              {m.id === firstUnreadId && <UnreadBar count={unreadCount} />}
              <MessageItem message={m} mine={m.sender.id === myId} showSender={showSender} startsRun={startsRun} />
            </div>
          );
        })}
      </div>
      {hasMoreAfter && (
        <div className="flex justify-center gap-2 border-t border-line bg-surface p-2">
          <Button type="button" size="sm" variant="outline" onClick={() => void onLoadNewer?.()}>
            Load newer messages
          </Button>
          <Button type="button" size="sm" onClick={() => void onJumpLatest?.()}>
            Jump to latest
          </Button>
        </div>
      )}
      {(newCount > 0 || (away && !hasMoreAfter)) && (
        <div className="absolute right-4 bottom-3">
          <button
            type="button"
            aria-label={newCount > 0 ? `Jump to latest, ${newCount} new ${newCount === 1 ? 'message' : 'messages'}` : 'Jump to latest'}
            className="chat-menu-shadow relative flex h-[42px] w-[42px] items-center justify-center rounded-full bg-background text-ink-2 hover:bg-surface focus-visible:outline-2 focus-visible:outline-ring"
            onClick={scrollToBottom}
          >
            <ChevronDown aria-hidden className="h-5 w-5" />
            {newCount > 0 && (
              <span aria-hidden className="absolute -top-2 -right-1 flex h-5 min-w-5 items-center justify-center rounded-full bg-mine-text px-1.5 text-xs font-medium text-white">
                {newCount > 99 ? '99+' : newCount}
              </span>
            )}
          </button>
        </div>
      )}
    </div>
  );
}
