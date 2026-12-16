'use client';

// ADR 0098: the Super Admin's two team filters, one per side, each sub-department → team. The server joins the teams
// of a side with OR and the two sides with AND.
import { useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { useAccess } from '@/lib/auth/access';
import { sideOfUnit, useOrgTree, type OrgUnitNode } from '@/lib/org/org';

export type FilterSide = 'OPERATION' | 'SALES';
export type TeamGroup = { id: string; name: string; teams: { id: string; name: string }[] };

const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name);

/** The active teams of one side, grouped by sub-department. Teams directly under the department come last, under its name. */
export function teamGroups(units: OrgUnitNode[], side: FilterSide): TeamGroup[] {
  const byId = new Map(units.map((u) => [u.id, u]));
  const groups = new Map<string, TeamGroup>();
  for (const t of units) {
    if (t.type !== 'TEAM' || !t.isActive || sideOfUnit(units, t.id) !== side) continue;
    const parent = t.parentId ? byId.get(t.parentId) : undefined;
    const id = parent?.id ?? side;
    const g = groups.get(id) ?? { id, name: parent?.type === 'SERVICE_LINE' ? parent.name : 'No sub-department', teams: [] };
    g.teams.push({ id: t.id, name: t.name });
    groups.set(id, g);
  }
  const all = [...groups.values()].map((g) => ({ ...g, teams: g.teams.sort(byName) }));
  return all.sort((a, b) => Number(a.name === 'No sub-department') - Number(b.name === 'No sub-department') || byName(a, b));
}

const ids = (v: string | null | undefined) => (v ?? '').split(',').filter(Boolean);

/**
 * `on` is true for the Super Admin only; everyone else keeps the old filter. `?ops=` and `?sales=` (comma-separated team
 * ids) start the page filtered, so a dashboard number opens its own list.
 */
export function useSideFilters(initial: { ops?: string | null; sales?: string | null } = {}) {
  const access = useAccess();
  const params = useSearchParams();
  const on = access.data?.systemRole === 'SUPER_ADMIN';
  const [ops, setOps] = useState<string[]>(() => ids(params?.get('ops') ?? initial.ops));
  const [sales, setSales] = useState<string[]>(() => ids(params?.get('sales') ?? initial.sales));
  const key = on ? `${ops.join(',')}|${sales.join(',')}` : '';
  const apply = (sp: URLSearchParams) => {
    if (on && ops.length) sp.set('opsTeamIds', ops.join(','));
    if (on && sales.length) sp.set('salesTeamIds', sales.join(','));
    return sp;
  };
  return { on, ready: !access.isPending, ops, sales, setOps, setSales, key, apply, active: on && ops.length + sales.length > 0 };
}
export type SideFilterState = ReturnType<typeof useSideFilters>;

export const useTeamGroups = (side: FilterSide): TeamGroup[] => teamGroups(useOrgTree().data?.units ?? [], side);
