'use client';

import { useCallback, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import type { MenuItem } from '@/components/ui/menu';
import { Input } from '@/components/ui/input';
import { api } from '@/lib/api';
import { errorText, type ClosedUnit, type OrgMember, type OrgUnitNode } from '@/lib/org/org';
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
export function AddUnit({
  type,
  parentId,
  parentName,
  kinds,
  text,
  startOpen,
  onClose,
}: {
  type: OrgUnitNode['type'];
  /** The button's words, when the page has its own name for the unit. */
  text?: string;
  parentId?: string;
  parentName?: string;
  kinds?: string[];
  /** Opened from a menu: show the form straight away and tell the opener when it closes. */
  startOpen?: boolean;
  onClose?: () => void;
}) {
  const [open, setOpenState] = useState(!!startOpen);
  const setOpen = (v: boolean) => {
    setOpenState(v);
    if (!v) onClose?.();
  };
  const [name, setName] = useState('');
  const [kind, setKind] = useState('');
  const refresh = useTreeRefresh();
  const label = text ?? (type === 'DEPARTMENT' ? 'Add department' : type === 'SERVICE_LINE' ? 'Add sub-department' : 'Add team');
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
      <p className="text-sm font-medium">{parentName ? `${label} in ${parentName}` : label}</p>
      {type === 'DEPARTMENT' && <SelectField id={`${id}-kind`} label="Department" value={kind || options[0]?.value || ''} onChange={(e) => setKind(e.target.value)} options={options} />}
      <div className="space-y-1.5">
        <label htmlFor={`${id}-name`} className="text-sm font-medium">
          Name
        </label>
        <Input placeholder="Enter a name" id={`${id}-name`} value={name} onChange={(e) => setName(e.target.value)} autoFocus maxLength={120} autoComplete="off" />
      </div>
      {create.isError && (
        <p role="alert" className="text-sm text-late-text">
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
export function UnitEdit({ unit, start, onClose, opsTeam = false }: { unit: OrgUnitNode; /** An Operation team: the sheet may keep its old name. */ opsTeam?: boolean; /** Opened from a menu: which form to show first. */ start?: 'rename' | 'close'; onClose?: () => void }) {
  const [mode, setModeState] = useState<'' | 'rename' | 'close'>(start ?? '');
  const setMode = (m: '' | 'rename' | 'close') => {
    setModeState(m);
    if (m === '') onClose?.();
  };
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
      <span className="flex gap-3 text-sm">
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
            <label htmlFor={`rename-${unit.id}`} className="text-sm font-medium">
              New name
            </label>
            <Input placeholder="Enter a name" id={`rename-${unit.id}`} value={name} onChange={(e) => setName(e.target.value)} autoFocus maxLength={120} />
          </div>
          {opsTeam && <p className="order-last w-full text-xs text-ink-3">The KAM sheet may keep the old name. It still goes to this team.</p>}
          <Button type="submit" size="sm" variant="outline" disabled={rename.isPending || !name.trim() || name.trim() === unit.name}>
            Save
          </Button>
          <Button type="button" size="sm" variant="ghost" onClick={() => setMode('')}>
            Cancel
          </Button>
        </form>
      ) : (
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span>Close {unit.name}? Its people must be removed and its projects finished first. You can reopen it later.</span>
          <Button type="button" size="sm" variant="destructive" disabled={close.isPending} onClick={() => close.mutate()}>
            Close it
          </Button>
          <Button type="button" size="sm" variant="ghost" onClick={() => setMode('')}>
            Keep
          </Button>
        </div>
      )}
      {error && (
        <p role="alert" className="text-sm text-late-text">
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
  const canRemove = !!unit.canRemoveMembers || (!!unit.canRemoveTeamMembers && member.position === 'MEMBER');
  if (!canAppoint && !canRemove) return null;
  return (
    <span className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
      {canAppoint && (
        <button type="button" disabled={appoint.isPending} className="underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-ring" onClick={() => appoint.mutate()}>
          Make {headLabel}
        </button>
      )}
      {unit.canRemoveMembers && canMove && (
        <select aria-label={`Move ${member.name} to another team`} value={moveTo} className="h-8 rounded-md border border-input bg-background px-2 text-sm" onChange={(e) => setMoveTo(e.target.value)}>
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
      {canRemove &&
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

/**
 * The same three membership actions as MemberActions, as menu items for a member row:
 * make Leader or Manager, move to another team, remove. Move and remove ask in a small dialog.
 */
export function useMembershipActions(unit: OrgUnitNode, member: OrgMember, otherTeams: OrgUnitNode[], /** ADR 0099: the Super Admin also takes leaders off, and sets the BDT leader. */ admin = false): { items: MenuItem[]; error: string; node: React.ReactNode } {
  const refresh = useTreeRefresh();
  const [mode, setMode] = useState<'' | 'move' | 'remove'>('');
  const [moveTo, setMoveTo] = useState('');
  const headLabel = HEAD_LABEL[unit.type];
  const bdt = unit.type === 'DEPARTMENT' && unit.departmentKind === 'BDT';
  const appoint = useMutation({
    mutationFn: (position: 'HEAD' | 'MANAGER' | 'MEMBER') => api.request(`/memberships/${member.membershipId}`, { method: 'PATCH', body: { position } }),
    onSuccess: refresh,
  });
  const remove = useMutation({
    mutationFn: () => api.request(`/memberships/${member.membershipId}`, { method: 'DELETE' }),
    onSuccess: () => (setMode(''), refresh()),
  });
  const move = useMutation({
    mutationFn: () => api.request(`/memberships/${member.membershipId}/move`, { method: 'POST', body: { unitId: moveTo } }),
    onSuccess: () => (setMoveTo(''), setMode(''), refresh()),
  });
  const close = useCallback(() => setMode(''), []);
  const canMove = unit.type === 'TEAM' && member.position === 'MEMBER' && otherTeams.length > 0;
  const canAppoint = !!unit.canAppointHead && member.position === 'MEMBER' && (unit.type !== 'DEPARTMENT' || (bdt && admin));
  const canDemote = !!unit.canAppointHead && (member.position === 'HEAD' || member.position === 'MANAGER') && (admin || unit.severalLeaders === true);
  const items: MenuItem[] = [];
  if (canAppoint) items.push({ label: `Make ${bdt ? 'Leader' : headLabel}`, onSelect: () => appoint.mutate(bdt ? 'MANAGER' : 'HEAD') });
  if (canDemote) items.push({ label: `Remove as ${(bdt ? 'Leader' : headLabel).toLowerCase()}`, onSelect: () => appoint.mutate('MEMBER') });
  if (unit.canRemoveMembers && canMove) items.push({ label: 'Move to another team', onSelect: () => (move.reset(), setMode('move')) });
  if (unit.canRemoveMembers || (unit.canRemoveTeamMembers && member.position === 'MEMBER')) items.push({ label: `Remove from ${UNIT_LABEL[unit.type].toLowerCase()}`, danger: true, onSelect: () => (remove.reset(), setMode('remove')) });
  const node = (
    <>
      {mode === 'move' && (
        <Dialog title={`Move ${member.name}`} subtitle={`From ${unit.name}`} onClose={close}>
          <div className="space-y-3">
            <select
              aria-label={`Move ${member.name} to another team`}
              value={moveTo}
              className="h-9 w-full rounded-lg border border-input bg-background px-3 text-sm"
              onChange={(e) => setMoveTo(e.target.value)}
            >
              <option value="">Move to…</option>
              {otherTeams.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
            {move.isError && (
              <p role="alert" className="text-sm text-late-text">
                {errorText(move.error)}
              </p>
            )}
            <div className="flex gap-2">
              <Button type="button" disabled={!moveTo || move.isPending} onClick={() => move.mutate()}>
                Move
              </Button>
              <Button type="button" variant="ghost" onClick={close}>
                Cancel
              </Button>
            </div>
          </div>
        </Dialog>
      )}
      {mode === 'remove' && (
        <Dialog title={`Remove ${member.name}?`} subtitle={`From ${unit.name}`} onClose={close}>
          <div className="space-y-3">
            <p className="text-sm">They leave {unit.name}. Their account stays.</p>
            {remove.isError && (
              <p role="alert" className="text-sm text-late-text">
                {errorText(remove.error)}
              </p>
            )}
            <div className="flex gap-2">
              <Button type="button" variant="destructive" disabled={remove.isPending} onClick={() => remove.mutate()}>
                Remove
              </Button>
              <Button type="button" variant="ghost" onClick={close}>
                Keep
              </Button>
            </div>
          </div>
        </Dialog>
      )}
    </>
  );
  return { items, error: appoint.isError ? errorText(appoint.error) : '', node };
}

/** ADR 0099: move a team to another sub-department of its department, or straight under it. */
export function MoveTeam({ unit, places, onClose }: { unit: OrgUnitNode; places: { id: string; name: string }[]; onClose: () => void }) {
  const refresh = useTreeRefresh();
  const [to, setTo] = useState('');
  const move = useMutation({ mutationFn: () => api.request(`/org-units/${unit.id}/move`, { method: 'POST', body: { parentId: to } }), onSuccess: () => (refresh(), onClose()) });
  return (
    <Dialog title={`Move ${unit.name}`} subtitle="Its people and projects stay with it." onClose={onClose}>
      <div className="space-y-3">
        <SelectField id="move-team-to" label="Move under" value={to} onChange={(e) => setTo(e.target.value)} placeholder="Choose" options={places.map((p) => ({ value: p.id, label: p.name }))} />
        {move.isError && (
          <p role="alert" className="text-sm text-late-text">
            {errorText(move.error)}
          </p>
        )}
        <div className="flex gap-2">
          <Button type="button" disabled={!to || move.isPending} onClick={() => move.mutate()}>
            {move.isPending ? 'Moving…' : 'Move team'}
          </Button>
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancel
          </Button>
        </div>
      </div>
    </Dialog>
  );
}

/** ADR 0099: the closed units, folded, each with Reopen. Super Admin only. */
export function ClosedUnits({ units }: { units: ClosedUnit[] }) {
  const refresh = useTreeRefresh();
  const open = useMutation({ mutationFn: (id: string) => api.request(`/org-units/${id}/reopen`, { method: 'POST' }), onSuccess: refresh });
  if (units.length === 0) return null;
  return (
    <details className="rounded-xl bg-paper shadow-card">
      <summary className="cursor-pointer px-4 py-3 text-sm font-medium text-ink">
        Closed teams and sub-departments <span className="font-normal text-ink-3">{units.length}</span>
      </summary>
      {open.isError && (
        <p role="alert" className="px-4 pb-2 text-sm text-late-text">
          {errorText(open.error)}
        </p>
      )}
      <ul className="divide-y divide-line border-t border-line">
        {units.map((u) => (
          <li key={u.id} className="flex items-center justify-between gap-3 px-4 py-2 text-sm">
            <span className="min-w-0">
              <span className="block truncate text-ink">{u.name}</span>
              <span className="block truncate text-xs text-ink-3">{[UNIT_LABEL[u.type], u.parentName].filter(Boolean).join(' · ')}</span>
            </span>
            {u.canReopen ? (
              <Button type="button" size="sm" variant="outline" aria-label={`Reopen ${u.name}`} disabled={open.isPending} onClick={() => open.mutate(u.id)}>
                Reopen
              </Button>
            ) : (
              <span className="shrink-0 text-xs text-ink-3">Reopen {u.parentName} first</span>
            )}
          </li>
        ))}
      </ul>
    </details>
  );
}
