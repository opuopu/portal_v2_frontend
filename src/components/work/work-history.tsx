'use client';

import { useEffect, useRef, useState } from 'react';
import { Calendar, Check, ChevronDown, CircleCheck, Copy, FileText, Flag, ImageIcon, Info } from 'lucide-react';
import { buttonVariants } from '@/components/ui/button';
import { Chip } from '@/components/ui/display';
import { DateDivider, LogLine, SystemNote } from '@/components/ui/conversation';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { withParam } from '@/lib/work/paging';
import { api } from '@/lib/api';
import { openAttachment } from '@/lib/update-sheet/files';
import { cn } from '@/lib/utils';
import {
  KIND_LABEL,
  SIDE_NAME,
  STATUS_LABEL,
  buildTimeline,
  clock,
  dayKey,
  dayLabel,
  firstName,
  fullLogText,
  initials,
  logLine,
  otherSide,
  quote,
  type Attachment as AttachmentT,
  type Item,
  type ItemStatus,
  type ProjectView,
  type Side,
  type WorkEvent,
} from '@/lib/work/v2';

/** Sales and Operation are never told apart by colour: the side is small grey text next to the name. */
const BUBBLE = { mine: 'bubble-shadow bg-bubble-out', theirs: 'bubble-shadow border border-line bg-bubble-in' } as const;

export function StatusChip({ status }: { status: ItemStatus }) {
  const tone = status === 'NEW' ? 'new' : status === 'ACKNOWLEDGED' ? 'ack' : 'done';
  return (
    <Chip tone={tone}>
      <span className="inline-flex items-center gap-1">
        {status === 'DONE' && <Check aria-hidden className="h-3 w-3" />}
        {STATUS_LABEL[status]}
      </span>
    </Chip>
  );
}

const CHIP_TONE: Record<ItemStatus, string> = {
  NEW: 'bg-chip-new-bg text-chip-new-ink',
  ACKNOWLEDGED: 'bg-chip-ack-bg text-chip-ack-ink',
  DONE: 'bg-chip-done-bg text-chip-done-ink',
};

/**
 * The status chip in the bubble's top-right corner. For the person allowed to change it, it is the control:
 * "New ▾" opens a small menu with Acknowledged and Done. For everyone else it is a plain chip whose tooltip
 * says who set it and when.
 */
