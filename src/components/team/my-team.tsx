'use client';

import type { OrgTreeData } from '@/lib/org/org';
import { CreateTeam } from './team-lead';
import { UnitPanel } from './unit-panel';

/** My Team: every team the caller leads or manages, each as the same panel the Team page shows for a selected unit. */
export function MyTeam({ data }: { data: OrgTreeData }) {
  const teams = data.units.filter((u) => u.type === 'TEAM' && (u.canManage || u.canChangeLead));
  const parents = data.units.filter((u) => u.type !== 'TEAM' && u.canAddTeam);
  const nameOf = (id: string | null) => data.units.find((u) => u.id === id);
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-[20px] font-semibold text-ink">My Team</h2>
        <div className="flex flex-wrap items-start gap-2">
          {parents.map((p) => (
            <CreateTeam key={p.id} parentId={p.id} parentName={p.name} />
          ))}
        </div>
      </div>
      {teams.length === 0 && <p className="text-[13px] text-ink-2">You do not lead any team yet.</p>}
      {teams.map((t) => {
        const parent = nameOf(t.parentId);
        return (
          <UnitPanel
            key={t.id}
            unit={t}
            me={data.me}
            trail={parent ? [parent.name] : []}
            otherTeams={data.units.filter((o) => o.type === 'TEAM' && o.isActive && o.id !== t.id && o.canRemoveMembers)}
          />
        );
      })}
    </div>
  );
}
