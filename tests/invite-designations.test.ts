import { describe, expect, it, vi } from 'vitest';

vi.mock('../src/lib/api', () => ({ api: { request: vi.fn() }, ApiError: class extends Error {} }));

import { designationFits, sideOfUnit } from '../src/components/team/invite-form';
import type { OrgUnitNode } from '../src/lib/org/org';

// E2E finding: the Sales invite offered "Operation Manager". A Sales invite leaves Operation titles out, and the
// other way round; a unit with no department shows every designation.

const unit = (id: string, parentId: string | null, departmentKind: OrgUnitNode['departmentKind'] = null, type: OrgUnitNode['type'] = 'TEAM'): OrgUnitNode =>
  ({ id, name: id, type, departmentKind, parentId, isActive: true, canManage: true }) as OrgUnitNode;

const units = [unit('sales', null, 'SALES', 'DEPARTMENT'), unit('s-team', 'sales'), unit('ops', null, 'OPERATION', 'DEPARTMENT'), unit('line', 'ops', null, 'SERVICE_LINE'), unit('o-team', 'line'), unit('lone', null)];

describe('invite designations', () => {
  it('finds the department through the parents', () => {
    expect(sideOfUnit(units, 's-team')).toBe('SALES');
    expect(sideOfUnit(units, 'o-team')).toBe('OPERATION');
    expect(sideOfUnit(units, 'lone')).toBeNull();
  });

  it('leaves Operation titles out of a Sales invite and Sales titles out of an Operation one', () => {
    const names = ['Operation Manager', 'Ops Lead', 'Sales Executive', 'Sales Lead', 'Designer', 'Operations Coordinator'];
    expect(names.filter((n) => designationFits(n, 'SALES'))).toEqual(['Sales Executive', 'Sales Lead', 'Designer']);
    expect(names.filter((n) => designationFits(n, 'OPERATION'))).toEqual(['Operation Manager', 'Ops Lead', 'Designer', 'Operations Coordinator']);
    expect(names.filter((n) => designationFits(n, null))).toEqual(names);
  });
});
