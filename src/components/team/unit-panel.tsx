'use client';

import { useCallback, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { Chip } from '@/components/ui/display';
import { RowMenu, type MenuItem } from '@/components/ui/menu';
import { FilterPills } from '@/components/ui/page';
import { api } from '@/lib/api';
import { backupsKey, isForbidden, type BackupList } from '@/lib/ops/team';
import type { OrgMe, OrgUnitNode } from '@/lib/org/org';
import { AddMember } from './add-member';
import { LeadBackup } from './ops-backup';
import { ChangeLead, CreateTeam } from './team-lead';
import { AddTeamMember, MembersTable } from './team-members';
import { SalesProfiles } from './team-profiles';
import { AddUnit, HEAD_LABEL, UNIT_LABEL, UnitEdit } from './unit-actions';

type Activity = {
  id: string;
  action: string;
  createdAt: string;
  actor: { id: string; fullName: string } | null;
  summary: string;
};

/** One team's activity log (newest first). The server limits who may read it. */
export function TeamActivity({ teamId }: { teamId: string }) {
  const log = useQuery({
    queryKey: ['team-activity', teamId],
    queryFn: () => api.request<Activity[]>(`/audit/team-activity?teamId=${teamId}&limit=20`),
    retry: false,
  });
  return (
    <div className="space-y-2">
      <h3 className="text-base font-semibold">Team activity</h3>
      {log.isError && <p className="text-[13px] text-ink-2">The activity log is not available to you.</p>}
      {log.data && log.data.length === 0 && <p className="text-[13px] text-ink-2">Nothing has happened yet.</p>}
      <ul className="divide-y divide-line rounded-lg border border-line empty:hidden">
        {(log.data ?? []).map((a) => (
          <li key={a.id} className="px-3 py-2 text-[13px]">
            {a.summary} <span className="text-ink-2">· {a.actor?.fullName ?? 'Someone'} · {new Date(a.createdAt).toLocaleString()}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

type Form = '' | 'addExisting' | 'rename' | 'close' | 'addUnit' | 'createTeam' | 'changeLead' | 'addSub';
type Tab = 'members' | 'profiles' | 'cover' | 'activity';

/**
 * One department, sub-department or team, kept basic: its name, one line on who leads it,
 * one main action (Add member), every other unit action in one "⋯" menu, then the members.
 * A team the caller leads or manages also gets its profiles, backup and activity as tabs.
 */
export function UnitPanel({
  unit,
  me,
  otherTeams = [],
  trail = [],
  focusMember,
}: {
  unit: OrgUnitNode;
  me?: OrgMe;
  otherTeams?: OrgUnitNode[];
  /** Names of the units above this one, outermost first. */
  trail?: string[];
  focusMember?: string | null;
}) {
  const [form, setForm] = useState<Form>('');
  const [tab, setTab] = useState<Tab>('members');
  const closeForm = useCallback(() => setForm(''), []);
  const isTeam = unit.type === 'TEAM';
  // The same gate the My Team panel used: the caller leads or manages this team.
  const led = isTeam && (unit.canManage || unit.canChangeLead === true);
  const isOps = led && unit.departmentKind === 'OPERATION';
  const backups = useQuery({ queryKey: backupsKey(unit.id), queryFn: () => api.request<BackupList>(`/ops-teams/${unit.id}/backups`), retry: false, enabled: isOps });

  const lead = unit.members.find((m) => m.position === 'HEAD')?.name;
  const deputies = unit.members.filter((m) => m.position === 'DEPUTY').map((m) => m.name);
  const backupToday = isOps ? backups.data?.backupToday?.name : undefined;
  const facts = [
    `${HEAD_LABEL[unit.type]}: ${lead ?? 'not set yet'}`,
    deputies.length > 0 ? `Deputy: ${deputies.join(', ')}` : null,
    backupToday ? `Backup today: ${backupToday}` : null,
    `${unit.members.length} ${unit.members.length === 1 ? 'member' : 'members'}`,
  ]
    .filter(Boolean)
    .join(' · ');

  const kind = UNIT_LABEL[unit.type].toLowerCase();
  const items: MenuItem[] = [];
  if (isTeam && unit.canManage) items.push({ label: 'Add an existing person', onSelect: () => setForm('addExisting') });
  if (isTeam && unit.canChangeLead) items.push({ label: lead ? 'Change Team Lead' : 'Add Team Lead', onSelect: () => setForm('changeLead') });
  if (unit.canEdit) items.push({ label: 'Rename', onSelect: () => setForm('rename') });
  // ADR 0081: Sales offers both a sub-department and a team straight under it.
  if (unit.canAddSubDepartment) items.push({ label: 'Add sub-department', onSelect: () => setForm('addSub') });
  if (unit.canAddTeam) items.push({ label: 'Add team', onSelect: () => setForm('addUnit') });
  if (!isTeam && unit.canAddTeam) items.push({ label: 'Create team with a Lead', onSelect: () => setForm('createTeam') });
  if (unit.canEdit) items.push({ label: `Close ${kind}`, danger: true, onSelect: () => setForm('close') });

  const coverHidden = backups.isError && isForbidden(backups.error);
  const tabs: { value: Tab; label: string; count?: number }[] = [{ value: 'members', label: 'Members', count: unit.members.length }];
  if (led && unit.departmentKind === 'SALES' && unit.canEditProfiles) tabs.push({ value: 'profiles', label: 'Profiles' });
  if (isOps && !coverHidden) tabs.push({ value: 'cover', label: 'Backup' });
  if (led && unit.canManage) tabs.push({ value: 'activity', label: 'Activity' });
  const active = tabs.some((t) => t.value === tab) ? tab : 'members';

  return (
    <section aria-label={unit.name} className="space-y-3 rounded-xl bg-paper shadow-card p-4 sm:p-5">
      <header className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <div className="min-w-0">
          {trail.length > 0 && <p className="mb-0.5 truncate text-[13px] text-ink-3">{trail.join(' / ')}</p>}
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <h2 className="text-[20px] leading-snug font-semibold break-words text-ink">{unit.name}</h2>
            <Chip>{UNIT_LABEL[unit.type]}</Chip>
          </div>
          <p className="mt-0.5 text-[13px] text-ink-2">{facts}</p>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          {isTeam && unit.canChangeLead && !lead && form !== 'changeLead' && (
            <Button type="button" size="sm" variant="outline" onClick={() => setForm('changeLead')}>
              Add Team Lead
            </Button>
          )}
          {unit.canManage &&
            (isTeam ? (
              <AddTeamMember team={unit} primary />
            ) : (
              <Button type="button" size="sm" onClick={() => setForm('addExisting')}>
                Add member
              </Button>
            ))}
          {items.length > 0 && <RowMenu items={items} label={`Actions for ${unit.name}`} />}
        </div>
      </header>

      {form === 'addExisting' && (
        <AddMember startOpen onClose={closeForm} unitId={unit.id} unitName={unit.name} headLabel={unit.canAppointHead && unit.type !== 'DEPARTMENT' ? HEAD_LABEL[unit.type] : undefined} />
      )}
      {(form === 'rename' || form === 'close') && <UnitEdit key={form} unit={unit} start={form} onClose={closeForm} />}
      {form === 'addSub' && <AddUnit startOpen onClose={closeForm} type="SERVICE_LINE" parentId={unit.id} parentName={unit.name} />}
      {form === 'addUnit' && <AddUnit startOpen onClose={closeForm} type="TEAM" parentId={unit.id} parentName={unit.name} />}
      {form === 'createTeam' && <CreateTeam startOpen onClose={closeForm} parentId={unit.id} parentName={unit.name} />}
      {form === 'changeLead' && <ChangeLead startOpen onClose={closeForm} teamId={unit.id} teamName={unit.name} hasLead={!!lead} />}

      {tabs.length > 1 && (
        <FilterPills label={`${unit.name} sections`} options={tabs} value={active} onChange={setTab} className="[&>button:not([aria-selected=true])]:bg-surface" />
      )}

      {active === 'members' && (
        <MembersTable
          unit={unit}
          me={me}
          otherTeams={otherTeams}
          account={led}
          focusMember={focusMember}
          canAdd={unit.canManage}
        />
      )}
      {active === 'profiles' && <SalesProfiles teamId={unit.id} teamName={unit.name} canMove={unit.canMoveProfiles === true} />}
      {active === 'cover' && (
        <LeadBackup teamId={unit.id} members={unit.members} />
      )}
      {active === 'activity' && <TeamActivity teamId={unit.id} />}
    </section>
  );
}
