'use client';

import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Select } from '@/components/ui/controls';
import { Dialog } from '@/components/ui/dialog';
import { EmptyState, ErrorState, Skeleton } from '@/components/ui/feedback';
import { Table, Td, Th, Tr } from '@/components/ui/table';
import { cn } from '@/lib/utils';
import {
  clock,
  LIVE_TEXT,
  liveError,
  nobodyHoldingText,
  TEXT,
  useAllowList,
  useLeadActions,
  useLiveProfiles,
  useNobodyHolding,
  type LiveData,
  type LiveMember,
  type LiveRow,
  type LiveTeam,
} from '@/lib/shifts';

// T-284 (ADR 0060 §4-§5): Live profiles for a Sales Lead, a Sales Manager and the Super Admin, and the
// "Nobody holding" lines on the Lead's Home. All text is from docs/03-design/v4-ui-wording.md (2.4, 2.8, 2.9).

type Target = Pick<LiveRow, 'profileId' | 'name' | 'teamId'> & { holder?: LiveRow['holder'] };

const ErrorLine = ({ text }: { text: string | null }) =>
  text ? (
    <p role="alert" className="mt-3 text-sm text-chip-danger-ink">
      {text}
    </p>
  ) : null;

/** Members of the profile's team who are on shift now, without the person who already holds it. */
export const onShiftMembers = (teams: LiveTeam[], target: Target): LiveMember[] => {
  const seen = new Set<string>();
  return teams
    .filter((t) => !target.teamId || t.teamId === target.teamId)
    .flatMap((t) => t.members)
    .filter((m) => m.onShift && m.userId !== target.holder?.userId && !seen.has(m.userId) && !!seen.add(m.userId));
};

export function ReleaseDialog({ row, onClose }: { row: LiveRow; onClose: () => void }) {
  const { release } = useLeadActions();
  const [error, setError] = useState<string | null>(null);
  return (
    <Dialog title={`Release ${row.name}?`} onClose={onClose}>
      <p className="text-sm text-ink">{row.holder?.name ?? 'The holder'} will stop holding it. Open tickets come to you until someone takes it.</p>
      <ErrorLine text={error} />
      <div className="mt-5 flex justify-end gap-2">
        <Button type="button" variant="outline" onClick={onClose}>
          Cancel
        </Button>
        <Button
          type="button"
          disabled={release.isPending}
          onClick={() => {
            setError(null);
            release.mutate(row.profileId, { onSuccess: onClose, onError: (e) => setError(liveError(e)) });
          }}
        >
          Release
        </Button>
      </div>
    </Dialog>
  );
}

/** Give to… and Temporary access: pick one member who is on shift, then confirm. */
export function MemberDialog({ mode, target, teams, onClose }: { mode: 'give' | 'temporary'; target: Target; teams: LiveTeam[]; onClose: () => void }) {
  const { give, temporary } = useLeadActions();
  const action = mode === 'give' ? give : temporary;
  const members = onShiftMembers(teams, target);
  const [userId, setUserId] = useState('');
  const [error, setError] = useState<string | null>(null);
  const picked = members.find((m) => m.userId === userId) ?? null;
  const title = mode === 'give' ? `Give ${target.name} to` : `Temporary access to ${target.name}`;
  return (
    <Dialog title={title} onClose={onClose}>
      {members.length === 0 ? (
        <p className="text-sm text-ink-2">{LIVE_TEXT.nobodyOnShift}</p>
      ) : (
        <ul className="max-h-[50dvh] divide-y divide-line overflow-y-auto rounded-lg border border-line">
          {members.map((m) => (
            <li key={m.userId}>
              <label className={cn('flex cursor-pointer items-center gap-3 px-3 py-2.5 text-sm text-ink', m.userId === userId && 'bg-brand-soft')}>
                <input
                  type="radio"
                  name="live-member"
                  className="accent-brand"
                  checked={m.userId === userId}
                  onChange={() => {
                    setError(null);
                    setUserId(m.userId);
                  }}
                />
                <span className="min-w-0 break-words">{m.name}</span>
              </label>
            </li>
          ))}
        </ul>
      )}
      {mode === 'temporary' && picked && <p className="mt-3 text-sm text-ink">{picked.name} can hold this profile until the end of this shift.</p>}
      <ErrorLine text={error} />
      <div className="mt-5 flex justify-end gap-2">
        <Button type="button" variant="outline" onClick={onClose}>
          Cancel
        </Button>
        <Button
          type="button"
          disabled={!picked || action.isPending}
          onClick={() => {
            if (!picked) return;
            setError(null);
            action.mutate({ profileId: target.profileId, userId: picked.userId }, { onSuccess: onClose, onError: (e) => setError(liveError(e)) });
          }}
        >
          {mode === 'give' ? 'Give' : 'Give access'}
        </Button>
      </div>
    </Dialog>
  );
}

