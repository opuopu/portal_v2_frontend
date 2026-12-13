'use client';

import { useEffect, useRef, useState } from 'react';
import { CalendarClock, Check, CircleX, Clock, Frown, Pencil, type LucideIcon } from 'lucide-react';
import { api, ApiError } from '@/lib/api';
import { cn } from '@/lib/utils';
import { Dialog } from '@/components/ui/dialog';
import { buttonVariants } from '@/components/ui/button';
import { hasImage, IssueFilePicker, uploadIssueFiles } from '@/components/work/issue-files';
import { ISSUE_REASONS, ISSUE_STATUSES, ISSUE_STATUS_LABEL, dhakaToIso, dhakaToday, type IssueReason, type IssueRow, type IssueStatus } from '@/lib/work/v2';

const post = (path: string, body: unknown) => api.request<unknown>(path, { method: 'POST', body });

const FIELD =
  'w-full rounded-lg border border-input bg-background px-3 py-2 text-sm text-ink placeholder:text-ink-3 focus-visible:border-brand focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-accent-bar/35 aria-[invalid=true]:border-chip-danger-ink';
const CANCEL_BTN = buttonVariants({ variant: 'outline' });
const GHOST_BTN = buttonVariants({ variant: 'ghost' });
const SAVE_BTN = buttonVariants();
const FAILED = "Couldn't save. Try again.";

/** The small-dialog footer: right-aligned ghost Cancel and the primary action. */
function Actions({ onClose, label, busy, disabled }: { onClose: () => void; label: string; busy: boolean; disabled: boolean }) {
  return (
    <div className="mt-4 flex justify-end gap-2">
      <button type="button" onClick={onClose} className={GHOST_BTN}>
        Cancel
      </button>
      <button type="submit" disabled={disabled || busy} className={SAVE_BTN}>
        {busy ? 'Saving…' : label}
      </button>
    </div>
  );
}

function Problem({ text }: { text: string }) {
  if (!text) return null;
  return (
    <p role="alert" className="text-[13px] text-chip-danger-ink">
      {text}
    </p>
  );
}

const REASON_ICON: Record<IssueReason, LucideIcon> = {
  LONG_NO_UPDATE: Clock,
  CLIENT_MAY_CANCEL: CircleX,
  CLIENT_UNHAPPY: Frown,
  DEADLINE_AT_RISK: CalendarClock,
  CUSTOM: Pencil,
};

/** Reasons as a 2-column grid of selectable cards. Arrow keys move, Space or Enter selects. Nothing selected at first. */
function ReasonCards({ value, onChange }: { value: IssueReason | null; onChange: (r: IssueReason) => void }) {
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const current = Math.max(
    0,
    ISSUE_REASONS.findIndex((r) => r.value === value),
  );
  const move = (from: number, e: React.KeyboardEvent) => {
    const step = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0;
    if (!step) return;
    e.preventDefault();
    const n = ISSUE_REASONS.length;
    refs.current[(from + step + n) % n]?.focus();
  };
  return (
    <div role="radiogroup" aria-label="Reason" className="grid grid-cols-2 gap-2">
      {ISSUE_REASONS.map((r, i) => {
        const Icon = REASON_ICON[r.value];
        const on = value === r.value;
        return (
          <button
            key={r.value}
            ref={(el) => {
              refs.current[i] = el;
            }}
            type="button"
            role="radio"
            aria-checked={on}
            tabIndex={i === current ? 0 : -1}
            onClick={() => onChange(r.value)}
            onKeyDown={(e) => move(i, e)}
            className={cn(
              'flex h-11 items-center gap-2 rounded-lg border px-3 text-left text-[14px] text-ink focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-accent-bar/35',
              on ? 'border-ink bg-brand-soft ring-1 ring-brand' : 'border-line bg-paper hover:bg-surface',
              r.value === 'CUSTOM' && 'col-span-2',
            )}
          >
            <Icon aria-hidden className={cn('h-4 w-4 shrink-0', on ? 'text-brand' : 'text-ink-2')} />
            <span className="min-w-0 flex-1 truncate">{r.label}</span>
            {on && <Check aria-hidden className="h-4 w-4 shrink-0 text-brand" />}
          </button>
        );
      })}
    </div>
  );
}

