'use client';

import { Fragment, createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { Calendar, Check, ChevronDown, CircleCheck, Copy, FileText, Flag, ImageIcon, Info, Paperclip } from 'lucide-react';
import { buttonVariants } from '@/components/ui/button';
import { avatarTint, Chip } from '@/components/ui/display';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { withParam } from '@/lib/work/paging';
import { api, ApiError } from '@/lib/api';
import { openAttachment } from '@/lib/update-sheet/files';
import { useChatFile } from '@/components/chat/chat-files';
import { ZoomLogo } from '@/components/ui/zoom-logo';
import { LinkifiedText } from '@/components/ui/linkified-text';
import { MentionText } from './mentions';
import { plainMentions } from '@/lib/work/mentions';
import { cn } from '@/lib/utils';
import { RowMenu, type MenuItem } from '@/components/ui/menu';
import { ReplyQuote, useReplyStart } from './reply';
import { ItemTicket, ItemTicketState, useHasTicketState } from '@/components/work/ticket-card';
import { isTicketEvent, replyOf, sentProofOf, ticketLogLine, type ReplyHow } from '@/lib/work/tickets';
import type { ProofFile } from '@/lib/work/proof';
import {
  KIND_LABEL,
  SIDE_NAME,
  STATUS_LABEL,
  buildTimeline,
  clock,
  dateTime,
  dayKey,
  dayLabel,
  firstName,
  fullLogText,
  initials,
  otherSide,
  quote,
  type Attachment as AttachmentT,
  type Item,
  type ItemStatus,
  type ProjectView,
  type Side,
  type WorkEvent,
} from '@/lib/work/v2';

/** Mine is green on the right, everyone else white on the left; the sender's side shows in the name colour and its label. */
const BUBBLE = { mine: 'bubble-shadow bg-bubble-out', theirs: 'bubble-shadow bg-paper' } as const;
const NAME_INK: Record<Side, string> = { SALES: 'text-chat-name-sales', OPERATION: 'text-chat-name-ops' };
/** The bubble's shape: 13px corners, and 4px on the sender's side for the first of a run. */
const shape = (mine: boolean, first: boolean) =>
  cn('relative min-w-0 rounded-[13px] px-3.5 pt-2.5 pb-2.5 [overflow-wrap:anywhere]', first && (mine ? 'rounded-tr-[4px]' : 'rounded-tl-[4px]'));
const ROW = 'flex max-w-[min(88%,680px)] gap-2.5';
const TEXT = 'whitespace-pre-wrap text-sm leading-[1.45] text-chat-text';
/** Room kept at the end of the last line for the copy icon and the time, which sit over it at the bottom right. */
const META_ROOM = 78;
const META = 'flex items-center gap-1.5 text-xs leading-none whitespace-nowrap text-bubble-meta';

/** ADR 0104: a BDT order runs between Sales and BDT, so its Operation side reads "BDT". The order page sets it. */
export const OpsName = createContext<string>(SIDE_NAME.OPERATION);
const useSideName = () => {
  const ops = useContext(OpsName);
  return (side: Side): string => (side === 'OPERATION' ? ops : SIDE_NAME[side]);
};

/** The sender's full name in their side's colour, then the side in grey. */
function SenderName({ item }: { item: Item }) {
  const sideName = useSideName();
  return (
    <p className={cn('text-xs leading-[1.4] font-medium [overflow-wrap:anywhere]', NAME_INK[item.fromSide])}>
      {item.createdBy?.fullName?.trim() || firstName(item.createdBy)} <span className="font-normal text-bubble-meta">· {sideName(item.fromSide)}</span>
    </p>
  );
}

/** A small centred pill on the wallpaper: the day, or a system note with its icon. */
function Pill({ icon, children }: { icon?: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="flex justify-center">
      <div className="bubble-shadow inline-flex max-w-[85%] items-center gap-1.5 rounded-lg bg-paper/90 px-3 py-1 text-center text-xs text-ink-2 [&_svg]:h-3.5 [&_svg]:w-3.5 [&_svg]:shrink-0">
        {icon}
        <span>{children}</span>
      </div>
    </div>
  );
}

/** T-326: a system event (reminder sent, moved to ..., status changed in KAM) is one small centred line, with no box. */
function SystemLine({ icon, children }: { icon?: React.ReactNode; children: React.ReactNode }) {
  return (
    <p
      data-system-line
      className="mx-auto flex max-w-[85%] items-center justify-center gap-1.5 text-center text-xs leading-snug text-ink-2 [&_svg]:h-3.5 [&_svg]:w-3.5 [&_svg]:shrink-0"
    >
      {icon}
      <span>{children}</span>
    </p>
  );
}

/** A grey line under a bubble, dark enough to read on the wallpaper. */
function LogLine({ children }: { children: React.ReactNode }) {
  return <div className="text-xs text-ink-2">{children}</div>;
}

/** ADR 0059: a Draft or Delivery bubble gets a small title and a calm tint, mine or theirs; Update stays as it is. */
export const TYPED_BUBBLE = {
  DRAFT: { title: 'Draft', bubble: 'bubble-shadow border border-bubble-draft-line bg-bubble-draft', ink: 'text-bubble-draft-ink' },
  DELIVERY: { title: 'Delivery', bubble: 'bubble-shadow border border-bubble-delivery-line bg-bubble-delivery', ink: 'text-bubble-delivery-ink' },
} as const;

/**
 * T-300 (v4 wording 3.1): the other typed bubbles keep the plain bubble and add a title. Client issue is red
 * all over and Request info an amber one; Daily log adds a progress bar and Meeting a card.
 */
export const KIND_BUBBLE: Partial<Record<Item['kind'], { title: string; edge?: string; ink: string }>> = {
  CLIENT_ISSUE: { title: 'Client issue', edge: 'border border-[var(--mw-issue-border)] bg-[var(--mw-issue-bg)]', ink: 'text-chip-danger-ink' },
  ASK_FEEDBACK: { title: 'Request info', edge: 'border-l-4 border-l-chip-warn-ink', ink: 'text-chip-warn-ink' },
  DAILY_LOG: { title: 'Daily log', ink: 'text-ink-2' },
  MEETING: { title: 'Meeting', ink: 'text-ink-2' },
  // T-308 (v4 wording 3.1): a Client message's bubble title is "Client".
  CLIENT_MESSAGE: { title: 'Client', ink: 'text-ink-2' },
  // T-306 / ADR 0062: QC pass posts it as the Ops side; its ticket card sits under the text.
  REQUEST_DELIVERY: { title: 'Request delivery', edge: 'border-l-4 border-l-chip-done-ink', ink: 'text-chip-done-ink' },
};

/** A Daily log's bar: the brand colour on a grey track, with the number next to it. */
export function ProgressBar({ value }: { value: number }) {
  const pct = Math.min(100, Math.max(0, Math.round(value)));
  return (
    <div className="mt-1 flex items-center gap-2">
      <div role="progressbar" aria-label="Progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} className="h-2 min-w-0 flex-1 overflow-hidden rounded-full bg-line">
        <div className="h-full rounded-full bg-brand" style={{ width: `${pct}%` }} />
      </div>
      <span className="text-xs font-medium whitespace-nowrap text-ink">{pct}%</span>
    </div>
  );
}

const safeLink = (url: string) => /^https?:\/\//i.test(url);

/**
 * A Meeting's card: Time, Link and Who joins. T-308: read from the meeting row, so a reschedule shows; a meeting sent
 * before T-308 shows its typed Who joins text. Empty fields are left out.
 */
export function MeetingCard({ meeting }: { meeting: NonNullable<Item['meeting']> }) {
  const joins = meeting.people?.length ? meeting.people.map((p) => p.fullName).join(', ') : (meeting.joins ?? '');
  return (
    <dl data-meeting-card className="mt-1 grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1 rounded-lg bg-paper shadow-card px-3 py-2 text-sm">
      {meeting.scheduledAt && (
        <>
          <dt className="text-ink-2">Time</dt>
          <dd className="text-ink">
            {dateTime(meeting.scheduledAt)}
            {meeting.cancelled && <span className="ml-2 text-chip-danger-ink">Cancelled</span>}
          </dd>
        </>
      )}
      {meeting.link && (
        <>
          <dt className="text-ink-2">Link</dt>
          <dd className="flex min-w-0 items-center gap-2 text-ink">
            <ZoomLogo className="h-5 w-5" />
            {safeLink(meeting.link) ? (
              <a href={meeting.link} target="_blank" rel="noopener noreferrer" className="min-w-0 text-brand underline underline-offset-2">
                {meeting.link}
              </a>
            ) : (
              <span className="min-w-0">{meeting.link}</span>
            )}
          </dd>
        </>
      )}
      {joins && (
        <>
          <dt className="text-ink-2">Who joins</dt>
          <dd className="text-ink">{joins}</dd>
        </>
      )}
    </dl>
  );
}

const REPLY: Record<ReplyHow, { label: string; tone: string }> = {
  ACKNOWLEDGED: { label: 'Acknowledged', tone: 'bg-chip-ack-bg text-chip-ack-ink' },
  DONE: { label: 'Done', tone: 'bg-chip-done-bg text-chip-done-ink' },
  SENT_TO_CLIENT: { label: 'Sent', tone: 'bg-chip-done-bg text-chip-done-ink' },
};

/** The other side's answer on a message, in colour, so both sides see at a glance that it was handled. */
function ReplyChip({ how, by, at }: { how: ReplyHow; by: string; at: string }) {
  const r = REPLY[how];
  return (
    <span
      data-reply={how}
      title={`${r.label} by ${by} · ${clock(at)}`}
      className={cn('inline-flex h-[22px] max-w-full min-w-0 items-center gap-1 rounded-full px-2 text-xs font-medium whitespace-nowrap', r.tone)}
    >
      {how === 'ACKNOWLEDGED' ? <span aria-hidden className="h-1.5 w-1.5 shrink-0 rounded-full bg-current" /> : <Check aria-hidden className="h-3 w-3 shrink-0" />}
      {/* The full name (a first word such as "Md." says nothing); a very long one is cut, the title has it all. */}
      <span className="min-w-0 truncate">
        {r.label} · {by.trim().replace(/\s+/g, ' ')}
      </span>
    </span>
  );
}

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
  const chip = cn('inline-flex h-[22px] shrink-0 items-center gap-1 rounded-full px-2 text-xs font-medium whitespace-nowrap', CHIP_TONE[status]);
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
        <div role="menu" className="absolute top-full right-0 z-20 mt-1 min-w-36 rounded-lg bg-paper shadow-card p-1">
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
              {s === 'DONE' ? <Check aria-hidden className="h-3.5 w-3.5 text-chip-done-ink" /> : <span aria-hidden className="mx-[3px] h-2 w-2 rounded-full bg-chip-ack-ink" />}
              {STATUS_LABEL[s]}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/**
 * The copy icon by the time, on every bubble: turns into a check for a moment after a click. The plain one says
 * "Copy", then "Copied"; Sales' "Copy for client" on a work update also marks it Done.
 */
export function CopyIcon({ onCopy, label = 'Copy', className }: { onCopy: () => void; label?: string; className?: string }) {
  const [done, setDone] = useState(false);
  useEffect(() => {
    if (!done) return;
    const t = setTimeout(() => setDone(false), 1500);
    return () => clearTimeout(t);
  }, [done]);
  return (
    <button
      type="button"
      aria-label={done && label === 'Copy' ? 'Copied' : label}
      title={done && label === 'Copy' ? 'Copied' : label}
      onClick={() => {
        setDone(true);
        onCopy();
      }}
      className={cn('-m-1 rounded p-1 text-bubble-meta hover:text-ink focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-accent-bar/35', className)}
    >
      {done ? <Check aria-hidden className="h-3.5 w-3.5 text-chip-done-ink" /> : <Copy aria-hidden className="h-3.5 w-3.5" />}
    </button>
  );
}

/** Copies the text only; when the browser refuses, the person can still select it by hand. */
const copyText = (text: string) => {
  void navigator.clipboard?.writeText(text).catch(() => undefined);
};

/** Initials (or one letter) on a soft tint picked from the name. `square`: a client; round: a person. */
export function Avatar({
  name,
  className,
  size = 30,
  letter,
  square = false,
}: {
  square?: boolean;
  name: string;
  className?: string;
  size?: number;
  /** Shown instead of the initials of `name`. */ letter?: string;
}) {
  return (
    <span
      aria-hidden
      style={{ width: size, height: size, fontSize: Math.round(size * 0.4) }}
      className={cn('inline-flex shrink-0 items-center justify-center font-display font-semibold', square ? 'rounded-[14px]' : 'rounded-full', avatarTint(name), className)}
    >
      {letter ?? initials(name)}
    </span>
  );
}

/**
 * A link for showing a picture here. The server's link lasts 2 minutes, so it is kept for less than that; a click
 * never reuses it but asks for a fresh one (an old link opened "Access Denied" at the file store).
 */
export function useDownloadUrl(key: string) {
  return useQuery({
    queryKey: ['file-url', key],
    queryFn: () => api.request<{ url: string }>(`/files/download-url?key=${encodeURIComponent(key)}`).then((r) => r.url),
    staleTime: 90_000,
    gcTime: 100_000,
  });
}

/** ADR 0104: old screenshots and PDFs are removed after a while; the server then answers 410. */
export const notKept = (e: unknown): boolean => e instanceof ApiError && e.status === 410;
const NOT_KEPT = 'No longer kept';

function formatSize(n: number) {
  if (n >= 1024 * 1024) return `${(n / 1024 / 1024).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(n / 1024))} KB`;
}

const freshLink = (key: string) => api.request<{ url: string }>(`/files/download-url?key=${encodeURIComponent(key)}`).then((r) => r.url);

/** `from` (who sent it, when) marks a file in a chat: inside a chat's file list a click opens the viewer; elsewhere it opens a new tab as before. */
function Attachment({ a, from }: { a: AttachmentT; from?: { by: string; at: string } }) {
  const isImage = a.contentType.startsWith('image/');
  const q = useDownloadUrl(a.key);
  const view = useChatFile(
    from ? { id: a.id, name: a.name, mimeType: a.contentType, size: a.size, sender: from.by, sentAt: from.at, thumbUrl: isImage ? q.data : null } : null,
    () => freshLink(a.key),
  );
  const onOpen = (e: React.MouseEvent<HTMLButtonElement>) => (view ? view(e.currentTarget) : void openAttachment(a.key));
  if (notKept(q.error)) {
    return (
      <span className="flex h-10 w-[220px] max-w-full items-center gap-2 rounded-lg bg-surface px-2.5 text-left">
        <FileText aria-hidden className="h-4 w-4 shrink-0 text-ink-3" />
        <span className="min-w-0">
          <span className="block truncate text-sm text-ink-2">{a.name}</span>
          <span className="block text-xs text-ink-3">{NOT_KEPT}</span>
        </span>
      </span>
    );
  }
  if (!isImage) {
    return (
      <button
        type="button"
        onClick={onOpen}
        className="flex h-10 w-[220px] max-w-full items-center gap-2 rounded-lg bg-paper shadow-card px-2.5 text-left hover:bg-surface focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-accent-bar/35"
      >
        <FileText aria-hidden className="h-4 w-4 shrink-0 text-ink-2" />
        <span className="min-w-0">
          <span className="block truncate text-sm text-ink">{a.name}</span>
          <span className="block text-xs text-ink-3">{formatSize(a.size)}</span>
        </span>
      </button>
    );
  }
  return (
    <button
      type="button"
      onClick={onOpen}
      className="w-[220px] max-w-full overflow-hidden rounded-lg bg-paper shadow-card text-left focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-accent-bar/35"
    >
      <span className="flex min-h-[110px] items-center justify-center bg-surface text-ink-3">
        {q.data ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={q.data} alt={a.name} className="block max-h-[220px] w-full object-cover" />
        ) : (
          <ImageIcon aria-hidden className="h-7 w-7" />
        )}
      </span>
      <span className="block truncate px-2 py-1 text-sm text-ink">{a.name}</span>
    </button>
  );
}