/** The profiles one member may take. Each tick is saved at once; nothing ticked means all team profiles. */
export function AllowListDialog({ member, profiles, onClose }: { member: LiveMember; profiles: LiveRow[]; onClose: () => void }) {
  const list = useAllowList(member.userId);
  const { allow } = useLeadActions();
  const [error, setError] = useState<string | null>(null);
  const ticked = new Set((list.data?.profiles ?? []).map((p) => p.profileId));
  return (
    <Dialog title={`Profiles for ${member.name}`} onClose={onClose}>
      <p className="text-sm text-ink-2">{LIVE_TEXT.allowHint}</p>
      {list.isPending ? (
        <Skeleton className="mt-3 h-24 w-full" />
      ) : list.isError ? (
        <div className="mt-3">
          <ErrorState text={TEXT.loadFailed} onRetry={() => void list.refetch()} />
        </div>
      ) : profiles.length === 0 ? (
        <p className="mt-3 text-sm text-ink-2">{LIVE_TEXT.noProfiles}</p>
      ) : (
        <ul className="mt-3 max-h-[50dvh] divide-y divide-line overflow-y-auto rounded-lg border border-line">
          {profiles.map((p) => (
            <li key={p.profileId}>
              <label className="flex cursor-pointer items-center gap-3 px-3 py-2.5 text-sm text-ink">
                <input
                  type="checkbox"
                  className="h-4 w-4 shrink-0 accent-brand"
                  checked={ticked.has(p.profileId)}
                  disabled={allow.isPending}
                  onChange={(e) => {
                    setError(null);
                    allow.mutate({ userId: member.userId, profileId: p.profileId, on: e.target.checked }, { onError: (err) => setError(liveError(err)) });
                  }}
                />
                <span className="min-w-0 break-words">{p.name}</span>
              </label>
            </li>
          ))}
        </ul>
      )}
      <ErrorLine text={error} />
      <div className="mt-5 flex justify-end">
        <Button type="button" variant="outline" onClick={onClose}>
          Done
        </Button>
      </div>
    </Dialog>
  );
}

type Open = { kind: 'release' | 'give' | 'temporary'; row: LiveRow } | { kind: 'allow'; member: LiveMember } | null;

