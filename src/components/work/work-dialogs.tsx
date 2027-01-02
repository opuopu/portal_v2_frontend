'use client';

import { useEffect, useRef, useState } from 'react';
import { CalendarClock, Check, CircleX, Clock, Frown, Pencil, type LucideIcon } from 'lucide-react';
import { useQuery } from '@tanstack/react-query';
import { api, ApiError } from '@/lib/api';
import { cn } from '@/lib/utils';
import { Dialog } from '@/components/ui/dialog';
import { buttonVariants } from '@/components/ui/button';
import { DatePicker } from '@/components/ui/date-picker';
import { IssueFilePicker, uploadIssueFiles } from '@/components/work/issue-files';
import { ProjectFilter, type PickedProject } from '@/components/work/project-date-filters';
import { ISSUE_REASONS, ISSUE_STATUSES, ISSUE_STATUS_LABEL, dhakaNow, dhakaToIso, type IssueReason, type IssueRow, type IssueStatus, type RaiseOptions } from '@/lib/work/v2';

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
    <p role="alert" className="text-sm text-chip-danger-ink">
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
              'flex h-11 items-center gap-2 rounded-lg border px-3 text-left text-sm text-ink focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-accent-bar/35',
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

type IssuePayload = { reason: IssueReason; remarks?: string; attachments: Awaited<ReturnType<typeof uploadIssueFiles>> };

/** The Reason, Remarks and Screenshot form shared by every way of raising an issue. `children` sit above it; `blocked` holds Raise back until they are filled. */
function RaiseIssueBody({ send, onClose, onDone, blocked = false, children }: { send: (p: IssuePayload) => Promise<unknown>; onClose: () => void; onDone: () => void; blocked?: boolean; children?: React.ReactNode }) {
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
  const missing = blocked || reason === null || (custom && remarks.trim() === '') || files.length === 0;
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (missing || busy || reason === null) return;
    setBusy(true);
    setError('');
    try {
      const attachments = await uploadIssueFiles(files);
      await send({ reason, ...(remarks.trim() ? { remarks: remarks.trim() } : {}), attachments });
      onDone();
    } catch (err) {
      setError(err instanceof ApiError && err.status !== 500 && err.message ? err.message : err instanceof Error && !(err instanceof ApiError) ? err.message : FAILED);
      setBusy(false);
    }
  };
  return (
    <form onSubmit={(e) => void submit(e)} className="flex flex-col gap-4">
      {children}
      <div className="flex flex-col gap-1.5">
        <span className="text-sm font-medium text-ink">Reason</span>
        <ReasonCards value={reason} onChange={setReason} />
      </div>
      <div className="flex flex-col gap-1.5">
        <label htmlFor="issue-remarks" className="text-sm font-medium text-ink">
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
            Screenshot or PDF <span className="font-normal text-ink-3">(required)</span>
          </>
        }
        hint="Show what went wrong."
      />
      <Problem text={error} />
      <Actions onClose={onClose} label={busy && files.length ? 'Uploading…' : 'Raise issue'} busy={busy} disabled={missing} />
    </form>
  );
}

/** Raise an issue from a project (Sales). A screenshot or file is required, and remarks for Custom. */
export function RaiseIssueForm({ projectId, projectName, onClose, onDone }: { projectId: string; projectName?: string; onClose: () => void; onDone: () => void }) {
  return (
    <Dialog title="Raise issue" subtitle={projectName} onClose={onClose}>
      <RaiseIssueBody send={(p) => post(`/work/projects/${projectId}/issues`, p)} onClose={onClose} onDone={onDone} />
    </Dialog>
  );
}

const LINK_BTN = 'self-start text-sm font-semibold text-brand underline-offset-2 hover:underline';

