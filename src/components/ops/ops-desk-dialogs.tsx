'use client';

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { Select } from '@/components/ui/controls';
import { Dialog } from '@/components/ui/dialog';
import { Field } from '@/components/auth/field';
import { cn } from '@/lib/utils';
import { type ApiClient } from '@/lib/api';
import { TEXT } from '@/lib/shifts';
import { assigneesOf } from '@/lib/assignees';
import { X } from 'lucide-react';
import { LockedTeamCard } from './locked-team-card';
import {
  DESK_TEXT,
  OPS_DESK_KEY,
  PRIORITIES,
  assignCards,
  assignListKey,
  deskError,
  fromDayInput,
  helpersKey,
  teamSections,
  toDayInput,
  type AssignList,
  type DeskMember,
  type Helpers,
  type Priority,
} from '@/lib/ops/desk';

// T-303, T-304: the dialogs of the Ops desk. Text is from docs/03-design/v4-ui-wording.md 3.6, 3.8, 3.10, 3.11.

const textArea =
  'min-h-24 w-full rounded-lg border border-input bg-background px-3 py-2 text-sm text-foreground placeholder:text-ink-3 focus-visible:border-brand focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-accent-bar/35';

export const ErrorLine = ({ text }: { text: string | null }) =>
  text ? (
    <p role="alert" className="mt-3 text-sm text-late-text">
      {text}
    </p>
  ) : null;

const Buttons = ({ onClose, label, busy }: { onClose: () => void; label: string; busy: boolean }) => (
  <div className="mt-5 flex justify-end gap-2">
    <Button type="button" variant="outline" onClick={onClose}>
      Cancel
    </Button>
    <Button type="submit" disabled={busy}>
      {label}
    </Button>
  </div>
);

type Target = { orderId: string; projectId: string; client: string; title: string };

/** A member row: the caller as "Me (Manager)" or a team member, with their active orders. */
const memberLine = (m: DeskMember) => m.line || `${m.self ? 'Me (Manager)' : m.name} · ${m.activeOrders} active orders`;
const chipName = (m: DeskMember) => (m.self ? 'Me (Manager)' : m.name);

/**
 * ADR 0155: assign or reassign one or more members. One card per team, a checkbox per member (any number, across
 * cards), chips of who is ticked, then the priority and the internal deadline. The full set is sent on save.
 */