/** ADR 0103: "Sent by X, 4:41 PM · View proof". The proof is closed until clicked: a picture opens here, a PDF in its own tab. */
function SentLine({ by, at, proof }: { by: string; at: string; proof: ProofFile | null }) {
  const [open, setOpen] = useState(false);
  const [missing, setGone] = useState(false);
  const gone = missing || !!proof?.removed;
  const image = !!proof?.contentType.startsWith('image/');
  return (
    <div data-reply="SENT_TO_CLIENT" className="max-w-full">
      <LogLine>
        Sent by {by}, {clock(at)}
        {proof && gone && ` · ${NOT_KEPT}`}
        {proof && !gone && (
          <>
            {' · '}
            <button
              type="button"
              aria-expanded={image ? open : undefined}
              title={proof.name}
              onClick={() => (image ? setOpen(!open) : void openAttachment(proof.key).catch((e: unknown) => setGone(notKept(e))))}
              className="font-medium text-link underline"
            >
              {!image ? 'Open proof (PDF)' : open ? 'Hide proof' : 'View proof'}
            </button>
          </>
        )}
      </LogLine>
      {proof && image && open && (
        <div className="mt-1.5">
          <Attachment a={{ id: proof.key, ...proof }} from={{ by, at }} />
        </div>
      )}
    </div>
  );
}

