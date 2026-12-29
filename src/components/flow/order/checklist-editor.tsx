'use client';

import { useLayoutEffect, useRef, useState } from 'react';
import { Plus, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { DatePicker } from '@/components/ui/date-picker';
import { Input } from '@/components/ui/input';
import { useChecklist, useConfirmChecklist } from '@/lib/flow/api';
import type { TaskDraft } from '@/lib/flow/types';
import { lastTaskDay } from '@/lib/ops/desk';
import { niceDay } from '@/lib/when';
import { sayError } from './order-files';

/** ADR 0135: the task text takes up to 1,000 characters; the box grows with what is written, line breaks kept. */
export function TaskText({ value, onChange, label, className = '' }: { value: string; onChange: (v: string) => void; label: string; className?: string }) {
  const box = useRef<HTMLTextAreaElement>(null);
  // Grows and shrinks with the text in every browser (field-sizing alone is Chromium only).
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${el.scrollHeight + 2}px`;
  }, [value]);
  return (
    <textarea
      ref={box}
      value={value}
      rows={1}
      maxLength={1000}
      placeholder="Task"
      aria-label={label}
      onChange={(e) => onChange(e.target.value)}
      className={`block min-h-[42px] w-full resize-none rounded-md border border-input bg-background px-3 py-[10px] text-sm leading-5 overflow-hidden text-foreground placeholder:text-ink-3 focus-visible:border-brand focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-accent-bar/35 ${className}`}
    />
  );
}

type Row = TaskDraft & { key: number };

/** The member writes the tasks of the order here, before the work starts. Nothing is suggested (ADR 0108). */
export function ChecklistEditor({ orderId, dueAt, onDone }: { orderId: string; dueAt: string | null; onDone?: () => void }) {
  const q = useChecklist(orderId);
  if (!q.data)
    return (
      <p role={q.isError ? 'alert' : undefined} className="text-sm text-ink-2">
        {q.isError ? 'The checklist could not be loaded. Reload the page to try again.' : 'Loading the checklist…'}
      </p>
    );
  if (q.data.confirmedAt) return null;
  return <Rows key={orderId} orderId={orderId} dueAt={dueAt} onDone={onDone} />;
}

function Rows({ orderId, dueAt, onDone }: { orderId: string; dueAt: string | null; onDone?: () => void }) {
  const confirm = useConfirmChecklist(orderId);
  const [rows, setRows] = useState<Row[]>([{ key: 0, part: '', task: '', dueDate: null }]);
  const [next, setNext] = useState(1);
  const [error, setError] = useState<string | null>(null);
  const last = lastTaskDay(dueAt);
  const set = (key: number, patch: Partial<TaskDraft>) => {
    setError(null);
    setRows((l) => l.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  };
  const late = (r: Row) => !!last && !!r.dueDate && r.dueDate > last;

  const save = () => {
    const tasks = rows.map((r) => ({ part: r.part.trim(), task: r.task.trim(), dueDate: r.dueDate || null }));
    if (tasks.length === 0) return setError('Add at least one task.');
    if (tasks.some((t) => !t.part || !t.task)) return setError('Fill in the part and the task on every row.');
    if (dueAt && rows.some(late)) return setError(`A date cannot be after the order's due date, ${niceDay(dueAt)}.`);
    confirm.mutate(tasks, { onSuccess: () => onDone?.(), onError: (e) => setError(sayError(e)) });
  };

  return (
    <form
      aria-label="Checklist"
      onSubmit={(e) => {
        e.preventDefault();
        save();
      }}
    >
      <p className="mb-3 text-sm text-ink-2">
        Add the tasks for this order, then confirm.{dueAt ? (last ? ` Every date is on or before ${niceDay(dueAt)}.` : ' The due date has passed, so pick new dates.') : ''}
      </p>
      <ul className="grid gap-2 max-[700px]:gap-4">
        {rows.map((r, i) => (
          <li key={r.key} className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.8fr)_190px_36px] items-start gap-2 max-[700px]:grid-cols-[minmax(0,1fr)_36px]">
            <Input value={r.part} maxLength={80} placeholder="Part" aria-label={`Part, row ${i + 1}`} onChange={(e) => set(r.key, { part: e.target.value })} />
            <TaskText value={r.task} label={`Task, row ${i + 1}`} className="max-[700px]:order-3 max-[700px]:col-span-2" onChange={(task) => set(r.key, { task })} />
            <div className="max-[700px]:order-4 max-[700px]:col-span-2">
              <DatePicker label={`Update date, row ${i + 1}`} value={r.dueDate ?? ''} max={last || undefined} invalid={late(r)} onChange={(d) => set(r.key, { dueDate: d || null })} />
            </div>
            <button
              type="button"
              aria-label={`Remove row ${i + 1}`}
              onClick={() => setRows((l) => l.filter((x) => x.key !== r.key))}
              className="flex h-9 w-9 items-center justify-center rounded-md text-ink-2 hover:bg-subtle hover:text-ink focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-accent-bar/35"
            >
              <X aria-hidden className="h-4 w-4" />
            </button>
          </li>
        ))}
      </ul>
      {error && (
        <p role="alert" className="mt-2 text-sm text-late">
          {error}
        </p>
      )}
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <Button type="submit" disabled={confirm.isPending}>
          {confirm.isPending ? 'Saving…' : 'Confirm and start work'}
        </Button>
        <Button
          type="button"
          variant="outline"
          onClick={() => {
            setRows((l) => [...l, { key: next, part: l[l.length - 1]?.part ?? '', task: '', dueDate: null }]);
            setNext(next + 1);
          }}
        >
          <Plus aria-hidden className="h-4 w-4" />
          Add a task
        </Button>
      </div>
    </form>
  );
}