export function AssignDialog({ noPastDate = false, order, reassign = false, client, onClose, onDone }: { /** ADR 0098: never suggest a day that has already passed. */ noPastDate?: boolean; order: Target; reassign?: boolean; client: ApiClient; onClose: () => void; onDone: (message: string) => void }) {
  const qc = useQueryClient();
  const list = useQuery({ queryKey: assignListKey(order.orderId), queryFn: () => client.request<AssignList>(`/work/orders/${order.orderId}/assign-list`), retry: false, staleTime: 0 });
  const [changed, setChanged] = useState<string[] | null>(null);
  const [priority, setPriority] = useState<Priority | null>(null);
  const [day, setDay] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const data = list.data;
  // The server's default: the stored internal deadline, else one day before the KAM deadline.
  const suggested = toDayInput(data?.internalDeadlineAt ?? data?.defaultInternalDeadlineAt);
  const today = toDayInput(new Date().toISOString());
  const passed = noPastDate && !data?.internalDeadlineAt && !!suggested && suggested < today;
  const dayValue = day ?? (passed ? today : suggested);
  const priorityValue = priority ?? data?.priority ?? 'MEDIUM';
  // ADR 0074: "Me (Manager)" stays on top, in its own row above the team cards.
  const self = data?.self ?? data?.members.find((m) => m.self) ?? null;
  const cards = assignCards(data);
  const everyone = [...(self ? [self] : []), ...cards.flatMap((c) => c.members)];
  const byId = new Map(everyone.map((m) => [m.id, m]));
  // Only the caller's own people are ticked and sent. The server keeps everyone else, so they show as text only.
  const ticked = changed ?? assigneesOf(data).map((p) => p.id).filter((x) => byId.has(x));
  const chosen = ticked.flatMap((x) => byId.get(x) ?? []);
  const others = assigneesOf(data).filter((p) => !byId.has(p.id)).map((p) => p.name).join(', ');
  // The server does not say which of several teams a person is in, so names go under a card only when there is one.
  const oneLocked = cards.filter((c) => c.locked).length === 1;
  const n = ticked.length;

  const toggle = (userId: string, on: boolean) => {
    setError(null);
    setChanged(on ? (ticked.includes(userId) ? ticked : [...ticked, userId]) : ticked.filter((x) => x !== userId));
  };

  const assign = useMutation({
    mutationFn: (assigneeIds: string[]) => {
      const internalDeadlineAt = fromDayInput(dayValue);
      return client.request<{ message?: string }>(`/work/orders/${order.orderId}/assign`, {
        method: 'POST',
        body: { assigneeIds, priority: priorityValue, ...(internalDeadlineAt ? { internalDeadlineAt } : {}) },
      });
    },
    onSuccess: (res) => {
      void qc.invalidateQueries({ queryKey: OPS_DESK_KEY });
      void qc.invalidateQueries({ queryKey: ['ops', 'assign-list'] });
      onDone(res?.message ?? (chosen.length === 1 ? `Assigned to ${chipName(chosen[0])}.` : `Assigned to ${chosen.length} members.`));
      onClose();
    },
    onError: (e) => setError(deskError(e)),
  });

  const id = `assign-${order.orderId}`;
  const title = reassign ? 'Reassign' : 'Assign';
  const rowClass = 'flex min-h-11 cursor-pointer items-center gap-3 px-3 py-2 text-sm text-ink has-[:checked]:bg-mint';
  const box = 'h-4 w-4 shrink-0 accent-[var(--brand)]';
  return (
    <Dialog title={title} subtitle={order.title} onClose={onClose}>
      {list.isError ? (
        <ErrorLine text={list.error && deskError(list.error) !== TEXT.unexpected ? deskError(list.error) : TEXT.loadFailed} />
      ) : !data ? (
        <p className="text-sm text-ink-2">Loading…</p>
      ) : (
        <form
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            if (n === 0) return setError(DESK_TEXT.pickPerson);
            setError(null);
            assign.mutate(ticked);
          }}
        >
          {data.suggestion && (
            <Button type="button" variant="outline" size="sm" className="mb-3" onClick={() => toggle(data.suggestion!.userId, true)}>
              {data.suggestion.label}
            </Button>
          )}
          {everyone.length === 0 && cards.length === 0 ? (
            <p className="text-sm text-ink-2">This team has no members yet.</p>
          ) : (
            <div role="group" aria-label="Team members" className="flex max-h-[40dvh] flex-col gap-3 overflow-y-auto">
              {self && (
                <label className={cn(rowClass, 'shrink-0 rounded-[9px] border border-line font-medium has-[:checked]:border-leaf')}>
                  <input type="checkbox" className={box} checked={ticked.includes(self.id)} onChange={(e) => toggle(self.id, e.target.checked)} />
                  <span className="min-w-0 flex-1 break-words">{memberLine(self)}</span>
                </label>
              )}
              {cards.map((c) => {
                const k = c.members.filter((m) => ticked.includes(m.id)).length;
                const headId = `${id}-team-${c.key}`;
                if (c.locked) return <LockedTeamCard key={c.key} name={c.name} members={oneLocked ? others : undefined} />;
                return (
                  <div key={c.key} role="group" aria-labelledby={headId} className="shrink-0 overflow-hidden rounded-[9px] border border-line">
                    <div className="flex items-center justify-between gap-3 border-b border-line bg-surface-2 px-3 py-2.5">
                      <span id={headId} className="flex min-w-0 items-center gap-2 text-sm font-semibold text-ink">
                        <span aria-hidden className="h-2 w-2 shrink-0 rounded-full bg-leaf" />
                        <span className="min-w-0 break-words">{c.name}</span>
                      </span>
                      <span className="f-small shrink-0">{k ? `${k} selected` : `${c.members.length} ${c.members.length === 1 ? 'member' : 'members'}`}</span>
                    </div>
                    <ul className="divide-y divide-line">
                      {c.members.map((m) => (
                        <li key={m.id}>
                          <label className={rowClass}>
                            <input type="checkbox" className={box} checked={ticked.includes(m.id)} onChange={(e) => toggle(m.id, e.target.checked)} />
                            <span className="min-w-0 flex-1 break-words">{memberLine(m)}</span>
                          </label>
                        </li>
                      ))}
                    </ul>
                  </div>
                );
              })}
            </div>
          )}
          {others && !oneLocked && <p className="mt-2 text-sm break-words text-ink-2">Other members: {others}</p>}
          <div aria-live="polite" className="mt-3 flex min-h-7 flex-wrap items-center gap-2 text-xs text-ink-2">
            {n === 0 ? (
              'Tick one or more members'
            ) : (
              <>
                <span>{n} selected:</span>
                {chosen.map((m) => (
                  <span key={m.id} className="inline-flex h-10 items-center rounded-full bg-mint pl-3 font-medium text-pine">
                    {chipName(m)}
                    <button type="button" aria-label={`Remove ${chipName(m)}`} className="grid h-10 w-10 place-items-center rounded-full text-sm" onClick={() => toggle(m.id, false)}>
                      <X aria-hidden className="h-3.5 w-3.5" />
                    </button>
                  </span>
                ))}
              </>
            )}
          </div>
          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <label htmlFor={`${id}-priority`} className="text-sm font-medium">
                Priority
              </label>
              <Select id={`${id}-priority`} value={priorityValue} onChange={(e) => setPriority(e.target.value as Priority)}>
                {PRIORITIES.map(([v, label]) => (
                  <option key={v} value={v}>
                    {label}
                  </option>
                ))}
              </Select>
            </div>
            <Field id={`${id}-deadline`} label="Internal deadline" type="date" value={dayValue} onChange={(e) => setDay(e.target.value)} />
          </div>
          <p className="mt-1.5 text-sm text-ink-2">{passed ? 'The KAM deadline has passed, so today is filled in.' : DESK_TEXT.deadlineHint}</p>
          {reassign && <p className="mt-3 text-sm text-ink-2">{DESK_TEXT.reassignNote}</p>}
          <ErrorLine text={error} />
          <div className="mt-5 flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={n === 0 || assign.isPending}>
              {n > 1 ? `Assign ${n} members` : title}
            </Button>
          </div>
        </form>
      )}
    </Dialog>
  );
}