/** Raise an issue from a project (Sales). Remarks are required for Custom. */
export function RaiseIssueForm({ projectId, projectName, onClose, onDone }: { projectId: string; projectName?: string; onClose: () => void; onDone: () => void }) {
  const [reason, setReason] = useState<IssueReason | null>(null);
  const [remarks, setRemarks] = useState('');
  const [files, setFiles] = useState<File[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const box = useRef<HTMLTextAreaElement>(null);
  const custom = reason === 'CUSTOM';
  useEffect(() => {
    if (custom) box.current?.focus();
  }, [custom]);
  const missing = reason === null || (custom && remarks.trim() === '');
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (missing || busy) return;
    setBusy(true);
    setError('');
    try {
      const attachments = await uploadIssueFiles(files);
      await post(`/work/projects/${projectId}/issues`, { reason, ...(remarks.trim() ? { remarks: remarks.trim() } : {}), attachments });
      onDone();
    } catch (err) {
      setError(err instanceof ApiError && err.status !== 500 && err.message ? err.message : err instanceof Error && !(err instanceof ApiError) ? err.message : FAILED);
      setBusy(false);
    }
  };
  return (
    <Dialog title="Raise issue" subtitle={projectName} onClose={onClose}>
      <form onSubmit={(e) => void submit(e)} className="flex flex-col gap-4">
        <div className="flex flex-col gap-1.5">
          <span className="text-[14px] font-medium text-ink">Reason</span>
          <ReasonCards value={reason} onChange={setReason} />
        </div>
        <div className="flex flex-col gap-1.5">
          <label htmlFor="issue-remarks" className="text-[14px] font-medium text-ink">
            Remarks <span className="font-normal text-ink-3">{custom ? '(required)' : '(optional)'}</span>
          </label>
          <textarea
            id="issue-remarks"
            ref={box}
            placeholder="What's happening? Add anything the manager should know."
            className={FIELD}
            rows={3}
            maxLength={2000}
            required={custom}
            value={remarks}
            onChange={(e) => setRemarks(e.target.value)}
          />
        </div>
        <IssueFilePicker
          files={files}
          onChange={setFiles}
          label={
            <>
              Screenshots or files <span className="font-normal text-ink-3">(optional)</span>
            </>
          }
          hint="Show what went wrong."
        />
        <Problem text={error} />
        <Actions onClose={onClose} label={busy && files.length ? 'Uploading…' : 'Raise issue'} busy={busy} disabled={missing} />
      </form>
    </Dialog>
  );
}

/** Schedule a client meeting (Sales) or move one (meetingId). Times are Dhaka time and never in the past. */
export function MeetingForm({
  projectId,
  projectName,
  meetingId,
  onClose,
  onDone,
  now = Date.now,
}: {
  projectId?: string;
  projectName?: string;
  meetingId?: string;
  onClose: () => void;
  onDone: () => void;
  now?: () => number;
}) {
  const reschedule = !!meetingId;
  const [date, setDate] = useState('');
  const [time, setTime] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const iso = date && time ? dhakaToIso(date, time) : null;
  const past = iso !== null && new Date(iso).getTime() <= now();
  const missing = iso === null || past;
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (missing || busy || !iso) return;
    setBusy(true);
    setError('');
    try {
      if (reschedule) await api.request<unknown>(`/work/meetings/${meetingId}`, { method: 'PATCH', body: { scheduledAt: iso } });
      else await post(`/work/projects/${projectId}/meetings`, { scheduledAt: iso, ...(note.trim() ? { note: note.trim() } : {}) });
      onDone();
    } catch {
      setError(FAILED);
      setBusy(false);
    }
  };
  return (
    <Dialog title={reschedule ? 'Reschedule meeting' : 'Schedule meeting'} subtitle={projectName} onClose={onClose}>
      <form onSubmit={(e) => void submit(e)} className="flex flex-col gap-3">
        <div className="flex gap-3">
          <label className="flex flex-1 flex-col gap-1 text-[14px] text-ink">
            Date
            <input placeholder="Pick a date" type="date" className={FIELD} min={dhakaToday(now())} value={date} onChange={(e) => setDate(e.target.value)} />
          </label>
          <label className="flex flex-1 flex-col gap-1 text-[14px] text-ink">
            Time (Dhaka)
            <input placeholder="Pick a time" type="time" className={FIELD} value={time} onChange={(e) => setTime(e.target.value)} />
          </label>
        </div>
        {!reschedule && (
          <label className="flex flex-col gap-1 text-[14px] text-ink">
            Note or meeting link (optional)
            <textarea placeholder="Add a note (optional)" className={FIELD} rows={2} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
          </label>
        )}
        <Problem text={past ? 'Pick a time that is not in the past.' : ''} />
        <Problem text={error} />
        <Actions onClose={onClose} label={reschedule ? 'Save' : 'Schedule'} busy={busy} disabled={missing} />
      </form>
    </Dialog>
  );
}

