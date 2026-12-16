'use client';

import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { ChevronDown, Search } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';
import { sideOfUnit, useClosedUnits, type OrgMember, type OrgTreeData, type OrgUnitNode } from '@/lib/org/org';
import { ExcelExport, build, leadName, memberHit, people, subMatch, treeStats, unitHit, type Kid } from './org-chart';
import { ClosedUnits } from './unit-actions';
import { UnitPanel } from './unit-panel';

type Row = { key: string; n: Kid; depth: number; member?: OrgMember };

/** The picker's rows in reading order: each department, then its sub-departments and teams, indented. */
function pickerRows(tops: Kid[], q: string): Row[] {
  const rows: Row[] = [];
  const walk = (n: Kid, depth: number, shown: boolean) => {
    const hit = unitHit(n, q);
    // While searching, only the units that match, sit under a match, or hold a match stay in the list.
    if (q && !shown && !hit && !subMatch(n, q)) return;
    rows.push({ key: n.id, n, depth });
    if (q) for (const m of n.members.filter((x) => memberHit(x, q))) rows.push({ key: `${n.id}:${m.membershipId}`, n, depth: depth + 1, member: m });
    for (const k of n.kids) walk(k, depth + 1, shown || hit);
  };
  for (const t of tops) walk(t, 0, false);
  return rows;
}

