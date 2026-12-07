'use client';

import { useEffect, useRef, useState } from 'react';
import { Bell, FileText, Plus, X } from 'lucide-react';
import { Dialog } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { ApiError } from '@/lib/api';
import { uploadAttachment } from '@/lib/update-sheet/files';
import { cn } from '@/lib/utils';
import { MAX_FILE_BYTES, MIN_TEXT, SIDE_NAME, otherSide, type MeetingPerson, type PostInput, type Side } from '@/lib/work/v2';

/** T-300 (v4 wording 3.1): what the person picks above the text box. Fixed once sent. */
export type PickerType = 'MESSAGE' | 'CLIENT_MESSAGE' | 'CLIENT_ISSUE' | 'MEETING' | 'REQUEST_INFO' | 'DAILY_LOG' | 'DRAFT' | 'DELIVERY';

/** Only the types a side may send; Message comes first and is the default. */
export const PICKER_TYPES: Record<Side, PickerType[]> = {
  SALES: ['MESSAGE', 'CLIENT_MESSAGE', 'CLIENT_ISSUE', 'MEETING'],
  OPERATION: ['MESSAGE', 'REQUEST_INFO', 'DAILY_LOG', 'DRAFT', 'DELIVERY'],
};

export const PICKER_LABEL: Record<PickerType, string> = {
  MESSAGE: 'Message',
  CLIENT_MESSAGE: 'Client message',
  CLIENT_ISSUE: 'Client issue',
  MEETING: 'Meeting',
  REQUEST_INFO: 'Request info',
  DAILY_LOG: 'Daily log',
  DRAFT: 'Draft',
  DELIVERY: 'Delivery',
};

/**
 * The kind and update type the API takes for a picker choice. Draft and Delivery stay work updates (ADR 0059).
 * T-308: Message is a plain work update from either side; Client message stays CLIENT_MESSAGE.
 */
export const postKind = (type: PickerType): Pick<PostInput, 'kind' | 'updateType'> => {
  switch (type) {
    case 'MESSAGE':
      return { kind: 'WORK_UPDATE', updateType: 'UPDATE' };
    case 'DRAFT':
      return { kind: 'WORK_UPDATE', updateType: 'DRAFT' };
    case 'DELIVERY':
      return { kind: 'WORK_UPDATE', updateType: 'DELIVERY' };
    case 'REQUEST_INFO':
      return { kind: 'ASK_FEEDBACK', updateType: 'UPDATE' };
    default:
      return { kind: type, updateType: 'UPDATE' };
  }
};

/** "Type": one tap picks; wraps on a phone. */
export function TypePicker({ side, value, onChange }: { side: Side; value: PickerType; onChange: (t: PickerType) => void }) {
  return (
    <div className="mb-2 flex flex-wrap items-center gap-2">
      <span id="work-type-label" className="text-[13px] font-medium text-ink-2">
        Type
      </span>
      <div role="radiogroup" aria-labelledby="work-type-label" className="flex flex-wrap rounded-lg border border-line bg-surface p-0.5">
        {PICKER_TYPES[side].map((t) => (
          <button
            key={t}
            type="button"
            role="radio"
            aria-checked={value === t}
            onClick={() => onChange(t)}
            className={cn(
              'h-8 rounded-md px-3 text-[13px] focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-accent-bar/35',
              value === t ? 'border border-line bg-paper font-medium text-ink' : 'text-ink-2 hover:text-ink',
            )}
          >
            {PICKER_LABEL[t]}
          </button>
        ))}
      </div>
    </div>
  );
}

const FIELD = 'h-9 w-full rounded-lg border border-input bg-background px-3 text-sm text-ink placeholder:text-ink-3 focus-visible:border-brand focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-accent-bar/35';

export type MeetingDraft = { time: string; link: string; joinIds: string[] };
export const emptyMeeting = (): MeetingDraft => ({ time: '', link: '', joinIds: [] });

