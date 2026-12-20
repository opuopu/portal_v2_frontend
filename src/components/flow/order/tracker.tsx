'use client';

import { useState } from 'react';
import Link from 'next/link';
import { Check, Plus, X } from 'lucide-react';
import { StatusChip } from '@/components/flow/parts';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { DatePicker } from '@/components/ui/date-picker';
import { Input } from '@/components/ui/input';
import { useAddTask, useChecklist, useRemoveTask, useTaskDone } from '@/lib/flow/api';
import { orderPath } from '@/lib/flow/old-links';
import type { OrderPage, TaskDraft } from '@/lib/flow/types';
import { lastTaskDay, toDayInput } from '@/lib/ops/desk';
import { cn } from '@/lib/utils';
import { niceDay } from '@/lib/when';
import { ChecklistEditor } from './checklist-editor';
import { sayError } from './order-files';

const H = 'mb-2 text-sm font-semibold text-ink';
/** One column for each part of the checklist, side by side. */
const BOARD = 'mb-3 grid grid-cols-[repeat(auto-fit,minmax(min(250px,100%),1fr))] gap-3';
const DAY = 86_400_000;

/** Tasks under their part, in the order they came. */
function byPart<T extends TaskDraft>(tasks: T[]): [string, T[]][] {
  const m = new Map<string, T[]>();
  for (const t of tasks) m.set(t.part, [...(m.get(t.part) ?? []), t]);
  return [...m];
}

const dayOf = (day: string) => `${day}T12:00:00+06:00`;

/** How far the tasks are and how much time is left: one bar, one line. */
function Progress({ order, finished, total, now }: { order: OrderPage; finished: number; total: number; now: number }) {
  const closed = order.status === 'delivered' || order.status === 'cancelled';
  const left = order.dueAt ? Math.ceil((new Date(order.dueAt).getTime() - now) / DAY) : null;
  const percent = total ? Math.round((finished / total) * 100) : 0;
  const dates = [order.startedAt && `Started ${niceDay(order.startedAt).replace(/^(Today|Yesterday)/, (d) => d.toLowerCase())}`, order.dueAt ? `Due ${niceDay(order.dueAt)}` : 'This order has no due date.'].filter(Boolean).join(' · ');
  return (
    <section aria-label="Progress">
      <div className="flex flex-wrap items-center justify-between gap-2">
        {total > 0 && (
          <b className="text-base font-semibold">
            {finished} of {total} done
          </b>
        )}
        {!closed && left !== null && (
          <span className={cn('rounded-full px-3 py-0.5 text-[12.5px] font-semibold', left < 0 ? 'bg-[var(--note-red)] text-late' : 'bg-mint text-ink')}>
            {left < 0 ? `${-left} ${left === -1 ? 'day' : 'days'} late` : left === 0 ? 'Due today' : `${left} ${left === 1 ? 'day' : 'days'} left`}
          </span>
        )}
      </div>
      {total > 0 && (
        <div role="progressbar" aria-label="Tasks done" aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100} className="mt-2 h-2 overflow-hidden rounded-full bg-[var(--track)]">
          <div className="h-full rounded-full bg-leaf transition-[width] duration-300" style={{ width: `${percent}%` }} />
        </div>
      )}
      <p className="mt-2 text-[13px] text-ink-2">{dates}</p>
    </section>
  );
}

