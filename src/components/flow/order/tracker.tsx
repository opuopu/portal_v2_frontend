'use client';

import { useState } from 'react';
import Link from 'next/link';
import { Plus, X } from 'lucide-react';
import { StatusChip } from '@/components/flow/parts';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { useAddTask, useChecklist, useRemoveTask, useTaskDone } from '@/lib/flow/api';
import { orderPath } from '@/lib/flow/old-links';
import type { OrderPage, OrderTask, TaskDraft } from '@/lib/flow/types';
import { toDayInput } from '@/lib/ops/desk';
import { cn } from '@/lib/utils';
import { niceDay } from '@/lib/when';
import { ChecklistEditor } from './checklist-editor';
import { sayError } from './order-files';

const H = 'mb-2 text-sm font-semibold text-ink';
const DAY = 86_400_000;

/** Tasks under their part, in the order they came. */
function byPart<T extends TaskDraft>(tasks: T[]): [string, T[]][] {
  const m = new Map<string, T[]>();
  for (const t of tasks) m.set(t.part, [...(m.get(t.part) ?? []), t]);
  return [...m];
}

/** The start and the due date on one line, with the day it is now. */
function Timeline({ order, tasks, now }: { order: OrderPage; tasks: OrderTask[]; now: number }) {
  if (!order.startedAt || !order.dueAt) return <p className="text-sm text-ink-2">{order.dueAt ? `Due ${niceDay(order.dueAt)}` : 'This order has no due date.'}</p>;
  const from = new Date(order.startedAt).getTime();
  const to = new Date(order.dueAt).getTime();
  const at = (t: number) => (to > from ? Math.min(100, Math.max(0, ((t - from) / (to - from)) * 100)) : 100);
  const closed = order.status === 'delivered' || order.status === 'cancelled';
  const today = at(now);
  const left = Math.ceil((to - now) / DAY);
  return (
    <div>
      <div className="relative mx-2 mt-7 mb-3 h-1.5 rounded-full bg-[var(--track)]">
        <i className="absolute inset-y-0 left-0 rounded-full bg-leaf" style={{ width: `${closed ? 100 : today}%` }} />
        {tasks
          .filter((t) => t.dueDate)
          .map((t) => (
            <span
              key={t.id}
              title={`${t.task}, ${niceDay(`${t.dueDate}T12:00:00+06:00`)}`}
              className={cn('absolute -top-1 -ml-[7px] h-3.5 w-3.5 rounded-full border-[3px]', t.doneAt ? 'border-leaf bg-leaf' : 'border-[var(--field-line)] bg-card')}
              style={{ left: `${at(new Date(`${t.dueDate}T12:00:00+06:00`).getTime())}%` }}
            />
          ))}
        {!closed && (
          <span className="absolute -top-[7px] h-5 w-[3px] rounded-sm bg-amber" style={{ left: `${today}%` }}>
            <b className={cn('absolute bottom-[21px] text-[11.5px] font-semibold whitespace-nowrap text-mine-text', today > 80 ? 'right-0' : today < 20 ? 'left-0' : 'left-1/2 -translate-x-1/2')}>Today</b>
          </span>
        )}
      </div>
      <div className="flex items-center justify-between gap-2 text-[12.5px] text-ink-2">
        <span>
          <b className="block font-medium text-ink">{niceDay(order.startedAt)}</b>Started
        </span>
        {!closed && (
          <span className={cn('rounded-full px-3 py-0.5 font-semibold', left < 0 ? 'bg-[var(--note-red)] text-late' : 'bg-mint text-ink')}>
            {left < 0 ? `${-left} ${left === -1 ? 'day' : 'days'} late` : left === 0 ? 'Due today' : `${left} ${left === 1 ? 'day' : 'days'} left`}
          </span>
        )}
        <span className="text-right">
          <b className="block font-medium text-ink">{niceDay(order.dueAt)}</b>Due
        </span>
      </div>
    </div>
  );
}

