'use client';

import { useEffect, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Field } from '@/components/auth/field';
import { SelectField } from '@/components/team/select-field';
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
        <legend className="text-[13px] font-medium">Members</legend>
        {people.length === 0 && <p className="text-[13px] text-muted-foreground">The team has no members yet.</p>}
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
      className="space-y-3 rounded-xl border border-line p-4"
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
        <p role="alert" className="text-[13px] text-late-text">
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
  if (!board.canManage) return <li className="py-2 text-sm">{profile.name}</li>;

  return (
    <li className="flex flex-wrap items-center gap-2 py-2">
      <span className="min-w-0 flex-1 text-sm">{profile.name}</span>
      <label className="sr-only" htmlFor={`station-${profile.id}`}>
        Station of {profile.name}
      </label>
      <select
        id={`station-${profile.id}`}
        className="h-9 rounded-md border border-input bg-background px-2 text-[13px]"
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
            className="h-9 rounded-md border border-input bg-background px-2 text-[13px]"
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
  const remove = useMutation({
    mutationFn: () => api.request(`/profile-stations/${station.id}`, { method: 'DELETE' }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['stations'] }),
    onError: (e) => onError(errorText(e)),
  });

  if (editing) {
    return <StationForm teamId={board.teamId} people={board.teamMembers} station={station} onDone={() => setEditing(false)} />;
  }
  return (
    <li className="space-y-1 py-3">
      <div className="flex flex-wrap items-baseline gap-2">
        <h3 className="text-sm font-medium">{station.name}</h3>
        <span className="text-[13px] text-ink-2">{station.profiles.length} profiles</span>
        {board.canManage && (
          <span className="ml-auto flex gap-1">
            <Button size="sm" variant="ghost" onClick={() => setEditing(true)}>
              Edit
            </Button>
            <Button size="sm" variant="ghost" disabled={remove.isPending} onClick={() => remove.mutate()}>
              Delete
            </Button>
          </span>
        )}
      </div>
      <p className="text-[13px] text-ink-2">
        Leader: {station.leader?.fullName ?? 'none'} · Members:{' '}
        {station.members.length ? station.members.map((m) => m.fullName).join(', ') : 'none'}
      </p>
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
  if (board.unassigned.length === 0) return null;
  return (
    <section className="space-y-2">
      <h2 className="text-base">Unassigned profiles</h2>
      <p className="text-[13px] text-ink-2">No sales team holds these yet. Claim one to bring it into this team.</p>
      <ul className="divide-y divide-line rounded-xl border border-line px-4">
        {board.unassigned.map((p) => (
          <li key={p.id} className="flex items-center gap-2 py-2">
            <span className="flex-1 text-sm">{p.name}</span>
            {board.canManage && (
              <Button
                size="sm"
                variant="ghost"
                disabled={place.isPending}
                onClick={() => place.mutate({ id: p.id, body: { salesTeamId: board.teamId, stationId: null } })}
              >
                Claim
              </Button>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

export function StationsPage() {
  const teams = useStationTeams();
  const [picked, setTeamId] = useState('');
  const [search, setSearch] = useState('');
  const [q, setQ] = useState('');
  const [creating, setCreating] = useState(false);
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
      <h1>Stations</h1>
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
          <Field id="profile-search" label="Search profiles" value={search} onChange={(e) => setSearch(e.target.value)} />
        </div>
      )}

      {error && (
        <p role="alert" className="text-[13px] text-late-text">
          {error}
        </p>
      )}
      {board.isError && <p className="text-late-text">Could not load the stations. Reload the page to try again.</p>}

      {board.data && (
        <>
          {board.data.canManage &&
            (creating ? (
              <StationForm teamId={board.data.teamId} people={board.data.teamMembers} onDone={() => setCreating(false)} />
            ) : (
              <Button onClick={() => setCreating(true)}>New station</Button>
            ))}

          {board.data.stations.length === 0 && <p className="text-muted-foreground">This team has no stations yet.</p>}
          {groupByCategory(board.data.stations).map((g) => (
            <section key={g.category} className="space-y-2">
              <h2 className="text-base">{g.category}</h2>
              <ul className="divide-y divide-line rounded-xl border border-line px-4">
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

          <section className="space-y-2">
            <h2 className="text-base">No station</h2>
            {loose.length === 0 ? (
              <p className="text-[13px] text-muted-foreground">Every profile of this team is in a station.</p>
            ) : (
              <ul className="divide-y divide-line rounded-xl border border-line px-4">
                {loose.map((p) => (
                  <ProfileRow key={p.id} profile={p} board={board.data} otherTeams={otherTeams} onError={setError} />
                ))}
              </ul>
            )}
          </section>

          <Unassigned board={board.data} onError={setError} />
        </>
      )}
    </section>
  );
}