function AddTask({ order, parts, onClose }: { order: OrderPage; parts: string[]; onClose: () => void }) {
  const add = useAddTask(order.orderId);
  const [part, setPart] = useState(parts[parts.length - 1] ?? '');
  const [task, setTask] = useState('');
  const [day, setDay] = useState('');
  const [error, setError] = useState<string | null>(null);
  const last = lastTaskDay(order.dueAt);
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
      <DatePicker label="Update date" value={day} max={last || undefined} onChange={setDay} />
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
  const busy = done.isPending || remove.isPending;
  // Most tasks share the order's due date, which is already said above; only another date is shown.
  const dueDay = toDayInput(order.dueAt);
  const ownDay = (t: TaskDraft) => (t.dueDate && t.dueDate !== dueDay ? t.dueDate : null);
  // Every order has its own board. Finished orders are not listed here; Details has them all.
  const running = order.siblings.filter((s) => s.orderId === order.orderId || (s.status !== 'delivered' && s.status !== 'cancelled'));
  const today = toDayInput(new Date(now).toISOString());
  const onError = (e: unknown) => setError(sayError(e));

  return (
    <div className="grid gap-6">
      <Progress order={order} finished={finished} total={total} now={now} />

      {(running.length > 1 || waiting.length > 0) && (
        <section aria-label="Orders from this client">
          <h3 className={H}>Orders from this client</h3>
          <ul className="grid gap-1">
            {running.map((s) => (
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

      {/* While the person confirms the checklist, the same list is open beside this. */}
      {!order.can.confirmChecklist && <section aria-label="Tasks">
        <div className="mb-3 flex min-h-9 items-center justify-between gap-3">
          <h3 className="text-base font-semibold text-ink">Tasks</h3>
          {list?.confirmedAt && list.canEdit && !adding && (
            <Button type="button" size="sm" variant="outline" onClick={() => setAdding(true)}>
              <Plus aria-hidden className="h-4 w-4" />
              Add a task
            </Button>
          )}
        </div>
        {!list && <p className="text-sm text-ink-2">{q.isError ? 'The tasks could not be loaded. Reload the page to try again.' : 'Loading…'}</p>}
        {list && !list.confirmedAt && (
          <>
            <p className="mb-3 text-sm text-ink-2">{list.suggested.length ? 'Suggested. The member confirms this list before the work starts.' : 'No tasks yet.'}</p>
            <div className={BOARD} style={{ maxWidth: byPart(list.suggested).length * 440 }}>
            {byPart(list.suggested).map(([part, rows]) => (
              <div key={part} className="overflow-hidden rounded-xl border border-line bg-card">
                <h4 className="bg-wash px-4 py-3 text-sm font-semibold text-ink">{part}</h4>
                <ul className="divide-y divide-[var(--row-line)] text-sm">
                  {rows.map((t, i) => (
                    <li key={i} className="flex justify-between gap-3 px-4 py-3">
                      <span className="min-w-0">{t.task}</span>
                      {ownDay(t) && <span className="shrink-0 text-ink-2">{niceDay(dayOf(ownDay(t) as string))}</span>}
                    </li>
                  ))}
                </ul>
              </div>
            ))}
            </div>
            {list.canConfirm && (
              <Button type="button" size="sm" variant="outline" onClick={() => setReviewing(true)}>
                Review and confirm
              </Button>
            )}
          </>
        )}
        {list?.confirmedAt && (
          // One column for each part, side by side over the whole width; a few parts do not stretch too far.
          <div className={BOARD} style={{ maxWidth: byPart(tasks).length * 440 }}>
            {byPart(tasks).map(([part, rows]) => {
              const ready = rows.filter((t) => t.doneAt).length;
              const all = ready === rows.length;
              return (
              <section key={part} aria-label={part} className="overflow-hidden rounded-xl border border-line bg-card">
                <div className={cn('px-4 pt-3 pb-3', all ? 'bg-mint' : 'bg-wash')}>
                  <h4 className="flex items-center justify-between gap-3 text-sm font-semibold text-ink">
                    <span className="min-w-0 [overflow-wrap:anywhere]">{part}</span>
                    <span className={cn('inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium tabular-nums', all ? 'bg-leaf text-card' : 'bg-card text-ink-2')}>
                      {all && <Check aria-hidden strokeWidth={3} className="h-3 w-3" />}
                      {ready}/{rows.length}
                    </span>
                  </h4>
                  <div aria-hidden className="mt-2.5 h-1 overflow-hidden rounded-full bg-[var(--track)]">
                    <div className="h-full rounded-full bg-leaf transition-[width] duration-300" style={{ width: `${(ready / rows.length) * 100}%` }} />
                  </div>
                </div>
                <ul className="divide-y divide-[var(--row-line)]">
                  {rows.map((t) => {
                    const day = ownDay(t);
                    return (
                      <li key={t.id} className="group flex items-center text-sm hover:bg-subtle">
                        {/* The whole row ticks the task. */}
                        <button
                          type="button"
                          role="checkbox"
                          aria-checked={!!t.doneAt}
                          aria-label={t.task}
                          title={t.doneAt ? `Done ${niceDay(t.doneAt)}${t.doneBy ? ` by ${t.doneBy}` : ''}` : undefined}
                          disabled={busy || !list.canEdit}
                          onClick={() => {
                            setError(null);
                            done.mutate({ taskId: t.id, done: !t.doneAt }, { onError });
                          }}
                          className="flex min-w-0 flex-1 items-center gap-3 px-4 py-3 text-left focus-visible:outline-[3px] focus-visible:-outline-offset-[3px] focus-visible:outline-amber"
                        >
                          <span aria-hidden className={cn('grid h-[22px] w-[22px] shrink-0 place-items-center rounded-full border-2 transition-colors', t.doneAt ? 'border-leaf bg-leaf text-card' : 'border-[var(--field-line)] bg-card group-hover:border-leaf')}>
                            {t.doneAt && <Check strokeWidth={3} className="h-3 w-3" />}
                          </span>
                          <span className={cn('min-w-0 flex-1 [overflow-wrap:anywhere]', t.doneAt && 'text-ink-2 line-through')}>{t.task}</span>
                          {day && !t.doneAt && <span className={cn('shrink-0 text-[12.5px]', today && day < today ? 'font-medium text-late' : 'text-ink-2')}>{niceDay(dayOf(day))}</span>}
                        </button>
                        {list.canEdit && (
                          <button
                            type="button"
                            aria-label={`Remove ${t.task}`}
                            className="mr-2 shrink-0 rounded p-1 text-ink-3 opacity-0 group-focus-within:opacity-100 group-hover:opacity-100 hover:text-ink focus-visible:opacity-100 [@media(hover:none)]:opacity-100"
                            disabled={busy}
                            onClick={() => {
                              setError(null);
                              remove.mutate(t.id, { onError });
                            }}
                          >
                            <X aria-hidden className="h-4 w-4" />
                          </button>
                        )}
                      </li>
                    );
                  })}
                </ul>
              </section>
              );
            })}
          </div>
        )}
        {error && (
          <p role="alert" className="text-sm text-late">
            {error}
          </p>
        )}
        {adding && list?.confirmedAt && list.canEdit && <AddTask order={order} parts={byPart(tasks).map(([p]) => p)} onClose={() => setAdding(false)} />}
      </section>}
      {reviewing && (
        <Dialog title="Confirm the checklist" subtitle={order.client} wide onClose={() => setReviewing(false)}>
          <ChecklistEditor orderId={order.orderId} dueAt={order.dueAt} onDone={() => setReviewing(false)} />
        </Dialog>
      )}
    </div>
  );
}
