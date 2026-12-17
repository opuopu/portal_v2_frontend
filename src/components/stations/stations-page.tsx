'use client';

import { useEffect, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Field } from '@/components/auth/field';
import { SelectField } from '@/components/team/select-field';
import { Plus } from 'lucide-react';
import { SearchInput } from '@/components/ui/controls';
import { ProfileMark } from '@/components/ui/display';
import { EmptyCard } from '@/components/ui/feedback';
import { BACK_TO_MORE, PageHeader } from '@/components/ui/page';
import { Button } from '@/components/ui/button';
import { api } from '@/lib/api';
import { errorText } from '@/lib/org/org';
import {
  groupByCategory,
  profilesByStation,
  useBoard,
  useStationTeams,
  type Board,
  type Person,
  type Station,
  type TeamProfile,
} from '@/lib/stations/stations';

const SHOWN = 20;

type Place = { salesTeamId: string; stationId: string | null };

function usePlace(onError: (m: string) => void) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: Place }) =>
      api.request(`/profile-stations/profiles/${id}`, { method: 'PATCH', body }),
    onSuccess: () => {
      onError('');
      return queryClient.invalidateQueries({ queryKey: ['stations'] });
    },
    onError: (e) => onError(errorText(e)),
  });
}

/** Pick a leader and members from the team. Labels only; they give no access. */
function PeoplePicker({
  idPrefix,
  people,
  leaderId,
  memberIds,
  onLeader,
  onMembers,
}: {
  idPrefix: string;
  people: Person[];
  leaderId: string;
  memberIds: string[];
  onLeader: (id: string) => void;
  onMembers: (ids: string[]) => void;
}) {
  return (
    <div className="space-y-3">
      <SelectField
        id={`${idPrefix}-leader`}
        label="Leader"
        placeholder="No leader"
        value={leaderId}
        onChange={(e) => onLeader(e.target.value)}
        options={people.map((p) => ({ value: p.id, label: p.fullName }))}
      />
      <fieldset className="space-y-1">
        <legend className="text-sm font-medium">Members</legend>
        {people.length === 0 && <p className="text-sm text-muted-foreground">The team has no members yet.</p>}
        <div className="flex flex-wrap gap-x-4 gap-y-1">
          {people.map((p) => (
            <label key={p.id} className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={memberIds.includes(p.id)}
                onChange={(e) => onMembers(e.target.checked ? [...memberIds, p.id] : memberIds.filter((x) => x !== p.id))}
              />
              {p.fullName}
            </label>
          ))}
        </div>
      </fieldset>
    </div>
  );
}

