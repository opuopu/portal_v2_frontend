'use client';

import { useEffect, useRef, useState } from 'react';
import { FileText, Paperclip, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { RowMenu } from '@/components/ui/menu';
import { MeetingFields, PICKER_LABEL, ProgressSlider, emptyMeeting, filterFiles, postKind, type MeetingDraft, type PickerType } from '@/components/work/work-composer';
import { ApiError } from '@/lib/api';
import { useRestrictedWords } from '@/lib/flow/api';
import { uploadAttachment } from '@/lib/update-sheet/files';
import { cn } from '@/lib/utils';
import type { QuickPhrase } from '@/lib/work/ops-thread';
import { MIN_TEXT, MIN_WORDS, wordCount, type Item, type MeetingPerson, type PostInput, type Side } from '@/lib/work/v2';
import { ReplyingBar } from '@/components/work/reply';
import { MAX_UPLOAD_TEXT, UPLOAD_ACCEPT } from '@/lib/files/prepare';
import { announceSent, keepDraft, leftAfterSend, recallDraft, setInFlight, useInFlight, useSent } from '@/lib/unsent';
import { MentionButton, MentionList, MentionOverlay, useMentionPicker } from '@/components/work/mentions';
import { OrderFileList } from './order-files';
import { CLEAN, findRestricted, refusedWords, segments, type Restricted } from './restricted';

// ADR 0102: the box under the conversation. It is always open; the pills say what is sent. Draft, Delivery and Issue
// open a dialog of their own. Client message and Daily log come from the ⋯ menu and show as one more pill.

type Pill = PickerType | 'ISSUE';
/** What Sales shows the client: written in a dialog, not in the box. */
type ForClient = 'DRAFT' | 'DELIVERY';
const forClient = (t: Pill | undefined): t is ForClient => t === 'DRAFT' || t === 'DELIVERY';
const PILLS: Record<Side, Pill[]> = {
  OPERATION: ['MESSAGE', 'DRAFT', 'DELIVERY', 'REQUEST_INFO', 'MEETING'],
  SALES: ['MESSAGE', 'ISSUE', 'MEETING'],
};
/** ADR 0104: a BDT order has two things to send, an update and the Delivery; Sales only writes back. */
const BDT_PILLS: Record<Side, Pill[]> = { OPERATION: ['MESSAGE', 'DELIVERY'], SALES: ['MESSAGE'] };
/** ADR 0121: a Super Admin on neither team gets Operation's box (their Delivery needs no QC), plus Issue. */
const ADMIN_PILLS: Pill[] = [...PILLS.OPERATION, 'ISSUE'];
const ADMIN_BDT_PILLS: Pill[] = ['MESSAGE', 'DELIVERY'];
const label = (p: Pill) => (p === 'ISSUE' ? 'Issue' : p === 'REQUEST_INFO' ? 'Ask Sales' : PICKER_LABEL[p]);
const PLACEHOLDER: Partial<Record<PickerType, string>> = {
  REQUEST_INFO: 'What do you need to know from Sales?',
  MEETING: 'Note for the meeting (optional)',
  CLIENT_MESSAGE: "Paste the client's message here",
  DAILY_LOG: "One line about today's work",
};
const AREA =
  'w-full resize-none rounded-lg border border-[var(--field-line)] bg-paper px-3 py-2 text-[15px] leading-normal text-ink placeholder:text-ink-3 focus-visible:border-leaf focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-accent-bar/35';

const longEnough = (text: string) => text.trim().length >= MIN_TEXT && wordCount(text) >= MIN_WORDS;
const SHOWN = new Set([400, 403, 409, 422, 429]);

async function uploadAll(files: File[]): Promise<NonNullable<PostInput['attachments']>> {
  const out: NonNullable<PostInput['attachments']> = [];
  for (const f of files) out.push({ key: await uploadAttachment(f, 'WORK_ATTACHMENT'), name: f.name, contentType: f.type, size: f.size });
  return out;
}

/** The restricted words of a Draft or Delivery: looked for before sending, and marked when the server refuses them. */
function useWordCheck(text: string, orderNumbers: string[], enabled: boolean) {
  const list = useRestrictedWords({ enabled });
  const [on, setOn] = useState(false);
  const [extra, setExtra] = useState<string[]>([]);
  const look = () => findRestricted(text, [...(list.data?.words ?? []), ...extra], orderNumbers);
  return {
    hit: on && enabled ? look() : CLEAN,
    /** True when the text may go. */
    pass: (): boolean => {
      if (!enabled) return true;
      setOn(true);
      return look().found.length === 0;
    },
    refused: (words: string[]) => {
      setExtra(words);
      setOn(true);
    },
  };
}

/** What has to go, with the words marked in the text. It clears by itself as the text is corrected. */
function Refused({ text, hit }: { text: string; hit: Restricted }) {
  if (!hit.found.length) return null;
  return (
    <div role="alert" className="mt-2 rounded-lg bg-[var(--note-red)] px-3 py-2 text-sm text-[var(--note-red-ink)]">
      <b className="font-semibold">Remove these before you send it: {hit.found.join(', ')}.</b>
      <p className="mt-1 max-h-24 overflow-y-auto whitespace-pre-wrap [overflow-wrap:anywhere]">
        {segments(text, hit.marks).map((s, i) =>
          s.marked ? (
            <mark key={i} className="rounded bg-late px-1 text-white">
              {s.text}
            </mark>
          ) : (
            s.text
          ),
        )}
      </p>
    </div>
  );
}

function Attached({ files, onRemove }: { files: File[]; onRemove: (i: number) => void }) {
  if (!files.length) return null;
  return (
    <ul aria-label="Files to send" className="mt-2 flex flex-wrap gap-1.5">
      {files.map((f, i) => (
        <li key={`${f.name}-${i}`} className="inline-flex max-w-full items-center gap-1.5 rounded-md bg-[var(--chip-plain)] px-2 py-1 text-[13px] text-ink">
          <FileText aria-hidden className="h-3.5 w-3.5 shrink-0" />
          <span className="truncate">{f.name}</span>
          <button type="button" aria-label={`Remove ${f.name}`} onClick={() => onRemove(i)}>
            <X aria-hidden className="h-3.5 w-3.5" />
          </button>
        </li>
      ))}
    </ul>
  );
}

function AttachButton({ onAdd }: { onAdd: (files: File[]) => void | Promise<void> }) {
  const pick = useRef<HTMLInputElement>(null);
  return (
    <>
      <button
        type="button"
        aria-label="Attach files"
        title={`Attach images or PDFs (${MAX_UPLOAD_TEXT} each)`}
        onClick={() => pick.current?.click()}
        className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md text-ink-2 hover:bg-subtle hover:text-ink focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-accent-bar/35"
      >
        <Paperclip aria-hidden className="h-5 w-5" />
      </button>
      <input
        ref={pick}
        type="file"
        multiple
        hidden
        aria-label="Choose files"
        accept={UPLOAD_ACCEPT}
        onChange={(e) => {
          void onAdd(Array.from(e.target.files ?? []));
          e.target.value = '';
        }}
      />
    </>
  );
}

/** What is kept of an order's box while another thread is open. */
type Unsent = { text: string; attached: File[]; kept: Record<ForClient, ClientText> };
const unsentKey = (orderId: string) => `order:${orderId}`;
const flightKey = (orderId: string, what: 'BOX' | ForClient) => `order:${orderId}:${what}`;
const isEmpty = (c: ClientText) => !c.text && !c.files.length && !c.ready;
const nothingKept = (u: Unsent) => !u.text && !u.attached.length && isEmpty(u.kept.DRAFT) && isEmpty(u.kept.DELIVERY);
/** A send of this order went through: the box's text and files, or a Draft or Delivery. */
type Sent = { kind: 'BOX'; text: string; files: File[] } | { kind: ForClient; sent: ClientText };
const leftOf = (u: Unsent, e: Sent): Unsent =>
  e.kind === 'BOX'
    ? { ...u, text: leftAfterSend(u.text, e.text), attached: u.attached.filter((f) => !e.files.includes(f)) }
    : { ...u, kept: { ...u.kept, [e.kind]: afterClientSend(u.kept[e.kind], e.sent) } };
/** Takes what was sent out of the kept copy and out of every open box of the order, even one opened again meanwhile. */
const sentOut = (orderId: string, e: Sent) => {
  const now = recallDraft<Unsent>(unsentKey(orderId));
  if (now) {
    const next = leftOf(now, e);
    keepDraft<Unsent>(unsentKey(orderId), nothingKept(next) ? null : next);
  }
  announceSent<Sent>(unsentKey(orderId), e);
};
/** Takes what was sent out of a kept Draft or Delivery; anything added after the send started stays. */
const afterClientSend = (c: ClientText, sent: ClientText): ClientText => {
  const text = leftAfterSend(c.text, sent.text);
  const files = c.files.filter((f) => !sent.files.includes(f));
  return text || files.length ? { text, files, ready: c.ready } : EMPTY;
};

const pastedImages = (e: React.ClipboardEvent) => Array.from(e.clipboardData?.files ?? []).filter((f) => f.type.startsWith('image/'));

export type ComposerProps = {
  side: Side;
  /** A Lead or Manager: their Delivery goes straight to Sales. */
  lead: boolean;
  /** ADR 0104: an order of BDT. */
  bdt?: boolean;
  /** ADR 0121: a Super Admin on neither team: both sides' kinds. */
  admin?: boolean;
  /** The Operation Manager of the order's team also raises issues, as Sales does. */
  issue?: boolean;
  orderId: string;
  /** The order's project: turns on @mentions. */
  projectId?: string;
  client: string;
  /** Never read as a phone number. */
  orderNumbers: string[];
  phrases: QuickPhrase[];
  busy: boolean;
  /** Files dropped anywhere on the page. */
  files: File[] | null;
  /** A type and text put in the box by the thread bot, a quick reply or the ⋯ menu. */
  seed: { type: PickerType; text: string } | null;
  onQuick: (p: QuickPhrase) => void;
  onSend: (input: PostInput) => Promise<void>;
  onIssue: () => void;
  loadPeople: () => Promise<MeetingPerson[]>;
  /** ADR 0153: the message being replied to; the box sends it as replyToId. */
  replyTo?: Item | null;
  onCancelReply?: () => void;
};

export function OrderComposer({ side, lead, bdt = false, admin = false, issue = false, orderId, projectId, client, orderNumbers, phrases, busy, files, seed, onQuick, onSend, onIssue, loadPeople, replyTo = null, onCancelReply }: ComposerProps) {
  const [unsent] = useState(() => recallDraft<Unsent>(unsentKey(orderId)));
  const [type, setType] = useState<PickerType>(seed && !forClient(seed.type) ? seed.type : 'MESSAGE');
  const [text, setText] = useState(() => {
    const before = unsent?.text ?? '';
    if (!seed || forClient(seed.type)) return before;
    return before.trim() && seed.text ? `${before.trimEnd()}\n${seed.text}` : seed.text || before;
  });
  const [attached, setAttached] = useState<File[]>(() => [...(unsent?.attached ?? []), ...(files ?? [])].slice(0, 10));
  const [progress, setProgress] = useState(0);
  const [meeting, setMeeting] = useState<MeetingDraft>(emptyMeeting);
  const [people, setPeople] = useState<MeetingPerson[] | string | null>(null);
  const sending = useInFlight(flightKey(orderId, 'BOX'));
  const [error, setError] = useState<string | null>(null);
  const [writing, setWriting] = useState<ForClient | null>(seed && forClient(seed.type) ? seed.type : null);
  // Kept while the dialog is closed, so nothing written for the client is lost.
  const [kept, setKept] = useState<Record<ForClient, ClientText>>(() => {
    const before = unsent?.kept ?? { DRAFT: EMPTY, DELIVERY: EMPTY };
    if (!seed || !forClient(seed.type)) return before;
    const was = before[seed.type].text;
    return { ...before, [seed.type]: { ...before[seed.type], text: was.trim() && seed.text ? `${was.trimEnd()}\n${seed.text}` : seed.text || was } };
  });
  const keep = (t: ForClient, change: (c: ClientText) => ClientText) => setKept((k) => ({ ...k, [t]: change(k[t]) }));
  const area = useRef<HTMLTextAreaElement>(null);
  const mention = useMentionPicker({ projectId, orderId, text, setText, area });
  // ADR 0153: Reply puts the cursor in the box (the person just chose Reply).
  const replyId = replyTo?.id ?? null;
  useEffect(() => {
    if (replyId) area.current?.focus();
  }, [replyId]);

  // The unsent text stays with this order while another thread is open.
  useEffect(() => {
    const now = { text, attached, kept };
    keepDraft<Unsent>(unsentKey(orderId), nothingKept(now) ? null : now);
  }, [orderId, text, attached, kept]);
  // Only what was sent leaves the box; anything typed or added while it went stays.
  useSent<Sent>(unsentKey(orderId), (e) => {
    if (e.kind === 'BOX') {
      setType('MESSAGE');
      setText((t) => leftAfterSend(t, e.text));
      setAttached((l) => l.filter((f) => !e.files.includes(f)));
      setProgress(0);
      setMeeting(emptyMeeting());
    } else {
      keep(e.kind, (c) => afterClientSend(c, e.sent));
      setWriting((w) => (w === e.kind ? null : w));
    }
  });

  const [seenFiles, setSeenFiles] = useState(files);
  if (files !== seenFiles) {
    setSeenFiles(files);
    if (files?.length) setAttached((l) => [...l, ...files].slice(0, 10));
  }
  const [seenSeed, setSeenSeed] = useState(seed);
  if (seed !== seenSeed) {
    setSeenSeed(seed);
    if (seed) {
      const added = (t: string) => (!seed.text ? t : t.trim() ? `${t.trimEnd()}\n${seed.text}` : seed.text);
      setError(null);
      if (forClient(seed.type)) {
        keep(seed.type, (c) => ({ ...c, text: added(c.text) }));
        setWriting(seed.type);
      } else {
        setType(seed.type);
        setText(added);
      }
    }
  }
  useEffect(() => {
    if (seed && !forClient(seed.type)) area.current?.focus();
  }, [seed]);

  // Who joins loads the first time Meeting is picked.
  const wantsPeople = type === 'MEETING' && people === null;
  useEffect(() => {
    if (!wantsPeople) return;
    let live = true;
    loadPeople().then(
      (list) => live && setPeople(list),
      () => live && setPeople("Couldn't load the people. Reload the page to try again."),
    );
    return () => {
      live = false;
    };
  }, [wantsPeople, loadPeople]);

  const words = wordCount(text);
  const textOk = words === 0 || words >= MIN_WORDS;
  const hasSomething = longEnough(text) || attached.length > 0;
  const enough = type === 'MEETING' ? textOk && meeting.time !== '' : type === 'DAILY_LOG' ? longEnough(text) : textOk && hasSomething;
  const canSend = enough && !sending && !busy;
  const base = admin ? (bdt ? ADMIN_BDT_PILLS : ADMIN_PILLS) : (bdt ? BDT_PILLS : PILLS)[side];
  const own = issue && !bdt && !base.includes('ISSUE') ? [...base, 'ISSUE' as const] : base;
  const pills: Pill[] = own.includes(type) ? own : [...own, type];
  const other = admin ? (bdt ? 'BDT and Sales' : 'Operation and Sales') : side === 'OPERATION' ? 'Sales' : bdt ? 'BDT' : 'Operation';

  const add = async (list: File[]) => {
    const { ok } = await filterFiles(list);
    setError(null);
    if (ok.length) setAttached((l) => [...l, ...ok].slice(0, 10));
  };
  const choose = (p: Pill) => {
    setError(null);
    if (p === 'ISSUE') return onIssue();
    if (forClient(p)) return setWriting(p);
    setType(p);
    area.current?.focus();
  };

  const send = async () => {
    if (!canSend) return;
    let meetingBody: PostInput['meeting'];
    if (type === 'MEETING') {
      const when = new Date(meeting.time);
      if (Number.isNaN(when.getTime())) return setError('Pick a date and time for the meeting.');
      if (when.getTime() <= Date.now()) return setError('Pick a time that has not passed yet.');
      meetingBody = { scheduledAt: when.toISOString(), ...(meeting.joinIds.length ? { joinIds: meeting.joinIds } : {}) };
    }
    const flight = flightKey(orderId, 'BOX');
    const sentText = text;
    const sentFiles = attached;
    setInFlight(flight, true);
    setError(null);
    try {
      await onSend({
        ...postKind(type),
        body: mention.toSend(text.trim()),
        readyToShare: false,
        attachments: await uploadAll(attached),
        ...(type === 'DAILY_LOG' ? { progress } : {}),
        ...(meetingBody ? { meeting: meetingBody } : {}),
        ...(replyTo ? { replyToId: replyTo.id } : {}),
      });
      sentOut(orderId, { kind: 'BOX', text: sentText, files: sentFiles });
      onCancelReply?.();
    } catch (e) {
      setError(e instanceof ApiError && SHOWN.has(e.status) && e.message ? e.message : "Couldn't send. Try again.");
    } finally {
      setInFlight(flight, false);
    }
  };

  return (
    <>
      <div
        data-popup-avoid
        role="group"
        aria-label="Write a message"
        onKeyDown={(e) => {
          // Enter in the message box sends (Shift+Enter: new line); Ctrl+Enter still sends from anywhere in the box.
          if (e.key === 'Enter' && !e.nativeEvent.isComposing && (e.ctrlKey || e.metaKey || (!e.shiftKey && !e.altKey && e.target instanceof HTMLTextAreaElement))) {
            e.preventDefault();
            void send();
          }
        }}
        onPaste={(e) => {
          const imgs = pastedImages(e);
          if (imgs.length) {
            e.preventDefault();
            void add(imgs);
          }
        }}
      >
        {replyTo && onCancelReply && <ReplyingBar item={replyTo} onCancel={onCancelReply} />}
        <div className="mb-2 flex items-center gap-2">
          <div role="group" aria-label="What to send" className="flex min-w-0 flex-1 gap-1.5 overflow-x-auto p-[3px]">
            {pills.map((p) => (
              <button
                key={p}
                type="button"
                aria-pressed={p === type}
                onClick={() => choose(p)}
                className={cn(
                  'shrink-0 rounded-full border px-3.5 py-1 text-sm font-medium focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-accent-bar/35',
                  p === type ? 'border-pine bg-pine text-white' : 'border-line bg-paper text-ink-2 hover:text-ink',
                )}
              >
                {bdt && side === 'OPERATION' && p === 'MESSAGE' ? 'Send update' : label(p)}
              </button>
            ))}
          </div>
          {phrases.length > 0 && !bdt && <RowMenu label="Quick reply" text="Quick reply" disabled={busy} items={phrases.map((p) => ({ label: p.text, onSelect: () => onQuick(p) }))} />}
        </div>
        {type === 'DAILY_LOG' && <ProgressSlider value={progress} onChange={setProgress} />}
        {type === 'MEETING' && <MeetingFields value={meeting} onChange={setMeeting} people={people} />}
        <div className="relative flex items-end gap-2">
          <MentionList picker={mention} />
          <div className="flex shrink-0 flex-col">
            <AttachButton onAdd={add} />
            <MentionButton picker={mention} />
          </div>
          <div className="relative min-w-0 flex-1">
          <textarea
            ref={area}
            rows={4}
            value={text}
            onChange={(e) => {
              setText(e.target.value);
              mention.track(e.target.value, e.target.selectionStart);
            }}
            onKeyDown={(e) => {
              mention.onKeyDown(e);
            }}
            onSelect={(e) => mention.track(e.currentTarget.value, e.currentTarget.selectionStart)}
            aria-controls={mention.open ? 'mention-list' : undefined}
            aria-label={type === 'MESSAGE' ? 'Message' : `${label(type)} text`}
            placeholder={PLACEHOLDER[type] ?? `Write to ${other}`}
            className={cn(AREA, 'field-sizing-content block max-h-64 min-h-[112px]')}
          />
          <MentionOverlay text={text} names={mention.names} area={area} pad="px-3 py-2 text-[15px] leading-normal" />
          </div>
          <Button type="button" disabled={!canSend} onClick={() => void send()}>
            {sending ? 'Sending…' : 'Send'}
          </Button>
        </div>
        <Attached files={attached} onRemove={(i) => setAttached((l) => l.filter((_, j) => j !== i))} />
        {words > 0 && words < MIN_WORDS && <p className="mt-1.5 text-[13px] text-ink-2">Write at least 1 word.</p>}
        {error && (
          <p role="alert" className="mt-2 text-sm text-late">
            {error}
          </p>
        )}
      </div>
      {writing && (
        <ClientDialog
          key={writing}
          type={writing}
          orderId={orderId}
          client={client}
          lead={lead || bdt}
          bdt={bdt}
          orderNumbers={orderNumbers}
          draft={kept[writing]}
          onDraft={(patch) => keep(writing, (c) => ({ ...c, ...patch }))}
          onSend={onSend}
          onClose={() => setWriting(null)}
        />
      )}
    </>
  );
}

function ReadyTick({ value, onChange }: { value: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="mt-2 flex w-fit items-center gap-2 text-sm text-ink">
      <input type="checkbox" checked={value} onChange={(e) => onChange(e.target.checked)} />
      Ready to share with the client as it is
    </label>
  );
}

type ClientText = { text: string; files: File[]; ready: boolean };
const EMPTY: ClientText = { text: '', files: [], ready: false };

/**
 * A Draft or a Delivery: the message for the client and its files. A Delivery also needs the order's files and goes to
 * QC first (straight to Sales from a Lead or Manager); a Draft goes straight to Sales.
 */
function ClientDialog({
  type,
  orderId,
  client,
  lead,
  bdt,
  orderNumbers,
  draft,
  onDraft,
  onSend,
  onClose,
}: {
  type: ForClient;
  orderId: string;
  client: string;
  lead: boolean;
  /** No order files on a BDT order. */
  bdt: boolean;
  orderNumbers: string[];
  draft: ClientText;
  onDraft: (patch: Partial<ClientText>) => void;
  onSend: (input: PostInput) => Promise<void>;
  onClose: () => void;
}) {
  const delivery = type === 'DELIVERY';
  const needsFiles = delivery && !bdt;
  const check = useWordCheck(draft.text, orderNumbers, true);
  // Kept outside the dialog: closing and opening it again during a slow send cannot post the same text twice.
  const sending = useInFlight(flightKey(orderId, type));
  const [error, setError] = useState<string | null>(null);
  // A Draft may be only a picture.
  const enough = longEnough(draft.text) || (!delivery && !draft.text.trim() && draft.files.length > 0);
  const canSend = enough && !sending;
  const add = async (list: File[]) => {
    const { ok } = await filterFiles(list);
    setError(null);
    if (ok.length) onDraft({ files: [...draft.files, ...ok].slice(0, 10) });
  };
  const send = async () => {
    if (!canSend || !check.pass()) return;
    const flight = flightKey(orderId, type);
    const sent = draft;
    setInFlight(flight, true);
    setError(null);
    try {
      await onSend({ ...postKind(type), body: draft.text.trim(), readyToShare: draft.ready, attachments: await uploadAll(draft.files) });
      setInFlight(flight, false);
      sentOut(orderId, { kind: type, sent });
    } catch (e) {
      setInFlight(flight, false);
      const bad = e instanceof ApiError ? refusedWords(e.message) : null;
      if (bad) check.refused(bad);
      else setError(e instanceof ApiError && SHOWN.has(e.status) && e.message ? e.message : "Couldn't send. Try again.");
    }
  };
  const note = lead || !delivery ? 'This goes straight to Sales.' : 'Your Lead checks it before Sales sees it.';
  return (
    <Dialog title={PICKER_LABEL[type]} subtitle={client} wide onClose={onClose}>
      <div
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault();
          e.stopPropagation();
          void add(Array.from(e.dataTransfer.files));
        }}
        onPaste={(e) => {
          const imgs = pastedImages(e);
          if (imgs.length) {
            e.preventDefault();
            void add(imgs);
          }
        }}
      >
        {needsFiles && (
          <div className="mb-4">
            <OrderFileList orderId={orderId} />
          </div>
        )}
        <label htmlFor="client-text" className="mb-1.5 block text-sm font-semibold text-ink">
          Message for the client
        </label>
        <textarea id="client-text" rows={6} value={draft.text} onChange={(e) => onDraft({ text: e.target.value })} placeholder="Sales copies this to the client" className={AREA} />
        <Refused text={draft.text} hit={check.hit} />
        <div className="mt-1 flex items-center gap-1 text-sm text-ink-2">
          <AttachButton onAdd={add} />
          Add images or PDFs to the message
        </div>
        <Attached files={draft.files} onRemove={(i) => onDraft({ files: draft.files.filter((_, j) => j !== i) })} />
        {!bdt && <ReadyTick value={draft.ready} onChange={(ready) => onDraft({ ready })} />}
        {error && (
          <p role="alert" className="mt-2 text-sm text-late">
            {error}
          </p>
        )}
        <div className="mt-5 flex flex-wrap items-center justify-end gap-x-3 gap-y-2">
          <p className="mr-auto text-sm text-ink-2">{note}</p>
          <Button type="button" variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button type="button" disabled={!canSend} onClick={() => void send()}>
            {sending ? 'Sending…' : lead || !delivery ? 'Send to Sales' : 'Submit for QC'}
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
