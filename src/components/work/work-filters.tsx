'use client';

import { useEffect, useRef, useState } from 'react';
import { ArrowDownUp, ChevronDown, SlidersHorizontal, X } from 'lucide-react';
import { cn } from '@/lib/utils';
import { SORT_LABEL, type FilterChip, type OpenSort, type QuickFilter } from '@/lib/work/quick-filters';
import type { ProfileOption, TeamOption } from '@/lib/work/v2';

type Option = { id: string; name: string; waiting: number };

/** A button that opens a checkbox list. Nothing ticked means All. Flat: a 1 px border, no shadow. */
export function MultiSelect({
  label,
  allLabel,
  options,
  selected,
  onChange,
}: {
  label: string;
  allLabel: string;
  options: Option[];
  selected: string[];
  onChange: (ids: string[]) => void;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const down = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', down);
    document.addEventListener('keydown', key);
    return () => {
      document.removeEventListener('mousedown', down);
      document.removeEventListener('keydown', key);
    };
  }, [open]);
  const names = options.filter((o) => selected.includes(o.id)).map((o) => o.name);
  const toggle = (id: string) => onChange(selected.includes(id) ? selected.filter((x) => x !== id) : [...selected, id]);
  const row = 'flex cursor-pointer items-center gap-2 rounded-md px-2 py-[6px] text-[14px] text-ink hover:bg-subtle';
  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        aria-label={label}
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className="flex h-9 w-full items-center justify-between gap-2 rounded-lg border border-line bg-white px-3 text-left text-[14px] text-ink"
      >
        <span className="truncate">{names.length ? names.join(', ') : allLabel}</span>
        <ChevronDown aria-hidden className={cn('h-4 w-4 shrink-0 text-ink-2', open && 'rotate-180')} />
      </button>
      {open && (
        <div role="group" aria-label={`${label} list`} className="absolute left-0 top-full z-30 mt-1 max-h-64 w-full min-w-[220px] overflow-y-auto rounded-lg border border-line bg-white p-1">
          <label className={row}>
            <input type="checkbox" checked={selected.length === 0} onChange={() => onChange([])} />
            {allLabel}
          </label>
          {options.map((o) => (
            <label key={o.id} className={row}>
              <input type="checkbox" checked={selected.includes(o.id)} onChange={() => toggle(o.id)} />
              {`${o.name} · ${o.waiting}`}
            </label>
          ))}
        </div>
      )}
    </div>
  );
}

export function TeamFilter({ teams, selected, onChange }: { teams: TeamOption[]; selected: string[]; onChange: (ids: string[]) => void }) {
  if (teams.length === 0) return null;
  return (
    <div className="flex flex-col gap-1">
      <MultiSelect label="Teams" allLabel="All teams" options={teams} selected={selected} onChange={onChange} />
      {selected.length > 0 && (
        <p className="text-[12px] text-ink-2">
          {`Filtered: ${selected.length} of ${teams.length} teams · `}
          <button type="button" onClick={() => onChange([])} className="font-semibold underline">
            Clear
          </button>
        </p>
      )}
    </div>
  );
}

export function ProfileFilter({
  profiles,
  selected,
  onChange,
  shown,
  total,
}: {
  profiles: ProfileOption[];
  selected: string[];
  onChange: (ids: string[]) => void;
  /** Rows now shown, and rows in the same view without the profile filter (null while unknown). */
  shown: number | null;
  total: number | null;
}) {
  if (profiles.length === 0) return null;
  const chosen = profiles.filter((p) => selected.includes(p.id));
  return (
    <div className="flex flex-col gap-1">
      <MultiSelect label="Profiles" allLabel="All profiles" options={profiles} selected={selected} onChange={onChange} />
      {chosen.length > 0 && (
        <>
          <div className="flex flex-wrap items-center gap-1">
            {chosen.map((p) => (
              <span key={p.id} className="inline-flex items-center gap-1 rounded-full border border-line bg-white py-[1px] pl-2 pr-1 text-[12px] text-ink">
                {p.name}
                <button type="button" aria-label={`Remove ${p.name}`} onClick={() => onChange(selected.filter((x) => x !== p.id))} className="flex h-4 w-4 items-center justify-center">
                  <X aria-hidden className="h-3 w-3" />
                </button>
              </span>
            ))}
            <button type="button" onClick={() => onChange([])} className="text-[12px] font-semibold text-ink-2 underline">
              Clear
            </button>
          </div>
          {shown !== null && total !== null && (
            <p className="text-[12px] text-ink-2">{`Showing ${shown} of ${total} · ${chosen.length} ${chosen.length === 1 ? 'profile' : 'profiles'}`}</p>
          )}
        </>
      )}
    </div>
  );
}