/** T-413: the Issues page's "Raise an issue": find the project, or raise it without one for a service line's managers. */
export function RaiseIssuePopup({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const [noProject, setNoProject] = useState(false);
  const [project, setProject] = useState<PickedProject | null>(null);
  const [lineId, setLineId] = useState('');
  const [client, setClient] = useState('');
  const options = useQuery({ queryKey: ['issues', 'raise-options'], enabled: noProject, queryFn: () => api.request<RaiseOptions>('/issues/raise-options') });
  const line = options.data?.serviceLines.find((l) => l.id === lineId) ?? null;
  if (noProject) {
    return (
      <Dialog title="Raise an issue" subtitle="Not in the portal" onClose={onClose}>
        <RaiseIssueBody
          blocked={!line || client.trim() === ''}
          send={(p) => post('/issues/without-project', { serviceLineId: lineId, clientName: client.trim(), ...p })}
          onClose={onClose}
          onDone={onDone}
        >
          <button type="button" className={LINK_BTN} onClick={() => setNoProject(false)}>
            Back to project search
          </button>
          <label className="flex flex-col gap-1.5 text-sm font-medium text-ink">
            Service line <span className="sr-only">(required)</span>
            <select className={FIELD} value={lineId} onChange={(e) => setLineId(e.target.value)} disabled={!options.data}>
              <option value="">{options.isError ? 'Could not load service lines' : options.data ? 'Choose a service line' : 'Loading…'}</option>
              {options.data?.serviceLines.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.name}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1.5 text-sm font-medium text-ink">
            <span>
              Client name <span className="font-normal text-ink-3">(required)</span>
            </span>
            <input className={FIELD} value={client} maxLength={200} onChange={(e) => setClient(e.target.value)} placeholder="The client's name" />
          </label>
          {line && (
            <p className="rounded-lg bg-chip-warn-bg px-3 py-2 text-sm text-chip-warn-ink">
              {line.managers.length ? `${line.managers.map((m) => m.fullName).join(', ')} (${line.name} managers) will get this issue.` : `${line.name} has no manager yet.`}
            </p>
          )}
        </RaiseIssueBody>
      </Dialog>
    );
  }
  return (
    <Dialog title="Raise an issue" subtitle="Find the order first." onClose={onClose}>
      <RaiseIssueBody blocked={!project} send={(p) => post(`/work/projects/${project?.id}/issues`, p)} onClose={onClose} onDone={onDone}>
        <div className="flex flex-col gap-1.5">
          <span className="text-sm font-medium text-ink">Project</span>
          {project ? (
            <div className="flex items-center gap-3 rounded-lg border border-line bg-paper px-3 py-2">
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-semibold text-ink">{project.label}</p>
                <p className="truncate text-xs text-ink-2">{project.teamName ? `Operation team: ${project.teamName}` : 'No Operation team yet'}</p>
              </div>
              <button type="button" className={LINK_BTN} onClick={() => setProject(null)}>
                Change
              </button>
            </div>
          ) : (
            <ProjectFilter value={null} onChange={setProject} showTeam />
          )}
        </div>
        {!project && (
          <button type="button" className={LINK_BTN} onClick={() => setNoProject(true)}>
            Can&apos;t find the project? Raise it without one
          </button>
        )}
      </RaiseIssueBody>
    </Dialog>
  );
}

const saveError = (err: unknown) => (err instanceof ApiError && err.status !== 500 && err.message ? err.message : FAILED);

type TeamChoice = NonNullable<IssueRow['teamChoices']>[number];

/** Team choices in server order, one group per service line. */
function teamGroups(choices: TeamChoice[]) {
  const groups: { id: string; name: string; teams: TeamChoice[] }[] = [];
  for (const t of choices) {
    const line = t.serviceLine ?? { id: '', name: 'Teams' };
    const last = groups[groups.length - 1];
    if (last && last.id === line.id) last.teams.push(t);
    else groups.push({ ...line, teams: [t] });
  }
  return groups;
}

/** T-413: an issue without a project has no team yet; the service line's Manager (or the Super Admin) gives it one. */
export function AssignTeamBox({ issue, onSaved }: { issue: IssueRow; onSaved: (row: IssueRow) => void }) {
  const [teamId, setTeamId] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const save = async () => {
    setBusy(true);
    setError('');
    try {
      onSaved(await api.request<IssueRow>(`/issues/${issue.id}/team`, { method: 'POST', body: { teamId } }));
    } catch (err) {
      setError(saveError(err));
    }
    setBusy(false);
  };
  return (
    <section aria-label="Team" className="flex flex-col gap-2 rounded-lg border border-line p-3">
      <h3 className="text-xs font-medium text-ink-2">Team</h3>
      <p className="text-sm text-ink">No team has this issue yet.</p>
      <div className="flex flex-wrap items-center gap-2">
        <select aria-label="Choose a team" className={cn(FIELD, 'min-w-0 flex-1')} value={teamId} onChange={(e) => setTeamId(e.target.value)}>
          <option value="">Choose a team</option>
          {teamGroups(issue.teamChoices ?? []).map((g) => (
            <optgroup key={g.id} label={g.name}>
              {g.teams.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.leadName ? `${t.name} (lead: ${t.leadName})` : t.name}
                </option>
              ))}
            </optgroup>
          ))}
        </select>
        <button type="button" className={buttonVariants({ size: 'sm' })} disabled={!teamId || busy} onClick={() => void save()}>
          {busy ? 'Saving…' : 'Assign team'}
        </button>
      </div>
      <Problem text={error} />
    </section>
  );
}

