'use client';

import Link from 'next/link';
import { useMemo, useRef, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { FileText, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Chip, type ChipTone } from '@/components/ui/display';
import { EmptyState, ErrorState, Skeleton } from '@/components/ui/feedback';
import { FilterPills, PageHeader } from '@/components/ui/page';
import { TicketStateLine, useNow } from '@/components/work/ticket-card';
import { filterFiles } from '@/components/work/work-composer';
import { uploadAttachment } from '@/lib/update-sheet/files';
import { cn } from '@/lib/utils';
import { MIN_TEXT } from '@/lib/work/v2';
import { useFeatures } from '@/lib/auth/features';
import { startWork } from '@/lib/work/my-projects';
import {
  MY_TASKS_KEY,
  TASKS_TEXT,
  canAddDailyLog,
  canSubmitForQc,
  dailyLogError,
  dayText,
  deadlineChip,
  deliveryError,
  invalidateMyTasks,
  meetingText,
  postDailyLog,
  postDelivery,
  priorityText,
  reminderGuide,
  timeLeftText,
  submitError,
  submitForQc,
  tasksLoadError,
  useMyTasks,
  type DeliveryFile,
  type MyTask,
  type MyTasks,
} from '@/lib/work/my-tasks';

// T-302 (v4 wording 3.4): My tasks for an Ops member. Rows come sorted from the server. A row opens the project
// thread; under it sit the task panel fields (Priority, Internal deadline, Reminders) and the actions.
// T-323: the list is the "My orders" part of My dashboard (`MyOrders`). Each card has one main action (Add daily
// log while today has no log, otherwise Submit for QC), the other as a plain button, and Open thread.

const FOCUS = 'focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-accent-bar/35';
const STAGE_TONE: Record<string, ChipTone> = { IN_PROGRESS: 'ack', WAITING_ON_SALES: 'warn', QC: 'new', QC_FAILED: 'danger', REVISION: 'warn', DELIVERY_REQUESTED: 'done' };

const rowKey = (t: MyTask) => `${t.projectId}:${t.orderId ?? ''}`;

function Progress({ value, text }: { value: number; text: string | null }) {
  const pct = Math.min(100, Math.max(0, Math.round(value)));
  return (
    <div className="flex items-center gap-2">
      <div role="progressbar" aria-label="Progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} className="h-1.5 min-w-0 flex-1 overflow-hidden rounded-full bg-subtle">
        <div className="h-full rounded-full bg-brand" style={{ width: `${pct}%` }} />
      </div>
      <span className="w-10 shrink-0 text-right text-[12px] font-medium text-ink-2">{text ?? `${pct}%`}</span>
    </div>
  );
}

/**
 * Submit for QC: the delivery files and a note go to the project thread as a Delivery work update first, then the
 * order is submitted. A failed post submits nothing; a failed submit after the post is retried alone.
 */
/** What the two dialogs need of a row: My tasks cards and the My projects rows (T-335) both open them. */
export type DialogTask = Pick<MyTask, 'projectId' | 'orderId' | 'orderNumber' | 'client' | 'progress'>;

export function SubmitDialog({ task, onClose, onDone }: { task: DialogTask; onClose: () => void; onDone: (message: string) => void }) {
  const qc = useQueryClient();
  const [note, setNote] = useState('');
  const [files, setFiles] = useState<File[]>([]);
  const [posted, setPosted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const pick = useRef<HTMLInputElement>(null);

  const add = (list: File[]) => {
    const { ok, rejected } = filterFiles(list);
    setError(rejected ? TASKS_TEXT.submitFilesBad : null);
    if (ok.length) setFiles((f) => [...f, ...ok].slice(0, 10));
  };

  const send = async () => {
    if (busy) return;
    if (!posted && note.trim().length < MIN_TEXT) return setError(TASKS_TEXT.submitNoteShort);
    setBusy(true);
    setError(null);
    if (!posted) {
      try {
        const attachments: DeliveryFile[] = [];
        for (const f of files) {
          const key = await uploadAttachment(f, 'WORK_ATTACHMENT');
          attachments.push({ key, name: f.name, contentType: f.type, size: f.size });
        }
        await postDelivery(task.projectId, note.trim(), attachments, task.orderId);
        setPosted(true);
      } catch (e) {
        setBusy(false);
        setError(deliveryError(e));
        return;
      }
    }
    try {
      const reply = await submitForQc(task.orderId as string);
      // The chip moves to QC at once; the list then reads the server's row.
      qc.setQueryData<MyTasks>(MY_TASKS_KEY, (old) =>
        old ? { ...old, tasks: old.tasks.map((t) => (t.orderId === task.orderId ? { ...t, stage: reply?.stage ?? 'QC', stageLabel: 'QC', noLogToday: false, marks: t.marks.filter((m) => m !== 'No log today') } : t)) } : old,
      );
      invalidateMyTasks(qc);
      onDone(reply?.message || TASKS_TEXT.submitted);
    } catch (e) {
      setBusy(false);
      setError(submitError(e));
      // Someone may have moved or reassigned the order: read the list again.
      invalidateMyTasks(qc);
    }
  };

  return (
    <Dialog title={TASKS_TEXT.submit} subtitle={task.orderNumber ? `${task.client} #${task.orderNumber}` : task.client} onClose={onClose}>
      <form
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          void send();
        }}
      >
        {posted ? (
          <p role="status" className="rounded-lg bg-brand-soft px-3 py-2 text-sm text-ink">
            {TASKS_TEXT.deliveryPosted}
          </p>
        ) : (
          <>
            <p className="text-sm text-ink">{TASKS_TEXT.submitAsk}</p>
            <label className="mt-4 block text-[13px] font-medium text-ink-2">
              {TASKS_TEXT.submitNote}
              <textarea
                autoFocus
                required
                rows={3}
                maxLength={500}
                value={note}
                disabled={busy}
                placeholder={TASKS_TEXT.submitNotePlaceholder}
                onChange={(e) => {
                  setNote(e.target.value);
                  setError(null);
                }}
                className={cn('mt-1 block w-full resize-none rounded-lg border border-line bg-paper p-3 text-sm font-normal text-ink placeholder:text-ink-3', FOCUS)}
              />
            </label>
            <div className="mt-3 flex flex-wrap items-center gap-2 rounded-lg border border-dashed border-line px-3 py-2 text-[13px] text-ink-2">
              <button type="button" disabled={busy} className={cn('rounded font-medium text-ink underline', FOCUS)} onClick={() => pick.current?.click()}>
                Choose files
              </button>
              <span>Images or PDFs, up to 25 MB each.</span>
              <input
                ref={pick}
                type="file"
                multiple
                hidden
                aria-label="Delivery files"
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
                  <button type="button" disabled={busy} aria-label={`Remove ${f.name}`} onClick={() => setFiles((l) => l.filter((_, j) => j !== i))}>
                    <X aria-hidden className="h-3 w-3" />
                  </button>
                </span>
              ))}
            </div>
          </>
        )}
        {error && (
          <p role="alert" className="mt-3 text-sm text-chip-danger-ink">
            {error}
          </p>
        )}
        <div className="mt-5 flex justify-end gap-2">
          <Button type="button" variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" disabled={busy}>
            {TASKS_TEXT.submit}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