function StationForm({
  teamId,
  people,
  station,
  onDone,
}: {
  teamId: string;
  people: Person[];
  station?: Station;
  onDone: () => void;
}) {
  const queryClient = useQueryClient();
  const [name, setName] = useState(station?.name ?? '');
  const [category, setCategory] = useState(station?.category ?? '');
  const [leaderId, setLeaderId] = useState(station?.leader?.id ?? '');
  const [memberIds, setMemberIds] = useState<string[]>(station?.members.map((m) => m.id) ?? []);
  const [error, setError] = useState('');
  const save = useMutation({
    mutationFn: () => {
      const body = { name: name.trim(), category: category.trim(), leaderId: leaderId || null, memberIds };
      return station
        ? api.request(`/profile-stations/${station.id}`, { method: 'PATCH', body })
        : api.request('/profile-stations', { method: 'POST', body: { teamId, ...body } });
    },
    onSuccess: () => {
      setError('');
      onDone();
      return queryClient.invalidateQueries({ queryKey: ['stations'] });
    },
    onError: (e) => setError(errorText(e)),
  });
  const idPrefix = station ? `edit-${station.id}` : 'new-station';

  return (
    <form
      className="space-y-4 rounded-xl bg-paper p-5 shadow-card"
      onSubmit={(e) => {
        e.preventDefault();
        if (name.trim() && category.trim()) save.mutate();
      }}
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <Field id={`${idPrefix}-name`} label="Station name" value={name} onChange={(e) => setName(e.target.value)} />
        <Field
          id={`${idPrefix}-category`}
          label="Category"
          placeholder="Mobile app, Game…"
          value={category}
          onChange={(e) => setCategory(e.target.value)}
        />
      </div>
      <PeoplePicker
        idPrefix={idPrefix}
        people={people}
        leaderId={leaderId}
        memberIds={memberIds}
        onLeader={setLeaderId}
        onMembers={setMemberIds}
      />
      {error && (
        <p role="alert" className="text-sm text-late-text">
          {error}
        </p>
      )}
      <div className="flex gap-2">
        <Button type="submit" disabled={save.isPending || !name.trim() || !category.trim()}>
          {station ? 'Save' : 'Create station'}
        </Button>
        <Button type="button" variant="ghost" onClick={onDone}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

/** One profile with its station picker and the hand-over to another team. */
function ProfileRow({
  profile,
  board,
  otherTeams,
  onError,
}: {
  profile: TeamProfile;
  board: Board;
  otherTeams: { id: string; name: string }[];
  onError: (m: string) => void;
}) {
  const place = usePlace(onError);
  const [target, setTarget] = useState('');
  if (!board.canManage)
    return (
      <li className="flex items-center gap-3 py-2.5 text-sm font-medium text-ink">
        <ProfileMark name={profile.name} />
        {profile.name}
      </li>
    );

  return (
    <li className="flex flex-wrap items-center gap-2 py-2.5">
      <span className="flex min-w-0 flex-1 items-center gap-3 text-sm font-medium [overflow-wrap:anywhere] text-ink max-sm:basis-full">
        <ProfileMark name={profile.name} />
        {profile.name}
      </span>
      <label className="sr-only" htmlFor={`station-${profile.id}`}>
        Station of {profile.name}
      </label>
      <select
        id={`station-${profile.id}`}
        className="h-9 min-w-0 rounded-md border border-input bg-background px-2 text-sm focus-visible:border-brand focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-accent-bar/35 max-sm:flex-1"
        value={profile.stationId ?? ''}
        disabled={place.isPending}
        onChange={(e) =>
          place.mutate({ id: profile.id, body: { salesTeamId: board.teamId, stationId: e.target.value || null } })
        }
      >
        <option value="">No station</option>
        {board.stations.map((s) => (
          <option key={s.id} value={s.id}>
            {s.name}
          </option>
        ))}
      </select>
      {otherTeams.length > 0 && (
        <>
          <label className="sr-only" htmlFor={`team-${profile.id}`}>
            Hand {profile.name} to another team
          </label>
          <select
            id={`team-${profile.id}`}
            className="h-9 min-w-0 rounded-md border border-input bg-background px-2 text-sm focus-visible:border-brand focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-accent-bar/35 max-sm:flex-1"
            value={target}
            onChange={(e) => setTarget(e.target.value)}
          >
            <option value="">Hand to team…</option>
            {otherTeams.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>
          <Button
            size="sm"
            variant="ghost"
            disabled={!target || place.isPending}
            onClick={() => place.mutate({ id: profile.id, body: { salesTeamId: target, stationId: null } })}
          >
            Move
          </Button>
        </>
      )}
    </li>
  );
}

function StationCard({
  station,
  profiles,
  board,
  otherTeams,
  onError,
}: {
  station: Station;
  profiles: TeamProfile[];
  board: Board;
  otherTeams: { id: string; name: string }[];
  onError: (m: string) => void;
}) {
  const queryClient = useQueryClient();
  const [editing, setEditing] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const remove = useMutation({
    mutationFn: () => api.request(`/profile-stations/${station.id}`, { method: 'DELETE' }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['stations'] }),
    onError: (e) => onError(errorText(e)),
  });

  if (editing) {
    return <StationForm teamId={board.teamId} people={board.teamMembers} station={station} onDone={() => setEditing(false)} />;
  }
  return (
    <li className="space-y-1 px-4 py-3">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="text-sm font-semibold">{station.name}</h3>
        <span className="text-xs text-ink-2">
          {station.profiles.length} {station.profiles.length === 1 ? 'profile' : 'profiles'}
        </span>
        {board.canManage && (
          <span className="ml-auto flex gap-1">
            <Button size="sm" variant="ghost" onClick={() => setEditing(true)}>
              Edit
            </Button>
            <Button size="sm" variant="ghost" aria-expanded={confirming} onClick={() => setConfirming(true)}>
              Delete
            </Button>
          </span>
        )}
      </div>
      <p className="text-xs text-ink-2">
        Leader: {station.leader?.fullName ?? 'none'}. Members: {station.members.length ? station.members.map((m) => m.fullName).join(', ') : 'none'}.
      </p>
      {confirming && (
        <div className="flex flex-wrap items-center gap-2 rounded-md bg-surface px-3 py-2">
          <p className="min-w-0 flex-1 text-sm text-ink">Delete {station.name}? Its profiles stay in the team with no station.</p>
          <Button size="sm" variant="destructive" disabled={remove.isPending} onClick={() => remove.mutate()}>
            Delete station
          </Button>
          <Button size="sm" variant="ghost" onClick={() => setConfirming(false)}>
            Keep it
          </Button>
        </div>
      )}
      {profiles.length > 0 && (
        <ul className="divide-y divide-line">
          {profiles.map((p) => (
            <ProfileRow key={p.id} profile={p} board={board} otherTeams={otherTeams} onError={onError} />
          ))}
        </ul>
      )}
    </li>
  );
}

function Unassigned({ board, onError }: { board: Board; onError: (m: string) => void }) {
  const place = usePlace(onError);
  const [shown, setShown] = useState(SHOWN);
  if (board.unassigned.length === 0) return null;
  return (
    <section className="space-y-3">
      <h2>
        Unassigned profiles <span className="ml-1 font-sans text-sm font-normal text-ink-2">{board.unassigned.length}</span>
      </h2>
      <p className="text-sm text-ink-2">No sales team holds these yet. Claim one to bring it into this team.</p>
      <ul className="divide-y divide-line rounded-xl bg-paper px-4 shadow-card">
        {board.unassigned.slice(0, shown).map((p) => (
          <li key={p.id} className="flex items-center gap-3 py-2.5">
            <ProfileMark name={p.name} />
            <span className="min-w-0 flex-1 text-sm font-medium [overflow-wrap:anywhere] text-ink">{p.name}</span>
            {board.canManage && (
              <Button
                size="sm"
                variant="outline"
                aria-label={`Claim ${p.name}`}
                disabled={place.isPending}
                onClick={() => place.mutate({ id: p.id, body: { salesTeamId: board.teamId, stationId: null } })}
              >
                Claim
              </Button>
            )}
          </li>
        ))}
      </ul>
      <ShowMore shown={shown} total={board.unassigned.length} onMore={() => setShown((n) => n + SHOWN)} />
    </section>
  );
}

/** "1 to 20 of 64 profiles" and Show more. Nothing when the whole list fits. */
function ShowMore({ shown, total, onMore }: { shown: number; total: number; onMore: () => void }) {
  if (total <= shown) return null;
  return (
    <div className="flex items-center justify-between gap-3">
      <span className="text-sm text-ink-2">
        1 to {shown} of {total} profiles
      </span>
      <Button type="button" size="sm" variant="outline" onClick={onMore}>
        Show more
      </Button>
    </div>
  );
}

export function StationsPage() {
  const teams = useStationTeams();
  const [picked, setTeamId] = useState('');
  const [search, setSearch] = useState('');
  const [q, setQ] = useState('');
  const [creating, setCreating] = useState(false);
  const [shownLoose, setShownLoose] = useState(SHOWN);
  const [error, setError] = useState('');
  const teamId = picked || teams.data?.teams[0]?.id || '';

  useEffect(() => {
    const t = setTimeout(() => setQ(search.trim()), 300);
    return () => clearTimeout(t);
  }, [search]);

  const board = useBoard(teamId || undefined, q);
  const otherTeams = (teams.data?.allTeams ?? []).filter((t) => t.id !== teamId);
  const byStation = board.data ? profilesByStation(board.data.profiles) : new Map<string | null, TeamProfile[]>();
  const loose = byStation.get(null) ?? [];

  return (
    <section className="space-y-6">
      <PageHeader
        back={BACK_TO_MORE}
        title="Stations"
        subtitle="Your team's profiles, in groups."
        actions={
          board.data?.canManage &&
          !creating && (
            <Button onClick={() => setCreating(true)}>
              <Plus aria-hidden className="h-4 w-4" />
              New station
            </Button>
          )
        }
      />
      {teams.isLoading && <p className="text-muted-foreground">Loading…</p>}
      {teams.isError && <p className="text-late-text">Could not load your teams. Reload the page to try again.</p>}
      {teams.data && teams.data.teams.length === 0 && (
        <p className="text-muted-foreground">You are not in a sales team, so there are no stations to show.</p>
      )}

      {teams.data && teams.data.teams.length > 0 && (
        <div className="grid max-w-2xl gap-3 sm:grid-cols-2">
          {teams.data.teams.length > 1 && (
            <SelectField
              id="station-team"
              label="Team"
              value={teamId}
              onChange={(e) => {
                setTeamId(e.target.value);
                setCreating(false);
              }}
              options={teams.data.teams.map((t) => ({ value: t.id, label: t.name }))}
            />
          )}
          <div className="self-end">
            <SearchInput id="profile-search" aria-label="Search profiles" placeholder="Search profiles" value={search} onChange={(e) => setSearch(e.target.value)} onClear={() => setSearch('')} />
          </div>
        </div>
      )}

      {error && (
        <p role="alert" className="text-sm text-late-text">
          {error}
        </p>
      )}
      {board.isError && <p className="text-late-text">Could not load the stations. Reload the page to try again.</p>}

      {board.data && (
        <>
          {board.data.canManage && creating && <StationForm teamId={board.data.teamId} people={board.data.teamMembers} onDone={() => setCreating(false)} />}

          {board.data.stations.length === 0 && <EmptyCard text={board.data.canManage ? 'This team has no stations yet. Use New station to group its profiles.' : 'This team has no stations yet.'} />}
          {groupByCategory(board.data.stations).map((g) => (
            <section key={g.category} className="space-y-3">
              <h2>{g.category}</h2>
              <ul className="divide-y divide-line rounded-xl bg-paper shadow-card">
                {g.stations.map((s) => (
                  <StationCard
                    key={s.id}
                    station={s}
                    profiles={byStation.get(s.id) ?? []}
                    board={board.data}
                    otherTeams={otherTeams}
                    onError={setError}
                  />
                ))}
              </ul>
            </section>
          ))}

          <section className="space-y-3">
            <h2>
              No station <span className="ml-1 font-sans text-sm font-normal text-ink-2">{loose.length}</span>
            </h2>
            {loose.length === 0 ? (
              <p className="text-sm text-muted-foreground">Every profile of this team is in a station.</p>
            ) : (
              <ul className="divide-y divide-line rounded-xl bg-paper px-4 shadow-card">
                {loose.slice(0, shownLoose).map((p) => (
                  <ProfileRow key={p.id} profile={p} board={board.data} otherTeams={otherTeams} onError={setError} />
                ))}
              </ul>
            )}
            <ShowMore shown={shownLoose} total={loose.length} onMore={() => setShownLoose((n) => n + SHOWN)} />
          </section>

          <Unassigned board={board.data} onError={setError} />
        </>
      )}
    </section>
  );
}