/** T-308 / ADR 0061: the API keeps only https:// links of at most 500 characters. */
export const validLink = (link: string) => link.length <= 500 && /^https:\/\/[^\s/?#]+\.\S*$/i.test(link);

/** Who joins: everyone who can see the project, ticked one by one. `null` while the list loads; a string when it failed. */
function PeoplePicker({ people, value, onChange }: { people: MeetingPerson[] | string | null; value: string[]; onChange: (ids: string[]) => void }) {
  if (people === null) return <p className="mt-1 text-[13px] text-ink-2">Loading people...</p>;
  if (typeof people === 'string') return <p className="mt-1 text-[13px] text-ink-2">{people}</p>;
  if (people.length === 0) return <p className="mt-1 text-[13px] text-ink-2">Nobody else can see this project yet.</p>;
  return (
    <div className="mt-1 flex max-h-40 flex-wrap gap-x-4 gap-y-2 overflow-y-auto">
      {people.map((p) => (
        <label key={p.id} className="flex items-center gap-2 text-[14px] text-ink">
          <input type="checkbox" checked={value.includes(p.id)} onChange={(e) => onChange(e.target.checked ? [...value, p.id] : value.filter((id) => id !== p.id))} />
          {p.fullName} <span className="text-[12px] text-ink-2">· {SIDE_NAME[p.side]}</span>
        </label>
      ))}
    </div>
  );
}

/** Meeting: Time, Link and Who joins. */
export function MeetingFields({
  value,
  onChange,
  people = 'The people list is not available here.',
}: {
  value: MeetingDraft;
  onChange: (m: MeetingDraft) => void;
  people?: MeetingPerson[] | string | null;
}) {
  return (
    <div className="mb-2 grid gap-2 sm:grid-cols-2">
      <label className="block text-[13px] font-medium text-ink-2">
        Time
        <input type="datetime-local" value={value.time} onChange={(e) => onChange({ ...value, time: e.target.value })} className={cn(FIELD, 'mt-1 font-normal')} />
      </label>
      <label className="block text-[13px] font-medium text-ink-2">
        Link
        <input type="url" inputMode="url" maxLength={500} placeholder="https://" value={value.link} onChange={(e) => onChange({ ...value, link: e.target.value })} className={cn(FIELD, 'mt-1 font-normal')} />
      </label>
      <fieldset className="sm:col-span-2">
        <legend className="text-[13px] font-medium text-ink-2">Who joins</legend>
        <PeoplePicker people={people} value={value.joinIds} onChange={(joinIds) => onChange({ ...value, joinIds })} />
      </fieldset>
    </div>
  );
}

/** Daily log: "Progress 60%", 0 to 100 in steps of 10. */
export function ProgressSlider({ value, onChange }: { value: number; onChange: (n: number) => void }) {
  return (
    <label className="mb-2 block text-[13px] font-medium text-ink-2">
      Progress {value}%
      <input type="range" min={0} max={100} step={10} value={value} onChange={(e) => onChange(Number(e.target.value))} className="mt-1 block w-full accent-brand" />
    </label>
  );
}

const PLACEHOLDER: Partial<Record<PickerType, string>> = {
  CLIENT_MESSAGE: "Paste the client's message here...",
  CLIENT_ISSUE: 'What is the client unhappy about?',
  MEETING: 'Note for the meeting (optional)',
  DAILY_LOG: "A short note about today's work",
  REQUEST_INFO: 'What info do you need from Sales? (optional)',
};

const accepts = (f: File) => f.type.startsWith('image/') || f.type === 'application/pdf';

export const filterFiles = (files: File[]): { ok: File[]; rejected: number } => {
  const ok = files.filter((f) => accepts(f) && f.size <= MAX_FILE_BYTES);
  return { ok, rejected: files.length - ok.length };
};

/** The bottom of the project view: two buttons and the quick updates. No chat box. */
export function BottomBar({
  side,
  phrases,
  busy,
  onOpenPanel,
  onRequest,
  onQuick,
}: {
  side: Side;
  phrases: string[];
  busy: boolean;
  onOpenPanel: () => void;
  onRequest: () => void;
  onQuick: (index: number) => void;
}) {
  const [more, setMore] = useState(false);
  const shown = more ? phrases : phrases.slice(0, 4);
  const to = SIDE_NAME[otherSide(side)];
  return (
    <div className="shrink-0 border-t border-line bg-surface px-4 pb-3 pt-3">
      <div className="mx-auto max-w-[820px] overflow-hidden rounded-xl border border-line bg-paper">
        {phrases.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 border-b border-line px-4 py-3" role="group" aria-label={`Quick update to ${to}`}>
            <span className="mr-1 text-xs font-medium text-ink-2">Quick update to {to}</span>
            {shown.map((p) => (
              <button
                key={p}
                type="button"
                disabled={busy}
                onClick={() => onQuick(phrases.indexOf(p))}
                className="h-8 rounded-full bg-subtle px-3 text-[13px] text-ink hover:bg-line disabled:opacity-60 focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-accent-bar/35"
              >
                {p}
              </button>
            ))}
            {phrases.length > 4 && (
              <button
                type="button"
                onClick={() => setMore((m) => !m)}
                className="h-8 rounded-full px-2 text-[13px] font-medium text-ink-2 underline focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-accent-bar/35"
              >
                {more ? 'Less' : 'More'}
              </button>
            )}
          </div>
        )}
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
          <Button type="button" variant="outline" disabled={busy} onClick={onRequest}>
            <Bell aria-hidden className="h-4 w-4" />
            {side === 'OPERATION' ? 'Ask for feedback' : 'Client wants update'}
          </Button>
          <Button type="button" onClick={onOpenPanel}>
            <Plus aria-hidden className="h-4 w-4" />
            {side === 'OPERATION' ? 'Post work update' : 'Add client message'}
          </Button>
        </div>
      </div>
    </div>
  );
}

