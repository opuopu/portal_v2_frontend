'use client';

import { useEffect, useRef, useState } from 'react';
import { Bell, FileText, Plus, X } from 'lucide-react';
import { Dialog } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { ApiError } from '@/lib/api';
import { uploadAttachment } from '@/lib/update-sheet/files';
import { cn } from '@/lib/utils';
import { MAX_FILE_BYTES, MIN_TEXT, MIN_WORDS, SIDE_NAME, wordCount, otherSide, type MeetingPerson, type PostInput, type Side } from '@/lib/work/v2';
import { useFeatures } from '@/lib/auth/features';

/** T-300 (v4 wording 3.1): what the person picks above the text box. Fixed once sent. */
export type PickerType = 'MESSAGE' | 'CLIENT_MESSAGE' | 'CLIENT_ISSUE' | 'MEETING' | 'REQUEST_INFO' | 'DAILY_LOG' | 'DRAFT' | 'DELIVERY' | 'SUBMIT_QC' | 'QC_PASS' | 'QC_FAIL';

/** T-326: the three choices that move the order instead of posting a message. */
export type QcAction = { type: 'SUBMIT_QC' } | { type: 'QC_PASS'; checklist: Record<QcTick, boolean> } | { type: 'QC_FAIL'; notes: string };
export const QC_TICKS = ['matchesRequest', 'linksWork', 'checkedDevices', 'messageClear'] as const;
export type QcTick = (typeof QC_TICKS)[number];
export const QC_TICK_LABEL: Record<QcTick, string> = {
  matchesRequest: 'Matches what the client asked for',
  linksWork: 'Links and files open and work',
  checkedDevices: 'Checked on mobile and desktop',
  messageClear: 'Message is clear and easy to understand',
};
const isQcType = (t: PickerType): t is 'SUBMIT_QC' | 'QC_PASS' | 'QC_FAIL' => t === 'SUBMIT_QC' || t === 'QC_PASS' || t === 'QC_FAIL';

/** Only the types a side may send; Message comes first and is the default. */
export const PICKER_TYPES: Record<Side, PickerType[]> = {
  SALES: ['MESSAGE', 'CLIENT_MESSAGE', 'CLIENT_ISSUE', 'MEETING'],
  // T-338 / ADR 0072: Draft and Delivery are back for Operation; a member's goes to the Lead for QC first, which
  // replaces the separate Submit for QC choice.
  OPERATION: ['MESSAGE', 'REQUEST_INFO', 'DAILY_LOG', 'DRAFT', 'DELIVERY', 'MEETING'],
};

/**
 * T-326: the types of one person: the side's own, plus QC pass and QC fail for the Lead of the order's team.
 * T-338: Daily log only while the FEATURE_DAILY_LOG switch is on (`dailyLog`, default on).
 * QC pass and QC fail only while the order is in QC (`qcWaiting`): a member's Draft or Delivery is waiting for the Lead.
 * Otherwise the Lead or Manager has nothing to check; their own Draft or Delivery goes straight to Sales.
 */
export const pickerTypes = (side: Side, opts: { lead?: boolean; qcWaiting?: boolean; dailyLog?: boolean } = {}): PickerType[] => {
  const own = PICKER_TYPES[side].filter((t) => t !== 'DAILY_LOG' || opts.dailyLog !== false);
  return side === 'OPERATION' && opts.lead && opts.qcWaiting ? [...own, 'QC_PASS', 'QC_FAIL'] : own;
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
  SUBMIT_QC: 'Submit for QC',
  QC_PASS: 'QC pass',
  QC_FAIL: 'QC fail',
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
    // T-326: these move the order through their own routes and are never posted as an item.
    case 'SUBMIT_QC':
    case 'QC_PASS':
    case 'QC_FAIL':
      return { kind: 'WORK_UPDATE', updateType: 'UPDATE' };
    default:
      return { kind: type, updateType: 'UPDATE' };
  }
};

