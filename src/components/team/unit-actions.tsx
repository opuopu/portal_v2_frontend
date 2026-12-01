'use client';

import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { api } from '@/lib/api';
import { errorText, type OrgMember, type OrgUnitNode } from '@/lib/org/org';
import { SelectField } from './select-field';

const KINDS = [
  ['SALES', 'Sales'],
  ['OPERATION', 'Operation'],
  ['BDT', 'BDT'],
] as const;

/** What a unit of each type is called on screen (ADR 0018). */
export const UNIT_LABEL = { DEPARTMENT: 'Department', SERVICE_LINE: 'Sub-department', TEAM: 'Team' } as const;
/** What the person at the head of each unit type is called. */
export const HEAD_LABEL = { DEPARTMENT: 'Head', SERVICE_LINE: 'Manager', TEAM: 'Leader' } as const;

function useTreeRefresh() {
  const qc = useQueryClient();
  return () => void qc.invalidateQueries({ queryKey: ['org-tree'] });
}

/** A small inline form that creates a department, a sub-department or a team. */
export function AddUnit({ type, parentId, parentName, kinds }: { type: OrgUnitNode['type']; parentId?: string; parentName?: string; kinds?: string[] }) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const [kind, setKind] = useState('');
  const refresh = useTreeRefresh();
  const label = type === 'DEPARTMENT' ? 'Add department' : type === 'SERVICE_LINE' ? 'Add sub-department' : 'Add team';
  const options = KINDS.filter(([k]) => (kinds ?? []).includes(k)).map(([value, text]) => ({ value, label: text }));
  const create = useMutation({
    mutationFn: () => api.request('/org-units', { method: 'POST', body: type === 'DEPARTMENT' ? { type, name: name.trim(), departmentKind: kind || options[0]?.value } : { type, name: name.trim(), parentId } }),
    onSuccess: () => {
      refresh();
      setOpen(false);
      setName('');
    },
  });
  if (!open) {
    return (
      <Button type="button" variant="outline" size="sm" onClick={() => setOpen(true)}>
        {label}
      </Button>
    );
  }
  const id = `new-${type}-${parentId ?? 'root'}`;
  return (
    <form
      className="space-y-3 rounded-md border border-line p-3"
      onSubmit={(e) => {
        e.preventDefault();
        if (name.trim()) create.mutate();
      }}
    >
      <p className="text-[13px] font-medium">{parentName ? `${label} in ${parentName}` : label}</p>
      {type === 'DEPARTMENT' && <SelectField id={`${id}-kind`} label="Department" value={kind || options[0]?.value || ''} onChange={(e) => setKind(e.target.value)} options={options} />}
      <div className="space-y-1.5">
        <label htmlFor={`${id}-name`} className="text-[13px] font-medium">
          Name
        </label>
        <Input placeholder="Enter a name" id={`${id}-name`} value={name} onChange={(e) => setName(e.target.value)} autoFocus maxLength={120} autoComplete="off" />
      </div>
      {create.isError && (
        <p role="alert" className="text-[13px] text-late-text">
          {errorText(create.error)}
        </p>
      )}
      <div className="flex gap-2">
        <Button type="submit" size="sm" variant="outline" disabled={!name.trim() || create.isPending}>
          {create.isPending ? 'Adding…' : 'Add'}
        </Button>
        <Button type="button" size="sm" variant="ghost" onClick={() => setOpen(false)}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

/** Rename or close a unit. Closing asks once and the server refuses while people or open units remain. */
export function UnitEdit({ unit }: { unit: OrgUnitNode }) {
  const [mode, setMode] = useState<'' | 'rename' | 'close'>('');
  const [name, setName] = useState(unit.name);
  const refresh = useTreeRefresh();
  const done = () => {
    refresh();
    setMode('');
  };
  const rename = useMutation({ mutationFn: () => api.request(`/org-units/${unit.id}`, { method: 'PATCH', body: { name: name.trim() } }), onSuccess: done });
  const close = useMutation({ mutationFn: () => api.request(`/org-units/${unit.id}/close`, { method: 'POST' }), onSuccess: done });
  const error = rename.isError ? errorText(rename.error) : close.isError ? errorText(close.error) : '';
  if (mode === '') {
    return (
      <span className="flex gap-3 text-[13px]">
        <button type="button" className="underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-ring" onClick={() => setMode('rename')}>
          Rename
        </button>
        <button type="button" className="underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-ring" onClick={() => setMode('close')}>
          Close
        </button>
      </span>
    );
  }
  return (
    <div className="w-full space-y-2 rounded-md border border-line p-3">
      {mode === 'rename' ? (
        <form
          className="flex flex-wrap items-end gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (name.trim() && name.trim() !== unit.name) rename.mutate();
          }}
        >
          <div className="space-y-1.5">
            <label htmlFor={`rename-${unit.id}`} className="text-[13px] font-medium">
              New name
            </label>
            <Input placeholder="Enter a name" id={`rename-${unit.id}`} value={name} onChange={(e) => setName(e.target.value)} autoFocus maxLength={120} />
          </div>
          <Button type="submit" size="sm" variant="outline" disabled={rename.isPending || !name.trim() || name.trim() === unit.name}>
            Save
          </Button>
          <Button type="button" size="sm" variant="ghost" onClick={() => setMode('')}>
            Cancel
          </Button>
        </form>
      ) : (
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span>Close {unit.name}? Its people must be removed first.</span>
          <Button type="button" size="sm" variant="destructive" disabled={close.isPending} onClick={() => close.mutate()}>
            Close it
          </Button>
          <Button type="button" size="sm" variant="ghost" onClick={() => setMode('')}>
            Keep
          </Button>
        </div>
      )}
      {error && (
        <p role="alert" className="text-[13px] text-late-text">
          {error}
        </p>
      )}
    </div>
  );
}