/** Add daily log: one line about today and the progress, posted to the project thread like the composer does. */
export function DailyLogDialog({
  task,
  onClose,
  onDone,
  hideProgress = false,
}: {
  task: DialogTask;
  onClose: () => void;
  onDone: (message: string) => void;
  /** T-335: a Maintenance project with no open order has no progress to set. */
  hideProgress?: boolean;
}) {
  const qc = useQueryClient();
  const [text, setText] = useState('');
  const [progress, setProgress] = useState(() => Math.min(100, Math.max(0, Math.round((task.progress ?? 0) / 10) * 10)));
  const [error, setError] = useState<string | null>(null);
  const save = useMutation({
    mutationFn: () => postDailyLog(task.projectId, text.trim(), progress, task.orderId),
    onSuccess: () => {
      invalidateMyTasks(qc);
      onDone(TASKS_TEXT.logAdded);
    },
    onError: (e) => setError(dailyLogError(e)),
  });
  const send = () => {
    if (text.trim().length < 3) return setError(TASKS_TEXT.logShort);
    setError(null);
    save.mutate();
  };
  return (
    <Dialog title={TASKS_TEXT.addLog} subtitle={task.orderNumber ? `${task.client} #${task.orderNumber}` : task.client} onClose={onClose}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          send();
        }}
      >
        <label className="block text-[13px] font-medium text-ink-2">
          Today
          <input
            type="text"
            autoFocus
            maxLength={500}
            value={text}
            placeholder={TASKS_TEXT.logPlaceholder}
            onChange={(e) => {
              setText(e.target.value);
              setError(null);
            }}
            className={cn('mt-1 block h-10 w-full rounded-lg border border-line bg-paper px-3 text-sm text-ink placeholder:text-ink-3', FOCUS)}
          />
        </label>
        {!hideProgress && (
          <label className="mt-4 block text-[13px] font-medium text-ink-2">
            Progress {progress}%
            <input type="range" min={0} max={100} step={10} value={progress} onChange={(e) => setProgress(Number(e.target.value))} className="mt-1 block w-full accent-brand" />
          </label>
        )}
        {error && (
          <p role="alert" className="mt-3 text-sm text-chip-danger-ink">
            {error}
          </p>
        )}
        <div className="mt-5 flex justify-end gap-2">
          <Button type="button" variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" disabled={save.isPending}>
            {TASKS_TEXT.addLog}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

