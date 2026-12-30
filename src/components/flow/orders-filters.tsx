'use client';

import { Select } from '@/components/ui/controls';
import { useOrderFilters, type OrdersQuery } from '@/lib/flow/api';
import type { FlowRole } from '@/lib/flow/types';

// The Team and Member filters of the Orders page. Both values live in the address (teamId, assigneeId), so tabs, tab
// counts, paging and the back button keep them. The server refuses a team or person outside the caller's own teams.

/** Which selects a role gets. Ops members, Sales and BDT get none. */
export function orderFilterSelects(role: FlowRole): { team: boolean; member: boolean } {
  const all = role === 'SUPER_ADMIN' || role === 'VIEWER' || role === 'OPS_MANAGER';
  return { team: all, member: all || role === 'OPS_LEADER' };
}

export function OrdersFilters({ role, teamId, assigneeId, onChange }: { role: FlowRole; teamId?: string; assigneeId?: string; onChange: (patch: Pick<OrdersQuery, 'teamId' | 'assigneeId'>) => void }) {
  const show = orderFilterSelects(role);
  const choices = useOrderFilters({ enabled: show.member }).data;
  if (!show.member) return null;
  const teams = choices?.teams ?? [];
  const members = (choices?.members ?? []).filter((m) => !show.team || !teamId || m.teamIds.includes(teamId));
  return (
    <div className="mb-4 flex items-center gap-3">
      {show.team && (
        <Select aria-label="Team" className="w-40 sm:w-48" value={teamId ?? ''} onChange={(e) => onChange({ teamId: e.target.value || undefined, assigneeId: undefined })}>
          <option value="">All teams</option>
          {teams.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name}
            </option>
          ))}
        </Select>
      )}
      <Select aria-label="Member" className="w-40 sm:w-48" value={assigneeId ?? ''} onChange={(e) => onChange({ assigneeId: e.target.value || undefined })}>
        <option value="">All members</option>
        {members.map((m) => (
          <option key={m.id} value={m.id}>
            {m.name}
          </option>
        ))}
      </Select>
    </div>
  );
}
