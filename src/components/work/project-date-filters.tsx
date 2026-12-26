'use client';

import { useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { CalendarDays, X } from 'lucide-react';
import { DayPicker } from 'react-day-picker';
import 'react-day-picker/style.css';
import { api } from '@/lib/api';
import { Input } from '@/components/ui/input';

// T-350 / ADR 0089: the Project and From / To filters above the Issues and Meetings tables.

export type PickedProject = { id: string; label: string; teamName?: string | null };
type Found = { id: string; orderNumber: string | null; clientUserId: string | null; profileName: string | null; teamName?: string | null };

const useDebounced = (value: string, ms = 250) => {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
};

const labelOf = (p: Found) => [p.orderNumber, p.clientUserId, p.profileName].filter(Boolean).join(' · ') || p.id;

/** A small search box over the existing project list; pick one to filter, or clear it. */
export function ProjectFilter({ value, onChange, showTeam = false }: { value: PickedProject | null; onChange: (p: PickedProject | null) => void; /** T-413: the raise popup shows each project's Operation team. */ showTeam?: boolean }) {
  const [q, setQ] = useState('');
  const term = useDebounced(q).trim();
  const found = useQuery({
    queryKey: ['work', 'project-filter', term],
    enabled: term.length > 0 && !value,
    queryFn: () => api.request<Found[]>(`/projects?search=${encodeURIComponent(term)}&limit=8`),
  });
  if (value) {
    return (
      <div className="flex flex-col gap-1">
        <span className="sr-only">Project</span>
        <span className="inline-flex h-11 max-w-full items-center gap-1 rounded-md bg-paper pr-1 pl-3 text-sm text-ink shadow-card">
          <span className="truncate">{value.label}</span>
          <button type="button" aria-label="Clear project" onClick={() => onChange(null)} className="grid h-7 w-7 place-items-center rounded-full hover:bg-subtle">
            <X aria-hidden className="h-3.5 w-3.5" />
          </button>
        </span>
      </div>
    );
  }
  const rows = found.data ?? [];
  return (
    <div className="relative flex flex-col gap-1">
      <label htmlFor="project-filter" className="sr-only">
        Project
      </label>
      <Input id="project-filter" className="h-11" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search Order ID, client or profile" autoComplete="off" />
      {term && rows.length > 0 && (
        <ul role="listbox" aria-label="Projects" className="absolute top-full z-20 mt-1 max-h-60 w-full overflow-auto rounded-xl bg-paper p-1 shadow-md">
          {rows.map((p) => (
            <li key={p.id} role="option" aria-selected={false}>
              <button
                type="button"
                onClick={() => {
                  onChange({ id: p.id, label: labelOf(p), teamName: p.teamName ?? null });
                  setQ('');
                }}
                className="block w-full truncate rounded-lg px-3 py-2 text-left text-sm text-ink hover:bg-subtle"
              >
                {labelOf(p)}
                {showTeam && <span className="block truncate text-xs text-ink-2">{p.teamName ? `Operation team: ${p.teamName}` : 'No Operation team yet'}</span>}
              </button>
            </li>
          ))}
        </ul>
      )}
      {term && found.isSuccess && rows.length === 0 && <p className="absolute top-full mt-1 text-xs text-ink-2">No project matches.</p>}
    </div>
  );
}

const pad = (n: number) => String(n).padStart(2, '0');
const toIso = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const fromIso = (s: string) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : undefined;
};
const short = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short' });
const full = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });

/** "Any date", "1 Dec – 31 Dec 2026", "From 1 Dec 2026" or "Until 31 Dec 2026". */
export const rangeLabel = (from: string, to: string) => {
  const a = fromIso(from);
  const b = fromIso(to);
  if (a && b) return `${a.getFullYear() === b.getFullYear() ? short.format(a) : full.format(a)} – ${full.format(b)}`;
  if (a) return `From ${full.format(a)}`;
  if (b) return `Until ${full.format(b)}`;
  return 'Any date';
};

const useWide = () => {
  const [wide, setWide] = useState(false);
  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(min-width: 720px)');
    const sync = () => setWide(mq.matches);
    sync();
    mq.addEventListener('change', sync);
    return () => mq.removeEventListener('change', sync);
  }, []);
  return wide;
};

/** From and To (inclusive days) as YYYY-MM-DD strings; empty means open-ended. One pill opens a range calendar. */
export function DateRangeFilter({ from, to, onChange }: { from: string; to: string; onChange: (from: string, to: string) => void }) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const wide = useWide();
  useEffect(() => {
    if (!open) return;
    const down = (e: MouseEvent) => {
      if (root.current && !root.current.contains(e.target as Node)) setOpen(false);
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

  const a = fromIso(from);
  const b = fromIso(to);
  const set = (x: Date | undefined, y: Date | undefined) => onChange(x ? toIso(x) : '', y ? toIso(y) : '');
  const today = () => new Date(new Date().getFullYear(), new Date().getMonth(), new Date().getDate());
  const presets: { label: string; run: () => void }[] = [
    { label: 'Today', run: () => set(today(), today()) },
    {
      label: 'Last 7 days',
      run: () => {
        const t = today();
        set(new Date(t.getFullYear(), t.getMonth(), t.getDate() - 6), t);
      },
    },
    {
      label: 'This month',
      run: () => {
        const t = today();
        set(new Date(t.getFullYear(), t.getMonth(), 1), new Date(t.getFullYear(), t.getMonth() + 1, 0));
      },
    },
    { label: 'Clear', run: () => set(undefined, undefined) },
  ];

  return (
    <div ref={root} className="relative flex flex-col gap-1">
      <button
        type="button"
        aria-label="Date range"
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className="inline-flex h-11 items-center gap-2 rounded-md bg-paper px-4 text-sm text-ink shadow-card hover:bg-surface-2 focus-visible:ring-[3px] focus-visible:ring-accent-bar/35 focus-visible:outline-none"
      >
        <CalendarDays aria-hidden className="h-4 w-4 text-ink-2" />
        <span data-testid="range-label">{rangeLabel(from, to)}</span>
      </button>
      {open && (
        <div role="dialog" aria-label="Choose dates" className="absolute top-full left-0 z-30 mt-1 w-max max-w-[calc(100vw-2rem)] rounded-2xl bg-paper p-3 shadow-md">
          <div className="mb-2 flex flex-wrap gap-2">
            {presets.map((p) => (
              <button key={p.label} type="button" onClick={p.run} className="h-9 rounded-md bg-brand-soft px-3 text-sm font-semibold text-brand-2 hover:bg-[color-mix(in_srgb,var(--chip-done-bg)_82%,var(--primary))]">
                {p.label}
              </button>
            ))}
          </div>
          <DayPicker
            className="portal-rdp"
            mode="range"
            numberOfMonths={wide ? 2 : 1}
            defaultMonth={a ?? b ?? new Date()}
            selected={a || b ? { from: a, to: b } : undefined}
            onSelect={(r) => set(r?.from, r?.to)}
          />
        </div>
      )}
    </div>
  );
}
