'use client';

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';
import { useQueryClient } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { Avatar } from '@/components/ui/display';
import { ErrorState, Skeleton } from '@/components/ui/feedback';
import { CHATS_HREF, clearChatUnread, dcKeys, markRead, retryMessage, setDcUnread, upsertMessage, useDcHeader, useDcMessages } from '@/lib/direct-clients/chat-api';
import { usePeoplePanel } from '@/lib/direct-clients/people-panel-api';
import { savedChatCount } from '@/lib/direct-clients/people-panel-state';
import type { DcChatHeader, DcMessage } from '@/lib/direct-clients/types';
import { cn } from '@/lib/utils';
import { ConfirmDialog } from '../shared';
import { Composer, TemplateComposer } from './composer';
import { dayLabel, windowLeft } from './format';
import { MessageBubble } from './message-bubble';
import { FileViewer } from '@/components/chat/file-viewer';
import { dcViewerFiles, freshDcLink } from '@/lib/direct-clients/viewer-files';
import { PeopleAside } from './people-side-panel';

const pill = 'rounded-full px-3 py-1 text-xs font-medium whitespace-nowrap';

/** The current time, read again every half minute, so the reply window closes on screen too. */
function useNow(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(t);
  }, []);
  return now;
}

function Messages({ header, member }: { header: DcChatHeader; member: boolean }) {
  const id = header.clientId;
  const qc = useQueryClient();
  const q = useDcMessages(id);
  const now = useNow();
  const items = useMemo(() => [...(q.data?.pages ?? [])].reverse().flatMap((p) => p.items), [q.data]);
  const [replyTo, setReplyTo] = useState<DcMessage | null>(null);
  const [retrying, setRetrying] = useState<string | null>(null);
  const [error, setError] = useState('');
  const box = useRef<HTMLDivElement>(null);
  const atBottom = useRef(true);
  const before = useRef<number | null>(null);

  const windowOpen = header.windowOpen && (!header.windowClosesAt || new Date(header.windowClosesAt).getTime() > now);
  const lastIn = [...items].reverse().find((m) => m.direction === 'IN');
  const who = lastIn && lastIn.author !== 'Client' ? lastIn.author : 'The client';

  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    if (before.current !== null) {
      // Older messages were added above: keep the reader where they were.
      el.scrollTop += el.scrollHeight - before.current;
      before.current = null;
    } else if (atBottom.current) el.scrollTop = el.scrollHeight;
  }, [items]);

  // Read up to the newest message, on opening and as new ones arrive while the page is on screen.
  const latest = items[items.length - 1]?.id;
  const read = useRef('');
  const fresh = q.isFetchedAfterMount;
  useEffect(() => {
    const mark = () => {
      if (!fresh || !latest || read.current === latest || document.visibilityState === 'hidden') return;
      read.current = latest;
      markRead(id, latest).then(
        ({ unread }) => {
          setDcUnread(qc, unread);
          clearChatUnread(qc, id);
        },
        () => {
          read.current = '';
        },
      );
    };
    mark();
    document.addEventListener('visibilitychange', mark);
    return () => document.removeEventListener('visibilitychange', mark);
  }, [id, latest, fresh, qc]);

  const sent = (m: DcMessage) => {
    atBottom.current = true;
    upsertMessage(qc, id, m);
    void qc.invalidateQueries({ queryKey: dcKeys.chats });
  };
  const refused = () => void qc.invalidateQueries({ queryKey: dcKeys.header(id) });
  const retry = async (m: DcMessage) => {
    setRetrying(m.id);
    setError('');
    try {
      upsertMessage(qc, id, await retryMessage(m.id));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not send it again.');
    } finally {
      setRetrying(null);
    }
  };
  // A click on a file opens the viewer over this chat's files, oldest first.
  const [viewing, setViewing] = useState<{ id: string; from: HTMLElement } | null>(null);
  const { data: pages, dataUpdatedAt, refetch } = q;
  const files = useMemo(() => dcViewerFiles(items, (attachmentId) => freshDcLink(attachmentId, pages?.pages, dataUpdatedAt, refetch)), [items, pages, dataUpdatedAt, refetch]);
  const jump = (messageId: string) => document.getElementById(`dc-${messageId}`)?.scrollIntoView?.({ block: 'center' });

  return (
    <>
      <div
        ref={box}
        role="log"
        aria-label="Messages"
        className="min-h-0 flex-1 overflow-y-auto px-3 py-4 md:px-6"
        onScroll={(e) => {
          const el = e.currentTarget;
          atBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
        }}
      >
        {q.isPending ? (
          <div role="status" aria-label="Loading messages" className="space-y-3">
            <Skeleton className="h-14 w-2/3" />
            <Skeleton className="ml-auto h-14 w-2/3" />
            <Skeleton className="h-14 w-1/2" />
          </div>
        ) : q.isError && !q.data ? (
          <ErrorState text="The messages could not be loaded." onRetry={() => void q.refetch()} />
        ) : (
          <div className="flex flex-col gap-3">
            {q.hasNextPage && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-10 self-center rounded-full md:h-[34px]"
                disabled={q.isFetchingNextPage}
                onClick={() => {
                  before.current = box.current?.scrollHeight ?? null;
                  void q.fetchNextPage();
                }}
              >
                {q.isFetchingNextPage ? 'Loading…' : 'Load older messages'}
              </Button>
            )}
            {items.length === 0 && <p className="py-10 text-center text-sm text-ink-2">No messages yet.</p>}
            {items.map((m, i) => {
              const day = dayLabel(m.createdAt);
              return (
                <div key={m.id} id={`dc-${m.id}`} className="flex flex-col gap-3">
                  {(i === 0 || dayLabel(items[i - 1].createdAt) !== day) && <p className="self-center rounded-full bg-subtle px-3 py-1 text-xs text-ink-2">{day}</p>}
                  <MessageBubble message={m} canReply={header.canSend && windowOpen} retrying={retrying === m.id} onReply={setReplyTo} onRetry={(x) => void retry(x)} onOpenFile={(a, from) => setViewing({ id: a, from })} onJump={jump} />
                </div>
              );
            })}
          </div>
        )}
      </div>
      <div className={cn('shrink-0 border-t border-line bg-paper px-3 py-3 md:px-4', member && 'md:px-5')}>
        {error && (
          <p role="alert" className="mb-2 text-xs text-late-text">
            {error}
          </p>
        )}
        {header.optedOut && (
          <p role="status" className="mb-2 rounded-lg bg-late-tint px-3 py-2 text-[13px] text-late-text">
            {windowOpen ? 'The client asked to stop messages. Reply only to what they ask.' : 'The client asked to stop messages, so templates cannot be sent. You can write when they reply.'}
          </p>
        )}
        {!header.canSend ? (
          <p className="text-sm text-ink-2">{header.readOnlyReason ?? 'You can read this chat but not write in it.'}</p>
        ) : windowOpen ? (
          <Composer header={header} replyTo={replyTo} onCancelReply={() => setReplyTo(null)} onSent={sent} onRefused={refused} />
        ) : (
          !header.optedOut && <TemplateComposer header={header} who={who} onSent={sent} onRefused={refused} />
        )}
      </div>
      {viewing && <FileViewer files={files} startId={viewing.id} returnFocus={viewing.from} onClose={() => setViewing(null)} />}
    </>
  );
}

