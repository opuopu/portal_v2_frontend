'use client';

import { useEffect, useRef, useState } from 'react';
import { FileText, Paperclip, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { RowMenu } from '@/components/ui/menu';
import { MeetingFields, PICKER_LABEL, ProgressSlider, emptyMeeting, filterFiles, postKind, validLink, type MeetingDraft, type PickerType } from '@/components/work/work-composer';
import { ApiError } from '@/lib/api';
import { useOrderFiles, useRestrictedWords } from '@/lib/flow/api';
import { uploadAttachment } from '@/lib/update-sheet/files';
import { cn } from '@/lib/utils';
import type { QuickPhrase } from '@/lib/work/ops-thread';
import { MIN_TEXT, MIN_WORDS, wordCount, type MeetingPerson, type PostInput, type Side } from '@/lib/work/v2';
import { OrderFileList } from './order-files';
import { CLEAN, findRestricted, refusedWords, segments, type Restricted } from './restricted';

// ADR 0102: the box under the conversation. It is always open; the pills say what is sent. Delivery and Issue open
// a dialog of their own. Client message and Daily log come from the ⋯ menu and show as one more pill.

type Pill = PickerType | 'ISSUE';
const PILLS: Record<Side, Pill[]> = {
  OPERATION: ['MESSAGE', 'DRAFT', 'DELIVERY', 'REQUEST_INFO', 'MEETING'],
  SALES: ['MESSAGE', 'ISSUE', 'MEETING'],
};
const label = (p: Pill) => (p === 'ISSUE' ? 'Issue' : p === 'REQUEST_INFO' ? 'Ask Sales' : PICKER_LABEL[p]);
const PLACEHOLDER: Partial<Record<PickerType, string>> = {
  DRAFT: 'What should Sales show the client?',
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

function AttachButton({ onAdd }: { onAdd: (files: File[]) => void }) {
  const pick = useRef<HTMLInputElement>(null);
  return (
    <>
      <button
        type="button"
        aria-label="Attach files"
        title="Attach images or PDFs"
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
        accept="image/*,application/pdf"
        onChange={(e) => {
          onAdd(Array.from(e.target.files ?? []));
          e.target.value = '';
        }}
      />
    </>
  );
}

const FILE_RULE = 'Only images and PDFs up to 25 MB can be attached.';
const pastedImages = (e: React.ClipboardEvent) => Array.from(e.clipboardData?.files ?? []).filter((f) => f.type.startsWith('image/'));

export type ComposerProps = {
  side: Side;
  /** A Lead or Manager: their Delivery goes straight to Sales. */
  lead: boolean;
  orderId: string;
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
};

export function OrderComposer({ side, lead, orderId, client, orderNumbers, phrases, busy, files, seed, onQuick, onSend, onIssue, loadPeople }: ComposerProps) {
  const [type, setType] = useState<PickerType>(seed?.type ?? 'MESSAGE');
  const [text, setText] = useState(seed?.text ?? '');
  const [attached, setAttached] = useState<File[]>(files ?? []);
  const [progress, setProgress] = useState(0);
  const [meeting, setMeeting] = useState<MeetingDraft>(emptyMeeting);
  const [people, setPeople] = useState<MeetingPerson[] | string | null>(null);
  const [ready, setReady] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [delivering, setDelivering] = useState(false);
  // Kept while the dialog is closed, so nothing written for the client is lost.
  const [delivery, setDelivery] = useState<DeliveryDraft>({ text: '', files: [], ready: false });
  const area = useRef<HTMLTextAreaElement>(null);

  const [seenFiles, setSeenFiles] = useState(files);
  if (files !== seenFiles) {
    setSeenFiles(files);
    if (files?.length) setAttached((l) => [...l, ...files].slice(0, 10));
  }
  const [seenSeed, setSeenSeed] = useState(seed);
  if (seed !== seenSeed) {
    setSeenSeed(seed);
    if (seed) {
      setType(seed.type);
      setError(null);
      if (seed.text) setText((t) => (t.trim() ? `${t.trimEnd()}\n${seed.text}` : seed.text));
    }
  }
  useEffect(() => {
    if (seed) area.current?.focus();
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

  const check = useWordCheck(text, orderNumbers, side === 'OPERATION' && type === 'DRAFT');
  const words = wordCount(text);
  const textOk = words === 0 || words >= MIN_WORDS;
  const hasSomething = longEnough(text) || attached.length > 0;
  const enough = type === 'MEETING' ? textOk && meeting.time !== '' : type === 'DAILY_LOG' ? longEnough(text) : textOk && hasSomething;
  const canSend = enough && !sending && !busy;
  const pills: Pill[] = PILLS[side].includes(type) ? PILLS[side] : [...PILLS[side], type];

  const add = (list: File[]) => {
    const { ok, rejected } = filterFiles(list);
    setError(rejected ? FILE_RULE : null);
    if (ok.length) setAttached((l) => [...l, ...ok].slice(0, 10));
  };
  const choose = (p: Pill) => {
    setError(null);
    if (p === 'ISSUE') return onIssue();
    if (p === 'DELIVERY') return setDelivering(true);
    setType(p);
    area.current?.focus();
  };

  const send = async () => {
    if (!canSend || !check.pass()) return;
    let meetingBody: PostInput['meeting'];
    if (type === 'MEETING') {
      const when = new Date(meeting.time);
      if (Number.isNaN(when.getTime())) return setError('Pick a date and time for the meeting.');
      if (when.getTime() <= Date.now()) return setError('Pick a time that has not passed yet.');
      const link = meeting.link.trim();
      if (link && !validLink(link)) return setError('Paste the full meeting link, starting with https://');
      meetingBody = { scheduledAt: when.toISOString(), ...(link ? { link } : {}), ...(meeting.joinIds.length ? { joinIds: meeting.joinIds } : {}) };
    }
    setSending(true);
    setError(null);
    try {
      await onSend({
        ...postKind(type),
        body: text.trim(),
        readyToShare: type === 'DRAFT' && ready,
        attachments: await uploadAll(attached),
        ...(type === 'DAILY_LOG' ? { progress } : {}),
        ...(meetingBody ? { meeting: meetingBody } : {}),
      });
      setType('MESSAGE');
      setText('');
      setAttached([]);
      setProgress(0);
      setMeeting(emptyMeeting());
      setReady(false);
    } catch (e) {
      const bad = e instanceof ApiError ? refusedWords(e.message) : null;
      if (bad) check.refused(bad);
      else setError(e instanceof ApiError && SHOWN.has(e.status) && e.message ? e.message : "Couldn't send. Try again.");
    } finally {
      setSending(false);
    }
  };

  return (
    <>
      <div
        role="group"
        aria-label="Write a message"
        onKeyDown={(e) => {
          if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
            e.preventDefault();
            void send();
          }
        }}
        onPaste={(e) => {
          const imgs = pastedImages(e);
          if (imgs.length) {
            e.preventDefault();
            add(imgs);
          }
        }}
      >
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
                {label(p)}
              </button>
            ))}
          </div>
          {phrases.length > 0 && <RowMenu label="Quick reply" text="Quick reply" disabled={busy} items={phrases.map((p) => ({ label: p.text, onSelect: () => onQuick(p) }))} />}
        </div>
        {type === 'DAILY_LOG' && <ProgressSlider value={progress} onChange={setProgress} />}
        {type === 'MEETING' && <MeetingFields value={meeting} onChange={setMeeting} people={people} />}
        <div className="flex items-end gap-2">
          <AttachButton onAdd={add} />
          <textarea
            ref={area}
            rows={2}
            value={text}
            onChange={(e) => setText(e.target.value)}
            aria-label={type === 'MESSAGE' ? 'Message' : `${label(type)} text`}
            placeholder={PLACEHOLDER[type] ?? `Write to ${side === 'OPERATION' ? 'Sales' : 'Operation'}`}
            className={cn(AREA, 'field-sizing-content max-h-40 min-h-[58px] flex-1')}
          />
          <Button type="button" disabled={!canSend} onClick={() => void send()}>
            {sending ? 'Sending…' : 'Send'}
          </Button>
        </div>
        <Attached files={attached} onRemove={(i) => setAttached((l) => l.filter((_, j) => j !== i))} />
        {type === 'DRAFT' && <ReadyTick value={ready} onChange={setReady} />}
        <Refused text={text} hit={check.hit} />
        {words > 0 && words < MIN_WORDS && <p className="mt-1.5 text-[13px] text-ink-2">Write at least 2 words.</p>}
        {error && (
          <p role="alert" className="mt-2 text-sm text-late">
            {error}
          </p>
        )}
      </div>
      {delivering && (
        <DeliveryDialog
          orderId={orderId}
          client={client}
          lead={lead}
          orderNumbers={orderNumbers}
          draft={delivery}
          onDraft={(patch) => setDelivery((d) => ({ ...d, ...patch }))}
          onSend={onSend}
          onClose={(sent) => {
            setDelivering(false);
            if (sent) setDelivery({ text: '', files: [], ready: false });
          }}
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

type DeliveryDraft = { text: string; files: File[]; ready: boolean };

/** The Delivery: the files it needs, the message for the client, then QC (or Sales, from a Lead or Manager). */
function DeliveryDialog({
  orderId,
  client,
  lead,
  orderNumbers,
  draft,
  onDraft,
  onSend,
  onClose,
}: {
  orderId: string;
  client: string;
  lead: boolean;
  orderNumbers: string[];
  draft: DeliveryDraft;
  onDraft: (patch: Partial<DeliveryDraft>) => void;
  onSend: (input: PostInput) => Promise<void>;
  onClose: (sent: boolean) => void;
}) {
  const files = useOrderFiles(orderId);
  const check = useWordCheck(draft.text, orderNumbers, true);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const missing = files.data?.missing ?? 0;
  // When the list cannot be read the server still checks the files, so only a known gap (or a list on its way) holds it.
  const held = missing > 0 || files.isPending;
  const canSend = longEnough(draft.text) && !held && !sending;
  const add = (list: File[]) => {
    const { ok, rejected } = filterFiles(list);
    setError(rejected ? FILE_RULE : null);
    if (ok.length) onDraft({ files: [...draft.files, ...ok].slice(0, 10) });
  };
  const send = async () => {
    if (!canSend || !check.pass()) return;
    setSending(true);
    setError(null);
    try {
      await onSend({ ...postKind('DELIVERY'), body: draft.text.trim(), readyToShare: draft.ready, attachments: await uploadAll(draft.files) });
      onClose(true);
    } catch (e) {
      setSending(false);
      const bad = e instanceof ApiError ? refusedWords(e.message) : null;
      if (bad) check.refused(bad);
      else setError(e instanceof ApiError && SHOWN.has(e.status) && e.message ? e.message : "Couldn't send. Try again.");
    }
  };
  const note = missing > 0 ? `${missing} ${missing === 1 ? 'file is' : 'files are'} missing. Add ${missing === 1 ? 'it' : 'them'} first.` : lead ? 'This goes straight to Sales.' : 'Your Lead checks it before Sales sees it.';
  return (
    <Dialog title="Delivery" subtitle={client} wide onClose={() => onClose(false)}>
      <div
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault();
          e.stopPropagation();
          add(Array.from(e.dataTransfer.files));
        }}
        onPaste={(e) => {
          const imgs = pastedImages(e);
          if (imgs.length) {
            e.preventDefault();
            add(imgs);
          }
        }}
      >
        <h3 className="text-sm font-semibold text-ink">Required files</h3>
        <OrderFileList orderId={orderId} />
        <label htmlFor="delivery-text" className="mt-4 mb-1.5 block text-sm font-semibold text-ink">
          Message for the client
        </label>
        <textarea id="delivery-text" rows={6} value={draft.text} onChange={(e) => onDraft({ text: e.target.value })} placeholder="Sales copies this to the client" className={AREA} />
        <Refused text={draft.text} hit={check.hit} />
        <div className="mt-1 flex items-center gap-1 text-sm text-ink-2">
          <AttachButton onAdd={add} />
          Add images or PDFs to the message
        </div>
        <Attached files={draft.files} onRemove={(i) => onDraft({ files: draft.files.filter((_, j) => j !== i) })} />
        <ReadyTick value={draft.ready} onChange={(ready) => onDraft({ ready })} />
        {error && (
          <p role="alert" className="mt-2 text-sm text-late">
            {error}
          </p>
        )}
        <div className="mt-5 flex flex-wrap items-center justify-end gap-x-3 gap-y-2">
          <p className="mr-auto text-sm text-ink-2">{note}</p>
          <Button type="button" variant="outline" onClick={() => onClose(false)}>
            Cancel
          </Button>
          <Button type="button" disabled={!canSend} onClick={() => void send()}>
            {sending ? 'Sending…' : lead ? 'Send to Sales' : 'Submit for QC'}
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
