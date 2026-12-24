'use client';

import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { Select } from '@/components/ui/controls';
import { Dialog } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { FilterPills } from '@/components/ui/page';
import { api, ApiError } from '@/lib/api';
import { errorText, leadersOf, refreshPeople, sideOfUnit, useDesignations, type OrgUnitNode } from '@/lib/org/org';
import { AddMember } from './add-member';
import { SelectField } from './select-field';
import { ChangeLead } from './team-lead';
import { TempPasswordDialog } from './team-members';

type Side = 'SALES' | 'OPERATION' | 'BDT';
type Role = 'MANAGER' | 'OPS_MANAGER' | 'LEADER' | 'MEMBER';
type TempPassword = { temporaryPassword: string; tempPasswordExpiresAt: string };

const SIDES: { value: Side; label: string }[] = [
  { value: 'SALES', label: 'Sales' },
  { value: 'OPERATION', label: 'Operation' },
  { value: 'BDT', label: 'BDT' },
];
const ROLE_LABEL: Record<Role, string> = { MANAGER: 'Manager', OPS_MANAGER: 'Operations Manager', LEADER: 'Leader', MEMBER: 'Member' };
const POSITION: Record<Role, 'MANAGER' | 'HEAD' | 'MEMBER'> = { MANAGER: 'MANAGER', OPS_MANAGER: 'HEAD', LEADER: 'HEAD', MEMBER: 'MEMBER' };

/** The units this caller may add a person to, by department (ADR 0112). A Sales department the caller may add to is the "Manager" choice. */
export const addTargets = (units: OrgUnitNode[]) => {
  const teams = units.filter((u) => u.isActive && u.type === 'TEAM' && u.canAddMembers);
  const salesDept = units.find((u) => u.type === 'DEPARTMENT' && u.departmentKind === 'SALES' && u.isActive && u.canAddMembers);
  // ADR 0116: an Operation service line takes Operations Managers, so the Super Admin can add one here too.
  const lines = units.filter((u) => u.isActive && u.type === 'SERVICE_LINE' && u.canAddMembers && u.canAppointHead && sideOfUnit(units, u.id) === 'OPERATION');
  const bySide = (s: Side): OrgUnitNode[] => [...(s === 'SALES' && salesDept ? [salesDept] : []), ...teams.filter((t) => sideOfUnit(units, t.id) === s), ...(s === 'OPERATION' ? lines : [])];
  return { sides: SIDES.filter((s) => bySide(s.value).length > 0), bySide };
};

/**
 * What a role may be in this unit: a department takes a Manager; an Operation service line an Operations Manager
 * (it may have several, ADR 0106); a team takes a Leader only when it has none and the caller may appoint one.
 */
export const rolesFor = (unit: OrgUnitNode): Role[] => {
  if (unit.type === 'DEPARTMENT') return ['MANAGER'];
  if (unit.type === 'SERVICE_LINE') return ['OPS_MANAGER'];
  return unit.canAppointHead && leadersOf(unit).length === 0 ? ['LEADER', 'MEMBER'] : ['MEMBER'];
};

/**
 * ADR 0116: on the Operation side the role comes first. Manager lists only the service lines, Leader only the teams
 * that may take one (no Leader yet), Member every team.
 */
export const opsRolesOf = (units: OrgUnitNode[]): Role[] => {
  const list = addTargets(units).bySide('OPERATION');
  const teams = list.filter((u) => u.type === 'TEAM');
  return [
    ...(list.some((u) => u.type === 'SERVICE_LINE') ? (['OPS_MANAGER'] as Role[]) : []),
    ...(teams.some((t) => rolesFor(t).includes('LEADER')) ? (['LEADER'] as Role[]) : []),
    ...(teams.length > 0 ? (['MEMBER'] as Role[]) : []),
  ];
};

export const opsUnitsFor = (units: OrgUnitNode[], role: Role): OrgUnitNode[] => {
  const list = addTargets(units).bySide('OPERATION');
  if (role === 'OPS_MANAGER') return list.filter((u) => u.type === 'SERVICE_LINE');
  const teams = list.filter((u) => u.type === 'TEAM');
  return role === 'LEADER' ? teams.filter((t) => rolesFor(t).includes('LEADER')) : teams;
};

/**
 * ADR 0112: one Add member popup for everyone. The Super Admin picks the department, then a team of it, then the role;
 * an Operations Manager sees only the teams under them; a team's Leader adds to their own team, as a member.
 */
/** ADR 0117: the ID or email belongs to a deleted account the Super Admin may permanently delete. */
export const canReplaceDeleted = (e: unknown): boolean => e instanceof ApiError && e.code === 'DELETED_ACCOUNT';