/** ADR 0080: the same file tile on issue cards. */
export const FileAttachment = Attachment;

function Files({ item }: { item: Item }) {
  if (item.attachments.length === 0) return null;
  return (
    <div className="mt-2 flex flex-wrap gap-2">
      {item.attachments.map((a) => (
        <Attachment key={a.id} a={a} from={{ by: item.createdBy.fullName, at: item.createdAt }} />
      ))}
    </div>
  );
}

export type BubbleActions = {
  onStatus: (item: Item, status: 'ACKNOWLEDGED' | 'DONE', copied?: boolean) => void;
  onTakeOver: (item: Item) => void;
  onCancel: (item: Item) => void;
  /** T-326: opens the editor of a Daily log (its author, for 15 minutes). Left out, no Edit shows. */
  onEdit?: (item: Item) => void;
};

/** T-326, ADR 0079: Edit and Delete of one's own message live in the bubble's "..." menu. */
const ownMenu = (item: Item, actions: BubbleActions): MenuItem[] => [
  ...(item.canEdit && actions.onEdit ? [{ label: 'Edit', onSelect: () => actions.onEdit?.(item) }] : []),
  ...(item.canCancel ? [{ label: 'Delete', onSelect: () => actions.onCancel(item), danger: true }] : []),
];

/** T-326: kinds that open a ticket; each one keeps its own seen line. */
const TICKET_ITEM_KINDS: readonly Item['kind'][] = ['CLIENT_ISSUE', 'ASK_FEEDBACK', 'CLIENT_WANTS_UPDATE', 'REQUEST_DELIVERY'];

