'use client';

import type { OrgMe, OrgUnitNode } from '@/lib/org/org';
import { UnitPanel } from './unit-panel';

/** One unit as a card. The same panel the Team page shows for the selected unit. */
export function UnitCard({ unit, me, otherTeams = [] }: { unit: OrgUnitNode; me: OrgMe; otherTeams?: OrgUnitNode[] }) {
  return <UnitPanel unit={unit} me={me} otherTeams={otherTeams} />;
}

/** Departments, service lines and teams, each as a card, nested under its parent. */
export function OrgTree({
  units,
  me,
  parentId = null,
  depth = 0,
}: {
  units: OrgUnitNode[];
  me: OrgMe;
  parentId?: string | null;
  depth?: number;
}) {
  const level = units.filter((u) => u.parentId === parentId && u.isActive).sort((a, b) => a.name.localeCompare(b.name));
  if (level.length === 0) return null;
  return (
    <div className={depth ? 'mt-3 space-y-3 border-l border-line pl-3 sm:pl-5' : 'space-y-6'}>
      {level.map((u) => (
        <div key={u.id}>
          <UnitCard unit={u} me={me} otherTeams={units.filter((t) => t.type === 'TEAM' && t.isActive && t.id !== u.id && t.canRemoveMembers)} />
          <OrgTree units={units} me={me} parentId={u.id} depth={depth + 1} />
        </div>
      ))}
    </div>
  );
}
