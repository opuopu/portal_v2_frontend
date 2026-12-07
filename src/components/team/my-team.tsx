'use client';

import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import type { OrgTreeData, OrgUnitNode } from '@/lib/org/org';
import { LeadBackup, OffTodayList } from './ops-backup';
import { ChangeLead, CreateTeam } from './team-lead';
import { AddTeamMember, MembersList } from './team-members';
import { SalesProfiles } from './team-profiles';

type Activity = {
  id: string;
  action: string;
  createdAt: string;
  actor: { id: string; fullName: string } | null;
  summary: string;
};

/** One team's activity log (newest first). The server limits who may read it. */
function TeamActivity({ teamId }: { teamId: string }) {
  const log = useQuery({
    queryKey: ['team-activity', teamId],
    queryFn: () => api.request<Activity[]>(`/audit/team-activity?teamId=${teamId}&limit=20`),
    retry: false,
  });
  return (
    <div className="space-y-2">
      <h3 className="text-base font-semibold">Team activity</h3>
      {log.isError && <p className="text-muted-foreground">The activity log is not available to you.</p>}
      {log.data && log.data.length === 0 && <p className="text-muted-foreground">Nothing has happened yet.</p>}
      <ul className="divide-y divide-line rounded-md border border-line empty:hidden">
        {(log.data ?? []).map((a) => (
          <li key={a.id} className="px-3 py-1.5 text-[13px]">
            {a.summary} <span className="text-ink-2">· {a.actor?.fullName ?? 'Someone'} · {new Date(a.createdAt).toLocaleString()}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function TeamPanel({ team }: { team: OrgUnitNode }) {
  const isSales = team.departmentKind === 'SALES';
  return (
    <article className="space-y-4 rounded-xl border border-line p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-base font-semibold">{team.name}</h2>
        <div className="flex flex-wrap items-start gap-2">
          {team.canChangeLead && <ChangeLead teamId={team.id} teamName={team.name} />}
          {team.canManage && <AddTeamMember team={team} />}
        </div>
      </div>
      <MembersList team={team} />
      {isSales && team.canEditProfiles && <SalesProfiles teamId={team.id} teamName={team.name} canMove={team.canMoveProfiles === true} />}
      {/* T-305: an Ops team's backup and Off today. Each hides itself when the server says no. */}
      {team.departmentKind === 'OPERATION' && <LeadBackup teamId={team.id} members={team.members} />}
      {team.departmentKind === 'OPERATION' && <OffTodayList teamId={team.id} members={team.members} />}
      {team.canManage && <TeamActivity teamId={team.id} />}
    </article>
  );
}

/** My Team: every team the caller leads or manages, with members, Sales profiles and the activity log. */
export function MyTeam({ data }: { data: OrgTreeData }) {
  const teams = data.units.filter((u) => u.type === 'TEAM' && (u.canManage || u.canChangeLead));
  const parents = data.units.filter((u) => u.type !== 'TEAM' && u.canAddTeam);
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-xl font-semibold">My Team</h2>
        <div className="flex flex-wrap items-start gap-2">
          {parents.map((p) => (
            <CreateTeam key={p.id} parentId={p.id} parentName={p.name} />
          ))}
        </div>
      </div>
      {teams.length === 0 && <p className="text-muted-foreground">You do not lead any team yet.</p>}
      {teams.map((t) => (
        <TeamPanel key={t.id} team={t} />
      ))}
    </div>
  );
}