export function LiveProfilesTable({ data }: { data: LiveData }) {
  const [open, setOpen] = useState<Open>(null);
  const [station, setStation] = useState('');
  // The filter exists only when the rows carry stations.
  const stations = Array.from(new Map(data.profiles.filter((p) => p.stationId && p.stationName).map((p) => [p.stationId as string, p.stationName as string])).entries());
  const rows = station ? data.profiles.filter((p) => p.stationId === station) : data.profiles;
  // A person in two teams is listed once, with the profiles of all their teams.
  const members = new Map<string, { member: LiveMember; teams: Set<string> }>();
  for (const t of data.teams) {
    for (const m of t.members) {
      const had = members.get(m.userId);
      if (had) had.teams.add(t.teamId);
      else members.set(m.userId, { member: m, teams: new Set([t.teamId]) });
    }
  }
  const allowFor = open?.kind === 'allow' ? members.get(open.member.userId) : undefined;

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1>{LIVE_TEXT.title}</h1>
        {stations.length > 0 && (
          <label className="flex items-center gap-2 text-sm text-ink-2">
            Station
            <Select value={station} onChange={(e) => setStation(e.target.value)} className="w-44">
              <option value="">{LIVE_TEXT.allStations}</option>
              {stations.map(([id, name]) => (
                <option key={id} value={id}>
                  {name}
                </option>
              ))}
            </Select>
          </label>
        )}
      </div>

      {data.profiles.length === 0 ? (
        <div className="rounded-lg border border-line bg-paper">
          <EmptyState text={LIVE_TEXT.noProfiles} />
        </div>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-line bg-paper">
          <Table className="min-w-[720px]">
            <thead>
              <tr>
                <Th>Profile</Th>
                <Th>Holder</Th>
                <Th>Since</Th>
                <Th className="text-right">Open projects</Th>
                <Th className="text-right">Open tickets</Th>
                <Th>
                  <span className="sr-only">Actions</span>
                </Th>
              </tr>
            </thead>
            <tbody>
              {rows.map((p) => (
                <Tr key={p.profileId}>
                  <Td className="font-medium break-words text-ink">{p.name}</Td>
                  <Td className={p.holder ? 'text-ink' : 'font-medium text-chip-danger-ink'}>{p.holder ? p.holder.name : LIVE_TEXT.nobody}</Td>
                  <Td className="whitespace-nowrap text-ink-2">{p.holder && p.since ? clock(p.since) : ''}</Td>
                  <Td className="text-right tabular-nums">{p.openProjects}</Td>
                  <Td className="text-right tabular-nums">{p.openTickets}</Td>
                  <Td>
                    <div className="flex flex-nowrap justify-end gap-2 py-1.5">
                      <Button type="button" variant="outline" size="sm" disabled={!p.holder} aria-label={`Release ${p.name}`} onClick={() => setOpen({ kind: 'release', row: p })}>
                        Release
                      </Button>
                      <Button type="button" variant="outline" size="sm" aria-label={`Give ${p.name} to…`} onClick={() => setOpen({ kind: 'give', row: p })}>
                        Give to…
                      </Button>
                      {/* Temporary access is for a free profile; a held one is given with Give to…. */}
                      <Button type="button" variant="outline" size="sm" disabled={!!p.holder} aria-label={`Temporary access to ${p.name}`} onClick={() => setOpen({ kind: 'temporary', row: p })}>
                        Temporary access
                      </Button>
                    </div>
                  </Td>
                </Tr>
              ))}
            </tbody>
          </Table>
        </div>
      )}

      {members.size > 0 && (
        <section aria-labelledby="live-members">
          <h2 id="live-members">Members</h2>
          <ul className="mt-3 divide-y divide-line rounded-lg border border-line bg-paper">
            {Array.from(members.values()).map(({ member: m }) => (
              <li key={m.userId} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2.5">
                <span className="min-w-0 flex-1">
                  <span className="block text-sm break-words text-ink">{m.name}</span>
                  <span className={cn('block text-[13px]', m.onShift ? 'text-brand' : 'text-ink-2')}>{m.onShift ? 'On shift' : 'Not on shift'}</span>
                </span>
                <Button type="button" variant="outline" size="sm" aria-label={`Profiles for ${m.name}`} onClick={() => setOpen({ kind: 'allow', member: m })}>
                  Profiles
                </Button>
              </li>
            ))}
          </ul>
        </section>
      )}

      {open?.kind === 'release' && <ReleaseDialog row={open.row} onClose={() => setOpen(null)} />}
      {(open?.kind === 'give' || open?.kind === 'temporary') && <MemberDialog mode={open.kind} target={open.row} teams={data.teams} onClose={() => setOpen(null)} />}
      {open?.kind === 'allow' && (
        <AllowListDialog member={open.member} profiles={data.profiles.filter((p) => !!p.teamId && !!allowFor?.teams.has(p.teamId))} onClose={() => setOpen(null)} />
      )}
    </div>
  );
}

/** The Live profiles page. Anyone who does not lead a Sales team sees the no-access line. */
export function LiveProfilesScreen() {
  const live = useLiveProfiles();
  if (live.loading) {
    return (
      <div className="space-y-3" aria-busy="true">
        <Skeleton className="h-8 w-40" />
        <Skeleton className="h-48 w-full" />
      </div>
    );
  }
  if (live.data) return <LiveProfilesTable data={live.data} />;
  if (live.refused) {
    return (
      <div className="flex flex-col gap-3">
        <h1>{LIVE_TEXT.title}</h1>
        <p className="text-sm text-ink-2">{TEXT.notAllowed}</p>
      </div>
    );
  }
  return <ErrorState text={TEXT.loadFailed} onRetry={() => void live.refetch()} />;
}

/** Red lines on the Lead's Home: one per profile with open projects and nobody holding it. Nothing for anyone else. */
export function NobodyHoldingLines() {
  const profiles = useNobodyHolding();
  const live = useLiveProfiles();
  const [giving, setGiving] = useState<Target | null>(null);
  if (profiles.length === 0) return null;
  return (
    <div role="status" aria-label="Nobody holding" className="max-h-28 shrink-0 overflow-y-auto border-b border-line bg-chip-danger-bg">
      <ul>
        {profiles.map((p) => (
          <li key={p.profileId} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 px-4 py-1.5">
            <span className="min-w-0 text-sm font-medium break-words text-chip-danger-ink">{nobodyHoldingText(p.name)}</span>
            <Button type="button" variant="outline" size="sm" aria-label={`Give ${p.name} to…`} onClick={() => setGiving(p)}>
              Give to…
            </Button>
          </li>
        ))}
      </ul>
      {giving && (
        <MemberDialog
          mode="give"
          target={giving}
          teams={live.data?.teams ?? []}
          onClose={() => setGiving(null)}
        />
      )}
    </div>
  );
}
