'use client';

import { useState } from 'react';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { SearchInput, Select } from '@/components/ui/controls';
import { Table, Td, Th, Tr } from '@/components/ui/table';
import { ListFooter } from '@/components/work/list-footer';
import { DeleteProfileDialog, RenameInline } from '@/components/profiles/profile-actions';
import { ProfileLog } from '@/components/profiles/profile-log';
import { api } from '@/lib/api';
import { useAccess } from '@/lib/auth/access';
import { formatDateTime } from '@/lib/ops/types';
import { opsTeamError } from '@/lib/ops/team';
import { errorText, useOrgTree } from '@/lib/org/org';

type Team = { id: string; name: string };
type Row = {
  id: string;
  name: string;
  aliases: string[];
  team: Team | null;
  /** T-305 / ADR 0060 Q3: where this profile's new orders go when Delivered By names no team. */
  defaultOpsTeamId?: string | null;
  projectCount: number;
  createdAt: string;
  updatedAt: string;
  canDelete: boolean;
};
type Filters = { teamId: string; unassigned: boolean; noProjects: boolean; q: string };
type AssignResult = { moved: { id: string }[]; alreadyHere: { id: string }[]; linkedProjects: number };

const LIMIT = 50;
const assignSummary = (r: AssignResult) =>
  [`Assigned ${r.moved.length}`, r.alreadyHere.length ? `Already there ${r.alreadyHere.length}` : '', r.linkedProjects ? `${r.linkedProjects} projects linked` : '']
    .filter(Boolean)
    .join(' · ');

/** A team picker that acts as soon as a team is chosen. */
function TeamPicker({ teams, label, exclude, onPick, disabled }: { teams: Team[]; label: string; exclude?: string; onPick: (teamId: string) => void; disabled?: boolean }) {
  return (
    <Select
      aria-label={label}
      className="h-8 w-40 text-[13px]"
      value=""
      disabled={disabled}
      onChange={(e) => e.target.value && onPick(e.target.value)}
    >
      <option value="">{label}</option>
      {teams
        .filter((t) => t.id !== exclude)
        .map((t) => (
          <option key={t.id} value={t.id}>
            {t.name}
          </option>
        ))}
    </Select>
  );
}

/** T-305: the profile field "Default Ops team". Saves as soon as a team is picked; "None" clears it. */
export function DefaultOpsTeamPicker({ profile, teams, disabled, onPick }: { profile: Pick<Row, 'id' | 'name' | 'defaultOpsTeamId'>; teams: Team[]; disabled?: boolean; onPick: (teamId: string | null) => void }) {
  const current = profile.defaultOpsTeamId ?? '';
  return (
    <Select aria-label={`Default Ops team for ${profile.name}`} className="h-8 w-40 text-[13px]" value={current} disabled={disabled} onChange={(e) => e.target.value !== current && onPick(e.target.value || null)}>
      <option value="">None</option>
      {current && !teams.some((t) => t.id === current) && <option value={current}>Another team</option>}
      {teams.map((t) => (
        <option key={t.id} value={t.id}>
          {t.name}
        </option>
      ))}
    </Select>
  );
}

/**
 * ADR 0048: every Sales profile for Super Admin, and a Sales Manager's teams plus the unassigned ones. Rename,
 * assign or move, remove from a team, delete when unused, bulk assign, and the log.
 */
