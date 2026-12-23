'use client';

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { api, ApiError } from '@/lib/api';
import { errorText, refreshPeople } from '@/lib/org/org';

type Candidate = { id: string; employeeId: string; fullName: string };

/** Search by name or employee ID, then pick one person. */
function LeadPicker({ id, picked, onPick, teamId, label = 'Team Lead (name or employee ID)' }: { label?: string; id: string; picked: Candidate | null; onPick: (c: Candidate | null) => void; /** Picking this team's Lead: its own members are offered too. */ teamId?: string }) {
  const [q, setQ] = useState('');
  const search = q.trim();
  const candidates = useQuery({
    queryKey: ['candidates', search, teamId ?? null],
    queryFn: () => api.request<Candidate[]>(`/memberships/candidates?q=${encodeURIComponent(search)}${teamId ? `&teamId=${encodeURIComponent(teamId)}` : ''}`),
    enabled: search.length >= 2 && !picked,
  });
  if (picked) {
    return (
      <p className="text-sm">
        {picked.fullName} <span className="tabular-nums text-xs text-muted-foreground">{picked.employeeId}</span>{' '}
        <button type="button" className="text-sm underline" onClick={() => onPick(null)}>
          Change
        </button>
      </p>
    );
  }
  return (
    <div className="space-y-1.5">
      <label htmlFor={id} className="text-sm font-medium">
        {label}
      </label>
      <Input placeholder="Search by name or ID" id={id} value={q} onChange={(e) => setQ(e.target.value)} autoComplete="off" />
      {search.length > 0 && search.length < 2 && <p className="text-xs text-ink-3">Type at least 2 characters.</p>}
      {search.length >= 2 && candidates.isFetching && !candidates.data && <p className="text-xs text-ink-3">Searching…</p>}
      {candidates.isError && (
        <p role="alert" className="text-xs text-late-text">
          {errorText(candidates.error)}
        </p>
      )}
      {search.length >= 2 && candidates.data?.length === 0 && <p className="text-xs text-ink-3">No one found. A person in another team must leave it first.</p>}
      <ul>
        {(candidates.data ?? []).map((c) => (
          <li key={c.id}>
            <button type="button" className="flex min-h-10 w-full items-center justify-between rounded-md px-2 text-left text-sm hover:bg-surface-2" onClick={() => onPick(c)}>
              <span>{c.fullName}</span>
              <span className="tabular-nums text-xs text-muted-foreground">{c.employeeId}</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Create a team under a parent with its Lead in one step. `leadOptional` (Super Admin, ADR 0099): the leader can come later. */
export function CreateTeam({ parentId, parentName, startOpen, onClose, leadOptional = false, noLeadPicker = false }: { leadOptional?: boolean; /** ADR 0112: a Manager makes the team empty and adds its Leader with Add member. */ noLeadPicker?: boolean; parentId: string; parentName: string; startOpen?: boolean; onClose?: () => void }) {
  const [open, setOpenState] = useState(!!startOpen);
  const setOpen = (v: boolean) => {
    setOpenState(v);
    if (!v) onClose?.();
  };
  const [name, setName] = useState('');
  const [lead, setLead] = useState<Candidate | null>(null);
  const qc = useQueryClient();
  const create = useMutation({
    mutationFn: () =>
      lead
        ? api.request('/org-units/teams', { method: 'POST', body: { name: name.trim(), parentId, leadUserId: lead.id } })
        : api.request('/org-units', { method: 'POST', body: { type: 'TEAM', name: name.trim(), parentId } }),
    onSuccess: () => {
      void refreshPeople(qc);
      setOpen(false);
      setName('');
      setLead(null);
    },
  });
  if (!open) {
    return (
      <Button type="button" variant="outline" size="sm" onClick={() => setOpen(true)}>
        Create team
      </Button>
    );
  }
  return (
    <form
      className="space-y-3 rounded-md border border-line p-3"
      onSubmit={(e) => {
        e.preventDefault();
        if (name.trim() && (lead || leadOptional)) create.mutate();
      }}
    >
      <p className="text-sm font-medium">Create team in {parentName}</p>
      <div className="space-y-1.5">
        <label htmlFor={`team-name-${parentId}`} className="text-sm font-medium">
          Team name
        </label>
        <Input placeholder="Enter a name" id={`team-name-${parentId}`} value={name} onChange={(e) => setName(e.target.value)} maxLength={120} autoComplete="off" />
      </div>
      {noLeadPicker ? (
        <p className="text-xs text-ink-3">Add the Leader afterwards with Add member.</p>
      ) : (
        <LeadPicker id={`team-lead-${parentId}`} picked={lead} onPick={setLead} label={leadOptional ? 'Leader (optional, name or employee ID)' : undefined} />
      )}
      {create.isError && (
        <p role="alert" className="text-sm text-late-text">
          {errorText(create.error)}
        </p>
      )}
      <div className="flex gap-2">
        <Button type="submit" size="sm" disabled={!name.trim() || (!lead && !leadOptional) || create.isPending}>
          {create.isPending ? 'Creating…' : 'Create team'}
        </Button>
        <Button type="button" size="sm" variant="ghost" onClick={() => setOpen(false)}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

/** ADR 0116: the person is a plain Member of one Operation team, so the server may move them up. */
export const canMoveUp = (e: unknown): boolean => e instanceof ApiError && e.code === 'MOVE_FROM_TEAM';

/** Change a team's Lead in one step. Shown only where the tree says canChangeLead. */
export function ChangeLead({ teamId, teamName, startOpen, onClose, hasLead = true, several = false, who = 'Lead' }: { /** What the person becomes; a service line has Operations Managers. */ who?: string; /** ADR 0099: a Sales team; the new leader joins the others. */ several?: boolean; teamId: string; teamName: string; startOpen?: boolean; onClose?: () => void; /** False: the team has no Lead yet, so the form adds one. */ hasLead?: boolean }) {
  const [open, setOpenState] = useState(!!startOpen);
  const setOpen = (v: boolean) => {
    setOpenState(v);
    if (!v) onClose?.();
  };
  const [lead, setLead] = useState<Candidate | null>(null);
  const qc = useQueryClient();
  const change = useMutation({
    mutationFn: (moveFromTeam: boolean = false) =>
      api.request(`/org-units/${teamId}/lead`, { method: 'PATCH', body: { userId: lead!.id, ...(moveFromTeam ? { moveFromTeam: true } : {}) } }),
    onSuccess: () => {
      void refreshPeople(qc);
      setOpen(false);
      setLead(null);
    },
  });
  if (!open) {
    return (
      <Button type="button" variant="outline" size="sm" onClick={() => setOpen(true)}>
        {hasLead ? 'Change Team Lead' : 'Add Team Lead'}
      </Button>
    );
  }
  return (
    <form
      className="space-y-3 rounded-md border border-line p-3"
      onSubmit={(e) => {
        e.preventDefault();
        if (lead) change.mutate(false);
      }}
    >
      <p className="text-sm font-medium">{several ? `Add another ${who === 'Lead' ? 'leader' : who} to ${teamName}. The others stay.` : hasLead ? `New ${who} for ${teamName}` : `Add ${who === 'Lead' ? 'a Lead' : `an ${who}`} to ${teamName}`}</p>
      <LeadPicker
        id={`lead-${teamId}`}
        label={who === 'Lead' ? undefined : who}
        picked={lead}
        onPick={(c) => {
          change.reset();
          setLead(c);
        }}
        teamId={teamId}
      />
      {change.isError && (
        <div role="alert" className="space-y-2">
          <p className="text-sm text-late-text">{errorText(change.error)}</p>
          {canMoveUp(change.error) && lead && (
            <div className="rounded-md border border-amber bg-amber/15 px-3 py-2 text-sm text-amber-ink">
              <p>Or move {lead.fullName} up now: they leave their team and become {who === 'Lead' ? 'the Lead' : `an ${who}`}. Their open orders there go back to the team&apos;s Unassigned list.</p>
              <Button type="button" size="sm" className="mt-2" disabled={change.isPending} onClick={() => change.mutate(true)}>
                Move up and make {who}
              </Button>
            </div>
          )}
        </div>
      )}
      <div className="flex gap-2">
        <Button type="submit" size="sm" disabled={!lead || change.isPending}>
          {change.isPending ? 'Saving…' : `Make ${who}`}
        </Button>
        <Button type="button" size="sm" variant="ghost" onClick={() => setOpen(false)}>
          Cancel
        </Button>
      </div>
    </form>
  );
}