export function StatusControl({ status, canSet, hint, onSet }: { status: ItemStatus; canSet: boolean; hint: string; onSet: (s: 'ACKNOWLEDGED' | 'DONE') => void }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false);
    };
    const key = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', away);
    document.addEventListener('keydown', key);
    return () => {
      document.removeEventListener('mousedown', away);
      document.removeEventListener('keydown', key);
    };
  }, [open]);
  const body = (
    <>
      {status === 'DONE' && <Check aria-hidden className="h-3.5 w-3.5" />}
      {STATUS_LABEL[status]}
    </>
  );
  const chip = cn('inline-flex h-[22px] shrink-0 items-center gap-1 rounded-full px-2 text-[12px] font-medium whitespace-nowrap', CHIP_TONE[status]);
  if (!canSet)
    return (
      <span className={chip} title={hint}>
        {body}
      </span>
    );
  return (
    <div ref={box} className="relative shrink-0">
      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`Status: ${STATUS_LABEL[status]}. Change status`}
        title={hint}
        onClick={() => setOpen((v) => !v)}
        className={cn(chip, 'hover:brightness-95 focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-accent-bar/35')}
      >
        {body}
        <ChevronDown aria-hidden className="h-3 w-3" />
      </button>
      {open && (
        <div role="menu" className="absolute top-full right-0 z-20 mt-1 min-w-36 rounded-lg border border-line bg-paper p-1">
          {(['ACKNOWLEDGED', 'DONE'] as const).map((s) => (
            <button
              key={s}
              type="button"
              role="menuitemradio"
              aria-checked={status === s}
              onClick={() => {
                setOpen(false);
                if (s !== status) onSet(s);
              }}
              className="flex h-8 w-full items-center gap-2 rounded-md px-2 text-left text-sm text-ink hover:bg-surface"
            >
              {s === 'DONE' ? (
                <Check aria-hidden className="h-3.5 w-3.5 text-chip-done-ink" />
              ) : (
                <span aria-hidden className="mx-[3px] h-2 w-2 rounded-full bg-chip-ack-ink" />
              )}
              {STATUS_LABEL[s]}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/** "Copy for client": a 16px icon by the time; turns into a check for a moment after a click. */
function CopyIcon({ onCopy }: { onCopy: () => void }) {
  const [done, setDone] = useState(false);
  useEffect(() => {
    if (!done) return;
    const t = setTimeout(() => setDone(false), 1500);
    return () => clearTimeout(t);
  }, [done]);
  return (
    <button
      type="button"
      aria-label="Copy for client"
      title="Copy for client"
      onClick={() => {
        setDone(true);
        onCopy();
      }}
      className="-m-1 rounded p-1 text-bubble-meta hover:text-ink focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-accent-bar/35"
    >
      {done ? <Check aria-hidden className="h-4 w-4 text-chip-done-ink" /> : <Copy aria-hidden className="h-4 w-4" />}
    </button>
  );
}

/** Initials (or one letter) on a soft neutral tint. */
export function Avatar({ name, className, size = 30, letter }: { name: string; className?: string; size?: number; /** Shown instead of the initials of `name`. */ letter?: string }) {
  return (
    <span
      aria-hidden
      style={{ width: size, height: size, fontSize: Math.round(size * 0.4) }}
      className={cn('inline-flex shrink-0 items-center justify-center rounded-full bg-subtle font-medium text-ink-2', className)}
    >
      {letter ?? initials(name)}
    </span>
  );
}

export function useDownloadUrl(key: string) {
  return useQuery({
    queryKey: ['file-url', key],
    queryFn: () => api.request<{ url: string }>(`/files/download-url?key=${encodeURIComponent(key)}`).then((r) => r.url),
    staleTime: 4 * 60_000,
  });
}

function formatSize(n: number) {
  if (n >= 1024 * 1024) return `${(n / 1024 / 1024).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(n / 1024))} KB`;
}

function Attachment({ a }: { a: AttachmentT }) {
  const isImage = a.contentType.startsWith('image/');
  const q = useDownloadUrl(a.key);
  if (!isImage) {
    return (
      <button
        type="button"
        onClick={() => void openAttachment(a.key)}
        className="flex h-10 w-[220px] max-w-full items-center gap-2 rounded-lg border border-line bg-paper px-2.5 text-left hover:bg-surface focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-accent-bar/35"
      >
        <FileText aria-hidden className="h-4 w-4 shrink-0 text-ink-2" />
        <span className="min-w-0">
          <span className="block truncate text-[13px] text-ink">{a.name}</span>
          <span className="block text-[11px] text-ink-3">{formatSize(a.size)}</span>
        </span>
      </button>
    );
  }
  return (
    <button
      type="button"
      onClick={() => (q.data ? window.open(q.data, '_blank', 'noopener') : void openAttachment(a.key))}
      className="w-[220px] max-w-full overflow-hidden rounded-lg border border-line bg-paper text-left focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-accent-bar/35"
    >
      <span className="flex min-h-[110px] items-center justify-center bg-surface text-ink-3">
        {q.data ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={q.data} alt={a.name} className="block max-h-[220px] w-full object-cover" />
        ) : (
          <ImageIcon aria-hidden className="h-7 w-7" />
        )}
      </span>
      <span className="block truncate px-2 py-1 text-[13px] text-ink">{a.name}</span>
    </button>
  );
}

function Files({ item }: { item: Item }) {
  if (item.attachments.length === 0) return null;
  return (
    <div className="mt-2 flex flex-wrap gap-2">
      {item.attachments.map((a) => (
        <Attachment key={a.id} a={a} />
      ))}
    </div>
  );
}

export type BubbleActions = {
  onStatus: (item: Item, status: 'ACKNOWLEDGED' | 'DONE', copied?: boolean) => void;
  onTakeOver: (item: Item) => void;
  onCancel: (item: Item) => void;
};

/** One item of the history: the bubble (status chip control, copy icon, time), and under it the grey log lines. */
export function ItemBubble({
  item,
  events,
  mySide,
  first,
  focused,
  actions,
}: {
  item: Item;
  events: WorkEvent[];
  mySide: Side | null;
  first: boolean;
  focused?: boolean;
  actions: BubbleActions;
}) {
  const [showAll, setShowAll] = useState(false);
  // Soft brand ring for 3 seconds when the item was linked from the queue or a notification.
  const [faded, setFaded] = useState(false);
  useEffect(() => {
    if (!focused) return;
    const t = setTimeout(() => setFaded(true), 3000);
    return () => clearTimeout(t);
  }, [focused]);
  const mine = item.mine;
  const lines = events.map(logLine).filter((l): l is string => l !== null);
  const visible = lines.length > 3 && !showAll ? lines.slice(-2) : lines;
  const receiving = mySide !== null && mySide !== item.fromSide;
  const hasStatus = item.status !== null;
  const ownerFirst = firstName(item.owner);
  const locked = hasStatus && receiving && !!item.owner && !item.canSetStatus;
  const notOpened = hasStatus && !item.openedByReceiver;
  const copyable = item.canSetStatus && mySide === 'SALES' && item.kind === 'WORK_UPDATE';
  const isRequest = item.kind === 'CLIENT_WANTS_UPDATE' || item.kind === 'ASK_FEEDBACK';
  // The connector line shows only when something sits under the bubble.
  const hasBelow = visible.length > 0 || notOpened || item.canTakeOver || item.canCancel;
  // The chip's tooltip: who set the status and when, or who holds it when this person may not change it.
  const lastStatus = [...events].reverse().find((e) => e.type === 'STATUS_CHANGED');
  const hint = locked
    ? `Handled by ${ownerFirst} · only ${ownerFirst} can change this status`
    : lastStatus
      ? (logLine(lastStatus) ?? '')
      : `Sent by ${firstName(item.createdBy)} · ${clock(item.createdAt)}`;

  return (
    <div
      id={`item-${item.id}`}
      className={cn('flex w-full flex-col', mine ? 'items-end' : 'items-start', first ? 'mt-3' : 'mt-[3px]')}
    >
      <div className={cn('flex max-w-[65%] min-w-[240px] gap-2', mine && 'flex-row-reverse')}>
        {!mine && (first ? <Avatar name={item.createdBy.fullName} /> : <span className="w-[30px] shrink-0" />)}
        <div className={cn('min-w-0 rounded-lg px-3 py-2 [overflow-wrap:anywhere]', mine ? BUBBLE.mine : BUBBLE.theirs, focused && !faded && 'ring-2 ring-brand/40')}>
          {first && !mine && (
            <p className="text-[13px] font-medium text-ink">
              {firstName(item.createdBy)} <span className="font-normal text-ink-2">· {SIDE_NAME[item.fromSide]}</span>
            </p>
          )}
          <div className="flex items-center justify-between gap-3">
            <span className="text-[11px] text-ink-2">{KIND_LABEL[item.kind]}</span>
            {item.status && <StatusControl status={item.status} canSet={item.canSetStatus} hint={hint} onSet={(st) => actions.onStatus(item, st)} />}
          </div>
          {item.readyToShare && <p className="text-[11px] font-medium text-chip-done-ink">Ready to share with client as-is</p>}
          {!isRequest && item.body && <p className="mt-1 whitespace-pre-wrap text-sm leading-normal text-ink">{item.body}</p>}
          <Files item={item} />
          <div className="mt-1 flex items-center justify-between gap-3">
            {copyable ? <CopyIcon onCopy={() => actions.onStatus(item, 'DONE', true)} /> : <span />}
            <span className="text-[11px] whitespace-nowrap text-bubble-meta">{clock(item.createdAt)}</span>
          </div>
        </div>
      </div>

      {hasBelow && (
        <div
          className={cn(
            'relative mt-0 flex max-w-[65%] flex-col gap-1 border-line pb-3 pt-2',
            mine ? 'mr-[14px] items-end border-r-2 pr-3' : 'ml-[58px] items-start border-l-2 pl-3',
          )}
        >
          <span
            aria-hidden
            className={cn(
              'absolute bottom-0 h-[10px] w-[10px] border-b-2 border-line',
              mine ? '-right-[2px] rounded-br-[10px] border-r-2' : '-left-[2px] rounded-bl-[10px] border-l-2',
            )}
          />
          {item.canTakeOver && (
            <button type="button" onClick={() => actions.onTakeOver(item)} className="text-[12px] text-brand underline">
              Take over
            </button>
          )}
          {item.canCancel && (
            <button type="button" onClick={() => actions.onCancel(item)} className="text-[12px] text-ink-3 underline">
              Cancel
            </button>
          )}
          {visible.map((l, i) => (
            <LogLine key={i}>{l}</LogLine>
          ))}
          {lines.length > 3 && !showAll && (
            <button type="button" onClick={() => setShowAll(true)} className="text-xs text-ink-3 underline">
              Show all {lines.length}
            </button>
          )}
          {notOpened && <LogLine>Not opened by {SIDE_NAME[otherSide(item.fromSide)]} yet</LogLine>}
        </div>
      )}
    </div>
  );
}

/** ADR 0058: "Portal Bot · Instruction Sheet: <link>" on a project imported from KAM. Notifies nobody. */
export function PortalBotBubble({ url, at }: { url: string; at: string }) {
  return (
    <div className="mt-3 flex w-full items-start">
      <div className="flex max-w-[65%] min-w-[240px] gap-2">
        <Avatar name="Portal Bot" letter="P" />
        <div className={cn('min-w-0 rounded-lg px-3 py-2 [overflow-wrap:anywhere]', BUBBLE.theirs)}>
          <p className="text-sm leading-normal text-ink">
            <span className="font-medium">Portal Bot</span> · Instruction Sheet:{' '}
            <a href={url} target="_blank" rel="noopener noreferrer" className="text-brand underline underline-offset-2">
              {url}
            </a>
          </p>
          <p className="mt-1 text-right text-[11px] whitespace-nowrap text-bubble-meta">{clock(at)}</p>
        </div>
      </div>
    </div>
  );
}

const NOTE_ICON = {
  general: <Info aria-hidden />,
  issue: <Flag aria-hidden />,
  meeting: <Calendar aria-hidden />,
  resolved: <CircleCheck aria-hidden />,
} as const;

/** A quick update is one compact line with no header; it groups like any message. */
function QuickBubble({ item, first }: { item: Item; first: boolean }) {
  const mine = item.mine;
  return (
    <div id={`item-${item.id}`} className={cn('flex w-full', mine ? 'justify-end' : 'justify-start', first ? 'mt-3' : 'mt-0.5')}>
      <div className={cn('flex max-w-[65%] min-w-[240px] gap-2', mine && 'flex-row-reverse')}>
        {!mine && (first ? <Avatar name={item.createdBy.fullName} /> : <span className="w-[30px] shrink-0" />)}
        <div className={cn('min-w-0 rounded-lg px-3 py-2 [overflow-wrap:anywhere]', mine ? BUBBLE.mine : BUBBLE.theirs)}>
          {first && !mine && (
            <p className="text-[13px] font-medium text-ink">
              {firstName(item.createdBy)} <span className="font-normal text-ink-2">· {SIDE_NAME[item.fromSide]}</span>
            </p>
          )}
          <p className="text-sm leading-normal text-ink">
            {item.body} <span className="ml-1 text-[11px] text-bubble-meta">{clock(item.createdAt)}</span>
          </p>
        </div>
      </div>
    </div>
  );
}

export function History({ view, focusId, actions }: { view: ProjectView; focusId: string | null; actions: BubbleActions }) {
  const timeline = buildTimeline(view);
  const byItem = new Map<string, WorkEvent[]>();
  for (const e of view.events) {
    if (e.itemId) byItem.set(e.itemId, [...(byItem.get(e.itemId) ?? []), e]);
  }
  return (
    <>
      {timeline.map((t) => {
        if (t.kind === 'date')
          return (
            <div key={t.key} className="my-3">
              <DateDivider label={t.label} />
            </div>
          );
        if (t.kind === 'note')
          return (
            <div key={t.key} className="my-2">
              <SystemNote icon={NOTE_ICON[t.tone]}>{t.text}</SystemNote>
            </div>
          );
        if (t.kind === 'bot') return <PortalBotBubble key={t.key} url={t.url} at={t.at} />;
        if (t.item.kind === 'QUICK_UPDATE') return <QuickBubble key={t.key} item={t.item} first={t.first} />;
        return (
          <ItemBubble
            key={t.key}
            item={t.item}
            events={byItem.get(t.item.id) ?? []}
            mySide={view.mySide}
            first={t.first}
            focused={focusId === t.item.id}
            actions={actions}
          />
        );
      })}
    </>
  );
}

type LogPage = { events: WorkEvent[]; items: Item[]; nextCursor: string | null };

/** "Load earlier messages" / "Load newer messages" / "Load more": one quiet button, with its failure in the same spot. */
export function PageButton({ label, loading, failed, onClick }: { label: string; loading: boolean; failed: boolean; onClick: () => void }) {
  return (
    <div className="flex justify-center py-3">
      <button
        type="button"
        disabled={loading}
        onClick={onClick}
        className={cn(buttonVariants({ variant: 'outline', size: 'sm' }), 'rounded-full')}
      >
        {loading ? 'Loading…' : failed ? "Couldn't load · Retry" : label}
      </button>
    </div>
  );
}

/** Every action by day, newest first, 50 at a time: time, person, what they did, a short quote of the item. */
export function FullLog({ projectId, lastEventId }: { projectId: string; lastEventId: string }) {
  const q = useInfiniteQuery({
    queryKey: ['work', 'log', projectId, lastEventId],
    queryFn: async ({ pageParam }): Promise<LogPage> => {
      const { data, meta } = await api.requestFull<{ events: WorkEvent[]; items: Item[] }, { nextCursor: string | null }>(withParam(`/work/projects/${projectId}/log`, 'cursor', pageParam));
      return { ...data, nextCursor: meta?.nextCursor ?? null };
    },
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    staleTime: Infinity,
  });
  const pages = q.data?.pages ?? [];
  const items = new Map(pages.flatMap((pg) => pg.items).map((i) => [i.id, i]));
  const days: { key: string; label: string; rows: WorkEvent[] }[] = [];
  for (const e of pages.flatMap((pg) => pg.events)) {
    const k = dayKey(e.at);
    const last = days[days.length - 1];
    if (last && last.key === k) last.rows.push(e);
    else days.push({ key: k, label: dayLabel(e.at), rows: [e] });
  }
  if (q.isLoading) return <p className="py-6 text-center text-[14px] text-ink-2">Loading…</p>;
  if (q.isError && pages.length === 0)
    return (
      <p role="alert" className="py-6 text-center text-[14px] text-ink-2">
        The log could not be loaded.{' '}
        <button type="button" onClick={() => void q.refetch()} className="underline">
          Retry
        </button>
      </p>
    );
  if (days.length === 0) return <p className="py-6 text-center text-[14px] text-ink-2">Nothing has happened on this project yet.</p>;
  return (
    <div className="mx-auto max-w-[820px] py-2">
      {days.map((d) => (
        <section key={d.key} className="mb-4">
          <h3 className="mb-1 text-[12px] font-semibold text-ink-2">{d.label}</h3>
          <ul className="overflow-hidden rounded-xl border border-line bg-paper">
            {d.rows.map((e) => {
              const it = e.itemId ? items.get(e.itemId) : undefined;
              const qt = quote(it);
              return (
                <li key={e.id} className="flex gap-3 border-b border-line px-3 py-2 text-[13px] last:border-b-0">
                  <span className="w-[64px] shrink-0 text-ink-3">{clock(e.at)}</span>
                  <span className="min-w-0 flex-1 text-ink">
                    {fullLogText(e, it)}
                    {qt && <span className="text-ink-3"> · “{qt}”</span>}
                  </span>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
      {q.hasNextPage && <PageButton label="Load more" loading={q.isFetchingNextPage} failed={q.isFetchNextPageError} onClick={() => void q.fetchNextPage()} />}
    </div>
  );
}
