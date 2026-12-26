'use client';

import { useEffect, useState } from 'react';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { IdCard, KeyRound, Pencil, Plus, Trash2, Upload } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Chip, ProfileMark } from '@/components/ui/display';
import { EmptyCard } from '@/components/ui/feedback';
import { PageHeader } from '@/components/ui/page';
import { FilterPick, FilterToggle } from '@/components/ui/pick-pill';
import { SearchInput, Select } from '@/components/ui/controls';
import { Table, Td, Th, Tr } from '@/components/ui/table';
import { Pager } from '@/components/pager';
import { AddProfileDialog, type ProfileOptions } from '@/components/profiles/add-profile';
import { DeleteProfileDialog, RenameInline, type DeleteResult } from '@/components/profiles/profile-actions';
import { ProfileAccessView } from '@/components/profiles/profile-access';
import { ProfileCsvDialog } from '@/components/profiles/profile-csv';
import { ProfileLog } from '@/components/profiles/profile-log';
import { api } from '@/lib/api';
import { useAccess } from '@/lib/auth/access';
import { type PageMeta } from '@/lib/ops/types';
import { errorText } from '@/lib/org/org';

type Team = { id: string; name: string };
type Row = {
  id: string;
  name: string;
  aliases: string[];
  team: Team | null;
  /** T-305 / ADR 0060 Q3: where this profile's new orders go when Delivered By names no team. */
  defaultOpsTeamId?: string | null;
  projectCount: number;
  /** ADR 0122: projects with status WIP. */
  wipCount?: number;
  /** ADR 0122: who holds the profile now. */
  holder?: { id: string; name: string } | null;
  createdAt: string;
  updatedAt: string;
  canDelete: boolean;
  /** ADR 0098: may go to another team (a Lead keeps profiles in the own team). */
  canMove?: boolean;
};
type Filters = { teamId: string; unassigned: boolean; noProjects: boolean; q: string };
type AssignResult = { moved: { id: string }[]; alreadyHere: { id: string }[]; linkedProjects: number };

const LIMIT = 20;
const assignSummary = (r: AssignResult) =>
  [`Assigned ${r.moved.length}`, r.alreadyHere.length ? `Already there ${r.alreadyHere.length}` : '', r.linkedProjects ? `${r.linkedProjects} projects linked` : '']
    .filter(Boolean)
    .join(', ');