export function ProfilesPage() {
  const qc = useQueryClient();
  const access = useAccess();
  const allowed = access.data?.capabilities?.canManageProfiles;
  const [draft, setDraft] = useState('');
  const [f, setF] = useState<Filters>({ teamId: '', unassigned: false, noProjects: false, q: '' });
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [renaming, setRenaming] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<Row | null>(null);
  const [notice, setNotice] = useState('');

  const teams = useQuery({
    queryKey: ['profile-teams'],
    enabled: !!allowed,
    queryFn: () => api.request<{ teams: Team[] }>('/profile-stations/teams'),
  });
  const teamList = teams.data?.teams ?? [];
  // T-305: the active Operation teams, for the Default Ops team field.
  const tree = useOrgTree();
  const opsTeams: Team[] = (tree.data?.units ?? []).filter((u) => u.type === 'TEAM' && u.departmentKind === 'OPERATION' && u.isActive).map((u) => ({ id: u.id, name: u.name }));

  const list = useInfiniteQuery({
    queryKey: ['profiles-manage', f],
    enabled: !!allowed,
    initialPageParam: '',
    queryFn: ({ pageParam }) => {
      const q = new URLSearchParams({ limit: String(LIMIT) });
      if (f.teamId) q.set('teamId', f.teamId);
      if (f.unassigned) q.set('unassigned', '1');
      if (f.noProjects) q.set('noProjects', '1');
      if (f.q) q.set('q', f.q);
      if (pageParam) q.set('cursor', pageParam);
      return api.requestFull<Row[], { nextCursor: string | null }>(`/profiles/manage?${q}`);
    },
    getNextPageParam: (last) => last.meta?.nextCursor ?? undefined,
  });
  const rows = list.data?.pages.flatMap((p) => p.data ?? []) ?? [];

  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ['profiles-manage'] });
    void qc.invalidateQueries({ queryKey: ['profile-log'] });
    void qc.invalidateQueries({ queryKey: ['team-profiles'] });
  };
  const assign = useMutation({
    mutationFn: (v: { teamId: string; profileIds: string[] }) => api.request<AssignResult>('/profiles/assign', { method: 'POST', body: v }),
    onSuccess: (r) => {
      setNotice(assignSummary(r));
      setSelected(new Set());
      refresh();
    },
  });
  const remove = useMutation({
    mutationFn: (r: Row) => api.request(`/teams/${r.team?.id}/profiles/${r.id}`, { method: 'DELETE' }),
    onSuccess: (_d, r) => (setNotice(`${r.name} removed from ${r.team?.name ?? 'its team'}`), refresh()),
  });
  const setOpsTeam = useMutation({
    mutationFn: (v: { id: string; teamId: string | null }) => api.request(`/profiles/${v.id}/default-ops-team`, { method: 'PATCH', body: { teamId: v.teamId } }),
    onSuccess: () => (setNotice('Saved.'), refresh()),
  });
  // A profile name new in the KAM sheet must exist here before Sales can import its orders.
  const [newName, setNewName] = useState('');
  const create = useMutation({
    mutationFn: (name: string) => api.request<{ name: string }>('/profiles', { method: 'POST', body: { name } }),
    onSuccess: (p) => (setNotice(`${p.name} added. Give it a team with Add to team.`), setNewName(''), refresh()),
  });
  const error = [assign, remove, create].find((m) => m.isError);

  if (access.isSuccess && !allowed) return <p className="text-muted-foreground">Only a Super Admin or a Sales Manager can open Profiles.</p>;

  const toggle = (id: string) =>
    setSelected((s) => {
      const next = new Set(s);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  return (
    <section className="space-y-6">
      <h1>Profiles</h1>

      <div className="flex flex-wrap items-end gap-3">
        <form
          role="search"
          className="flex items-end gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            setF((x) => ({ ...x, q: draft.trim() }));
          }}
        >
          <SearchInput aria-label="Search profiles" placeholder="Name or old name" value={draft} onChange={(e) => setDraft(e.target.value)} onClear={() => (setDraft(''), setF((x) => ({ ...x, q: '' })))} />
        </form>
        <Select aria-label="Team" className="h-9 w-44" value={f.teamId} onChange={(e) => setF((x) => ({ ...x, teamId: e.target.value, unassigned: false }))}>
          <option value="">All teams</option>
          {teamList.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name}
            </option>
          ))}
        </Select>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={f.unassigned} onChange={(e) => setF((x) => ({ ...x, unassigned: e.target.checked, teamId: '' }))} />
          Unassigned
        </label>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={f.noProjects} onChange={(e) => setF((x) => ({ ...x, noProjects: e.target.checked }))} />
          No projects
        </label>
        <form
          className="flex items-end gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (newName.trim()) create.mutate(newName.trim());
          }}
        >
          <SearchInput aria-label="New profile name" placeholder="New profile name, as in the KAM sheet" value={newName} onChange={(e) => setNewName(e.target.value)} onClear={() => setNewName('')} />
          <Button type="submit" size="sm" disabled={!newName.trim() || create.isPending}>
            {create.isPending ? 'Adding…' : 'Add profile'}
          </Button>
        </form>
      </div>

      {selected.size > 0 && (
        <div className="flex flex-wrap items-center gap-3 rounded-md border border-line bg-surface-2 px-3 py-2 text-sm" role="region" aria-label="Selected profiles">
          <span>{selected.size} selected</span>
          <TeamPicker teams={teamList} label="Assign to team" disabled={assign.isPending} onPick={(teamId) => assign.mutate({ teamId, profileIds: [...selected] })} />
          <Button type="button" size="sm" variant="ghost" onClick={() => setSelected(new Set())}>
            Clear
          </Button>
        </div>
      )}
      {notice && (
        <p role="status" className="text-[13px]">
          {notice}
        </p>
      )}
      {error && (
        <p role="alert" className="text-[13px] text-late-text">
          {errorText(error.error)}
        </p>
      )}
      {setOpsTeam.isError && (
        <p role="alert" className="text-[13px] text-late-text">
          {opsTeamError(setOpsTeam.error)}
        </p>
      )}

      {list.isError && rows.length === 0 && <p className="text-late-text">Could not load the profiles. Reload the page to try again.</p>}
      {list.isSuccess && rows.length === 0 && <p className="text-muted-foreground">No profiles match. Clear the filters to see more.</p>}
      {rows.length > 0 && (
        <div className="overflow-x-auto">
          <Table>
            <thead>
              <Tr>
                <Th className="w-8">
                  <span className="sr-only">Select</span>
                </Th>
                <Th>Profile</Th>
                <Th>Old names</Th>
                <Th>Sales team</Th>
                <Th>Default Ops team</Th>
                <Th>Projects</Th>
                <Th>Created</Th>
                <Th>Last change</Th>
                <Th>Actions</Th>
              </Tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <Tr key={r.id}>
                  <Td>
                    <input type="checkbox" aria-label={`Select ${r.name}`} checked={selected.has(r.id)} onChange={() => toggle(r.id)} />
                  </Td>
                  <Td className="font-medium">
                    {renaming === r.id ? <RenameInline profile={r} onCancel={() => setRenaming(null)} onDone={() => (setRenaming(null), refresh())} /> : r.name}
                  </Td>
                  <Td className="text-[13px] text-ink-2">{r.aliases.length ? r.aliases.join(', ') : '—'}</Td>
                  <Td>{r.team?.name ?? <span className="text-ink-2">Unassigned</span>}</Td>
                  <Td>
                    <DefaultOpsTeamPicker profile={r} teams={opsTeams} disabled={setOpsTeam.isPending} onPick={(teamId) => setOpsTeam.mutate({ id: r.id, teamId })} />
                  </Td>
                  <Td>{r.projectCount}</Td>
                  <Td className="whitespace-nowrap text-[13px]">{formatDateTime(r.createdAt)}</Td>
                  <Td className="whitespace-nowrap text-[13px]">{formatDateTime(r.updatedAt)}</Td>
                  <Td>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Button type="button" size="sm" variant="ghost" aria-label={`Rename ${r.name}`} onClick={() => setRenaming(r.id)}>
                        Rename
                      </Button>
                      <TeamPicker
                        teams={teamList}
                        label={r.team ? 'Move to team…' : 'Add to team…'}
                        exclude={r.team?.id}
                        disabled={assign.isPending}
                        onPick={(teamId) => assign.mutate({ teamId, profileIds: [r.id] })}
                      />
                      {r.team && (
                        <Button type="button" size="sm" variant="ghost" aria-label={`Remove ${r.name} from ${r.team.name}`} disabled={remove.isPending} onClick={() => remove.mutate(r)}>
                          Remove
                        </Button>
                      )}
                      {r.canDelete && (
                        <Button type="button" size="sm" variant="ghost" aria-label={`Delete ${r.name}`} onClick={() => setDeleting(r)}>
                          Delete
                        </Button>
                      )}
                    </div>
                  </Td>
                </Tr>
              ))}
            </tbody>
          </Table>
        </div>
      )}
      <ListFooter hasMore={!!list.hasNextPage} loading={list.isFetchingNextPage || (list.isPending && !!allowed)} failed={list.isError && rows.length > 0} onMore={() => void list.fetchNextPage()} />

      {deleting && <DeleteProfileDialog profile={deleting} onClose={() => setDeleting(null)} onDone={() => (setDeleting(null), setNotice(`${deleting.name} deleted`), refresh())} />}

      {allowed && <ProfileLog />}
    </section>
  );
}
