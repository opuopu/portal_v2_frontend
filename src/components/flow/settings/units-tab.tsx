'use client';

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { X } from 'lucide-react';
import { Paged } from '@/components/pager';
import { Button } from '@/components/ui/button';
import { Select } from '@/components/ui/controls';
import { Dialog } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { RowMenu } from '@/components/ui/menu';
import { ChangeLead, CreateTeam } from '@/components/team/team-lead';
import { AddTeamMember, MembersTable } from '@/components/team/team-members';
import { AddUnit, UnitEdit } from '@/components/team/unit-actions';
import { api } from '@/lib/api';
import { errorText, leadersOf, sideOfUnit, useOrgTree, type OrgUnitNode } from '@/lib/org/org';
import type { Alias, PageMeta } from '@/lib/sync/types';
import { PageError, PageLoading } from '../admin/states';
import { PersonCell, Box, EmptyState } from '../parts';

type Action = { id: string; kind: 'rename' | 'lead' | 'close' };

/** The KAM names of each team: the words the sheet uses in "Delivered By", mapped to a team. */
function useAliases() {
  return useQuery({ queryKey: ['sync', 'aliases', 'all'], queryFn: () => api.requestFull<Alias[], PageMeta>('/team-aliases?page=1&limit=100') });
}

function KamNames({ team, aliases }: { team: OrgUnitNode; aliases: Alias[] }) {
  const qc = useQueryClient();
  const [text, setText] = useState('');
  const [error, setError] = useState('');
  const refresh = () => void qc.invalidateQueries({ queryKey: ['sync'] });
  const add = useMutation({
    mutationFn: () => api.request('/team-aliases', { method: 'POST', body: { text: text.trim(), teamId: team.id } }),
    onSuccess: () => (setText(''), setError(''), refresh()),
    onError: (e) => setError(errorText(e)),
  });
  const remove = useMutation({
    mutationFn: (id: string) => api.request(`/team-aliases/${id}`, { method: 'DELETE' }),
    onSuccess: refresh,
    onError: (e) => setError(errorText(e)),
  });
  return (
    <div className="space-y-1.5">
      <ul className="flex flex-wrap gap-1.5">
        {aliases.map((a) => (
          <li key={a.id} className="f-chip">
            {a.text}
            <button type="button" aria-label={`Remove ${a.text}`} className="ml-1.5" disabled={remove.isPending} onClick={() => remove.mutate(a.id)}>
              <X aria-hidden className="h-3 w-3" />
            </button>
          </li>
        ))}
      </ul>
      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (text.trim()) add.mutate();
        }}
      >
        <Input aria-label={`New KAM name for ${team.name}`} placeholder="Add a KAM name" value={text} onChange={(e) => setText(e.target.value)} className="h-9 max-w-[220px]" />
        <Button type="submit" size="sm" variant="outline" disabled={!text.trim() || add.isPending}>
          Add
        </Button>
      </form>
      {error && (
        <p role="alert" className="text-sm text-late-text">
          {error}
        </p>
      )}
    </div>
  );
}