/** "Type": one tap picks; wraps on a phone. */
export function TypePicker({ side, value, onChange, types }: { side: Side; value: PickerType; onChange: (t: PickerType) => void; /** T-326: the list to show; default the side's own. */ types?: PickerType[] }) {
  return (
    <div className="mb-2 flex flex-wrap items-center gap-2">
      <span id="work-type-label" className="text-sm font-medium text-ink-2">
        Type
      </span>
      <div role="radiogroup" aria-labelledby="work-type-label" className="flex flex-wrap rounded-lg border border-line bg-surface p-0.5">
        {(types ?? PICKER_TYPES[side]).map((t) => (
          <button
            key={t}
            type="button"
            role="radio"
            aria-checked={value === t}
            onClick={() => onChange(t)}
            className={cn(
              'h-8 rounded-md px-3 text-sm focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-accent-bar/35',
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

const FIELD =
  'h-9 w-full rounded-lg border border-input bg-background px-3 text-sm text-ink placeholder:text-ink-3 focus-visible:border-brand focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-accent-bar/35';

export type MeetingDraft = { time: string; link: string; joinIds: string[] };
export const emptyMeeting = (): MeetingDraft => ({
  time: '',
  link: '',
  joinIds: [],
});

/** T-308 / ADR 0061: the API keeps only https:// links of at most 500 characters. */
export const validLink = (link: string) => link.length <= 500 && /^https:\/\/[^\s/?#]+\.\S*$/i.test(link);

/** Who joins: everyone who can see the project, ticked one by one. `null` while the list loads; a string when it failed. */
function PeoplePicker({ people, value, onChange }: { people: MeetingPerson[] | string | null; value: string[]; onChange: (ids: string[]) => void }) {
  if (people === null) return <p className="mt-1 text-sm text-ink-2">Loading people...</p>;
  if (typeof people === 'string') return <p className="mt-1 text-sm text-ink-2">{people}</p>;
  if (people.length === 0) return <p className="mt-1 text-sm text-ink-2">Nobody else can see this project yet.</p>;
  return (
    <div className="mt-1 flex max-h-40 flex-wrap gap-x-4 gap-y-2 overflow-y-auto">
      {people.map((p) => (
        <label key={p.id} className="flex items-center gap-2 text-sm text-ink">
          <input type="checkbox" checked={value.includes(p.id)} onChange={(e) => onChange(e.target.checked ? [...value, p.id] : value.filter((id) => id !== p.id))} />
          {p.fullName} <span className="text-xs text-ink-2">· {SIDE_NAME[p.side]}</span>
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
      <label className="block text-sm font-medium text-ink-2">
        Time
        <input type="datetime-local" value={value.time} onChange={(e) => onChange({ ...value, time: e.target.value })} className={cn(FIELD, 'mt-1 font-normal')} />
      </label>
      <label className="block text-sm font-medium text-ink-2">
        Link
        <input
          type="url"
          inputMode="url"
          maxLength={500}
          placeholder="https://"
          value={value.link}
          onChange={(e) => onChange({ ...value, link: e.target.value })}
          className={cn(FIELD, 'mt-1 font-normal')}
        />
      </label>
      <fieldset className="sm:col-span-2">
        <legend className="text-sm font-medium text-ink-2">Who joins</legend>
        <PeoplePicker people={people} value={value.joinIds} onChange={(joinIds) => onChange({ ...value, joinIds })} />
      </fieldset>
    </div>
  );
}

/** Daily log: "Progress 60%", 0 to 100 in steps of 10. */
export function ProgressSlider({ value, onChange }: { value: number; onChange: (n: number) => void }) {
  return (
    <label className="mb-2 block text-sm font-medium text-ink-2">
      Progress {value}%
      <input type="range" min={0} max={100} step={10} value={value} onChange={(e) => onChange(Number(e.target.value))} className="mt-1 block w-full accent-brand" />
    </label>
  );
}

const PLACEHOLDER: Partial<Record<PickerType, string>> = {
  CLIENT_MESSAGE: "Paste the client's message here...",
  CLIENT_ISSUE: 'What is the client unhappy about?',
  MEETING: 'Note for the meeting (optional)',
  DAILY_LOG: "One line about today's work",
  QC_FAIL: 'What must be fixed before it can pass?',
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
    // T-320: one row across the full width of the chat (no centred column). Phrases wrap to a second line when
    // there is no room, so none is cut; the two buttons stay together on the right.
    <div className="flex flex-wrap items-center gap-2">
      {phrases.length > 0 && (
        <div className="relative flex min-w-0 items-center gap-1.5 max-[799px]:basis-full max-[799px]:overflow-x-auto min-[800px]:flex-1 min-[800px]:flex-wrap" role="group" aria-label={`Quick update to ${to}`}>
          <span className="w-[72px] shrink-0 text-xs max-[799px]:sr-only font-medium text-ink-3" title={`Quick update to ${to}`}>
            Quick reply
          </span>
          {shown.map((p) => (
            <button
              key={p}
              type="button"
              disabled={busy}
              onClick={() => onQuick(phrases.indexOf(p))}
              className="h-10 max-w-full truncate rounded-md max-[799px]:max-w-none max-[799px]:shrink-0 bg-surface-2 px-3.5 text-sm font-medium text-brand-pressed hover:bg-[color-mix(in_srgb,var(--brand-soft)_86%,var(--primary))] disabled:opacity-60 focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-accent-bar/35"
            >
              {p}
            </button>
          ))}
          {phrases.length > 4 && (
            <button
              type="button"
              onClick={() => setMore((m) => !m)}
              className="h-10 shrink-0 rounded-md px-2 text-sm font-medium text-ink-2 underline focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-accent-bar/35"
            >
              {more ? 'Less' : 'More'}
            </button>
          )}
        </div>
      )}
      <div className="ml-auto flex shrink-0 items-center gap-2 max-[799px]:w-full max-[799px]:[&>button]:min-w-0 max-[799px]:[&>button]:flex-1 max-[799px]:[&>button]:px-2">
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
  lead = false,
  qcWaiting = false,
  initialType = 'MESSAGE',
  initialText = '',
  onAction,
}: {
  side: Side;
  order: string;
  initialFiles?: File[];
  onClose: () => void;
  onPost: (input: PostInput) => Promise<void>;
  /** T-308: who can see the project, for the Meeting's Who joins picker. */
  loadPeople?: () => Promise<MeetingPerson[]>;
  /** T-326: the Lead of the order's team also gets QC pass and QC fail. */
  lead?: boolean;
  /** The order is in QC: only then does the Lead get QC pass and QC fail. */
  qcWaiting?: boolean;
  /** T-326: a quick reply such as "Need more info from the client" opens the panel on Request info with its text. */
  initialType?: PickerType;
  initialText?: string;
  /** T-326: Submit for QC, QC pass and QC fail. Left out, those types are not offered. */
  onAction?: (a: QcAction) => Promise<void>;
}) {
  const { dailyLog } = useFeatures();
  const types = pickerTypes(side, { lead, qcWaiting, dailyLog }).filter((t) => !isQcType(t) || !!onAction);
  const [ticks, setTicks] = useState<Record<QcTick, boolean>>({ matchesRequest: false, linksWork: false, checkedDevices: false, messageClear: false });
  const [text, setText] = useState(initialText);
  const [files, setFiles] = useState<File[]>(() => filterFiles(initialFiles).ok);
  const [ready, setReady] = useState(false);
  // Starts on Message every time the panel opens, and again after a send.
  const [type, setType] = useState<PickerType>(() => (types.includes(initialType) ? initialType : 'MESSAGE'));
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
  // 2026-12-14: written text needs at least 2 words; no text at all is fine where files or a meeting time carry it.
  const words = wordCount(text);
  const textOk = words === 0 || words >= MIN_WORDS;
  const long = text.trim().length >= MIN_TEXT && words >= MIN_WORDS;
  const tooShort = words > 0 && words < MIN_WORDS && !isQcType(type);
  // T-308: Request info carries text and files again, both optional; a Meeting needs only its time.
  const qc = isQcType(type);
  const enough =
    type === 'SUBMIT_QC'
      ? true
      : type === 'QC_PASS'
        ? QC_TICKS.every((k) => ticks[k])
        : type === 'QC_FAIL'
          ? text.trim().length > 0
          : textOk && (type === 'REQUEST_INFO' || (type === 'MEETING' ? meeting.time !== '' : type === 'DAILY_LOG' ? long : long || files.length > 0));
  const canPost = enough && !sending;
  const dirty = text.trim().length > 0 || files.length > 0 || (type === 'MEETING' && (meeting.time !== '' || meeting.link.trim() !== '' || meeting.joinIds.length > 0));

  const add = (list: File[]) => {
    const { ok, rejected } = filterFiles(list);
    setError(rejected ? 'Only images and PDFs up to 25 MB can be attached.' : null);
    if (ok.length) setFiles((f) => [...f, ...ok].slice(0, 10));
  };

  const post = async () => {
    if (!canPost) return;
    if (isQcType(type)) {
      if (!onAction) return;
      setSending(true);
      setError(null);
      try {
        await onAction(type === 'SUBMIT_QC' ? { type } : type === 'QC_PASS' ? { type, checklist: ticks } : { type, notes: text.trim() });
      } catch (e) {
        setSending(false);
        // The API's own lines are written for people ("Only the assignee can submit for QC").
        setError(e instanceof ApiError && e.status >= 400 && e.status < 500 && e.message ? e.message : "Couldn't save. Try again.");
      }
      return;
    }
    let meetingBody: PostInput['meeting'];
    if (type === 'MEETING') {
      const when = new Date(meeting.time);
      if (Number.isNaN(when.getTime())) return setError('Pick a date and time for the meeting.');
      if (when.getTime() <= Date.now()) return setError('Pick a time that has not passed yet.');
      const link = meeting.link.trim();
      if (link && !validLink(link)) return setError('Paste the full meeting link, starting with https://');
      meetingBody = {
        scheduledAt: when.toISOString(),
        ...(link ? { link } : {}),
        ...(meeting.joinIds.length ? { joinIds: meeting.joinIds } : {}),
      };
    }
    setSending(true);
    setError(null);
    try {
      const attachments = [];
      for (const f of files) {
        const key = await uploadAttachment(f, 'WORK_ATTACHMENT');
        attachments.push({
          key,
          name: f.name,
          contentType: f.type,
          size: f.size,
        });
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
      setError(e instanceof ApiError && (e.status === 400 || e.status === 403 || e.status === 409 || e.status === 422 || e.status === 429) && e.message ? e.message : "Couldn't save. Try again.");
    }
  };

  const close = () => (dirty ? setConfirm(true) : onClose());

  return (
    <div
      role="group"
      aria-label={`${side === 'OPERATION' ? 'Work update' : 'Client message'} for ${to}`}
      className="w-full rounded-xl bg-paper shadow-card p-4"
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
        <button
          type="button"
          aria-label="Close"
          onClick={close}
          className="rounded-md p-1 text-ink-3 hover:bg-subtle focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-accent-bar/35"
        >
          <X aria-hidden className="h-4 w-4" />
        </button>
      </div>
      <TypePicker
        side={side}
        types={types}
        value={type}
        onChange={(t) => {
          setType(t);
          setError(null);
        }}
      />
      {type === 'DAILY_LOG' && <ProgressSlider value={progress} onChange={setProgress} />}
      {type === 'MEETING' && <MeetingFields value={meeting} onChange={setMeeting} people={loadPeople ? people : undefined} />}
      {type === 'SUBMIT_QC' && <p className="mb-2 text-sm text-ink">The order moves to QC and your Lead is asked to check it. Sales gets the delivery only after QC pass.</p>}
      {side === 'OPERATION' && (type === 'DRAFT' || type === 'DELIVERY') && (
        <p className="mb-2 text-sm text-ink">
          {lead || type === 'DRAFT' ? `Goes straight to ${to}.` : `Your Lead checks it first. ${to} sees it after QC pass; until then they see only "Submitted for QC".`}
        </p>
      )}
      {type === 'QC_PASS' && (
        <fieldset className="mb-2">
          <legend className="text-sm font-medium text-ink-2">Tick all four to pass. Sales then sees the message held for QC.</legend>
          <div className="mt-1 flex flex-col gap-1.5">
            {QC_TICKS.map((k) => (
              <label key={k} className="flex items-center gap-2 text-sm text-ink">
                <input type="checkbox" checked={ticks[k]} onChange={(e) => setTicks((t) => ({ ...t, [k]: e.target.checked }))} />
                {QC_TICK_LABEL[k]}
              </label>
            ))}
          </div>
        </fieldset>
      )}
      <textarea
        ref={area}
        hidden={type === 'SUBMIT_QC' || type === 'QC_PASS'}
        rows={type === 'DAILY_LOG' ? 1 : type === 'QC_FAIL' ? 3 : 5}
        value={text}
        onChange={(e) => setText(e.target.value)}
        aria-label={side === 'OPERATION' ? 'Work update text' : 'Client message text'}
        placeholder={PLACEHOLDER[type] ?? (side === 'OPERATION' ? 'What is done, and what should Sales tell the client?' : "Paste the client's message here...")}
        className="w-full resize-none rounded-lg border border-input bg-background p-3 text-sm leading-normal text-ink placeholder:text-ink-3 focus-visible:border-brand focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-accent-bar/35"
      />
      <div
        hidden={qc}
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
          'mt-2 flex-wrap items-center gap-2 rounded-lg border border-dashed px-3 py-2 text-sm text-ink-2',
          qc ? 'hidden' : 'flex',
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
          <span key={`${f.name}-${i}`} className="inline-flex items-center gap-1 rounded-full bg-subtle px-2 py-1 text-xs text-ink">
            <FileText aria-hidden className="h-3 w-3" />
            {f.name}
            <button type="button" aria-label={`Remove ${f.name}`} onClick={() => setFiles((l) => l.filter((_, j) => j !== i))}>
              <X aria-hidden className="h-3 w-3" />
            </button>
          </span>
        ))}
      </div>
      {kind === 'WORK_UPDATE' && side === 'OPERATION' && (
        <label className="mt-2 flex items-center gap-2 text-sm text-ink">
          <input type="checkbox" checked={ready} onChange={(e) => setReady(e.target.checked)} />
          Ready to share with client as-is
        </label>
      )}
      {error && (
        <p role="alert" className="mt-2 text-sm text-chip-danger-ink">
          {error}
        </p>
      )}
      <div className="mt-3 flex items-center justify-end gap-2 border-t border-line pt-3">
        {tooShort && (
          <span data-too-short className="mr-auto text-xs text-ink-2">
            Write at least 2 words
          </span>
        )}
        <Button type="button" variant="ghost" onClick={close}>
          Cancel
        </Button>
        <Button type="button" disabled={!canPost} onClick={() => void post()}>
          {qc ? (type === 'QC_FAIL' ? 'Send back' : PICKER_LABEL[type]) : side === 'OPERATION' && !lead && type === 'DELIVERY' ? 'Send to QC' : side === 'OPERATION' ? 'Post update' : 'Post message'}
        </Button>
      </div>
      {confirm && (
        <Dialog title="Discard this update?" onClose={() => setConfirm(false)}>
          <p className="text-base">What you wrote will be lost.</p>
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