/**
 * T-326: which items show their seen line ("Seen by Sales" or "Not opened by Sales yet"): every ticket bubble, and
 * of the other messages only the latest one each side sent on an order.
 */
export const seenLineIds = (items: Item[]): Set<string> => {
  const out = new Set<string>();
  const latest = new Map<string, Item>();
  for (const i of items) {
    if (i.status === null) continue;
    if (TICKET_ITEM_KINDS.includes(i.kind)) {
      out.add(i.id);
      continue;
    }
    const key = `${i.orderId ?? ''}:${i.fromSide}`;
    const cur = latest.get(key);
    if (!cur || new Date(i.createdAt).getTime() >= new Date(cur.createdAt).getTime()) latest.set(key, i);
  }
  for (const i of latest.values()) out.add(i.id);
  return out;
};

/**
 * T-333 / ADR 0070: the turn buttons (T-339: Acknowledged · Done · Clear · Sent to client), shown under the bubble of the latest
 * unanswered message. The thread pane provides it, so every history view (plain, by order) shows it in one place.
 */
type Slot = { itemId: string; node: ReactNode };
export const TurnSlot = createContext<Slot | Slot[] | null>(null);
/** What the page puts under one message: the answers, a delivery to send, a delivery to check. */
function useSlot(itemId: string): ReactNode {
  const slot = useContext(TurnSlot);
  const here = (Array.isArray(slot) ? slot : slot ? [slot] : []).filter((s) => s.itemId === itemId);
  return here.length ? here.map((s, i) => <Fragment key={i}>{s.node}</Fragment>) : null;
}