/** One required text box and a send button: Ask Sales, and Send back from QC. */
function NoteDialog({
  title,
  subtitle,
  label,
  placeholder,
  empty,
  button,
  send,
  fallback,
  onClose,
  onDone,
}: {
  title: string;
  subtitle: string;
  label: string;
  placeholder?: string;
  empty: string;
  button: string;
  send: (text: string) => Promise<{ message?: string } | undefined>;
  fallback: string;
  onClose: () => void;
  onDone: (message: string) => void;
}) {
  const qc = useQueryClient();
  const [text, setText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const post = useMutation({
    mutationFn: send,
    onSuccess: (res) => {
      void qc.invalidateQueries({ queryKey: OPS_DESK_KEY });
      onDone(res?.message ?? fallback);
      onClose();
    },
    onError: (e) => setError(deskError(e)),
  });
  return (
    <Dialog title={title} subtitle={subtitle} onClose={onClose}>
      <form
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          const t = text.trim();
          if (!t) return setError(empty);
          setError(null);
          post.mutate(t);
        }}
      >
        <label htmlFor="desk-note" className="mb-1.5 block text-sm font-medium">
          {label}
        </label>
        <textarea
          id="desk-note"
          className={textArea}
          maxLength={2000}
          placeholder={placeholder}
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            setError(null);
          }}
        />
        <ErrorLine text={error} />
        <Buttons onClose={onClose} label={button} busy={post.isPending} />
      </form>
    </Dialog>
  );
}

export function AskSalesDialog({ order, client, onClose, onDone }: { order: Target; client: ApiClient; onClose: () => void; onDone: (message: string) => void }) {
  return (
    <NoteDialog
      title="Ask Sales"
      subtitle={order.title}
      label="Ask Sales"
      placeholder={DESK_TEXT.askPlaceholder}
      empty={DESK_TEXT.askEmpty}
      button="Send"
      fallback={DESK_TEXT.asked}
      send={(text) => client.request<{ message?: string }>(`/work/orders/${order.orderId}/ask-sales`, { method: 'POST', body: { text } })}
      onClose={onClose}
      onDone={onDone}
    />
  );
}