/** A team picker that acts as soon as a team is chosen. */
function TeamPicker({ teams, label, exclude, onPick, disabled }: { teams: Team[]; label: string; exclude?: string; onPick: (teamId: string) => void; disabled?: boolean }) {
  return (
    <Select
      aria-label={label}
      className="h-9 w-40"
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

/** ADR 0122: who holds the profile now, with a small live dot (still under reduced motion), or "No holder". */
export function HolderCell({ holder }: { holder: Row['holder'] }) {
  if (!holder) return <span className="text-sm text-ink-3">No holder</span>;
  return (
    <span className="inline-flex items-center gap-2 text-sm text-ink">
      <span aria-hidden data-testid="holder-dot" className="relative flex h-2 w-2 shrink-0">
        <span className="absolute inline-flex h-full w-full rounded-full bg-done opacity-60 motion-safe:animate-ping" />
        <span className="relative inline-flex h-2 w-2 rounded-full bg-done" />
      </span>
      <span className="truncate">{holder.name}</span>
      <span className="sr-only">(holding now)</span>
    </span>
  );
}

/** ADR 0122: the Sales team as a dropdown. Picking a team moves the profile at once; the last option takes it out of its team. */
function TeamCell({ row, teams, canRemove, disabled, onMove, onRemove }: { row: Row; teams: Team[]; canRemove: boolean; disabled: boolean; onMove: (teamId: string) => void; onRemove: () => void }) {
  const options = row.canMove ? teams.filter((t) => t.id !== row.team?.id) : [];
  if (options.length === 0 && !(canRemove && row.team)) return <>{row.team?.name ?? <Chip tone="warn">Unassigned</Chip>}</>;
  return (
    <Select
      aria-label={`Sales team for ${row.name}`}
      className="h-9 w-44"
      value={row.team?.id ?? ''}
      disabled={disabled}
      onChange={(e) => (e.target.value === 'remove' ? onRemove() : e.target.value && onMove(e.target.value))}
    >
      {row.team ? <option value={row.team.id}>{row.team.name}</option> : <option value="">Unassigned</option>}
      {options.map((t) => (
        <option key={t.id} value={t.id}>
          {t.name}
        </option>
      ))}
      {canRemove && row.team && <option value="remove">Remove from {row.team.name}</option>}
    </Select>
  );
}

/**
 * ADR 0048, 0098, 0122: every Sales profile for Super Admin and BDT with profile access, a Sales Manager's teams plus
 * the unassigned ones, and a Lead's own team. Add, edit, move, remove from a team, delete (or hide when used), bulk
 * assign, CSV upload, the log, and (Super Admin) who in BDT has profile access.
 */
export function ProfilesPage({ tabs }: { /** Under the title. */ tabs?: React.ReactNode }) {
  const qc = useQueryClient();
  const access = useAccess();
  const allowed = access.data?.capabilities?.canManageProfiles;
  const [draft, setDraft] = useState('');
  const [f, setF] = useState<Filters>({ teamId: '', unassigned: false, noProjects: false, q: '' });
  // The list follows the typing, a moment after the last key.
  useEffect(() => {
    const t = setTimeout(() => setF((x) => (x.q === draft.trim() ? x : { ...x, q: draft.trim() })), 300);
    return () => clearTimeout(t);
  }, [draft]);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [renaming, setRenaming] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<Row | null>(null);
  const [adding, setAdding] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [view, setView] = useState<'list' | 'access'>('list');
  const isSuperAdmin = access.data?.systemRole === 'SUPER_ADMIN';
  const [notice, setNotice] = useState('');

  const opt = useQuery({
    queryKey: ['profile-options'],
    enabled: !!allowed,
    queryFn: () => api.request<ProfileOptions>('/profiles/options'),
  });
  const teamList = opt.data?.teams ?? [];
  const moveTeams = opt.data?.moveTeams ?? [];
  const seesFree = opt.data?.canAddWithoutTeam ?? false;
  const canImport = opt.data?.canImport ?? false;

  // Another filter starts again on page 1.
  const [at, setAt] = useState({ f, page: 1 });
  const page = at.f === f ? at.page : 1;
  const list = useQuery({
    queryKey: ['profiles-manage', f, page],
    placeholderData: keepPreviousData,
    enabled: !!allowed,
    queryFn: () => {
      const q = new URLSearchParams({ page: String(page), limit: String(LIMIT) });
      if (f.teamId) q.set('teamId', f.teamId);
      if (f.unassigned) q.set('unassigned', '1');
      if (f.noProjects) q.set('noProjects', '1');
      if (f.q) q.set('q', f.q);
      return api.requestFull<Row[], PageMeta>(`/profiles/manage?${q}`);
    },
  });
  const rows = list.data?.data ?? [];

  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ['profile-options'] });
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
  const error = [assign, remove].find((m) => m.isError);

  if (access.isSuccess && !allowed) return <p className="text-muted-foreground">Only Super Admin, BDT and Sales Leads can open Profiles.</p>;
  if (view === 'access' && isSuperAdmin) return <ProfileAccessView onBack={() => setView('list')} />;

  const toggle = (id: string) =>
    setSelected((s) => {
      const next = new Set(s);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const deleted = (r: Row, d: DeleteResult) => (setDeleting(null), setNotice(d.hidden ? `${r.name} hidden. Its projects keep it.` : `${r.name} deleted`), refresh());

  return (
    <section className="space-y-5">
      <PageHeader
        title="Profiles"
        subtitle={seesFree ? 'Every Sales profile and its team. Names must match the KAM sheet.' : "Your team's Sales profiles. Names must match the KAM sheet."}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {isSuperAdmin && (
              <Button type="button" variant="outline" className="w-[42px] px-0" aria-label="Profile access" title="Profile access" onClick={() => setView('access')}>
                <KeyRound aria-hidden className="h-4 w-4" />
              </Button>
            )}
            {canImport && (
              <Button type="button" variant="outline" onClick={() => (setNotice(''), setUploading(true))}>
                <Upload aria-hidden className="h-4 w-4" />
                Upload CSV
              </Button>
            )}
            <Button type="button" disabled={!opt.data} onClick={() => (setNotice(''), setAdding(true))}>
              <Plus aria-hidden className="h-4 w-4" />
              Add profile
            </Button>
          </div>
        }
      />
      {tabs}

      <div className="flex flex-wrap items-center gap-2">
        <form
          role="search"
          className="w-full sm:w-64"
          onSubmit={(e) => {
            e.preventDefault();
            setF((x) => ({ ...x, q: draft.trim() }));
          }}
        >
          <SearchInput aria-label="Search profiles" placeholder="Name or old name" value={draft} onChange={(e) => setDraft(e.target.value)} onClear={() => (setDraft(''), setF((x) => ({ ...x, q: '' })))} />
        </form>
        {teamList.length > 1 && (
          <FilterPick label="Team" allLabel="All teams" value={f.teamId} onChange={(teamId) => setF((x) => ({ ...x, teamId, unassigned: false }))} options={teamList.map((t) => ({ value: t.id, label: t.name }))} />
        )}
        {seesFree && <FilterToggle label="Unassigned" checked={f.unassigned} onChange={(unassigned) => setF((x) => ({ ...x, unassigned, teamId: '' }))} />}
        <FilterToggle label="No projects" checked={f.noProjects} onChange={(noProjects) => setF((x) => ({ ...x, noProjects }))} />
      </div>

      {selected.size > 0 && (
        <div className="flex flex-wrap items-center gap-3 rounded-xl bg-brand-soft px-4 py-3 text-sm font-medium text-ink" role="region" aria-label="Selected profiles">
          <span>{selected.size} selected</span>
          <TeamPicker teams={moveTeams} label="Assign to team" disabled={assign.isPending} onPick={(teamId) => assign.mutate({ teamId, profileIds: [...selected] })} />
          <Button type="button" size="sm" variant="ghost" onClick={() => setSelected(new Set())}>
            Clear
          </Button>
        </div>
      )}
      {notice && (
        <p role="status" className="text-sm">
          {notice}
        </p>
      )}
      {error && (
        <p role="alert" className="text-sm text-late-text">
          {errorText(error.error)}
        </p>
      )}

      {list.isError && rows.length === 0 && <p className="text-late-text">Could not load the profiles. Reload the page to try again.</p>}
      {list.isSuccess && rows.length === 0 && <EmptyCard icon={IdCard} text="No profiles match. Clear the filters to see more." />}
      {rows.length > 0 && (
        <div className="relative overflow-x-auto rounded-xl bg-paper shadow-card">
          <Table stack>
            <thead>
              <Tr>
                {moveTeams.length > 0 && (
                  <Th className="w-8">
                    <span className="sr-only">Select</span>
                  </Th>
                )}
                <Th>Profile</Th>
                <Th>Sales team</Th>
                <Th>Current holder</Th>
                <Th>WIP projects</Th>
                <Th className="w-24">
                  <span className="sr-only">Actions</span>
                </Th>
              </Tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <Tr key={r.id}>
                  {moveTeams.length > 0 && (
                    <Td>
                      <input type="checkbox" aria-label={`Select ${r.name}`} checked={selected.has(r.id)} onChange={() => toggle(r.id)} />
                    </Td>
                  )}
                  <Td className="font-medium max-md:flex-1 max-md:pr-10">
                    {renaming === r.id ? (
                      <RenameInline profile={r} onCancel={() => setRenaming(null)} onDone={() => (setRenaming(null), refresh())} />
                    ) : (
                      <span className="flex items-center gap-3 md:py-2">
                        <ProfileMark name={r.name} />
                        <span className="min-w-0">
                          <span className="block text-ink">{r.name}</span>
                          {r.aliases.length > 0 && <span className="block text-xs font-normal text-ink-2">Other KAM {r.aliases.length > 1 ? 'names' : 'name'}: {r.aliases.join(', ')}</span>}
                        </span>
                      </span>
                    )}
                  </Td>
                  <Td data-full data-label="Sales team">
                    <TeamCell
                      row={r}
                      teams={moveTeams}
                      canRemove={!!r.team}
                      disabled={assign.isPending || remove.isPending}
                      onMove={(teamId) => assign.mutate({ teamId, profileIds: [r.id] })}
                      onRemove={() => remove.mutate(r)}
                    />
                  </Td>
                  <Td data-label="Current holder">
                    <HolderCell holder={r.holder ?? null} />
                  </Td>
                  <Td data-label="WIP projects">{r.wipCount ?? 0}</Td>
                  <Td data-end className="text-right">
                    <span className="inline-flex items-center gap-1">
                      <Button type="button" variant="ghost" size="sm" className="w-[34px] px-0" aria-label={`Edit ${r.name}`} title="Edit" onClick={() => setRenaming(r.id)}>
                        <Pencil aria-hidden className="h-4 w-4" />
                      </Button>
                      {r.canDelete && (
                        <Button type="button" variant="ghost" size="sm" className="w-[34px] px-0 text-chip-danger-ink hover:bg-chip-danger-bg hover:text-chip-danger-ink" aria-label={`Delete ${r.name}`} title="Delete" onClick={() => setDeleting(r)}>
                          <Trash2 aria-hidden className="h-4 w-4" />
                        </Button>
                      )}
                    </span>
                  </Td>
                </Tr>
              ))}
            </tbody>
          </Table>
        </div>
      )}
      {list.isPending && !!allowed && <p className="text-sm text-ink-2">Loading…</p>}
      <Pager label="Pages of profiles" meta={list.data?.meta} onPage={(n) => setAt({ f, page: n })} />

      {adding && opt.data && <AddProfileDialog options={opt.data} onClose={() => setAdding(false)} onDone={(text) => (setAdding(false), setNotice(text), refresh())} />}
      {deleting && <DeleteProfileDialog profile={deleting} onClose={() => setDeleting(null)} onDone={(d) => deleted(deleting, d)} />}
      {uploading && <ProfileCsvDialog onClose={() => setUploading(false)} onDone={(text) => (setUploading(false), setNotice(text), refresh())} />}

      {allowed && <ProfileLog />}
    </section>
  );
}