/** ADR 0044: the one "Filter · n" button of the project sidebar and its popover. */
export function FilterPopover({
  count,
  quickOptions,
  quick,
  onQuick,
  teams,
  teamIds,
  onTeams,
  profiles,
  profileIds,
  onProfiles,
}: {
  count: number;
  /** The quick filters this person may use, in order. */
  quickOptions: { id: QuickFilter; label: string }[];
  quick: QuickFilter[];
  onQuick: (q: QuickFilter) => void;
  teams: TeamOption[];
  teamIds: string[];
  onTeams: (ids: string[]) => void;
  profiles: ProfileOption[];
  profileIds: string[];
  onProfiles: (ids: string[]) => void;
}) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false);
    };
    const key = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', away);
    document.addEventListener('keydown', key);
    return () => {
      document.removeEventListener('mousedown', away);
      document.removeEventListener('keydown', key);
    };
  }, [open]);
  const tick = (ids: string[], id: string) => (ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id]);
  const row = 'flex h-8 cursor-pointer items-center gap-2 rounded-md px-2 text-sm text-ink hover:bg-surface';
  const head = 'px-2 pt-2 pb-1 text-xs font-medium text-ink-2';
  return (
    <div ref={box} className="relative shrink-0">
      <button
        type="button"
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className={cn(
          'inline-flex h-9 items-center gap-1.5 rounded-lg border px-3 text-sm font-medium focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-accent-bar/35',
          count > 0 ? 'border-brand text-brand' : 'border-line text-ink',
        )}
      >
        <SlidersHorizontal aria-hidden className="h-4 w-4" />
        {count > 0 ? `Filter · ${count}` : 'Filter'}
      </button>
      {open && (
        <div role="dialog" aria-label="Filter" className="absolute top-full right-0 z-30 mt-1 max-h-[70vh] w-[280px] overflow-y-auto rounded-lg border border-line bg-paper p-1 shadow-md">
          <fieldset>
            <legend className={head}>Quick filters</legend>
            {quickOptions.map((o) => (
              <label key={o.id} className={row}>
                <input type="checkbox" className="accent-brand" checked={quick.includes(o.id)} onChange={() => onQuick(o.id)} />
                {o.label}
              </label>
            ))}
          </fieldset>
          {teams.length > 1 && (
            <fieldset>
              <legend className={head}>Teams</legend>
              {teams.map((t) => (
                <label key={t.id} className={row}>
                  <input type="checkbox" className="accent-brand" checked={teamIds.includes(t.id)} onChange={() => onTeams(tick(teamIds, t.id))} />
                  <span className="truncate">{t.name}</span>
                </label>
              ))}
            </fieldset>
          )}
          {profiles.length > 0 && (
            <fieldset>
              <legend className={head}>Profiles</legend>
              {profiles.map((p) => (
                <label key={p.id} className={row}>
                  <input type="checkbox" className="accent-brand" checked={profileIds.includes(p.id)} onChange={() => onProfiles(tick(profileIds, p.id))} />
                  <span className="truncate">{p.name}</span>
                </label>
              ))}
            </fieldset>
          )}
        </div>
      )}
    </div>
  );
}

/** Active filters as small removable chips, with "Clear all". */
export function FilterChips({ chips, onClear }: { chips: FilterChip[]; onClear: () => void }) {
  if (chips.length === 0) return null;
  return (
    <div className="flex flex-wrap items-center gap-1.5" aria-label="Active filters">
      {chips.map((c) => (
        <span key={c.key} className="inline-flex h-6 max-w-full items-center gap-1 rounded-full bg-subtle pr-1 pl-2.5 text-xs text-ink">
          <span className="truncate">{c.label}</span>
          <button type="button" aria-label={`Remove ${c.label}`} onClick={c.remove} className="flex h-4 w-4 items-center justify-center rounded-full text-ink-2 hover:bg-line">
            <X aria-hidden className="h-3 w-3" />
          </button>
        </span>
      ))}
      <button type="button" onClick={onClear} className="text-xs font-medium text-ink-2 underline hover:text-ink">
        Clear all
      </button>
    </div>
  );
}

/** The Sort icon button next to Filter: how the waiting projects of the Open tab are ordered. */
export function SortMenu({ value, onChange }: { value: OpenSort; onChange: (v: OpenSort) => void }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false);
    };
    const key = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', away);
    document.addEventListener('keydown', key);
    return () => {
      document.removeEventListener('mousedown', away);
      document.removeEventListener('keydown', key);
    };
  }, [open]);
  return (
    <div ref={box} className="relative shrink-0">
      <button
        type="button"
        aria-label="Sort"
        aria-haspopup="menu"
        aria-expanded={open}
        title={SORT_LABEL[value]}
        onClick={() => setOpen((o) => !o)}
        className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-line text-ink-2 hover:text-ink focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-accent-bar/35"
      >
        <ArrowDownUp aria-hidden className="h-4 w-4" />
      </button>
      {open && (
        <div role="menu" aria-label="Sort" className="absolute top-full right-0 z-30 mt-1 min-w-[200px] rounded-lg border border-line bg-paper p-1 shadow-md">
          {(['latest', 'team'] as const).map((k) => (
            <button
              key={k}
              type="button"
              role="menuitemradio"
              aria-checked={value === k}
              onClick={() => {
                setOpen(false);
                onChange(k);
              }}
              className={cn('flex h-8 w-full items-center rounded-md px-2 text-left text-sm hover:bg-surface', value === k ? 'font-medium text-brand' : 'text-ink')}
            >
              {SORT_LABEL[k]}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
