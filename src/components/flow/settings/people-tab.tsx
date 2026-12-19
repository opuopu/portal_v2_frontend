'use client';

import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Select } from '@/components/ui/controls';
import { Dialog } from '@/components/ui/dialog';
import { AddTeamMember } from '@/components/team/team-members';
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

/** Add person: pick the team first, then the form asks for the person and, where allowed, makes them the leader. No email is needed; the password shows once. */
function AddPerson({ units, onClose }: { units: OrgUnitNode[]; onClose: () => void }) {
  const choices = units.filter((u) => u.isActive && u.canManage);
  const [teamId, setTeamId] = useState('');
  const [chosen, setChosen] = useState<OrgUnitNode | null>(null);
  if (chosen) return <AddTeamMember team={chosen} startOpen onClose={onClose} />;
  return (
    <Dialog title="Add person" subtitle="Pick the team they join." onClose={onClose}>
      <div className="space-y-4">
        <Select aria-label="Team" value={teamId} onChange={(e) => setTeamId(e.target.value)}>
          <option value="">Choose a team</option>
          {choices.map((u) => (
            <option key={u.id} value={u.id}>
              {unitLabel(units, u)}
            </option>
          ))}
        </Select>
        <Button type="button" disabled={!teamId} onClick={() => setChosen(choices.find((u) => u.id === teamId) ?? null)}>
          Continue
        </Button>
      </div>
    </Dialog>
  );
}

/** Everyone with an account: search, a team filter, and a menu on each row (reset password, block, delete, tool permissions). */
export function PeopleTab() {
  const tree = useOrgTree();
  const [adding, setAdding] = useState(false);
  if (tree.isPending) return <PageLoading />;
  if (tree.isError || !tree.data) return <PageError text="The people could not be loaded." onRetry={() => void tree.refetch()} />;
  return (
    <Box
      title="People"
      action={
        <Button type="button" size="sm" onClick={() => setAdding(true)}>
          Add person
        </Button>
      }
    >
      <UsersList me={tree.data.me} units={tree.data.units} />
      {adding && <AddPerson units={tree.data.units} onClose={() => setAdding(false)} />}
    </Box>
  );
}
