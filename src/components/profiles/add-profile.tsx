'use client';

import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { Select } from '@/components/ui/controls';
import { Dialog } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { api } from '@/lib/api';
import { errorText } from '@/lib/org/org';
import type { AddProfilesResult } from '@/lib/profiles';

type Team = { id: string; name: string };
export type ProfileOptions = {
  teams: Team[];
  moveTeams: Team[];
  canAddWithoutTeam: boolean;
  canSetOpsTeam: boolean;
  unassigned: { id: string; name: string; projectCount: number }[];
};

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;

/** What happened, in one line. A name no KAM project uses is most often a typing mistake, so it says so. */
export function addedText(name: string, team: string | null, r: Pick<AddProfilesResult, 'added' | 'alreadyHere' | 'alreadyAssigned' | 'linkedProjects'> | null, known: boolean): string {
  if (r?.alreadyAssigned.length) return `${r.alreadyAssigned[0].name} is already on ${r.alreadyAssigned[0].teamName}. Ask Super Admin or BDT to move it.`;
  if (r?.alreadyHere.length) return `${r.alreadyHere[0].name} is already on ${team}.`;
  const done = team ? `${name} added to ${team}.` : `${name} added with no team yet.`;
  if (r?.linkedProjects) return `${done} ${plural(r.linkedProjects, 'project')} linked.`;
  return known ? done : `${done} No KAM project uses this name yet, so check the spelling against the sheet.`;
}

/**
 * ADR 0098: add one profile and give it a Sales team. The name must match the KAM sheet, so the names the sync found
 * with no team are offered to pick; a new name can still be typed.
 */
export function AddProfileDialog({ options, onDone, onClose }: { options: ProfileOptions; onDone: (text: string) => void; onClose: () => void }) {
  const [name, setName] = useState('');
  const [teamId, setTeamId] = useState(options.teams.length === 1 ? options.teams[0].id : '');
  const typed = name.trim().replace(/\s+/g, ' ').toLowerCase();
  const known = options.unassigned.some((p) => p.name.toLowerCase() === typed);
  const matches = known ? [] : options.unassigned.filter((p) => !typed || p.name.toLowerCase().includes(typed)).slice(0, 6);
  const team = options.teams.find((t) => t.id === teamId) ?? null;
  const save = useMutation({
    mutationFn: async () => {
      if (!team) {
        await api.request('/profiles', { method: 'POST', body: { name: name.trim() } });
        return null;
      }
      return api.request<AddProfilesResult>(`/teams/${team.id}/profiles`, { method: 'POST', body: { names: name.trim() } });
    },
    onSuccess: (r) => onDone(addedText(name.trim(), team?.name ?? null, r, known)),
  });
  // A name the sync already made cannot be created again without a team: it is in the list as Unassigned.
  const ready = !!typed && !name.includes(',') && (team ? true : options.canAddWithoutTeam && !known);

  return (
    <Dialog title="Add profile" onClose={onClose}>
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          if (ready && !save.isPending) save.mutate();
        }}
      >
        <div className="space-y-1.5">
          <label htmlFor="new-profile-name" className="text-[13px] font-medium text-ink">
            Profile name
          </label>
          <Input id="new-profile-name" value={name} autoFocus autoComplete="off" placeholder="As written in the KAM sheet" onChange={(e) => setName(e.target.value)} />
          {matches.length > 0 && (
            <div>
              <p className="mb-1 text-[12px] text-ink-2">From the KAM sheet, no team yet</p>
              <ul aria-label="Names from the KAM sheet" className="divide-y divide-line overflow-hidden rounded-lg border border-line">
                {matches.map((p) => (
                  <li key={p.id}>
                    <button type="button" onClick={() => setName(p.name)} className="flex w-full items-center justify-between gap-3 px-3 py-1.5 text-left text-[14px] text-ink hover:bg-surface-2 focus-visible:bg-surface-2 focus-visible:outline-none">
                      <span className="truncate">{p.name}</span>
                      <span className="shrink-0 text-[12px] text-ink-2">{plural(p.projectCount, 'project')}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
        <div className="space-y-1.5">
          <label htmlFor="new-profile-team" className="text-[13px] font-medium text-ink">
            Sales team
          </label>
          <Select id="new-profile-team" value={teamId} onChange={(e) => setTeamId(e.target.value)}>
            <option value="">{options.canAddWithoutTeam ? 'No team yet' : 'Choose a team'}</option>
            {options.teams.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </Select>
          {known && !team && <p className="text-[12px] text-ink-2">This profile exists already. Choose its Sales team.</p>}
        </div>
        {save.isError && (
          <p role="alert" className="text-[13px] text-late-text">
            {errorText(save.error)}
          </p>
        )}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" disabled={!ready || save.isPending}>
            {save.isPending ? 'Adding…' : 'Add profile'}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

/** Pick the team a profile goes to. */
export function MoveProfileDialog({ profile, teams, busy, error, onPick, onClose }: { profile: { name: string; team: Team | null }; teams: Team[]; busy: boolean; error: string | null; onPick: (teamId: string) => void; onClose: () => void }) {
  const [teamId, setTeamId] = useState('');
  return (
    <Dialog title={`${profile.team ? 'Move' : 'Add'} ${profile.name} to a team`} onClose={onClose}>
      <div className="space-y-4">
        <Select aria-label="Sales team" value={teamId} onChange={(e) => setTeamId(e.target.value)}>
          <option value="">Choose a team</option>
          {teams
            .filter((t) => t.id !== profile.team?.id)
            .map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
        </Select>
        {profile.team && <p className="text-[13px] text-ink-2">Its projects move from {profile.team.name} to the new team.</p>}
        {error && (
          <p role="alert" className="text-[13px] text-late-text">
            {error}
          </p>
        )}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button type="button" disabled={!teamId || busy} onClick={() => onPick(teamId)}>
            {busy ? 'Saving…' : profile.team ? 'Move' : 'Add to team'}
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