/** One searchable list of every unit the caller sees, grouped by department. Searching also finds people. */
function UnitPicker({
  tops,
  unit,
  trail,
  onSelect,
}: {
  tops: Kid[];
  unit?: OrgUnitNode;
  trail: string[];
  onSelect: (unitId: string, membershipId?: string) => void;
}) {
  const id = useId();
  const box = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [at, setAt] = useState(0);
  const q = query.trim().toLowerCase();
  const rows = useMemo(() => pickerRows(tops, q), [tops, q]);

  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => {
      if (box.current && !box.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', away);
    return () => document.removeEventListener('mousedown', away);
  }, [open]);
  useEffect(() => {
    if (open) document.getElementById(`${id}-${at}`)?.scrollIntoView?.({ block: 'nearest' });
  }, [open, at, id]);

  const show = () => {
    setQuery('');
    setAt(Math.max(0, pickerRows(tops, '').findIndex((r) => r.n.id === unit?.id)));
    setOpen(true);
  };
  const close = () => {
    setOpen(false);
    trigger.current?.focus();
  };
  const pick = (r: Row) => {
    onSelect(r.n.id, r.member?.membershipId);
    close();
  };
  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (rows.length > 0) setAt((i) => (i + (e.key === 'ArrowDown' ? 1 : rows.length - 1)) % rows.length);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (rows[at]) pick(rows[at]);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      close();
    }
  };

  return (
    <div ref={box} className="relative w-full max-w-xl">
      <button
        ref={trigger}
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={`Unit: ${unit?.name ?? 'none'}. Change unit`}
        onClick={() => (open ? setOpen(false) : show())}
        className="flex min-h-10 w-full items-center justify-between gap-3 rounded-lg bg-paper shadow-card px-3 py-1.5 text-left text-[14px] text-ink hover:bg-surface focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-accent-bar/35"
      >
        <span className="min-w-0">
          <span className="block truncate font-medium">{unit?.name ?? 'Choose a unit'}</span>
          {trail.length > 0 && <span className="block truncate text-[12px] text-ink-3">{trail.join(' / ')}</span>}
        </span>
        <ChevronDown aria-hidden className="h-4 w-4 shrink-0 text-icon" />
      </button>
      {open && (
        <div className="absolute top-full left-0 z-20 mt-1 w-full space-y-2 rounded-xl bg-paper shadow-card p-2">
          <div className="relative">
            <Search aria-hidden className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-icon" />
            <Input
              autoFocus
              type="search"
              role="combobox"
              aria-expanded
              aria-controls={`${id}-list`}
              aria-activedescendant={rows[at] ? `${id}-${at}` : undefined}
              aria-autocomplete="list"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setAt(0);
              }}
              onKeyDown={onKey}
              placeholder="Find a team or person"
              aria-label="Find a team or person"
              autoComplete="off"
              className="pl-9"
            />
          </div>
          {rows.length === 0 ? (
            <p className="px-2 py-3 text-[13px] text-ink-2">No team or person matches.</p>
          ) : (
            <ul id={`${id}-list`} role="listbox" aria-label="Departments and teams" className="max-h-80 overflow-y-auto">
              {rows.map((r, i) => {
                const on = !r.member && r.n.id === unit?.id;
                const lead = r.member ? null : leadName(r.n);
                const count = people(r.n);
                return (
                  <li
                    key={r.key}
                    id={`${id}-${i}`}
                    role="option"
                    aria-selected={on}
                    onMouseDown={(e) => e.preventDefault()}
                    onMouseEnter={() => setAt(i)}
                    onClick={() => pick(r)}
                    className={cn(
                      'flex min-h-9 cursor-pointer items-baseline justify-between gap-3 rounded-lg py-1.5 pr-2.5 text-[14px]',
                      on ? 'text-brand' : r.member ? 'text-ink-2' : 'text-ink',
                      i === at && (on ? 'bg-brand-soft' : 'bg-surface'),
                      r.depth === 0 && !r.member && i > 0 && 'mt-1',
                    )}
                    style={{ paddingLeft: 10 + r.depth * 16 }}
                  >
                    {r.member ? (
                      <span className="min-w-0 truncate text-[13px]">
                        {r.member.name}
                        {r.member.employeeId && <span className="tabular-nums text-xs text-ink-3"> {r.member.employeeId}</span>}
                      </span>
                    ) : (
                      <>
                        <span className={cn('min-w-0 truncate', r.n.type === 'DEPARTMENT' && 'font-semibold')}>{r.n.name}</span>
                        <span className={cn('shrink-0 text-[12px] tabular-nums', on ? 'text-brand' : 'text-ink-3')}>
                          {lead ? `${lead} · ` : ''}
                          {count} {count === 1 ? 'member' : 'members'}
                        </span>
                      </>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}

/** ADR 0099: the Super Admin's tree on a wide screen: every unit in view at once, with a search that also finds people. */
function UnitTree({ tops, unit, onSelect }: { tops: Kid[]; unit?: OrgUnitNode; onSelect: (unitId: string, membershipId?: string) => void }) {
  const [query, setQuery] = useState('');
  const q = query.trim().toLowerCase();
  const rows = useMemo(() => pickerRows(tops, q), [tops, q]);
  return (
    <nav aria-label="Structure" className="sticky top-4 space-y-2 rounded-xl bg-paper p-2 shadow-card">
      <div className="relative">
        <Search aria-hidden className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-icon" />
        <Input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Find a team or person" aria-label="Search the structure" autoComplete="off" className="pl-9" />
      </div>
      {rows.length === 0 && <p className="px-2 py-3 text-[13px] text-ink-2">No team or person matches.</p>}
      <ul className="max-h-[calc(100vh-180px)] overflow-y-auto">
        {rows.map((r) => {
          const on = !r.member && r.n.id === unit?.id;
          return (
            <li key={r.key} className={cn(r.depth === 0 && !r.member && 'mt-2 first:mt-0')}>
              <button
                type="button"
                aria-current={on ? 'true' : undefined}
                onClick={() => onSelect(r.n.id, r.member?.membershipId)}
                style={{ paddingLeft: 10 + r.depth * 14 }}
                className={cn(
                  'flex min-h-8 w-full items-baseline justify-between gap-2 rounded-lg py-1.5 pr-2.5 text-left text-[13px] focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-accent-bar/35',
                  on ? 'bg-brand-soft font-medium text-brand' : r.member ? 'text-ink-2 hover:bg-surface' : 'text-ink hover:bg-surface',
                )}
              >
                <span className={cn('min-w-0 truncate', !r.member && r.n.type === 'DEPARTMENT' && 'font-semibold')}>{r.member ? r.member.name : r.n.name}</span>
                {!r.member && <span className={cn('shrink-0 text-[12px] font-normal tabular-nums', on ? 'text-brand' : 'text-ink-3')}>{people(r.n)}</span>}
              </button>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

/** ADR 0099: the units a team may move under: its own department's open sub-departments, and Sales or BDT itself. */
export function movePlaces(units: OrgUnitNode[], team: OrgUnitNode): { id: string; name: string }[] {
  const by = new Map(units.map((u) => [u.id, u]));
  const deptOf = (u: OrgUnitNode | undefined): OrgUnitNode | undefined => (!u || u.type === 'DEPARTMENT' ? u : deptOf(by.get(u.parentId ?? '')));
  const dept = deptOf(team);
  if (team.type !== 'TEAM' || !dept) return [];
  return units
    .filter((u) => u.isActive && u.id !== team.parentId && ((u.type === 'SERVICE_LINE' && deptOf(u)?.id === dept.id) || (u.id === dept.id && dept.departmentKind !== 'OPERATION')))
    .map((u) => ({ id: u.id, name: u.type === 'DEPARTMENT' ? `${u.name} (no sub-department)` : u.name }));
}

/**
 * The Structure tab: one unit picker on top, then the selected unit at full width.
 * Someone who sees a single unit, such as a Team Lead, gets no picker and lands on their team.
 */
export function TeamStructure({ data, initialUnit }: { data: OrgTreeData; /** T-322: open on this unit (?unit=). */ initialUnit?: string }) {
  const { units, me, superAdmins } = data;
  const roots = useMemo(() => build(units), [units]);
  const active = useMemo(() => units.filter((u) => u.isActive), [units]);
  // The picker starts from every unit whose parent is outside the caller's view, so nothing visible is left out.
  const tops = useMemo(() => {
    const kid = (u: OrgUnitNode): Kid => ({
      ...u,
      kids: active
        .filter((k) => k.parentId === u.id)
        .sort((a, b) => a.name.localeCompare(b.name))
        .map(kid),
    });
    return active
      .filter((u) => !active.some((p) => p.id === u.parentId))
      .sort((a, b) => a.name.localeCompare(b.name))
      .map(kid);
  }, [active]);
  const [sel, setSel] = useState<{ unitId: string; membershipId: string | null } | null>(initialUnit ? { unitId: initialUnit, membershipId: null } : null);

  // Until something is picked: the first team the caller leads or manages, else the top of their view.
  const fallback = active.find((u) => u.type === 'TEAM' && (u.canManage || u.canChangeLead)) ?? roots[0] ?? tops[0];
  const unit: OrgUnitNode | undefined = active.find((u) => u.id === sel?.unitId) ?? fallback;
  const trail: string[] = [];
  let above = unit ? active.find((u) => u.id === unit.parentId) : undefined;
  while (above) {
    trail.unshift(above.name);
    const next = above.parentId;
    above = active.find((u) => u.id === next);
  }

  const select = (unitId: string, membershipId?: string) => setSel({ unitId, membershipId: membershipId ?? null });
  const showPicker = active.length > 1;
  const admin = me?.systemRole === 'SUPER_ADMIN';
  const closed = useClosedUnits(admin);
  const admins = superAdmins && superAdmins.length > 0 ? `Super Admin: ${superAdmins.map((a) => a.name).join(', ')}` : '';

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <p className="text-[13px] tabular-nums text-ink-3 sm:ml-auto">{treeStats(roots)}</p>
        <ExcelExport units={units} superAdmins={superAdmins} />
      </div>

      {(
        <div className={cn('space-y-4', admin && showPicker && 'lg:grid lg:grid-cols-[280px_minmax(0,1fr)] lg:items-start lg:gap-5 lg:space-y-0')}>
          {admin && showPicker && (
            <div className="hidden lg:block">
              <UnitTree tops={tops} unit={unit} onSelect={select} />
            </div>
          )}
          {showPicker && (
            <div className={cn(admin && 'lg:hidden', 'flex flex-wrap items-center gap-x-4 gap-y-1')}>
              <UnitPicker tops={tops} unit={unit} trail={trail} onSelect={select} />
              {admins && <p className="min-w-0 truncate text-[12px] text-ink-3">{admins}</p>}
            </div>
          )}
          {unit && (
            <UnitPanel
              key={unit.id}
              unit={unit}
              me={me}
              focusMember={sel?.unitId === unit.id ? sel.membershipId : null}
              trail={trail}
              places={movePlaces(active, unit)}
              side={unit.side ?? sideOfUnit(active, unit.id)}
              otherTeams={active.filter((t) => t.type === 'TEAM' && t.id !== unit.id && t.canRemoveMembers)}
            />
          )}
        </div>
      )}
      {admin && <ClosedUnits units={closed.data ?? []} />}
    </div>
  );
}
