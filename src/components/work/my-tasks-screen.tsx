'use client';

import Link from 'next/link';
import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Chip, type ChipTone } from '@/components/ui/display';
import { EmptyState, ErrorState, Skeleton } from '@/components/ui/feedback';
import { TicketStateLine } from '@/components/work/ticket-card';
import { cn } from '@/lib/utils';
import {
  MY_TASKS_KEY,
  TASKS_TEXT,
  canSubmitForQc,
  dayText,
  invalidateMyTasks,
  priorityText,
  submitError,
  submitForQc,
  tasksLoadError,
  useMyTasks,
  type MyTask,
  type MyTasks,
} from '@/lib/work/my-tasks';

// T-302 (v4 wording 3.4): My tasks for an Ops member. Rows come sorted from the server. A row opens the project
// thread; under it sit the task panel fields (Priority, Internal deadline, Reminders) and Submit for QC.

const FOCUS = 'focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-accent-bar/35';
const STAGE_TONE: Record<string, ChipTone> = { IN_PROGRESS: 'ack', WAITING_ON_SALES: 'warn', QC: 'new', DELIVERY_REQUESTED: 'done' };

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

function SubmitDialog({ task, onClose, onDone }: { task: MyTask; onClose: () => void; onDone: (message: string) => void }) {
  const qc = useQueryClient();
  const [error, setError] = useState<string | null>(null);
  const submit = useMutation({
    mutationFn: () => submitForQc(task.orderId as string),
    onSuccess: (reply) => {
      // The chip moves to QC at once; the list then reads the server's row.
      qc.setQueryData<MyTasks>(MY_TASKS_KEY, (old) =>
        old ? { ...old, tasks: old.tasks.map((t) => (t.orderId === task.orderId ? { ...t, stage: reply?.stage ?? 'QC', stageLabel: 'QC', noLogToday: false, marks: t.marks.filter((m) => m !== 'No log today') } : t)) } : old,
      );
      invalidateMyTasks(qc);
      onDone(reply?.message || TASKS_TEXT.submitted);
    },
    onError: (e) => {
      setError(submitError(e));
      // Someone may have moved or reassigned the order: read the list again.
      invalidateMyTasks(qc);
    },
  });
  return (
    <Dialog title={TASKS_TEXT.submit} subtitle={task.orderNumber ? `${task.client} #${task.orderNumber}` : task.client} onClose={onClose}>
      <p className="text-sm text-ink">{TASKS_TEXT.submitAsk}</p>
      {error && (
        <p role="alert" className="mt-3 text-sm text-chip-danger-ink">
          {error}
        </p>
      )}
      <div className="mt-5 flex justify-end gap-2">
        <Button type="button" variant="outline" onClick={onClose}>
          Cancel
        </Button>
        <Button
          type="button"
          disabled={submit.isPending}
          onClick={() => {
            setError(null);
            submit.mutate();
          }}
        >
          {TASKS_TEXT.submit}
        </Button>
      </div>
    </Dialog>
  );
}

function TaskRow({ task, onSubmit }: { task: MyTask; onSubmit: (t: MyTask) => void }) {
  const late = task.lateMinutes !== null && task.lateMinutes > 0;
  const priority = priorityText(task.priority);
  const internal = dayText(task.internalDeadlineAt);
  const title = [task.client, task.profileName || task.projectName].filter(Boolean).join(' | ');
  const hasPanel = !!priority || !!internal || task.reminders.length > 0 || canSubmitForQc(task);
  return (
    <li data-task-row={rowKey(task)} className="rounded-lg border border-line bg-paper">
      <Link href={`/my-work?project=${task.projectId}`} className={cn('block rounded-lg px-4 py-3 hover:bg-surface', FOCUS)}>
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className="min-w-0 break-words text-sm font-semibold text-ink">{title}</span>
          {task.orderNumber && <span className="text-[13px] text-ink-2">#{task.orderNumber}</span>}
        </div>
        <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1">
          {task.stageLabel && <Chip tone={STAGE_TONE[task.stage ?? ''] ?? 'neutral'}>{task.stageLabel}</Chip>}
          {task.marks.map((m) => (
            <Chip key={m} tone={m === 'No log today' ? 'warn' : 'neutral'}>
              {m}
            </Chip>
          ))}
          {task.deadlineText && (
            <span data-deadline={late ? 'late' : 'due'} className={cn('text-[13px] font-medium', late ? 'text-chip-danger-ink' : 'text-ink-2')}>
              {task.deadlineText}
            </span>
          )}
        </div>
        {task.progress !== null && (
          <div className="mt-2">
            <Progress value={task.progress} text={task.progressText} />
          </div>
        )}
      </Link>
      {hasPanel && (
        <div data-task-panel className="border-t border-line px-4 py-3">
          {(priority || internal) && (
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
          )}
          {task.reminders.length > 0 && (
            <div className={cn(priority || internal ? 'mt-2' : '')}>
              <h3 className="text-[13px] font-semibold text-ink">
                {TASKS_TEXT.reminders} <span className="font-sans font-medium text-ink-2">{task.reminders.length}</span>
              </h3>
              <ul className="mt-1 flex flex-col gap-1">
                {task.reminders.map((r) => (
                  <li key={r.id} data-reminder={r.id} className="flex flex-wrap items-baseline gap-x-2 text-[13px] text-ink">
                    <span className="font-medium">{r.name}</span>
                    <TicketStateLine timing={{ openedAt: r.openedAt, dueAt: r.dueAt }} />
                  </li>
                ))}
              </ul>
            </div>
          )}
          {canSubmitForQc(task) && (
            <div className="mt-3 flex justify-end">
              <Button type="button" size="sm" onClick={() => onSubmit(task)}>
                {TASKS_TEXT.submit}
              </Button>
            </div>
          )}
        </div>
      )}
    </li>
  );
}

export function MyTasksScreen() {
  const q = useMyTasks();
  const [asking, setAsking] = useState<MyTask | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const tasks = q.data?.tasks ?? [];
  return (
    <div className="mx-auto w-full max-w-3xl">
      <h1>{TASKS_TEXT.title}</h1>
      {notice && (
        <p role="status" className="mt-3 rounded-lg border border-line bg-done-bg px-4 py-2 text-sm text-done-text">
          {notice}
        </p>
      )}
      <div className="mt-4">
        {q.isError && !q.data ? (
          <ErrorState text={tasksLoadError(q.error)} onRetry={() => void q.refetch()} />
        ) : !q.data ? (
          <div className="flex flex-col gap-3">
            <Skeleton className="h-24" />
            <Skeleton className="h-24" />
          </div>
        ) : tasks.length === 0 ? (
          <EmptyState text={TASKS_TEXT.empty} />
        ) : (
          <ul className="flex flex-col gap-3">
            {tasks.map((t) => (
              <TaskRow
                key={rowKey(t)}
                task={t}
                onSubmit={(task) => {
                  setNotice(null);
                  setAsking(task);
                }}
              />
            ))}
          </ul>
        )}
      </div>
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
    </div>
  );
}
