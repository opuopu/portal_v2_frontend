'use client';

import { useState } from 'react';
import { Pencil, Trash2, X } from 'lucide-react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { TextAreaField } from '@/components/update-sheet/text-area';
import { DeleteProfileDialog, RenameInline } from '@/components/profiles/profile-actions';
import { ProfileLog } from '@/components/profiles/profile-log';
import { api } from '@/lib/api';
import { errorText } from '@/lib/org/org';
import { addSummary, type AddProfilesResult, type TakenProfile } from '@/lib/profiles';

type Profile = { id: string; name: string; isActive: boolean; stationId: string | null };

const iconButton = 'rounded p-1 text-ink-2 hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring';

/**
 * Sales profiles of one team (ADR 0036, 0048). Everyone who sees this panel (Super Admin, the Sales Manager,
 * the team's Lead) may add, rename, remove and delete; `canMove` is true for Super Admin and the Sales Manager only.
 */
export function SalesProfiles({ teamId, teamName, canMove }: { teamId: string; teamName: string; canMove: boolean }) {
  const qc = useQueryClient();
  const key = ['team-profiles', teamId];
  const list = useQuery({ queryKey: key, queryFn: () => api.request<Profile[]>(`/teams/${teamId}/profiles`) });
  const [names, setNames] = useState('');
  const [result, setResult] = useState<AddProfilesResult | null>(null);
  const [taken, setTaken] = useState<TakenProfile[]>([]);
  const [removing, setRemoving] = useState<Profile | null>(null);
  const [deleting, setDeleting] = useState<Profile | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: key });
    void qc.invalidateQueries({ queryKey: ['profile-log'] });
  };

  const add = useMutation({
    mutationFn: () => api.request<AddProfilesResult>(`/teams/${teamId}/profiles`, { method: 'POST', body: { names } }),
    onSuccess: (data) => {
      setResult(data);
      setTaken(data.alreadyAssigned ?? []);
      setNames('');
      refresh();
    },
  });
  const move = useMutation({
    mutationFn: (id: string) => api.request(`/teams/${teamId}/profiles/move`, { method: 'POST', body: { profileIds: [id] } }),
    onSuccess: (_d, id) => {
      setTaken((t) => t.filter((x) => x.id !== id));
      refresh();
    },
  });
  const remove = useMutation({
    mutationFn: (id: string) => api.request(`/teams/${teamId}/profiles/${id}`, { method: 'DELETE' }),
    onSuccess: () => (setRemoving(null), refresh()),
  });
  const error = [add, move, remove].find((m) => m.isError);

  return (
    <div className="space-y-3">
      <h3 className="text-base font-semibold">Sales profiles</h3>
      {list.isError && <p className="text-late-text">Could not load the profiles. Reload the page to try again.</p>}
      {list.data && list.data.length === 0 && <p className="text-muted-foreground">No profiles on this team yet.</p>}
      <ul className="flex flex-wrap gap-2">
        {(list.data ?? []).map((p) =>
          renaming === p.id ? (
            <li key={p.id}>
              <RenameInline profile={p} onCancel={() => setRenaming(null)} onDone={() => (setRenaming(null), refresh())} />
            </li>
          ) : (
            <li key={p.id} className="flex items-center gap-0.5 rounded-full border border-line bg-surface py-1 pl-3 pr-1 text-[13px]">
              <span className="pr-1">{p.name}</span>
              <button type="button" aria-label={`Rename ${p.name}`} className={iconButton} onClick={() => setRenaming(p.id)}>
                <Pencil className="size-3.5" aria-hidden />
              </button>
              <button type="button" aria-label={`Remove ${p.name} from ${teamName}`} className={iconButton} onClick={() => setRemoving(p)}>
                <X className="size-3.5" aria-hidden />
              </button>
              <button type="button" aria-label={`Delete ${p.name}`} className={iconButton} onClick={() => setDeleting(p)}>
                <Trash2 className="size-3.5" aria-hidden />
              </button>
            </li>
          ),
        )}
      </ul>
      <form
        className="space-y-1.5"
        onSubmit={(e) => {
          e.preventDefault();
          if (names.trim()) add.mutate();
        }}
      >
        <TextAreaField
          id={`profiles-${teamId}`}
          label="Add profiles"
          className="min-h-16"
          value={names}
          onChange={(e) => setNames(e.target.value)}
          placeholder={'app cake fiverr, ui verse fiverr'}
          autoComplete="off"
        />
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-[13px] text-ink-2">Separate names with commas or new lines.</p>
          <Button type="submit" variant="outline" disabled={!names.trim() || add.isPending}>
            {add.isPending ? 'Adding…' : 'Add profiles'}
          </Button>
        </div>
      </form>
      {result && (
        <p role="status" className="text-[13px]">
          {addSummary(result)}
        </p>
      )}
      {taken.length > 0 && (
        <div className="space-y-1.5">
          <p className="text-[13px] font-medium">In another team</p>
          <ul className="divide-y divide-line rounded-md border border-line">
            {taken.map((t) => (
              <li key={t.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-1.5 text-sm">
                <span>
                  {t.name} <span className="text-[13px] text-ink-2">is on {t.teamName}</span>
                </span>
                <span className="flex gap-2">
                  {canMove && (
                    <Button type="button" size="sm" variant="outline" disabled={move.isPending} onClick={() => move.mutate(t.id)}>
                      Move here
                    </Button>
                  )}
                  <Button type="button" size="sm" variant="ghost" onClick={() => setTaken((all) => all.filter((x) => x.id !== t.id))}>
                    Skip
                  </Button>
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
      {error && (
        <p role="alert" className="text-[13px] text-late-text">
          {errorText(error.error)}
        </p>
      )}
      {removing && (
        <Dialog title="Remove profile" onClose={() => setRemoving(null)}>
          <div className="space-y-3">
            <p>Remove {removing.name} from {teamName}? Its projects will no longer show for this team.</p>
            <div className="flex gap-2">
              <Button type="button" variant="destructive" disabled={remove.isPending} onClick={() => remove.mutate(removing.id)}>
                Remove
              </Button>
              <Button type="button" variant="ghost" onClick={() => setRemoving(null)}>
                Keep
              </Button>
            </div>
          </div>
        </Dialog>
      )}
      {deleting && <DeleteProfileDialog profile={deleting} onClose={() => setDeleting(null)} onDone={() => (setDeleting(null), refresh())} />}
      <ProfileLog teamId={teamId} />
    </div>
  );
}
