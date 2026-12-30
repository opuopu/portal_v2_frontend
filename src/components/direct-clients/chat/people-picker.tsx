'use client';

import { useEffect, useRef, useState } from 'react';
import { ChevronDown, Lock, Plus, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Chip } from '@/components/ui/display';
import { ErrorState, Skeleton } from '@/components/ui/feedback';
import { Input } from '@/components/ui/input';
import { usePeopleOptions, type OptionsQuery } from '@/lib/direct-clients/people-panel-api';
import { changedSince, key, nameOf, type Catalog, type Kind, type OptionGroup, type Sel } from '@/lib/direct-clients/people-panel-state';
import { cn } from '@/lib/utils';

/** The search text, sent to the server a quarter second after typing stops. */
function useDebounced(value: string, ms = 250): string {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

export function LockNote({ children }: { children: React.ReactNode }) {
  return (
    <p className="flex items-start gap-1 text-xs text-ink-2">
      <Lock aria-hidden className="mt-0.5 h-3 w-3 shrink-0" />
      <span>{children}</span>
    </p>
  );
}

export function Step({ n, label, children }: { n: number; label: string; children: React.ReactNode }) {
  return (
    <div className="space-y-2">
      <p className="flex items-center gap-2 text-sm text-ink-2">
        <span aria-hidden className="grid h-5 w-5 shrink-0 place-items-center rounded-full bg-brand-soft text-xs font-semibold text-brand-2">
          {n}
        </span>
        {label}
      </p>
      {children}
    </div>
  );
}

export type PickerMode = 'edit' | 'read' | 'disabled';

type PickerProps = {
  clientId: string;
  kind: Kind;
  label: string;
  mode: PickerMode;
  /** Shown in the box when nothing is chosen, or why it is disabled. */
  placeholder: string;
  lockText?: string;
  sel: Sel;
  saved: Sel;
  catalog: Catalog;
  query: OptionsQuery;
  single?: boolean;
  /** Member lists: a "Select all" per team. */
  selectAll?: boolean;
  open: boolean;
  snapshot: Sel | null;
  onOpen: () => void;
  onCancel: () => void;
  onDone: () => void;
  onToggle: (id: string) => void;
  onSelectAll: (ids: string[]) => void;
  onRemove: (id: string) => void;
  onOptions: (kind: Kind, groups: OptionGroup[]) => void;
};

/** A field of chips that opens a searchable, grouped list with Cancel and Done. */
export function Picker(p: PickerProps) {
  const box = useRef<HTMLDivElement>(null);
  const [q, setQ] = useState('');
  const search = useDebounced(q.trim());
  const opts = usePeopleOptions(p.clientId, { ...p.query, q: search || undefined }, p.open);
  const { onOptions, onDone, onCancel, kind } = p;

  useEffect(() => {
    if (opts.data) onOptions(kind, opts.data.groups);
  }, [opts.data, onOptions, kind]);

  // Click outside keeps the changes; Esc undoes them.
  useEffect(() => {
    if (!p.open) return;
    const down = (e: MouseEvent) => {
      const t = e.target as Node | null;
      if (t && box.current && !box.current.contains(t) && !(t instanceof Element && t.closest('[role="dialog"]'))) onDone();
    };
    const keyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onCancel();
      }
    };
    document.addEventListener('mousedown', down);
    document.addEventListener('keydown', keyDown);
    return () => {
      document.removeEventListener('mousedown', down);
      document.removeEventListener('keydown', keyDown);
    };
  }, [p.open, onDone, onCancel]);

  // An open list can reach below the panel's fold: bring it, with Cancel and Done, into view.
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (p.open) list.current?.scrollIntoView?.({ block: 'nearest' });
  }, [p.open, opts.data]);

  const openIt = () => {
    setQ('');
    p.onOpen();
  };

  const chosen = p.sel[p.kind];
  const editable = p.mode === 'edit';
  const changed = p.snapshot ? changedSince(p.snapshot, p.sel, p.kind) : '';

  return (
    <div ref={box} className="relative space-y-1">
      <div
        className={cn(
          'flex min-h-11 w-full items-center gap-2 rounded-md border border-line px-2 py-1.5',
          editable ? 'cursor-pointer bg-paper' : 'bg-surface',
          p.mode === 'disabled' && 'opacity-60',
          p.open && 'border-brand',
        )}
        onClick={(e) => {
          if (editable && !(e.target as Element).closest('button[aria-label^="Remove"]')) (p.open ? p.onDone : openIt)();
        }}
      >
        <div className="flex min-w-0 flex-1 flex-wrap gap-1.5">
          {chosen.length === 0 && <span className="px-1 text-sm text-ink-3">{p.placeholder}</span>}
          {chosen.map((id) => {
            const locked = !!p.catalog.locked[key(p.kind, id)];
            const inactive = !!p.catalog.inactive[key(p.kind, id)];
            const isNew = !p.saved[p.kind].includes(id);
            const name = nameOf(p.catalog, p.kind, id);
            return (
              <span key={id} className={cn('inline-flex h-7 max-w-full items-center gap-1 rounded-sm px-2 text-[13px] font-medium', editable && !locked ? 'bg-chip-done-bg text-chip-done-ink' : 'bg-subtle text-ink-2', inactive && 'opacity-60')}>
                {locked && <Lock aria-label="Locked" className="h-3 w-3 shrink-0" />}
                <span className="truncate">
                  {name}
                  {inactive && ' · Inactive'}
                  {isNew && <span className="sr-only"> (new)</span>}
                </span>
                {editable && !locked && (
                  <button type="button" aria-label={`Remove ${name}`} className="-mr-1 grid h-5 w-5 shrink-0 place-items-center rounded-full hover:bg-ink/10" onClick={() => p.onRemove(id)}>
                    <X aria-hidden className="h-3 w-3" />
                  </button>
                )}
              </span>
            );
          })}
        </div>
        {editable && (
          <button type="button" aria-label={`Choose ${p.label}`} aria-expanded={p.open} className="grid h-8 w-8 shrink-0 place-items-center rounded-md text-ink-2 hover:bg-subtle" onClick={(e) => {
            e.stopPropagation();
            (p.open ? p.onDone : openIt)();
          }}>
            <ChevronDown aria-hidden className={cn('h-4 w-4 transition-transform duration-150', p.open && 'rotate-180')} />
          </button>
        )}
      </div>
      {p.lockText && <LockNote>{p.lockText}</LockNote>}

      {p.open && (
        <div ref={list} role="listbox" aria-multiselectable={!p.single} aria-label={p.label} className="absolute inset-x-0 top-full z-20 mt-1 flex max-h-[min(420px,60dvh)] flex-col overflow-hidden rounded-lg border border-line bg-paper shadow-md">
          <div className="p-2">
            <Input autoFocus aria-label={`Search ${p.label}`} placeholder="Search…" value={q} onChange={(e) => setQ(e.target.value)} />
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto pb-1">
            {opts.isError ? (
              <div className="p-2">
                <ErrorState text="Could not load the list." onRetry={() => void opts.refetch()} />
              </div>
            ) : !opts.data ? (
              <div role="status" aria-label="Loading" className="space-y-2 p-2">
                <Skeleton className="h-10 w-full" />
                <Skeleton className="h-10 w-full" />
              </div>
            ) : opts.data.groups.every((g) => g.items.length === 0) ? (
              <p className="px-3 py-3 text-sm text-ink-2">{search ? 'Nobody found. Try another name.' : 'Nothing to choose here.'}</p>
            ) : (
              opts.data.groups.map((g) => {
                const pickable = g.items.filter((it) => !it.auto && !it.locked).map((it) => it.id);
                return (
                  <div key={g.id} role="group" aria-label={g.title}>
                    <div className="flex items-center justify-between gap-2 px-3 pt-2 pb-1">
                      <p className="text-xs font-semibold text-ink-2">{g.title}</p>
                      {p.selectAll && pickable.length > 0 && (
                        <button type="button" className="min-h-8 px-1 text-xs font-medium text-link hover:text-brand-2" onClick={() => p.onSelectAll(pickable)}>
                          Select all
                        </button>
                      )}
                    </div>
                    {g.items.map((it) => {
                      const checked = it.auto || chosen.includes(it.id);
                      const disabled = it.auto || it.locked;
                      return (
                        <label key={it.id} className={cn('flex min-h-11 items-center gap-3 px-3 py-1.5 text-sm', disabled ? 'text-ink-2' : 'cursor-pointer hover:bg-surface')}>
                          <input type="checkbox" className="h-4 w-4 shrink-0 accent-brand" checked={checked} disabled={disabled} onChange={() => p.onToggle(it.id)} />
                          <span className="min-w-0 flex-1">
                            <span className="block [overflow-wrap:anywhere]">{it.name}</span>
                            {it.sub && <span className="block text-xs text-ink-2">{it.sub}</span>}
                          </span>
                          {it.auto && <Chip>Auto</Chip>}
                          {it.locked && !it.auto && <Lock aria-label="Locked" className="h-3.5 w-3.5 shrink-0" />}
                        </label>
                      );
                    })}
                  </div>
                );
              })
            )}
          </div>
          <div className="flex items-center gap-2 border-t border-line bg-surface px-3 py-2">
            <p className="min-w-0 flex-1 text-xs text-ink-2">{changed ? `Changed here: ${changed}` : 'Tick to add, untick to remove'}</p>
            <Button type="button" size="sm" variant="outline" onClick={p.onCancel}>
              Cancel
            </Button>
            <Button type="button" size="sm" onClick={p.onDone}>
              Done
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}

/** "Add someone from another team": a search that adds the person as a member of this chat. */
export function OtherTeamAdder({ clientId, query, taken, onAdd, onOptions }: { clientId: string; query: OptionsQuery; taken: Set<string>; onAdd: (id: string) => void; onOptions: (kind: Kind, groups: OptionGroup[]) => void }) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const search = useDebounced(q.trim());
  const opts = usePeopleOptions(clientId, { ...query, q: search || undefined }, open);
  useEffect(() => {
    if (opts.data) onOptions('others', opts.data.groups);
  }, [opts.data, onOptions]);

  if (!open) {
    return (
      <Button type="button" variant="ghost" className="h-auto min-h-10 max-w-full px-2 text-left whitespace-normal" onClick={() => setOpen(true)}>
        <Plus aria-hidden className="h-4 w-4" />
        Add someone from another team
      </Button>
    );
  }
  const found = (opts.data?.groups ?? []).flatMap((g) => g.items.map((it) => ({ ...it, team: g.title }))).filter((it) => !taken.has(it.id) && !it.locked);
  return (
    <div className="space-y-2 rounded-lg border border-line p-2">
      <div className="flex gap-2">
        <Input autoFocus aria-label="Search people from another team" placeholder="Search by name" value={q} onChange={(e) => setQ(e.target.value)} />
        <Button type="button" variant="outline" onClick={() => setOpen(false)}>
          Close
        </Button>
      </div>
      {opts.isError ? (
        <ErrorState text="Could not search." onRetry={() => void opts.refetch()} />
      ) : !opts.data ? (
        <Skeleton className="h-10 w-full" />
      ) : found.length === 0 ? (
        <p className="px-2 py-2 text-sm text-ink-2">Nobody found. Try another name.</p>
      ) : (
        <ul className="max-h-48 overflow-y-auto">
          {found.map((it) => (
            <li key={it.id}>
              <button type="button" className="flex min-h-10 w-full items-center justify-between gap-2 rounded-md px-2 text-left text-sm hover:bg-surface-2" onClick={() => onAdd(it.id)}>
                <span>{it.name}</span>
                <span className="text-xs text-ink-2">{it.sub || it.team}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