function AddTask({ order, parts, onClose }: { order: OrderPage; parts: string[]; onClose: () => void }) {
  const add = useAddTask(order.orderId);
  const [part, setPart] = useState(parts[parts.length - 1] ?? '');
  const [task, setTask] = useState('');
  const [day, setDay] = useState('');
  const [error, setError] = useState<string | null>(null);
  const last = toDayInput(order.dueAt);
  return (
    <form
      aria-label="Add a task"
      className="mt-3 grid gap-2 rounded-lg bg-wash p-3"
      onSubmit={(e) => {
        e.preventDefault();
        if (!part.trim() || !task.trim()) return setError('Fill in the part and the task.');
        if (last && day > last) return setError("The date cannot be after the order's due date.");
        add.mutate({ part: part.trim(), task: task.trim(), dueDate: day || null }, { onSuccess: onClose, onError: (err) => setError(sayError(err)) });
      }}
    >
      <Input value={part} maxLength={80} placeholder="Part" aria-label="Part" list="order-parts" onChange={(e) => setPart(e.target.value)} />
      <datalist id="order-parts">
        {parts.map((p) => (
          <option key={p} value={p} />
        ))}
      </datalist>
      <Input value={task} maxLength={200} placeholder="Task" aria-label="Task" onChange={(e) => setTask(e.target.value)} />
      <Input type="date" value={day} max={last || undefined} aria-label="Update date" onChange={(e) => setDay(e.target.value)} />
      {error && (
        <p role="alert" className="text-sm text-late">
          {error}
        </p>
      )}
      <div className="flex gap-2">
        <Button type="submit" size="sm" disabled={add.isPending}>
          {add.isPending ? 'Saving…' : 'Add task'}
        </Button>
        <Button type="button" size="sm" variant="ghost" onClick={onClose}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

/** Progress, the time line, this client's other orders and the tasks. */
export function Tracker({ order, waiting }: { order: OrderPage; /** New orders that wait on the KAM sheet (Sales only). */ waiting: string[] }) {
  const q = useChecklist(order.orderId);
  const done = useTaskDone(order.orderId);
  const remove = useRemoveTask(order.orderId);
  const [now] = useState(() => Date.now());
  const [adding, setAdding] = useState(false);
  const [reviewing, setReviewing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const list = q.data;
  const tasks = list?.tasks ?? [];
  const finished = tasks.filter((t) => t.doneAt).length;
  const total = tasks.length;
  const percent = total ? Math.round((finished / total) * 100) : 0;
  const busy = done.isPending || remove.isPending;
  const onError = (e: unknown) => setError(sayError(e));

  return (
    <div className="grid gap-6">
      <section aria-label="Progress">
        {total > 0 && (
          <>
            <p className="flex items-baseline justify-between gap-3">
              <b className="text-lg font-semibold">{percent}% done</b>
              <span className="text-sm text-ink-2">
                {finished} of {total} tasks
              </span>
            </p>
            <div role="progressbar" aria-label="Tasks done" aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100} className="mt-2 h-2 overflow-hidden rounded-full bg-[var(--track)]">
              <div className="h-full rounded-full bg-leaf" style={{ width: `${percent}%` }} />
            </div>
          </>
        )}
        <Timeline order={order} tasks={tasks} now={now} />
      </section>

      {(order.siblings.length > 1 || waiting.length > 0) && (
        <section aria-label="Orders from this client">
          <h3 className={H}>Orders from this client</h3>
          <ul className="grid gap-1">
            {order.siblings.map((s) => (
              <li key={s.orderId}>
                <Link
                  href={orderPath(order.projectId, { order: s.orderId })}
                  aria-current={s.orderId === order.orderId ? 'true' : undefined}
                  className={cn('flex items-center justify-between gap-2 rounded-lg px-3 py-2 text-sm hover:bg-wash', s.orderId === order.orderId && 'bg-mint hover:bg-mint')}
                >
                  <span className="min-w-0">
                    <span className="font-medium text-ink">{s.label}</span>
                    {s.orderNumber && <small className="f-small">{s.orderNumber}</small>}
                  </span>
                  <StatusChip status={s.status} sent={s.orderId === order.orderId && order.sent} />
                </Link>
              </li>
            ))}
          </ul>
          {waiting.map((w) => (
            <p key={w} role="status" className="mt-2 rounded-lg bg-[var(--note-amber)] px-3 py-2 text-sm text-[var(--note-amber-ink)]">
              {w}
            </p>
          ))}
        </section>
      )}

      <section aria-label="Tasks">
        <h3 className={H}>Tasks</h3>
        {!list && <p className="text-sm text-ink-2">{q.isError ? 'The tasks could not be loaded. Reload the page to try again.' : 'Loading…'}</p>}
        {list && !list.confirmedAt && (
          <>
            <p className="mb-3 text-sm text-ink-2">{list.suggested.length ? 'Suggested. The member confirms this list before the work starts.' : 'No tasks yet.'}</p>
            {byPart(list.suggested).map(([part, rows]) => (
              <div key={part} className="mb-3">
                <h4 className="text-[12.5px] font-medium text-ink-2">{part}</h4>
                <ul className="mt-1 grid gap-1 text-sm">
                  {rows.map((t, i) => (
                    <li key={i} className="flex justify-between gap-3">
                      <span className="min-w-0">{t.task}</span>
                      {t.dueDate && <span className="shrink-0 text-ink-2">{niceDay(`${t.dueDate}T12:00:00+06:00`)}</span>}
                    </li>
                  ))}
                </ul>
              </div>
            ))}
            {list.canConfirm && !order.can.confirmChecklist && (
              <Button type="button" size="sm" variant="outline" onClick={() => setReviewing(true)}>
                Review and confirm
              </Button>
            )}
          </>
        )}
        {list?.confirmedAt &&
          byPart(tasks).map(([part, rows]) => (
            <div key={part} className="mb-4">
              <h4 className="text-[12.5px] font-medium text-ink-2">{part}</h4>
              <ul>
                {rows.map((t) => (
                  <li key={t.id} className="flex items-start gap-3 border-b border-[var(--row-line)] py-2 text-sm last:border-0">
                    <span className="min-w-0 flex-1">
                      <span className={cn('[overflow-wrap:anywhere]', t.doneAt && 'text-ink-2 line-through')}>{t.task}</span>
                      <small className="f-small">
                        {t.doneAt ? `Done ${niceDay(t.doneAt)}${t.doneBy ? ` by ${t.doneBy}` : ''}` : t.dueDate ? `Update ${niceDay(`${t.dueDate}T12:00:00+06:00`)}` : 'No date'}
                      </small>
                    </span>
                    {list.canEdit && (
                      <>
                        <button
                          type="button"
                          aria-label={`${t.doneAt ? 'Undo' : 'Mark as done'}: ${t.task}`}
                          className="f-link shrink-0"
                          disabled={busy}
                          onClick={() => {
                            setError(null);
                            done.mutate({ taskId: t.id, done: !t.doneAt }, { onError });
                          }}
                        >
                          {t.doneAt ? 'Undo' : 'Mark as done'}
                        </button>
                        <button
                          type="button"
                          aria-label={`Remove ${t.task}`}
                          className="shrink-0 rounded p-0.5 text-ink-3 hover:text-ink"
                          disabled={busy}
                          onClick={() => {
                            setError(null);
                            remove.mutate(t.id, { onError });
                          }}
                        >
                          <X aria-hidden className="h-4 w-4" />
                        </button>
                      </>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          ))}
        {error && (
          <p role="alert" className="text-sm text-late">
            {error}
          </p>
        )}
        {list?.confirmedAt &&
          list.canEdit &&
          (adding ? (
            <AddTask order={order} parts={byPart(tasks).map(([p]) => p)} onClose={() => setAdding(false)} />
          ) : (
            <Button type="button" size="sm" variant="outline" onClick={() => setAdding(true)}>
              <Plus aria-hidden className="h-4 w-4" />
              Add a task
            </Button>
          ))}
      </section>
      {reviewing && (
        <Dialog title="Confirm the checklist" subtitle={order.client} wide onClose={() => setReviewing(false)}>
          <ChecklistEditor orderId={order.orderId} dueAt={order.dueAt} onDone={() => setReviewing(false)} />
        </Dialog>
      )}
    </div>
  );
}