/** One item of the history: the bubble (copy icon, time), and under it whether it was seen and the turn buttons. */
export function ItemBubble({
  item,
  events,
  mySide,
  first,
  focused,
  actions,
  showSeen = true,
}: {
  item: Item;
  events: WorkEvent[];
  mySide: Side | null;
  first: boolean;
  focused?: boolean;
  actions: BubbleActions;
  /** T-326: false hides the seen line; only the latest message of a ticket carries it. */
  showSeen?: boolean;
}) {
  // Soft brand ring for 3 seconds when the item was linked from the queue or a notification.
  const [faded, setFaded] = useState(false);
  useEffect(() => {
    if (!focused) return;
    const t = setTimeout(() => setFaded(true), 3000);
    return () => clearTimeout(t);
  }, [focused]);
  const mine = item.mine;
  const turnHere = useSlot(item.id);
  const sideName = useSideName();
  // T-380: the other side's answer is the chip on the bubble. Who pressed what and when, resolves and QC are in the Full log.
  const reply = replyOf(events);
  const proof = sentProofOf(events);
  // ADR 0103: Sent is a log line under the message, with its proof one click away. Every answer, Sent too, is also
  // the chip in the bubble's corner, so "Sent · <name>" shows on the message itself.
  const sentLine = reply?.how === 'SENT_TO_CLIENT' ? reply : null;
  const chip = reply;
  const hasStatus = item.status !== null;
  const notOpened = showSeen && hasStatus && !item.openedByReceiver;
  // The sender sees when the other side opened their latest message.
  const seen = showSeen && hasStatus && item.openedByReceiver && mine;
  // ADR 0153: Reply first, on anyone's message, wherever the person can write in this thread.
  const startReply = useReplyStart();
  const own = ownMenu(item, actions);
  const menu = [...(startReply ? [{ label: 'Reply', onSelect: () => startReply(item) }] : []), ...own];
  const copyable = item.canSetStatus && mySide === 'SALES' && item.kind === 'WORK_UPDATE';
  // T-308: Request info carries text again; only Client wants update is a bare request.
  const isRequest = item.kind === 'CLIENT_WANTS_UPDATE';
  const typed = item.kind === 'WORK_UPDATE' && (item.updateType === 'DRAFT' || item.updateType === 'DELIVERY') ? TYPED_BUBBLE[item.updateType] : null;
  const byKind = KIND_BUBBLE[item.kind] ?? null;
  // The connector line shows only when something sits under the bubble.
  const title = typed ?? byKind;
  const showBody = !isRequest && !!item.body;
  const hasBelow = notOpened || seen || item.canTakeOver || !!turnHere || !!sentLine;
  // The header line only when it shows something; a plain message (own or not) gets its ⋯ beside the bubble, no empty band.
  const ticketChip = useHasTicketState(item.id, events);
  const header = !!title || item.kind !== 'WORK_UPDATE' || !!chip || ticketChip;

  return (
    <div id={`item-${item.id}`} className={cn('group/bubble flex w-full flex-col', mine ? 'items-end' : 'items-start', first ? 'mt-3' : 'mt-[2px]')}>
      <div className={cn(ROW, mine && 'flex-row-reverse')}>
        {!mine && (first ? <Avatar name={item.createdBy.fullName} /> : <span className="w-[30px] shrink-0" />)}
        <div
          data-update-type={item.updateType ?? 'UPDATE'}
          data-kind={item.kind}
          className={cn(shape(mine, first), typed ? typed.bubble : mine ? BUBBLE.mine : BUBBLE.theirs, byKind?.edge, focused && !faded && 'ring-2 ring-brand/40')}
        >
          {first && !mine && <SenderName item={item} />}
          {/* One header line: the bubble's title on the left, the ticket state and menu on the right. T-308: a plain Message has no title. */}
          {/* T-333 / ADR 0070: the item status dropdown is gone; the turn buttons sit under the latest message instead. */}
          {header && (
            <div data-bubble-head className="mb-0.5 flex min-h-[22px] items-center justify-between gap-3">
              {title ? (
                <span className={cn('text-xs font-semibold whitespace-nowrap', title.ink)}>{title.title}</span>
              ) : item.kind === 'WORK_UPDATE' ? (
                <span />
              ) : (
                <span className="text-xs text-bubble-meta">{KIND_LABEL[item.kind]}</span>
              )}
              <span className="flex shrink-0 items-center gap-1.5">
                {chip && <ReplyChip {...chip} />}
                <ItemTicketState itemId={item.id} events={events} />
                {/* Always there on a touch screen; on a desktop it shows on hover or keyboard focus. */}
                {menu.length > 0 && (
                  <span data-bubble-menu className="-my-1 -mr-1 min-[800px]:opacity-0 min-[800px]:group-hover/bubble:opacity-100 min-[800px]:focus-within:opacity-100">
                    <RowMenu label="Message actions" items={menu} />
                  </span>
                )}
              </span>
            </div>
          )}
          {item.readyToShare && <p className="text-xs font-medium text-chip-done-ink">Ready to share with client as-is</p>}
          {/* T-338 / ADR 0072: a Draft or Delivery held for QC; Sales never gets these items. */}
          {item.qcState === 'PENDING' && <p className="text-xs font-medium text-ink-2">Waiting for QC · Sales sees it after QC pass</p>}
          {item.qcState === 'FAILED' && (
            <p className="text-xs font-medium text-chip-danger-ink">
              QC failed{item.qcBy ? ` by ${item.qcBy.fullName}` : ''}
              {item.qcNote && (
                <>
                  : <LinkifiedText text={item.qcNote} />
                </>
              )}
            </p>
          )}
          {item.replyTo && <ReplyQuote quote={item.replyTo} />}
          {item.kind === 'DAILY_LOG' && typeof item.progress === 'number' && <ProgressBar value={item.progress} />}
          {item.kind === 'MEETING' && item.meeting && <MeetingCard meeting={item.meeting} />}
          {showBody && (
            <p className={TEXT}>
              <MentionText text={item.body} mentions={item.mentions} />
              <span aria-hidden className="inline-block" style={{ width: item.editedAt ? META_ROOM + 44 : META_ROOM }} />
            </p>
          )}
          {/* Files and the ticket card: when there are any, they leave a line under them for the time. */}
          <div className={cn(showBody && '[&:not(:empty)]:pb-5')}>
            <Files item={item} />
            <ItemTicket itemId={item.id} events={events} />
          </div>
          {/* The copy icon and the time float at the bottom right, over the end of the last line. */}
          <div className={cn(META, showBody ? 'absolute right-3.5 bottom-2.5' : 'mt-1.5 justify-end')}>
            {copyable ? (
              <CopyIcon label="Copy for client" onCopy={() => actions.onStatus(item, 'DONE', true)} />
            ) : (
              <CopyIcon onCopy={() => copyText(plainMentions(item.body, item.mentions) || KIND_LABEL[item.kind])} />
            )}
            {item.editedAt && <span title={`Edited ${clock(item.editedAt)}`}>Edited</span>}
            <span>{clock(item.createdAt)}</span>
          </div>
        </div>
        {!header && menu.length > 0 && (
          <span data-bubble-menu className="self-start pt-1 min-[800px]:opacity-0 min-[800px]:group-hover/bubble:opacity-100 min-[800px]:focus-within:opacity-100">
            <RowMenu label="Message actions" items={menu} />
          </span>
        )}
      </div>

      {hasBelow && (
        <div
          className={cn(
            'relative mt-0 flex max-w-[65%] flex-col gap-1 border-ink-3/40 pb-3 pt-2',
            mine ? 'mr-[14px] items-end border-r-2 pr-3' : 'ml-[58px] items-start border-l-2 pl-3',
          )}
        >
          <span
            aria-hidden
            className={cn(
              'absolute bottom-0 h-[10px] w-[10px] border-b-2 border-ink-3/40',
              mine ? '-right-[2px] rounded-br-[10px] border-r-2' : '-left-[2px] rounded-bl-[10px] border-l-2',
            )}
          />
          {sentLine && <SentLine by={sentLine.by} at={sentLine.at} proof={proof} />}
          {turnHere}
          {item.canTakeOver && (
            <button type="button" onClick={() => actions.onTakeOver(item)} className="text-xs text-brand underline">
              Take over
            </button>
          )}
          {notOpened && <LogLine>Not opened by {sideName(otherSide(item.fromSide))} yet</LogLine>}
          {seen && <LogLine>Seen by {sideName(otherSide(item.fromSide))}</LogLine>}
        </div>
      )}
    </div>
  );
}