const wideScreen = () => typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(min-width: 1280px)').matches;

/** The open chat: header, messages, the box to write in, and the people panel beside them. */
export function Conversation({ clientId, member }: { clientId: string; member: boolean }) {
  const qc = useQueryClient();
  const q = useDcHeader(clientId);
  const now = useNow();
  const [people, setPeople] = useState(wideScreen);
  // The header count comes from the same list as the panel's "In this chat · N".
  const panelData = usePeoplePanel(clientId, !!q.data?.canOpenPanel).data;
  const peopleCount = useMemo(() => (panelData ? savedChatCount(panelData) : null), [panelData]);
  // Unsaved changes in the people panel: closing it asks first.
  const peopleDirty = useRef(false);
  const [askClose, setAskClose] = useState(false);
  const closePeople = useCallback(() => {
    if (peopleDirty.current) setAskClose(true);
    else setPeople(false);
  }, []);
  const markPeopleDirty = useCallback((d: boolean) => {
    peopleDirty.current = d;
  }, []);
  const saved = useCallback(() => {
    void qc.invalidateQueries({ queryKey: dcKeys.header(clientId) });
    void qc.invalidateQueries({ queryKey: dcKeys.chats });
  }, [qc, clientId]);

  const back = (
    <Link href={CHATS_HREF} scroll={false} aria-label="Back to chats" className="grid h-10 w-10 shrink-0 place-items-center rounded-full text-ink-2 hover:bg-subtle focus-visible:outline-[3px] focus-visible:outline-amber min-[1100px]:hidden">
      <ArrowLeft aria-hidden className="h-5 w-5" />
    </Link>
  );
  if (q.isPending) {
    return (
      <div role="status" aria-label="Opening chat" className="w-full space-y-3 p-4">
        <Skeleton className="h-12" />
        <Skeleton className="h-40" />
      </div>
    );
  }
  if (!q.data) {
    return (
      <div className="w-full space-y-3 p-4">
        {back}
        <ErrorState text="This chat could not be opened. You may no longer be in it." onRetry={() => void q.refetch()} />
      </div>
    );
  }
  const h = q.data;
  const open = h.windowOpen && (!h.windowClosesAt || new Date(h.windowClosesAt).getTime() > now);
  const showPeople = people && h.canOpenPanel;
  return (
    <div className="flex h-full min-h-0 w-full">
      <div className="flex min-w-0 flex-1 flex-col bg-page">
        <header className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-2 border-b border-line bg-paper px-3 py-3 md:px-4">
          {back}
          {!member && <Avatar name={h.title} size="lg" />}
          <div className="min-w-0 flex-1 basis-40">
            <h2 className={cn('truncate font-semibold', member ? 'text-[17px]' : 'text-[15px]')}>{h.title}</h2>
            <p className="truncate text-xs text-ink-2">{h.subline}</p>
          </div>
          {h.archived && <span className={cn(pill, 'bg-subtle text-ink-2')}>Archived</span>}
          {h.reachability === 'UNREACHABLE' && <span className={cn(pill, 'bg-late-tint text-late-text')}>Not reachable</span>}
          {h.reachability === 'WAITING' && <span className={cn(pill, 'bg-subtle text-ink-2')}>Waiting for delivery</span>}
          {h.optedOut && <span className={cn(pill, 'bg-late-tint text-late-text')}>Opted out</span>}
          <span className={cn(pill, open ? 'bg-done-tint text-done-text' : 'bg-subtle text-ink-2')}>
            {open ? (h.windowClosesAt ? `Reply window: ${windowLeft(h.windowClosesAt, now)}` : 'Reply window open') : 'Reply window closed'}
          </span>
          {h.canOpenPanel && (
            <Button type="button" variant={showPeople ? 'soft' : 'outline'} aria-pressed={showPeople} onClick={() => (showPeople ? closePeople() : setPeople(true))}>
              {peopleCount === null ? 'People' : `People · ${peopleCount}`}
            </Button>
          )}
        </header>
        <Messages header={h} member={member} />
      </div>
      {showPeople && <PeopleAside clientId={clientId} onSaved={saved} onClose={closePeople} onDirty={markPeopleDirty} />}
      {askClose && (
        <ConfirmDialog
          title="Discard your changes?"
          text="Your changes to the people in this chat are not saved."
          confirm="Discard"
          danger
          onClose={() => setAskClose(false)}
          onConfirm={() => {
            setAskClose(false);
            peopleDirty.current = false;
            setPeople(false);
          }}
        />
      )}
    </div>
  );
}