export function SendBackDialog({ order, assigneeName, client, onClose, onDone }: { order: Target; assigneeName: string | null; client: ApiClient; onClose: () => void; onDone: (message: string) => void }) {
  return (
    <NoteDialog
      title="Send back"
      subtitle={order.title}
      label={DESK_TEXT.notesLabel}
      empty={DESK_TEXT.notesEmpty}
      button="Send back"
      fallback={`Sent back to ${assigneeName ?? 'the assignee'}.`}
      send={(notes) => client.request<{ message?: string }>(`/work/orders/${order.orderId}/send-back`, { method: 'POST', body: { notes } })}
      onClose={onClose}
      onDone={onDone}
    />
  );
}

/** Add a helper to a project, and remove one. The dialog stays open so the Lead sees the new list. */
export function HelperDialog({
  projectId,
  clientName,
  client,
  onClose,
  title,
  fieldLabel = 'Helper',
}: {
  projectId: string;
  clientName: string;
  client: ApiClient;
  onClose: () => void;
  /** T-335: the Maintenance tab opens the same dialog as "Assign". */
  title?: string;
  fieldLabel?: string;
}) {
  const qc = useQueryClient();
  const key = helpersKey(projectId);
  const list = useQuery({ queryKey: key, queryFn: () => client.request<Helpers>(`/work/projects/${projectId}/helpers`), retry: false, staleTime: 0 });
  const [userId, setUserId] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const members = list.data?.members ?? [];
  // ADR 0142: the pick list grouped by project team (main first); one team shows no heading.
  const sections = teamSections(list.data?.groups, members);
  const add = useMutation({
    mutationFn: (id: string) => client.request<{ message?: string }>(`/work/projects/${projectId}/helpers`, { method: 'POST', body: { userId: id } }),
    onSuccess: (res, id) => {
      setNote(res?.message ?? `${members.find((m) => m.id === id)?.name ?? 'They'} can now see this project.`);
      setUserId('');
      void qc.invalidateQueries({ queryKey: key });
    },
    onError: (e) => setError(deskError(e)),
  });
  const remove = useMutation({
    mutationFn: (id: string) => client.request(`/work/projects/${projectId}/helpers/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      setNote(null);
      void qc.invalidateQueries({ queryKey: key });
    },
    onError: (e) => setError(deskError(e)),
  });
  const busy = add.isPending || remove.isPending;
  return (
    <Dialog title={title ?? `Add a helper to ${clientName}`} onClose={onClose}>
      {list.isError ? (
        <ErrorLine text={deskError(list.error) !== TEXT.unexpected ? deskError(list.error) : TEXT.loadFailed} />
      ) : !list.data ? (
        <p className="text-sm text-ink-2">Loading…</p>
      ) : (
        <form
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            if (!userId) return setError(DESK_TEXT.pickPerson);
            setError(null);
            add.mutate(userId);
          }}
        >
          <p className="mb-3 text-sm text-ink">{DESK_TEXT.helperLine}</p>
          {list.data.helpers.length > 0 && (
            <ul aria-label="Helpers" className="mb-3 divide-y divide-line rounded-lg border border-line">
              {list.data.helpers.map((h) => (
                <li key={h.userId} className="flex items-center justify-between gap-3 px-3 py-2 text-sm text-ink">
                  <span className="min-w-0 break-words">{h.name}</span>
                  <button
                    type="button"
                    className="shrink-0 text-sm text-brand underline underline-offset-4 disabled:opacity-60"
                    disabled={busy}
                    aria-label={`Remove ${h.name}`}
                    onClick={() => {
                      setError(null);
                      remove.mutate(h.userId);
                    }}
                  >
                    Remove
                  </button>
                </li>
              ))}
            </ul>
          )}
          <label htmlFor="desk-helper" className="mb-1.5 block text-sm font-medium">
            {fieldLabel}
          </label>
          <Select
            id="desk-helper"
            value={userId}
            onChange={(e) => {
              setUserId(e.target.value);
              setError(null);
            }}
          >
            <option value="">Pick a person</option>
            {sections.map((sec) => {
              const options = sec.members.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                </option>
              ));
              return sec.heading ? (
                <optgroup key={sec.key} label={sec.heading}>
                  {options}
                </optgroup>
              ) : (
                options
              );
            })}
          </Select>
          {note && (
            <p role="status" className="mt-3 text-sm text-ink-2">
              {note}
            </p>
          )}
          <ErrorLine text={error} />
          <div className="mt-5 flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={onClose}>
              Close
            </Button>
            <Button type="submit" disabled={busy}>
              Add
            </Button>
          </div>
        </form>
      )}
    </Dialog>
  );
}