/** The posting panel: title, prompt, a drop zone for images and PDFs, Ctrl+V for screenshots, Ctrl+Enter to post. */
export function PostPanel({
  side,
  order,
  initialFiles = [],
  onClose,
  onPost,
  loadPeople,
}: {
  side: Side;
  order: string;
  initialFiles?: File[];
  onClose: () => void;
  onPost: (input: PostInput) => Promise<void>;
  /** T-308: who can see the project, for the Meeting's Who joins picker. */
  loadPeople?: () => Promise<MeetingPerson[]>;
}) {
  const [text, setText] = useState('');
  const [files, setFiles] = useState<File[]>(() => filterFiles(initialFiles).ok);
  const [ready, setReady] = useState(false);
  // Starts on Message every time the panel opens, and again after a send.
  const [type, setType] = useState<PickerType>('MESSAGE');
  const [progress, setProgress] = useState(0);
  const [meeting, setMeeting] = useState<MeetingDraft>(emptyMeeting);
  const [over, setOver] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [people, setPeople] = useState<MeetingPerson[] | string | null>(null);
  const area = useRef<HTMLTextAreaElement>(null);
  const pick = useRef<HTMLInputElement>(null);

  useEffect(() => area.current?.focus(), []);

  // T-308: the Who joins list loads the first time Meeting is picked.
  const wantsPeople = type === 'MEETING' && people === null && !!loadPeople;
  useEffect(() => {
    if (!wantsPeople || !loadPeople) return;
    let live = true;
    loadPeople().then(
      (list) => live && setPeople(list),
      () => live && setPeople("Couldn't load the people. Close and open the panel to try again."),
    );
    return () => {
      live = false;
    };
  }, [wantsPeople, loadPeople]);

  const to = SIDE_NAME[otherSide(side)];
  const { kind, updateType } = postKind(type);
  const long = text.trim().length >= MIN_TEXT;
  // T-308: Request info carries text and files again, both optional; a Meeting needs only its time.
  const enough = type === 'REQUEST_INFO' || (type === 'MEETING' ? meeting.time !== '' : type === 'DAILY_LOG' ? long : long || files.length > 0);
  const canPost = enough && !sending;
  const dirty = text.trim().length > 0 || files.length > 0 || (type === 'MEETING' && (meeting.time !== '' || meeting.link.trim() !== '' || meeting.joinIds.length > 0));

  const add = (list: File[]) => {
    const { ok, rejected } = filterFiles(list);
    setError(rejected ? 'Only images and PDFs up to 25 MB can be attached.' : null);
    if (ok.length) setFiles((f) => [...f, ...ok].slice(0, 10));
  };

  const post = async () => {
    if (!canPost) return;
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
      const attachments = [];
      for (const f of files) {
        const key = await uploadAttachment(f, 'WORK_ATTACHMENT');
        attachments.push({ key, name: f.name, contentType: f.type, size: f.size });
      }
      const input: PostInput = {
        kind,
        body: text.trim(),
        readyToShare: kind === 'WORK_UPDATE' && side === 'OPERATION' && ready,
        updateType,
        attachments,
        ...(type === 'DAILY_LOG' ? { progress } : {}),
        ...(meetingBody ? { meeting: meetingBody } : {}),
      };
      await onPost(input);
      setType('MESSAGE');
      setProgress(0);
      setMeeting(emptyMeeting());
    } catch (e) {
      setSending(false);
      // The API's own 400 and 403 lines are written for people ("Only Sales can send this").
      setError(e instanceof ApiError && (e.status === 400 || e.status === 403) && e.message ? e.message : "Couldn't save. Try again.");
    }
  };

  const close = () => (dirty ? setConfirm(true) : onClose());

  return (
    <div
      role="group"
      aria-label={`${side === 'OPERATION' ? 'Work update' : 'Client message'} for ${to}`}
      className="mx-auto w-full max-w-[820px] rounded-xl border border-line bg-paper p-4"
      onKeyDown={(e) => {
        if (e.key === 'Escape' && !confirm) {
          e.stopPropagation();
          close();
        }
        if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
          e.preventDefault();
          void post();
        }
      }}
      onPaste={(e) => {
        const imgs = Array.from(e.clipboardData?.files ?? []).filter((f) => f.type.startsWith('image/'));
        if (imgs.length) {
          e.preventDefault();
          add(imgs);
        }
      }}
    >
      <div className="mb-2 flex items-center justify-between">
        <h3 className="text-base font-semibold text-ink">
          {side === 'OPERATION' ? 'Work update' : 'Client message'} for {to} · {order}
        </h3>
        <button type="button" aria-label="Close" onClick={close} className="rounded-md p-1 text-ink-3 hover:bg-subtle focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-accent-bar/35">
          <X aria-hidden className="h-4 w-4" />
        </button>
      </div>
      <TypePicker
        side={side}
        value={type}
        onChange={(t) => {
          setType(t);
          setError(null);
        }}
      />
      {type === 'DAILY_LOG' && <ProgressSlider value={progress} onChange={setProgress} />}
      {type === 'MEETING' && <MeetingFields value={meeting} onChange={setMeeting} people={loadPeople ? people : undefined} />}
      <textarea
        ref={area}
        rows={5}
        value={text}
        onChange={(e) => setText(e.target.value)}
        aria-label={side === 'OPERATION' ? 'Work update text' : 'Client message text'}
        placeholder={PLACEHOLDER[type] ?? (side === 'OPERATION' ? 'What is done, and what should Sales tell the client?' : "Paste the client's message here...")}
        className="w-full resize-none rounded-lg border border-input bg-background p-3 text-sm leading-normal text-ink placeholder:text-ink-3 focus-visible:border-brand focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-accent-bar/35"
      />
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setOver(false);
          add(Array.from(e.dataTransfer.files));
        }}
        className={cn(
          'mt-2 flex flex-wrap items-center gap-2 rounded-lg border border-dashed px-3 py-2 text-[13px] text-ink-2',
          over ? 'border-brand' : 'border-line',
          over && 'bg-brand-soft',
        )}
      >
        <span>
          Drop images or PDFs here, paste a screenshot with Ctrl+V, or{' '}
          <button type="button" className="font-medium text-ink underline focus-visible:outline-2 focus-visible:outline-ring" onClick={() => pick.current?.click()}>
            choose files
          </button>
        </span>
        <input
          ref={pick}
          type="file"
          multiple
          hidden
          aria-label="Choose files"
          accept="image/*,application/pdf"
          onChange={(e) => {
            add(Array.from(e.target.files ?? []));
            e.target.value = '';
          }}
        />
        {files.map((f, i) => (
          <span key={`${f.name}-${i}`} className="inline-flex items-center gap-1 rounded-full bg-subtle px-2 py-1 text-[12px] text-ink">
            <FileText aria-hidden className="h-3 w-3" />
            {f.name}
            <button type="button" aria-label={`Remove ${f.name}`} onClick={() => setFiles((l) => l.filter((_, j) => j !== i))}>
              <X aria-hidden className="h-3 w-3" />
            </button>
          </span>
        ))}
      </div>
      {kind === 'WORK_UPDATE' && side === 'OPERATION' && (
        <label className="mt-2 flex items-center gap-2 text-[14px] text-ink">
          <input type="checkbox" checked={ready} onChange={(e) => setReady(e.target.checked)} />
          Ready to share with client as-is
        </label>
      )}
      {error && (
        <p role="alert" className="mt-2 text-[13px] text-chip-danger-ink">
          {error}
        </p>
      )}
      <div className="mt-3 flex items-center justify-end gap-2 border-t border-line pt-3">
        <Button type="button" variant="ghost" onClick={close}>
          Cancel
        </Button>
        <Button type="button" disabled={!canPost} onClick={() => void post()}>
          {side === 'OPERATION' ? 'Post update' : 'Post message'}
        </Button>
      </div>
      {confirm && (
        <Dialog title="Discard this update?" onClose={() => setConfirm(false)}>
          <p className="text-[15px]">What you wrote will be lost.</p>
          <div className="mt-5 flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setConfirm(false)}>
              Keep writing
            </Button>
            <Button type="button" variant="destructive" onClick={onClose}>
              Discard
            </Button>
          </div>
        </Dialog>
      )}
    </div>
  );
}
