import { describe, expect, it } from 'vitest';
import { addTargets, opsRolesOf, opsUnitsFor, rolesFor } from '@/components/team/add-person';
import { canMoveUp } from '@/components/team/team-lead';
import { ApiError } from '@/lib/api';
import type { OrgUnitNode } from '@/lib/org/org';

// ADR 0116: the Super Admin adds an Operations Manager to a service line from Add member.
const unit = (id: string, type: OrgUnitNode['type'], parentId: string | null, over: Partial<OrgUnitNode> = {}): OrgUnitNode => ({
  id,
  name: id,
  type,
  departmentKind: null,
  parentId,
  isActive: true,
  canManage: false,
  members: [],
  ...over,
});

const units: OrgUnitNode[] = [
  unit('O', 'DEPARTMENT', null, { departmentKind: 'OPERATION' }),
  unit('S', 'DEPARTMENT', null, { departmentKind: 'SALES' }),
  unit('L1', 'SERVICE_LINE', 'O', { canAddMembers: true, canAppointHead: true }),
  unit('L2', 'SERVICE_LINE', 'O', { canAddMembers: true, canAppointHead: false }),
  unit('SL', 'SERVICE_LINE', 'S', { canAddMembers: true, canAppointHead: true }),
  unit('T1', 'TEAM', 'L1', { canAddMembers: true, canAppointHead: true }),
  unit('T2', 'TEAM', 'L1', {
    canAddMembers: true,
    canAppointHead: true,
    members: [{ membershipId: 'm', userId: 'u', name: 'Nadia', employeeId: null, designation: null, position: 'HEAD' }],
  }),
];

describe('Operation service lines in Add member', () => {
  it('lists the teams, then the service lines the caller may appoint a Manager to', () => {
    expect(addTargets(units).bySide('OPERATION').map((u) => u.id)).toEqual(['T1', 'T2', 'L1']);
  });
  it('never lists a Sales service line', () => {
    expect(addTargets(units).bySide('SALES').map((u) => u.id)).toEqual([]);
  });
  it('a service line takes an Operations Manager', () => expect(rolesFor(units[2])).toEqual(['OPS_MANAGER']));
});

describe('Operation picks the role first', () => {
  it('offers Manager, Leader and Member', () => expect(opsRolesOf(units)).toEqual(['OPS_MANAGER', 'LEADER', 'MEMBER']));
  it('Manager lists only the service lines', () => expect(opsUnitsFor(units, 'OPS_MANAGER').map((u) => u.id)).toEqual(['L1']));
  it('Leader lists only teams without a Leader', () => expect(opsUnitsFor(units, 'LEADER').map((u) => u.id)).toEqual(['T1']));
  it('Member lists every team', () => expect(opsUnitsFor(units, 'MEMBER').map((u) => u.id)).toEqual(['T1', 'T2']));
  it('no Manager choice without a service line to appoint to', () =>
    expect(opsRolesOf(units.map((u) => (u.id === 'L1' ? { ...u, canAppointHead: false } : u)))).toEqual(['LEADER', 'MEMBER']));
});

describe('canMoveUp', () => {
  it('only for the MOVE_FROM_TEAM refusal', () => {
    expect(canMoveUp(new ApiError(409, 'x', [], null, 'MOVE_FROM_TEAM'))).toBe(true);
    expect(canMoveUp(new ApiError(409, 'x'))).toBe(false);
    expect(canMoveUp(new Error('x'))).toBe(false);
  });
});