/** Make a person the Leader or Manager, remove them, or move them to another team. */
export function MemberActions({ unit, member, otherTeams }: { unit: OrgUnitNode; member: OrgMember; otherTeams: OrgUnitNode[] }) {
  const refresh = useTreeRefresh();
  const [confirming, setConfirming] = useState(false);
  const [moveTo, setMoveTo] = useState('');
  const headLabel = HEAD_LABEL[unit.type];
  const appoint = useMutation({ mutationFn: () => api.request(`/memberships/${member.membershipId}`, { method: 'PATCH', body: { position: 'HEAD' } }), onSuccess: refresh });
  const remove = useMutation({
    mutationFn: () => api.request(`/memberships/${member.membershipId}`, { method: 'DELETE' }),
    onSuccess: () => (setConfirming(false), refresh()),
  });
  const move = useMutation({
    mutationFn: () => api.request(`/memberships/${member.membershipId}/move`, { method: 'POST', body: { unitId: moveTo } }),
    onSuccess: () => (setMoveTo(''), refresh()),
  });
  const error = [appoint, remove, move].find((m) => m.isError);
  const canMove = unit.type === 'TEAM' && member.position === 'MEMBER' && otherTeams.length > 0;
  const canAppoint = !!unit.canAppointHead && member.position === 'MEMBER' && unit.type !== 'DEPARTMENT';
  if (!canAppoint && !unit.canRemoveMembers) return null;
  return (
    <span className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px]">
      {canAppoint && (
        <button type="button" disabled={appoint.isPending} className="underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-ring" onClick={() => appoint.mutate()}>
          Make {headLabel}
        </button>
      )}
      {unit.canRemoveMembers && canMove && (
        <select aria-label={`Move ${member.name} to another team`} value={moveTo} className="h-8 rounded-md border border-input bg-background px-2 text-[13px]" onChange={(e) => setMoveTo(e.target.value)}>
          <option value="">Move to…</option>
          {otherTeams.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name}
            </option>
          ))}
        </select>
      )}
      {moveTo && (
        <Button type="button" size="sm" variant="outline" disabled={move.isPending} onClick={() => move.mutate()}>
          Move
        </Button>
      )}
      {unit.canRemoveMembers &&
        (confirming ? (
          <span className="flex items-center gap-2">
            <span>Remove {member.name}?</span>
            <Button type="button" size="sm" variant="destructive" disabled={remove.isPending} onClick={() => remove.mutate()}>
              Remove
            </Button>
            <Button type="button" size="sm" variant="ghost" onClick={() => setConfirming(false)}>
              Keep
            </Button>
          </span>
        ) : (
          <button type="button" className="underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-ring" onClick={() => setConfirming(true)}>
            Remove
          </button>
        ))}
      {error && (
        <span role="alert" className="text-late-text">
          {errorText(error.error)}
        </span>
      )}
    </span>
  );
}
