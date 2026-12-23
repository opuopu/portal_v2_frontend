import { describe, expect, it } from 'vitest';
import { addTargets, rolesFor } from '@/components/team/add-person';
import type { OrgUnitNode } from '@/lib/org/org';

// ADR 0112: the Add member popup offers only the teams the caller may add to, and Leader only where the team has none.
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
const lead = { membershipId: 'm', userId: 'u', name: 'Nadia', employeeId: null, designation: null, position: 'HEAD' as const };

const units: OrgUnitNode[] = [
  unit('S', 'DEPARTMENT', null, { departmentKind: 'SALES', canAddMembers: true }),
  unit('O', 'DEPARTMENT', null, { departmentKind: 'OPERATION' }),
  unit('B', 'DEPARTMENT', null, { departmentKind: 'BDT' }),
  unit('ST1', 'TEAM', 'S', { canAddMembers: true, canAppointHead: true }),
  unit('L1', 'SERVICE_LINE', 'O'),
  unit('T1', 'TEAM', 'L1', { canAddMembers: true, canAppointHead: true, members: [lead] }),
  unit('T2', 'TEAM', 'L1', { canAddMembers: false }),
];

describe('addTargets', () => {
  it('lists only departments with a team the caller may add to, and the Sales department for a Manager', () => {
    const t = addTargets(units);
    expect(t.sides.map((s) => s.value)).toEqual(['SALES', 'OPERATION']);
    expect(t.bySide('SALES').map((u) => u.id)).toEqual(['S', 'ST1']);
    expect(t.bySide('OPERATION').map((u) => u.id)).toEqual(['T1']);
  });
  it('a Leader sees only their own team', () => {
    const mine = units.map((u) => ({ ...u, canAddMembers: u.id === 'T2' }));
    const t = addTargets(mine);
    expect(t.sides.map((s) => s.value)).toEqual(['OPERATION']);
    expect(t.bySide('OPERATION').map((u) => u.id)).toEqual(['T2']);
  });
});

describe('rolesFor', () => {
  it('a department takes a Manager', () => expect(rolesFor(units[0])).toEqual(['MANAGER']));
  it('a team without a leader offers Leader and Member', () => expect(rolesFor(units[3])).toEqual(['LEADER', 'MEMBER']));
  it('a team with a leader offers only Member', () => expect(rolesFor(units[5])).toEqual(['MEMBER']));
  it('a caller who may not appoint a leader gets only Member', () => expect(rolesFor({ ...units[3], canAppointHead: false })).toEqual(['MEMBER']));
});