function TaskRow({ task, onSubmit, onLog }: { task: MyTask; onSubmit: (t: MyTask) => void; onLog: (t: MyTask) => void }) {
  const now = useNow();
  // T-338 / ADR 0072: with Daily log off there is no Add log, No log today, progress or Submit for QC; Start work moves
  // the order itself and a Draft or Delivery in the thread goes to QC.
  const { dailyLog } = useFeatures();
  const qc = useQueryClient();
  const [startError, setStartError] = useState<string | null>(null);
  const start = useMutation({
    mutationFn: () => startWork(task.orderId!),
    onSuccess: () => qc.invalidateQueries({ queryKey: MY_TASKS_KEY }),
    onError: (e: unknown) => setStartError(e instanceof Error && e.message ? e.message : "Couldn't start the work. Try again."),
  });
  const late = task.lateMinutes !== null && task.lateMinutes > 0;
  const priority = priorityText(task.priority);
  const internal = dayText(task.internalDeadlineAt);
  const title = [task.client, task.profileName || task.projectName].filter(Boolean).join(' | ');
  const canSubmit = dailyLog && canSubmitForQc(task);
  const canLog = dailyLog && canAddDailyLog(task);
  const canStart = !dailyLog && task.stage === 'TODO' && !!task.orderId;
  const marks = dailyLog ? task.marks : task.marks.filter((m) => m !== 'No log today');
  const hasFacts = !!priority || !!internal;
  const due = deadlineChip(task, now);
  const left = late ? null : timeLeftText(task.deadlineAt, now);
  const meeting = meetingText(task.meetingAt, now);
  const href = `/my-work?project=${task.projectId}`;
  // T-327: one main button per stage. To do: Start work (the first daily log moves it to In progress). QC failed: See
  // QC notes (the thread). Otherwise today's log while it is missing, then Submit for QC.
  const starting = task.stage === 'TODO' && canLog;
  const qcFailed = task.stage === 'QC_FAILED';
  const logFirst = !qcFailed && canLog && (task.noLogToday || !canSubmit);
  const submitFirst = !qcFailed && !logFirst && canSubmit;
  const guide = reminderGuide(task, now);
  return (
    <li data-task-row={rowKey(task)} className="overflow-hidden rounded-xl bg-paper shadow-card">
      <Link href={href} className={cn('block px-4 py-3 hover:bg-surface-2 focus-visible:ring-inset', FOCUS)}>
        <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
          <div className="flex min-w-0 flex-wrap items-baseline gap-x-2">
            <span className="min-w-0 break-words text-sm font-semibold text-ink">{title}</span>
            {task.orderNumber && <span className="text-[13px] text-ink-2">#{task.orderNumber}</span>}
          </div>
          {task.deadlineText && (
            <span className="flex shrink-0 items-baseline gap-x-1.5 text-[13px]">
              <span data-deadline={late ? 'late' : 'due'} className={cn('font-medium', late ? 'text-chip-danger-ink' : 'text-ink-2')}>
                {task.deadlineText}
              </span>
              {left && <span className="text-ink-3">· {left}</span>}
            </span>
          )}
        </div>
        {(task.stageLabel || marks.length > 0 || due || meeting) && (
          <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1">
            {task.stageLabel && <Chip tone={STAGE_TONE[task.stage ?? ''] ?? 'neutral'}>{task.stageLabel}</Chip>}
            {due && <Chip tone={due.tone}>{due.label}</Chip>}
            {marks.map((m) => (
              <Chip key={m} tone={m === 'No log today' ? 'warn' : 'neutral'}>
                {m}
              </Chip>
            ))}
            {meeting && <Chip tone="new">{meeting}</Chip>}
          </div>
        )}
        {dailyLog && task.progress !== null && (
          <div className="mt-3">
            <Progress value={task.progress} text={task.progressText} />
          </div>
        )}
      </Link>
      <div data-task-panel className="flex flex-col gap-3 border-t border-line px-4 py-3">
        {guide && (
          <p data-task-guide className="text-[13px] font-medium text-ink">
            {guide.text}
          </p>
        )}
        {task.reminders.length > 0 && (
          <div>
            <h3 className="text-[13px] font-semibold text-ink">
              {TASKS_TEXT.reminders} <span className="font-sans font-medium text-ink-2">{task.reminders.length}</span>
            </h3>
            <ul className="mt-1 flex flex-col gap-1">
              {task.reminders.map((r, i) => (
                <li key={r.id} data-reminder={r.id} className="flex flex-wrap items-baseline gap-x-2 text-[13px] text-ink">
                  <span className="font-medium">{r.name}</span>
                  {/* One timer per order: the line above carries it when it can; otherwise the first reminder does. */}
                  {!guide?.timed && i === 0 && <TicketStateLine timing={{ openedAt: r.openedAt, dueAt: r.dueAt }} />}
                </li>
              ))}
            </ul>
          </div>
        )}
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
          {hasFacts ? (
            <dl className="flex flex-wrap gap-x-6 gap-y-1 text-[13px]">
              {priority && (
                <div className="flex gap-1.5">
                  <dt className="text-ink-2">{TASKS_TEXT.priority}</dt>
                  <dd className="font-medium text-ink">{priority}</dd>
                </div>
              )}
              {internal && (
                <div className="flex gap-1.5">
                  <dt className="text-ink-2">{TASKS_TEXT.internalDeadline}</dt>
                  <dd className="font-medium text-ink">{internal}</dd>
                </div>
              )}
            </dl>
          ) : (
            <span />
          )}
          <div data-task-actions className="ml-auto flex flex-wrap items-center justify-end gap-2">
            <Button asChild size="sm" variant="ghost">
              <Link href={href} aria-label={`${TASKS_TEXT.openThread}: ${title}`}>
                {TASKS_TEXT.openThread}
              </Link>
            </Button>
            {canLog && (
              <Button type="button" size="sm" variant={logFirst ? 'default' : 'outline'} className={logFirst ? 'order-last' : undefined} onClick={() => onLog(task)}>
                {starting ? TASKS_TEXT.startWork : TASKS_TEXT.addLog}
              </Button>
            )}
            {canSubmit && (
              <Button type="button" size="sm" variant={submitFirst ? 'default' : 'outline'} onClick={() => onSubmit(task)}>
                {TASKS_TEXT.submit}
              </Button>
            )}
            {canStart && (
              <Button type="button" size="sm" className="order-last" disabled={start.isPending} onClick={() => start.mutate()}>
                {TASKS_TEXT.startWork}
              </Button>
            )}
            {startError && <span className="text-[13px] text-chip-danger-ink">{startError}</span>}
            {qcFailed && (
              <Button asChild size="sm" className="order-last">
                <Link href={href} aria-label={`${TASKS_TEXT.qcNotes}: ${title}`}>
                  {TASKS_TEXT.qcNotes}
                </Link>
              </Button>
            )}
          </div>
        </div>
      </div>
    </li>
  );
}

const ALL = 'all';
const stageKey = (t: MyTask) => t.stage ?? t.stageLabel ?? '';

/**
 * The orders themselves: the stage pills, the cards with their actions, and the two dialogs. Used by My tasks and by
 * My dashboard (T-323), so both keep every function of the list.
 */
export function MyOrders({ tasks }: { tasks: MyTask[] }) {
  const [asking, setAsking] = useState<MyTask | null>(null);
  const [logging, setLogging] = useState<MyTask | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [stage, setStage] = useState<string>(ALL);
  // One pill per stage in the list, in the order the server sent them. Shown only when there is something to pick.
  const pills = useMemo(() => {
    const seen = new Map<string, { value: string; label: string; count: number }>();
    for (const t of tasks) {
      const key = stageKey(t);
      if (!key || !t.stageLabel) continue;
      const hit = seen.get(key);
      if (hit) hit.count += 1;
      else seen.set(key, { value: key, label: t.stageLabel, count: 1 });
    }
    return [{ value: ALL, label: 'All', count: tasks.length }, ...seen.values()];
  }, [tasks]);
  // A stage that left the list (after a submit or a live change) falls back to All.
  const picked = pills.some((p) => p.value === stage) ? stage : ALL;
  const shown = picked === ALL ? tasks : tasks.filter((t) => stageKey(t) === picked);
  return (
    <div className="flex flex-col gap-3">
      {pills.length > 2 && <FilterPills label="Stage" options={pills} value={picked} onChange={setStage} />}
      {notice && (
        <p role="status" className="rounded-xl bg-brand-soft px-4 py-2.5 text-sm text-ink">
          {notice}
        </p>
      )}
      {tasks.length === 0 ? (
        <div className="rounded-xl bg-paper shadow-card">
          <EmptyState text={TASKS_TEXT.empty} />
        </div>
      ) : (
        <ul className="flex flex-col gap-3">
          {shown.map((t) => (
            <TaskRow
              key={rowKey(t)}
              task={t}
              onSubmit={(task) => {
                setNotice(null);
                setAsking(task);
              }}
              onLog={(task) => {
                setNotice(null);
                setLogging(task);
              }}
            />
          ))}
        </ul>
      )}
      {asking && (
        <SubmitDialog
          task={asking}
          onClose={() => setAsking(null)}
          onDone={(message) => {
            setAsking(null);
            setNotice(message);
          }}
        />
      )}
      {logging && (
        <DailyLogDialog
          task={logging}
          onClose={() => setLogging(null)}
          onDone={(message) => {
            setLogging(null);
            setNotice(message);
          }}
        />
      )}
    </div>
  );
}

export const OrdersSkeleton = () => (
  <div className="flex flex-col gap-3" aria-busy="true">
    <Skeleton className="h-24 rounded-xl" />
    <Skeleton className="h-24 rounded-xl" />
  </div>
);

/** The caller's own orders from GET /work/my-tasks, with loading and error states. The Lead's "My orders" list on My dashboard. */
export function MyOrdersList() {
  const q = useMyTasks();
  if (q.isError && !q.data) return <ErrorState text={tasksLoadError(q.error)} onRetry={() => void q.refetch()} />;
  if (!q.data) return <OrdersSkeleton />;
  return <MyOrders tasks={q.data.tasks} />;
}

export function MyTasksScreen() {
  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-5">
      <PageHeader title={TASKS_TEXT.title} subtitle="Orders assigned to you. Open one to go to its thread." />
      <MyOrdersList />
    </div>
  );
}