/** ADR 0058: "Portal Bot · Instruction Sheet: <link>" on a project imported from KAM. Notifies nobody. */
export function PortalBotBubble({ url, at, label = 'Instruction Sheet' }: { url: string; at: string; /** ADR 0104: a BDT order's link has its own name. */ label?: string }) {
  return (
    <div className="mt-3 flex w-full items-start">
      <div className={ROW}>
        <Avatar name="Portal Bot" letter="P" />
        <div className={cn(shape(false, true), BUBBLE.theirs)}>
          <p className={TEXT}>
            <span className="font-medium text-ink-2">Portal Bot</span> · {label}:{' '}
            <a href={url} target="_blank" rel="noopener noreferrer" className="text-brand underline underline-offset-2">
              {url}
            </a>
            <span aria-hidden className="inline-block" style={{ width: 56 }} />
          </p>
          <p className={cn(META, 'absolute right-3.5 bottom-2.5')}>{clock(at)}</p>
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
function QuickBubble({ item, first, actions }: { item: Item; first: boolean; actions: BubbleActions }) {
  const mine = item.mine;
  const menu = ownMenu(item, actions);
  const turnHere = useSlot(item.id);
  return (
    <div id={`item-${item.id}`} className={cn('group/bubble flex w-full flex-col', mine ? 'items-end' : 'items-start', first ? 'mt-3' : 'mt-[2px]')}>
      <div className={cn(ROW, mine && 'flex-row-reverse')}>
        {!mine && (first ? <Avatar name={item.createdBy.fullName} /> : <span className="w-[30px] shrink-0" />)}
        <div className={cn(shape(mine, first), mine ? BUBBLE.mine : BUBBLE.theirs)}>
          {first && !mine && <SenderName item={item} />}
          <p className={TEXT}>
            <MentionText text={item.body} mentions={item.mentions} />
            <span aria-hidden className="inline-block" style={{ width: (item.editedAt ? META_ROOM + 44 : META_ROOM) + (menu.length ? 28 : 0) }} />
          </p>
          <div className={cn(META, 'absolute right-3.5 bottom-2.5')}>
            {/* ADR 0079: Edit and Delete for the author; always there on a touch screen, on hover on a desktop. */}
            {menu.length > 0 && (
              <span data-bubble-menu className="-my-1 min-[800px]:opacity-0 min-[800px]:group-hover/bubble:opacity-100 min-[800px]:focus-within:opacity-100">
                <RowMenu label="Message actions" items={menu} />
              </span>
            )}
            <CopyIcon onCopy={() => copyText(plainMentions(item.body, item.mentions))} />
            {item.editedAt && <span title={`Edited ${clock(item.editedAt)}`}>Edited</span>}
            <span>{clock(item.createdAt)}</span>
          </div>
        </div>
      </div>
      {turnHere && <div className={cn('mt-2', !mine && 'ml-10')}>{turnHere}</div>}
    </div>
  );
}

export function History({ view, focusId, actions }: { view: ProjectView; focusId: string | null; actions: BubbleActions }) {
  const timeline = buildTimeline(view);
  const byItem = new Map<string, WorkEvent[]>();
  for (const e of view.events) {
    if (e.itemId) byItem.set(e.itemId, [...(byItem.get(e.itemId) ?? []), e]);
  }
  const seenIds = seenLineIds(view.items);
  return (
    <>
      {timeline.map((t) => {
        if (t.kind === 'date')
          return (
            <div key={t.key} className="my-3">
              <Pill>{t.label}</Pill>
            </div>
          );
        if (t.kind === 'note')
          return (
            <div key={t.key} className="my-1.5">
              <SystemLine icon={NOTE_ICON[t.tone]}>{t.text}</SystemLine>
            </div>
          );
        if (t.kind === 'bot') return <PortalBotBubble key={t.key} url={t.url} at={t.at} label={t.label} />;
        if (t.item.kind === 'QUICK_UPDATE') return <QuickBubble key={t.key} item={t.item} first={t.first} actions={actions} />;
        return (
          <ItemBubble
            key={t.key}
            item={t.item}
            events={byItem.get(t.item.id) ?? []}
            mySide={view.mySide}
            first={t.first}
            focused={focusId === t.item.id}
            actions={actions}
            showSeen={seenIds.has(t.item.id)}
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
      <button type="button" disabled={loading} onClick={onClick} className={cn(buttonVariants({ variant: 'outline', size: 'sm' }), 'rounded-full')}>
        {loading ? 'Loading…' : failed ? "Couldn't load · Retry" : label}
      </button>
    </div>
  );
}

/**
 * ADR 0079: the page button that also loads by itself when it scrolls into view inside `root` (the thread's
 * scroller), like a chat: scroll up and the earlier messages come in, the place kept. The button stays for a
 * retry and for browsers without IntersectionObserver.
 */
export function AutoPageButton({ root, ...p }: { label: string; loading: boolean; failed: boolean; onClick: () => void; root: React.RefObject<HTMLElement | null> }) {
  const ref = useRef<HTMLDivElement | null>(null);
  const load = useRef(p.onClick);
  useEffect(() => {
    load.current = p.onClick;
  });
  const { loading, failed } = p;
  useEffect(() => {
    const el = ref.current;
    if (!el || loading || failed || typeof IntersectionObserver === 'undefined') return;
    // A new observer after each load: it reports at once if the button is still in view (a short page).
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) load.current();
      },
      { root: root.current, rootMargin: '300px 0px' },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [loading, failed, root]);
  return (
    <div ref={ref}>
      <PageButton {...p} />
    </div>
  );
}

/** Every action by day, newest first, 50 at a time: time, person, what they did, a short quote of the item. */
export function FullLog({ projectId, lastEventId }: { projectId: string; lastEventId: string }) {
  const q = useInfiniteQuery({
    queryKey: ['work', 'log', projectId, lastEventId],
    queryFn: async ({ pageParam }): Promise<LogPage> => {
      const { data, meta } = await api.requestFull<{ events: WorkEvent[]; items: Item[] }, { nextCursor: string | null }>(
        withParam(`/work/projects/${projectId}/log`, 'cursor', pageParam),
      );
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
  if (q.isLoading) return <p className="py-6 text-center text-sm text-ink-2">Loading…</p>;
  if (q.isError && pages.length === 0)
    return (
      <p role="alert" className="py-6 text-center text-sm text-ink-2">
        The log could not be loaded.{' '}
        <button type="button" onClick={() => void q.refetch()} className="underline">
          Retry
        </button>
      </p>
    );
  if (days.length === 0) return <p className="py-6 text-center text-sm text-ink-2">Nothing has happened on this project yet.</p>;
  return (
    <div className="py-2">
      {days.map((d) => (
        <section key={d.key} className="mb-4">
          <h3 className="mb-1 text-xs font-semibold text-ink-2">{d.label}</h3>
          <ul className="overflow-hidden rounded-xl bg-paper shadow-card">
            {d.rows.map((e) => {
              const it = e.itemId ? items.get(e.itemId) : undefined;
              const qt = quote(it);
              return (
                <li key={e.id} className="flex gap-3 border-b border-line px-3 py-2 text-sm last:border-b-0">
                  <span className="w-[64px] shrink-0 text-ink-3">{clock(e.at)}</span>
                  <span className="min-w-0 flex-1 text-ink">
                    {(isTicketEvent(e) ? ticketLogLine(e) : null) ?? fullLogText(e, it)}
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
