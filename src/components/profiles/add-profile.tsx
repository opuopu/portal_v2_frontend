'use client';

import { useEffect, useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { Select } from '@/components/ui/controls';
import { Dialog } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { api, ApiError } from '@/lib/api';
import { errorText } from '@/lib/org/org';
import type { AddProfilesResult } from '@/lib/profiles';

type Team = { id: string; name: string };
export type ProfileOptions = {
  teams: Team[];
  moveTeams: Team[];
  canAddWithoutTeam: boolean;
  canSetOpsTeam: boolean;
  /** ADR 0122: Upload CSV and other KAM names (Super Admin, BDT with profile access). */
  canImport?: boolean;
  unassigned: { id: string; name: string; projectCount: number }[];
  /** Names in the KAM sheet with no profile yet. */
  newInSheet?: { name: string; orderCount: number }[];
};

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;

/** What happened, in one line. The server takes a new name only when the KAM sheet has it. */
export function addedText(name: string, team: string | null, r: Pick<AddProfilesResult, 'added' | 'alreadyHere' | 'alreadyAssigned' | 'linkedProjects'> | null): string {
  if (r?.alreadyAssigned.length) return `${r.alreadyAssigned[0].name} is already on ${r.alreadyAssigned[0].teamName}. Ask Super Admin or BDT to move it.`;
  if (r?.alreadyHere.length) return `${r.alreadyHere[0].name} is already on ${team}.`;
  const done = team ? `${name} added to ${team}.` : `${name} added with no team yet.`;
  return r?.linkedProjects ? `${done} ${plural(r.linkedProjects, 'project')} linked.` : done;
}

/**
 * ADR 0098: add one profile and give it a Sales team. The name must match the KAM sheet, so the names the sync found
 * with no team and the sheet's names that are no profile yet are offered to pick. The server refuses a name the sheet
 * does not have (ADR 0102).
 */
export function AddProfileDialog({ options, onDone, onClose }: { options: ProfileOptions; onDone: (text: string) => void; onClose: () => void }) {
  const [name, setName] = useState('');
  const [others, setOthers] = useState('');
  const kamNames = others
    .split(/[,|]/)
    .map((x) => x.trim())
    .filter(Boolean);
  const [teamId, setTeamId] = useState(options.teams.length === 1 ? options.teams[0].id : '');
  const typed = name.trim().replace(/\s+/g, ' ').toLowerCase();
  const known = options.unassigned.some((p) => p.name.toLowerCase() === typed);
  const fresh = options.newInSheet ?? [];
  const picked = known || fresh.some((p) => p.name.toLowerCase() === typed);
  const offers = [...fresh.map((p) => ({ name: p.name, note: `New, ${plural(p.orderCount, 'order')}` })), ...options.unassigned.map((p) => ({ name: p.name, note: plural(p.projectCount, 'project') }))];
  const matches = picked ? [] : offers.filter((p) => !typed || p.name.toLowerCase().includes(typed)).slice(0, 6);
  const team = options.teams.find((t) => t.id === teamId) ?? null;
  // T-410: the Super Admin and BDT with profile access may add a name the KAM sheet does not have; a hint says which.
  const offSheetOk = !!options.canImport;
  const [asked, setAsked] = useState('');
  useEffect(() => {
    const t = setTimeout(() => setAsked(name.trim()), 300);
    return () => clearTimeout(t);
  }, [name]);
  const sheet = useQuery({
    queryKey: ['profile-sheet-name', asked.toLowerCase()],
    enabled: !!asked && !picked,
    queryFn: () => api.request<{ found: boolean; name: string | null; inPortal: string | null }>(`/profiles/sheet-name?name=${encodeURIComponent(asked)}`),
  });
  const settled = !picked && !!typed && asked === name.trim() && !!sheet.data;
  // No duplicates: a name the portal has already (any case or spacing, or an old name) cannot be added again.
  const duplicate = settled && !!sheet.data?.inPortal ? sheet.data.inPortal : null;
  const notInSheet = offSheetOk && settled && !duplicate && sheet.data?.found === false;
  const save = useMutation({
    mutationFn: async () => {
      // ADR 0122: with other KAM names, the CSV import adds the profile, its names and its team in one go.
      if (kamNames.length && options.canImport) {
        const r = await api.request<{ add: unknown[]; teamChanges: unknown[]; skipped: { reason: string }[] }>('/profiles/import', {
          method: 'POST',
          body: { rows: [{ profileName: name.trim(), salesTeam: team?.name ?? '', kamNames }], dryRun: false },
        });
        if (r.skipped.length) throw new ApiError(400, r.skipped[0].reason);
        return null;
      }
      if (!team) {
        await api.request('/profiles', { method: 'POST', body: { name: name.trim() } });
        return null;
      }
      return api.request<AddProfilesResult>(`/teams/${team.id}/profiles`, { method: 'POST', body: { names: name.trim() } });
    },
    onSuccess: (r) => onDone(addedText(name.trim(), team?.name ?? null, r)),
  });
  // A name the sync already made cannot be created again without a team: it is in the list as Unassigned.
  const ready = !!typed && !duplicate && !name.includes(',') && (team ? true : options.canAddWithoutTeam && !known);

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
          <label htmlFor="new-profile-name" className="text-sm font-medium text-ink">
            Profile name
          </label>
          <Input id="new-profile-name" value={name} autoFocus autoComplete="off" placeholder="As written in the KAM sheet" onChange={(e) => setName(e.target.value)} />
          {!offSheetOk && <p className="text-xs text-ink-2">The name must be in the KAM sheet.</p>}
          {duplicate && (
            <p role="alert" className="rounded-md bg-late-bg px-2 py-1.5 text-xs text-late-text">
              {duplicate} is already in the portal. Find it in the list instead.
            </p>
          )}
          {offSheetOk && !duplicate && (picked || sheet.data?.found) && typed && <p className="text-xs text-done-text">Found in the KAM sheet.</p>}
          {notInSheet && (
            <p role="status" className="rounded-md bg-due-bg px-2 py-1.5 text-xs text-due-text">
              This profile is not in the KAM sheet. You can still add it.
            </p>
          )}
          {matches.length > 0 && (
            <div>
              <p className="mb-1 text-xs text-ink-2">From the KAM sheet, no team yet</p>
              <ul aria-label="Names from the KAM sheet" className="divide-y divide-line overflow-hidden rounded-lg border border-line">
                {matches.map((p) => (
                  <li key={p.name}>
                    <button type="button" onClick={() => setName(p.name)} className="flex w-full items-center justify-between gap-3 px-3 py-1.5 text-left text-sm text-ink hover:bg-surface-2 focus-visible:bg-surface-2 focus-visible:outline-none">
                      <span className="truncate">{p.name}</span>
                      <span className="shrink-0 text-xs text-ink-2">{p.note}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
        {options.canImport && (
          <div className="space-y-1.5">
            <label htmlFor="new-profile-others" className="text-sm font-medium text-ink">
              Other KAM names <span className="font-normal text-ink-2">(optional)</span>
            </label>
            <Input id="new-profile-others" value={others} autoComplete="off" placeholder="Other spellings in the sheet, split with commas" onChange={(e) => setOthers(e.target.value)} />
          </div>
        )}
        <div className="space-y-1.5">
          <label htmlFor="new-profile-team" className="text-sm font-medium text-ink">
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
          {known && !team && <p className="text-xs text-ink-2">This profile exists already. Choose its Sales team.</p>}
        </div>
        {save.isError && (
          <p role="alert" className="text-sm text-late-text">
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
        {profile.team && <p className="text-sm text-ink-2">Its projects move from {profile.team.name} to the new team.</p>}
        {error && (
          <p role="alert" className="text-sm text-late-text">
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