/** Service lines (the sub-departments of Operation) or their teams. Each change saves at once with the existing forms. */
export function UnitsTab({ kind, side = 'OPERATION' }: { kind: 'lines' | 'teams'; /** Teams only: whose teams to list. */ side?: 'OPERATION' | 'SALES' | 'BDT' }) {
  const tree = useOrgTree();
  const aliases = useAliases();
  const [action, setAction] = useState<Action | null>(null);
  const [parentId, setParentId] = useState('');
  const [adding, setAdding] = useState(false);
  const [membersOf, setMembersOf] = useState<string | null>(null);
  if (tree.isPending) return <PageLoading />;
  if (tree.isError || !tree.data) return <PageError text="The list could not be loaded." onRetry={() => void tree.refetch()} />;

  const units = tree.data.units;
  const here = kind === 'lines' ? 'OPERATION' : side;
  const ops = units.filter((u) => u.isActive && sideOfUnit(units, u.id) === here);
  const lines = ops.filter((u) => u.type === 'SERVICE_LINE');
  const rows = kind === 'lines' ? lines : ops.filter((u) => u.type === 'TEAM');
  const dept = units.find((u) => u.type === 'DEPARTMENT' && u.departmentKind === here);
  const opsDept = dept;
  // A Sales or BDT team may sit straight under its department; an Operation team always sits in a service line.
  const parents = side !== 'OPERATION' && dept ? [dept, ...lines] : lines;
  const sameSide = rows;
  const lineName = (id: string | null) => parents.find((l) => l.id === id)?.name ?? '';
  const byTeam = new Map<string, Alias[]>();
  for (const a of aliases.data?.data ?? []) byTeam.set(a.team.id, [...(byTeam.get(a.team.id) ?? []), a]);
  const acting = action ? rows.find((r) => r.id === action.id) : undefined;
  const members = membersOf ? rows.find((r) => r.id === membersOf) : undefined;
  const done = () => setAction(null);
  const noun = kind === 'lines' ? 'service line' : 'team';
  const leaderWord = kind === 'lines' ? 'Operations Manager' : side === 'SALES' ? 'Leaders' : 'Leader';
  const leaderOne = kind === 'lines' ? 'Operations Manager' : 'Leader';
  const parent = parentId || parents[0]?.id || '';

  // The members take the place of the list: under a long list nobody would see them open.
  if (members) {
    return (
      <Box
        title={`${members.name} members`}
        action={
          <div className="flex gap-2">
            <Button type="button" size="sm" variant="outline" onClick={() => setMembersOf(null)}>
              Back to the list
            </Button>
            {members.canManage && <AddTeamMember team={members} primary />}
          </div>
        }
      >
        <MembersTable unit={members} me={tree.data.me} otherTeams={sameSide.filter((t) => t.type === 'TEAM' && t.id !== members.id)} account canAdd={members.canManage} />
      </Box>
    );
  }

  return (
    <Box
      title={kind === 'lines' ? 'Service lines' : 'Teams'}
      count={rows.length}
      action={
        kind === 'lines' ? (
          opsDept ? <AddUnit type="SERVICE_LINE" text="Add service line" parentId={opsDept.id} parentName={opsDept.name} /> : undefined
        ) : (
          <Button type="button" size="sm" variant="outline" onClick={() => setAdding(true)}>
            Add team
          </Button>
        )
      }
    >
      {kind === 'teams' && adding && parents.length === 0 && (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-md border border-line p-3 text-sm">
          <span>An Operation team sits inside a service line. Add a service line first, then the team.</span>
          <Button type="button" size="sm" variant="ghost" onClick={() => setAdding(false)}>
            Close
          </Button>
        </div>
      )}
      {kind === 'teams' && adding && parents.length > 0 && (
        <div className="mb-4 space-y-3 rounded-md border border-line p-3">
          <Select aria-label={side === 'OPERATION' ? 'Service line of the new team' : 'Where the new team sits'} value={parent} onChange={(e) => setParentId(e.target.value)}>
            {parents.map((l) => (
              <option key={l.id} value={l.id}>
                {l.name}
              </option>
            ))}
          </Select>
          <CreateTeam key={parent} parentId={parent} parentName={lineName(parent)} startOpen leadOptional noLeadPicker={!tree.data.me.canInvite} onClose={() => setAdding(false)} />
        </div>
      )}
      {rows.length === 0 ? (
        <EmptyState title={`No ${noun}s yet`} text={`Add the first ${noun} to start.`} />
      ) : (
        <Paged rows={rows} label={`Pages of ${noun}s`}>
          {(shown) => (
        <div className="f-scroll">
          <table aria-label={kind === 'lines' ? 'Service lines' : 'Teams'} className="f-table">
            <thead>
              <tr>
                <th scope="col">Name</th>
                {kind === 'teams' && <th scope="col">{side === 'OPERATION' ? 'Service line' : 'Under'}</th>}
                <th scope="col">{leaderWord}</th>
                {kind === 'teams' && side === 'OPERATION' && <th scope="col">KAM names</th>}
                <th scope="col">
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {shown.map((r) => {
                const leads = leadersOf(r);
                const lead = leads[0];
                return (
                  <tr key={r.id}>
                    <td>
                      <button type="button" className="f-name text-left" onClick={() => setMembersOf(r.id)}>
                        {r.name}
                      </button>
                    </td>
                    {kind === 'teams' && <td>{lineName(r.parentId)}</td>}
                    <td>
                      <PersonCell person={lead ? { name: leads.map((l) => l.name).join(', ') } : null} none="Nobody yet" />
                    </td>
                    {kind === 'teams' && side === 'OPERATION' && (
                      <td>
                        <KamNames team={r} aliases={byTeam.get(r.id) ?? []} />
                      </td>
                    )}
                    <td className="text-right">
                      <RowMenu
                        label={`Actions for ${r.name}`}
                        items={[
                          { label: 'Members', onSelect: () => setMembersOf(r.id) },
                          { label: 'Rename', onSelect: () => setAction({ id: r.id, kind: 'rename' }) },
                          { label: lead ? (r.severalLeaders ? `Add another ${kind === 'lines' ? leaderOne : 'leader'}` : `Change ${leaderOne}`) : `Add ${leaderOne}`, onSelect: () => setAction({ id: r.id, kind: 'lead' }) },
                          { label: 'Close', danger: true, onSelect: () => setAction({ id: r.id, kind: 'close' }) },
                        ]}
                      />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
          )}
        </Paged>
      )}
      {acting && action && (
        <Dialog title={acting.name} onClose={done}>
          {action.kind === 'lead' ? (
            <ChangeLead who={kind === 'lines' ? leaderOne : undefined} key={acting.id} teamId={acting.id} teamName={acting.name} startOpen several={acting.severalLeaders === true && leadersOf(acting).length > 0} hasLead={leadersOf(acting).length > 0} onClose={done} />
          ) : (
            <UnitEdit key={`${acting.id}-${action.kind}`} unit={acting} start={action.kind} opsTeam={kind === 'teams' && side === 'OPERATION'} onClose={done} />
          )}
        </Dialog>
      )}
    </Box>
  );
}