/** Cancel a meeting: an in-page confirmation. */
export function CancelMeetingDialog({ meetingId, onClose, onDone }: { meetingId: string; onClose: () => void; onDone: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const go = async () => {
    setBusy(true);
    setError('');
    try {
      await api.request<unknown>(`/work/meetings/${meetingId}`, { method: 'PATCH', body: { cancel: true } });
      onDone();
    } catch {
      setError(FAILED);
      setBusy(false);
    }
  };
  return (
    <Dialog title="Cancel meeting" onClose={onClose}>
      <p className="text-[14px] text-ink">The Operation team will be told this meeting is cancelled.</p>
      <Problem text={error} />
      <div className="mt-4 flex justify-end gap-2">
        <button type="button" onClick={onClose} className={CANCEL_BTN}>
          Keep meeting
        </button>
        <button type="button" disabled={busy} onClick={() => void go()} className={buttonVariants({ variant: 'destructive' })}>
          Cancel meeting
        </button>
      </div>
    </Dialog>
  );
}

/** Change an issue's status. A note is required. */
export function ChangeStatusDialog({ issue, onClose, onDone }: { issue: IssueRow; onClose: () => void; onDone: () => void }) {
  const choices = issue.statusChoices?.length ? issue.statusChoices : ISSUE_STATUSES.filter((s) => s !== issue.status);
  const [status, setStatus] = useState<IssueStatus>(choices[0]);
  const [note, setNote] = useState('');
  const [files, setFiles] = useState<File[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  // ADR 0080: Resolved needs proof: the note and at least one screenshot.
  const resolving = status === 'RESOLVED';
  const disabled = note.trim() === '' || (resolving && !hasImage(files));
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (disabled || busy) return;
    setBusy(true);
    setError('');
    try {
      const attachments = resolving || files.length ? await uploadIssueFiles(files) : [];
      await post(`/issues/${issue.id}/status`, { status, note: note.trim(), version: issue.version, attachments });
      onDone();
    } catch (err) {
      setError(err instanceof ApiError && err.status !== 500 && err.message ? err.message : FAILED);
      setBusy(false);
    }
  };
  return (
    <Dialog title="Change status" onClose={onClose}>
      <form onSubmit={(e) => void submit(e)} className="flex flex-col gap-3">
        <label className="flex flex-col gap-1 text-[14px] text-ink">
          Status
          <select className={FIELD} value={status} onChange={(e) => setStatus(e.target.value as IssueStatus)}>
            {choices.map((s) => (
              <option key={s} value={s}>
                {ISSUE_STATUS_LABEL[s]}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-[14px] text-ink">
          {resolving ? 'What was done (required)' : 'Note (required)'}
          <textarea
            placeholder={resolving ? 'How it was fixed, or the message sent to the client' : 'Add a note'}
            className={FIELD}
            rows={3}
            maxLength={500}
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
        </label>
        {resolving && (
          <IssueFilePicker
            files={files}
            onChange={setFiles}
            imagesOnly
            label={
              <>
                Proof screenshot <span className="font-normal text-ink-3">(required)</span>
              </>
            }
            hint="Add at least one screenshot that shows it is fixed."
          />
        )}
        <Problem text={error} />
        <Actions onClose={onClose} label={resolving ? 'Resolve' : 'Save'} busy={busy} disabled={disabled} />
      </form>
    </Dialog>
  );
}
