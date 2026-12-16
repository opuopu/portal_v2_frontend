'use client';

import { useEffect, useRef, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { useOrgTree } from '@/lib/org/org';
import { cn } from '@/lib/utils';
import { useTeamGroups, type FilterSide, type SideFilterState, type TeamGroup } from '@/lib/work/side-filters';

const NAME: Record<FilterSide, string> = { OPERATION: 'Operation', SALES: 'Sales' };

/** What the closed button says: "All", one team, a whole sub-department, or a count. */
export function pickedText(groups: TeamGroup[], picked: string[]): string {
  if (picked.length === 0) return 'All teams';
  const whole = groups.find((g) => g.teams.length === picked.length && g.teams.every((t) => picked.includes(t.id)));
  if (whole && whole.teams.length > 1) return whole.name;
  if (picked.length === 1) return groups.flatMap((g) => g.teams).find((t) => t.id === picked[0])?.name ?? 'One team';
  return `${picked.length} teams`;
}

/** One side's filter: a checkbox list of sub-departments with their teams. Ticking a sub-department ticks all its teams. */
export function SideTeamFilter({ side, picked, onChange }: { side: FilterSide; picked: string[]; onChange: (ids: string[]) => void }) {
  const groups = useTeamGroups(side);
  const loading = useOrgTree().isPending;
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const down = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    const key = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', down);
    document.addEventListener('keydown', key);
    return () => {
      document.removeEventListener('mousedown', down);
      document.removeEventListener('keydown', key);
    };
  }, [open]);

  const name = NAME[side];
  const search = q.trim().toLowerCase();
  const shown = groups
    .map((g) => (!search || g.name.toLowerCase().includes(search) ? g : { ...g, teams: g.teams.filter((t) => t.name.toLowerCase().includes(search)) }))
    .filter((g) => g.teams.length > 0);
  const toggle = (id: string) => onChange(picked.includes(id) ? picked.filter((x) => x !== id) : [...picked, id]);
  const toggleGroup = (g: TeamGroup, on: boolean) => {
    const own = g.teams.map((t) => t.id);
    onChange(on ? [...new Set([...picked, ...own])] : picked.filter((x) => !own.includes(x)));
  };
  const row = 'flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 text-[14px] text-ink hover:bg-surface-2';

  return (
    <div ref={ref} className="relative w-full sm:w-56">
      <button
        type="button"
        aria-label={`${name} teams`}
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className="flex h-9 w-full items-center gap-2 rounded-full bg-paper px-3.5 text-left text-[13px] shadow-card hover:bg-surface-2 focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-accent-bar/35"
      >
        <span className="text-ink-2">{name}</span>
        <span className={cn('min-w-0 flex-1 truncate font-medium', picked.length ? 'text-brand' : 'text-ink')}>{pickedText(groups, picked)}</span>
        <ChevronDown aria-hidden className={cn('h-4 w-4 shrink-0 text-ink-2', open && 'rotate-180')} />
      </button>
      {open && (
        <div role="group" aria-label={`${name} team list`} className="absolute left-0 top-full z-30 mt-1.5 max-h-80 w-full min-w-[260px] overflow-y-auto rounded-xl bg-paper p-1.5 shadow-md">
          <input
            type="search"
            aria-label={`Find ${name} team`}
            placeholder="Find a team"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            className="mb-1 h-8 w-full rounded-lg border border-line bg-paper px-2.5 text-[13px] text-ink focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-accent-bar/35"
          />
          <label className={row}>
            <input type="checkbox" checked={picked.length === 0} onChange={() => onChange([])} />
            All teams
          </label>
          {shown.map((g) => {
            const all = g.teams.every((t) => picked.includes(t.id));
            return (
              <div key={g.id} role="group" aria-label={g.name} className="mt-1 border-t border-line pt-1">
                <label className={cn(row, 'font-semibold')}>
                  <input
                    type="checkbox"
                    checked={all}
                    ref={(el) => {
                      if (el) el.indeterminate = !all && g.teams.some((t) => picked.includes(t.id));
                    }}
                    onChange={() => toggleGroup(g, !all)}
                  />
                  {g.name}
                </label>
                {g.teams.map((t) => (
                  <label key={t.id} className={cn(row, 'pl-7')}>
                    <input type="checkbox" checked={picked.includes(t.id)} onChange={() => toggle(t.id)} />
                    {t.name}
                  </label>
                ))}
              </div>
            );
          })}
          {shown.length === 0 && <p className="px-2 py-3 text-[13px] text-ink-2">{loading ? 'Loading teams…' : 'No team matches.'}</p>}
        </div>
      )}
    </div>
  );
}

/** ADR 0098: the Operation and Sales filters side by side. They work alone or together. */
export function SideFilters({ state, onChange }: { state: SideFilterState; onChange?: () => void }) {
  const set = (fn: (ids: string[]) => void) => (next: string[]) => {
    fn(next);
    onChange?.();
  };
  return (
    <div role="group" aria-label="Team filters" className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
      <SideTeamFilter side="OPERATION" picked={state.ops} onChange={set(state.setOps)} />
      <SideTeamFilter side="SALES" picked={state.sales} onChange={set(state.setSales)} />
      {state.active && (
        <button
          type="button"
          onClick={() => {
            state.setOps([]);
            state.setSales([]);
            onChange?.();
          }}
          className="h-9 px-1 text-[13px] font-medium text-ink-2 underline underline-offset-2 hover:text-ink"
        >
          Clear teams
        </button>
      )}
    </div>
  );
}