/** T-413: the team's Leader (or a Manager) puts one or more members on an issue without a project. */
export function AssignMembersBox({ issue, onSaved }: { issue: IssueRow; onSaved: (row: IssueRow) => void }) {
  const [ids, setIds] = useState<string[]>(() => (issue.members ?? []).map((m) => m.id));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const toggle = (id: string) => setIds((v) => (v.includes(id) ? v.filter((x) => x !== id) : [...v, id]));
  const save = async () => {
    setBusy(true);
    setError('');
    try {
      onSaved(await api.request<IssueRow>(`/issues/${issue.id}/members`, { method: 'POST', body: { userIds: ids } }));
    } catch (err) {
      setError(saveError(err));
    }
    setBusy(false);
  };
  const choices = issue.memberChoices ?? [];
  return (
    <section aria-label="Members" className="flex flex-col gap-2 rounded-lg border border-line p-3">
      <h3 className="text-xs font-medium text-ink-2">Members</h3>
      {choices.length === 0 ? (
        <p className="text-sm text-ink-2">This team has no members to pick.</p>
      ) : (
        <div className="flex flex-wrap gap-2">
          {choices.map((m) => {
            const on = ids.includes(m.id);
            return (
              <button
                key={m.id}
                type="button"
                aria-pressed={on}
                onClick={() => toggle(m.id)}
                className={cn(
                  'inline-flex h-8 items-center gap-1 rounded-full border px-3 text-sm focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-accent-bar/35',
                  on ? 'border-brand bg-brand-soft text-ink' : 'border-line bg-paper text-ink-2 hover:bg-surface',
                )}
              >
                {on && <Check aria-hidden className="h-3.5 w-3.5 text-brand" />}
                {m.fullName}
              </button>
            );
          })}
        </div>
      )}
      <div className="flex justify-end">
        <button type="button" className={buttonVariants({ size: 'sm' })} disabled={ids.length === 0 || busy} onClick={() => void save()}>
          {busy ? 'Saving…' : `Assign ${ids.length} ${ids.length === 1 ? 'member' : 'members'}`}
        </button>
      </div>
      <Problem text={error} />
    </section>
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
  const [at, setAt] = useState('');
  const [min] = useState(() => dhakaNow(now()));
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const iso = at ? dhakaToIso(at.slice(0, 10), at.slice(11, 16)) : null;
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
        <div className="flex flex-col gap-1 text-sm text-ink">
          <span>Date and time (Dhaka)</span>
          <DatePicker time label="Date and time (Dhaka)" value={at} min={min} onChange={setAt} />
        </div>
        {!reschedule && (
          <label className="flex flex-col gap-1 text-sm text-ink">
            Note (optional)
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
      <p className="text-sm text-ink">The Operation team will be told this meeting is cancelled.</p>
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
  const [status, setStatus] = useState<IssueStatus>(choices.includes('RESOLVED') ? 'RESOLVED' : choices[0]);
  const [note, setNote] = useState('');
  const [files, setFiles] = useState<File[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  // ADR 0080: Resolved needs proof: the note and at least one screenshot.
  const resolving = status === 'RESOLVED';
  const disabled = note.trim() === '' || (resolving && files.length === 0);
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
        <label className="flex flex-col gap-1 text-sm text-ink">
          Status
          <select className={FIELD} value={status} onChange={(e) => setStatus(e.target.value as IssueStatus)}>
            {choices.map((s) => (
              <option key={s} value={s}>
                {ISSUE_STATUS_LABEL[s]}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-sm text-ink">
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
            label={
              <>
                Proof <span className="font-normal text-ink-3">(required)</span>
              </>
            }
            hint="Add at least one screenshot or file that shows it is fixed."
          />
        )}
        <Problem text={error} />
        <Actions onClose={onClose} label={resolving ? 'Resolve' : 'Save'} busy={busy} disabled={disabled} />
      </form>
    </Dialog>
  );
}