export function AddPersonDialog({ units, canFindExisting, onClose }: { units: OrgUnitNode[]; /** Super Admin: also add someone already in the portal. */ canFindExisting?: boolean; onClose: () => void }) {
  const { sides, bySide } = addTargets(units);
  const [side, setSide] = useState<Side>(sides.find((s) => s.value === 'OPERATION')?.value ?? sides[0]?.value ?? 'OPERATION');
  // ADR 0116: Operation with service lines to offer picks the role first, then a service line or a team.
  const opsRoles = side === 'OPERATION' ? opsRolesOf(units) : [];
  const roleFirst = opsRoles.includes('OPS_MANAGER');
  const [opsRole, setOpsRole] = useState<Role>('MEMBER');
  const activeOpsRole: Role = opsRoles.includes(opsRole) ? opsRole : opsRoles[opsRoles.length - 1] ?? 'MEMBER';
  const choices = roleFirst ? opsUnitsFor(units, activeOpsRole) : bySide(side);
  const firstTeam = (list: OrgUnitNode[]) => list.find((u) => u.type === 'TEAM') ?? list[0];
  const [unitId, setUnitId] = useState(firstTeam(choices)?.id ?? '');
  const unit = choices.find((u) => u.id === unitId) ?? firstTeam(choices);
  const roles = roleFirst ? [activeOpsRole] : unit ? rolesFor(unit) : [];
  const [role, setRole] = useState<Role>('MEMBER');
  const shownRole: Role = roles.includes(role) ? role : roles[roles.length - 1] ?? 'MEMBER';
  const leaders = !roleFirst && unit && unit.type === 'TEAM' ? leadersOf(unit) : [];
  const parentName = (u: OrgUnitNode) => units.find((p) => p.id === u.parentId && p.type === 'SERVICE_LINE')?.name;
  const label = (u: OrgUnitNode) =>
    u.type === 'DEPARTMENT'
      ? `Whole ${u.name} department (for a Manager)`
      : u.type === 'SERVICE_LINE'
        ? u.name
        : parentName(u)
          ? `${u.name} · ${parentName(u)}`
          : u.name;

  const [mode, setMode] = useState<'new' | 'existing'>('new');
  const [fullName, setFullName] = useState('');
  const [employeeId, setEmployeeId] = useState('');
  const [email, setEmail] = useState('');
  const [designationId, setDesignationId] = useState('');
  const [result, setResult] = useState<{ name: string; employeeId: string; value: TempPassword } | null>(null);
  const designations = useDesignations();
  const qc = useQueryClient();
  const add = useMutation({
    mutationFn: (replaceDeleted?: boolean) =>
      api.request<{ user: { fullName?: string } } & TempPassword>(`/teams/${unit!.id}/members`, {
        method: 'POST',
        body: {
          fullName: fullName.trim(),
          employeeId: employeeId.trim(),
          ...(email.trim() ? { email: email.trim() } : {}),
          ...(designationId ? { designationId } : {}),
          position: POSITION[shownRole],
          ...(replaceDeleted === true ? { replaceDeleted: true } : {}),
        },
      }),
    onSuccess: (data) => {
      setResult({ name: data.user?.fullName ?? fullName.trim(), employeeId: employeeId.trim(), value: data });
      void refreshPeople(qc);
    },
  });

  if (result) return <TempPasswordDialog name={result.name} employeeId={result.employeeId} result={result.value} onClose={onClose} />;
  if (!unit) {
    return (
      <Dialog title="Add member" onClose={onClose}>
        <p className="text-sm text-ink-2">There is no team you can add people to yet.</p>
      </Dialog>
    );
  }
  // One team and no choice of role: a Leader adding to their own team.
  const onlyOne = sides.length === 1 && choices.length === 1;
  const ready = fullName.trim() !== '' && employeeId.trim() !== '' && !add.isPending;
  const summary =
    unit.type === 'DEPARTMENT'
      ? `Joins the ${unit.name} department as a Manager.`
      : unit.type === 'SERVICE_LINE'
        ? `Becomes an Operations Manager of the ${unit.name} service line. Other Managers there stay.`
        : `Joins ${unit.name} (${SIDES.find((s) => s.value === side)?.label}${parentName(unit) ? `, ${parentName(unit)}` : ''}) as a ${ROLE_LABEL[shownRole]}.`;

  return (
    <Dialog
      title={onlyOne ? `Add member to ${unit.name}` : 'Add member'}
      subtitle={onlyOne ? (roles.length === 1 ? `They join ${unit.type === 'TEAM' ? 'the team' : unit.name} as a ${ROLE_LABEL[roles[0]]}.` : undefined) : 'Choose where they work, then their details.'}
      onClose={onClose}
    >
      <div className="space-y-4">
        {canFindExisting && (
          <FilterPills
            label="Who to add"
            options={[
              { value: 'new', label: 'New person' },
              { value: 'existing', label: 'Already in the portal' },
            ]}
            value={mode}
            onChange={setMode}
          />
        )}
        {sides.length > 1 && (
          <div className="space-y-1.5">
            <p className="text-sm font-medium">Department</p>
            <FilterPills
              label="Department"
              options={sides}
              value={side}
              onChange={(s) => {
                setSide(s);
                setUnitId(firstTeam(bySide(s))?.id ?? '');
                setRole('MEMBER');
              }}
            />
          </div>
        )}
        {roleFirst && (
          <div className="space-y-1.5">
            <p className="text-sm font-medium">Role</p>
            <FilterPills
              label="Role"
              options={opsRoles.map((r) => ({ value: r, label: r === 'OPS_MANAGER' ? 'Manager' : ROLE_LABEL[r] }))}
              value={activeOpsRole}
              onChange={(r) => {
                setOpsRole(r);
                setUnitId(opsUnitsFor(units, r)[0]?.id ?? '');
              }}
            />
          </div>
        )}
        {!onlyOne && (
          <div className="space-y-1.5">
            <label htmlFor="ap-team" className="text-sm font-medium">
              {unit.type === 'SERVICE_LINE' ? 'Service line' : 'Team'}
            </label>
            <Select
              id="ap-team"
              value={unit.id}
              onChange={(e) => {
                setUnitId(e.target.value);
                setRole('MEMBER');
              }}
            >
              {choices.map((u) => (
                <option key={u.id} value={u.id}>
                  {label(u)}
                </option>
              ))}
            </Select>
          </div>
        )}
        {mode === 'existing' ? (
          unit.type === 'SERVICE_LINE' ? (
            // ADR 0116: someone already in the portal becomes a Manager the same way as "Change Operations Manager",
            // so a plain Member of one Operation team is offered "Move up".
            <ChangeLead key={unit.id} startOpen onClose={onClose} teamId={unit.id} teamName={unit.name} several who="Operations Manager" />
          ) : (
            <AddMember
              key={`${unit.id}-${shownRole}`}
              startOpen
              onClose={onClose}
              unitId={unit.id}
              unitName={unit.name}
              headLabel={unit.type === 'TEAM' && roles.includes('LEADER') ? 'Leader' : undefined}
              defaultPosition={roleFirst && shownRole === 'LEADER' ? 'HEAD' : 'MEMBER'}
            />
          )
        ) : (
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              if (ready) add.mutate();
            }}
          >
            {!roleFirst && (roles.length > 1 || (!onlyOne && unit.type === 'TEAM')) ? (
              <div className="space-y-1.5">
                <p className="text-sm font-medium">Role</p>
                <FilterPills label="Role" options={roles.map((r) => ({ value: r, label: ROLE_LABEL[r] }))} value={shownRole} onChange={setRole} />
                {leaders.length > 0 && (
                  <p className="rounded-md border border-amber bg-amber/15 px-3 py-2 text-sm text-amber-ink">
                    {leaders.map((l) => l.name).join(', ')} already {leaders.length > 1 ? 'lead' : 'leads'} {unit.name}, so this person joins as a Member.
                  </p>
                )}
              </div>
            ) : null}
            <div className="space-y-1.5">
              <label htmlFor="ap-name" className="text-sm font-medium">
                Full name
              </label>
              <Input id="ap-name" placeholder="Enter a name" value={fullName} onChange={(e) => setFullName(e.target.value)} autoComplete="off" />
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <label htmlFor="ap-eid" className="text-sm font-medium">
                  Employee ID
                </label>
                <Input id="ap-eid" placeholder="e.g. EMP-1024" value={employeeId} onChange={(e) => setEmployeeId(e.target.value)} autoComplete="off" />
              </div>
              <SelectField
                id="ap-designation"
                label="Designation"
                value={designationId}
                onChange={(e) => setDesignationId(e.target.value)}
                placeholder="None"
                options={(designations.data ?? []).map((d) => ({ value: d.id, label: d.name }))}
              />
            </div>
            <div className="space-y-1.5">
              <label htmlFor="ap-email" className="text-sm font-medium">
                Email (optional)
              </label>
              <Input id="ap-email" type="email" placeholder="name@company.com" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="off" />
              <p className="text-xs text-ink-3">Without an email the person cannot reset a forgotten password alone; you reset it for them.</p>
            </div>
            {!onlyOne && <p className="rounded-md bg-brand-soft px-3 py-2 text-sm">{summary}</p>}
            {add.isError && (
              <p role="alert" className="text-sm text-late-text">
                {errorText(add.error)}
              </p>
            )}
            {add.isError && canReplaceDeleted(add.error) && (
              <Button type="button" variant="destructive" disabled={add.isPending} onClick={() => add.mutate(true)}>
                Permanently delete the old account and add
              </Button>
            )}
            <div className="flex justify-end gap-2">
              <Button type="button" variant="ghost" onClick={onClose}>
                Cancel
              </Button>
              <Button type="submit" disabled={!ready}>
                {add.isPending ? 'Adding…' : 'Add member'}
              </Button>
            </div>
          </form>
        )}
      </div>
    </Dialog>
  );
}
