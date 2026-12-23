'use client';

import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { AddPersonDialog } from '@/components/team/add-person';
import { UsersList } from '@/components/users/users-list';
import { sideOfUnit, useOrgTree, type OrgUnitNode } from '@/lib/org/org';
import { PageError, PageLoading } from '../admin/states';
import { Box } from '../parts';

const SIDE_WORD = { SALES: 'Sales', OPERATION: 'Operation', BDT: 'BDT' } as const;

/** "Design Team 1 (Operation, Design)". */
export const unitLabel = (units: OrgUnitNode[], u: OrgUnitNode): string => {
  const side = sideOfUnit(units, u.id);
  const parent = units.find((p) => p.id === u.parentId);
  const where = [side ? SIDE_WORD[side] : '', parent && parent.type !== 'DEPARTMENT' ? parent.name : ''].filter(Boolean).join(', ');
  return where ? `${u.name} (${where})` : u.name;
};

/** Everyone with an account, or for a Leader or Manager the people of their own teams (ADR 0112): search, a team filter, a menu on each row. */
export function PeopleTab() {
  const tree = useOrgTree();
  const [adding, setAdding] = useState(false);
  if (tree.isPending) return <PageLoading />;
  if (tree.isError || !tree.data) return <PageError text="The people could not be loaded." onRetry={() => void tree.refetch()} />;
  return (
    <Box
      title="People"
      action={
        tree.data.me.canAddPeople !== false && (
          <Button type="button" size="sm" onClick={() => setAdding(true)}>
            Add member
          </Button>
        )
      }
    >
      <UsersList me={tree.data.me} units={tree.data.units} />
      {adding && <AddPersonDialog units={tree.data.units} canFindExisting={tree.data.me.canInvite} onClose={() => setAdding(false)} />}
    </Box>
  );
}
