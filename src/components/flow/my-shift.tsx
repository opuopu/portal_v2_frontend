'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { UserRound } from 'lucide-react';
import { HandoverNote } from '@/components/ai/handover-note';
import { useStartWithProfiles, type StartFailure } from '@/components/shifts/start-shift-screen';
import { Paged } from '@/components/pager';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { ProfileMark } from '@/components/ui/display';
import { ErrorState, Skeleton } from '@/components/ui/feedback';
import { ApiError } from '@/lib/api';
import { useAccess } from '@/lib/auth/access';
import { useFeatures } from '@/lib/auth/features';
import { isLeadViewer } from '@/lib/auth/wording';
import { homePath, isSales, useFlowRole } from '@/lib/flow/role';
import type { ProfileHit } from '@/lib/flow/types';
import { clock, endShiftText, plural, SHIFT_START_KEY, shiftError, shiftHint, showShiftNotice, useShiftActions, useShiftGate, type ShiftSession, type StartData } from '@/lib/shifts';
import { Box, EmptyState, IssueLineBox, PageHead } from './parts';
import { ProfileFinder } from './sales/profile-finder';

// ADR 0102: My shift is the one place to start and end a shift. Off shift the profiles are picked first and taken
// together when the shift starts; on shift each Add and Remove counts at once. No list of all profiles is shown.

type Session = ShiftSession & { /** The plain count under the handover note. */ handoverText?: string };

// A member is not told who holds a profile, so this refusal carries no name.
const HELD = 'Someone else holds this profile. Pick another, or take over.';
const errorLine = (e: unknown): string => (e instanceof ApiError && e.message === HELD ? HELD : shiftError(e));

export function MyShiftPage() {
  const { role, loading } = useFlowRole();
  const gate = useShiftGate();
  const router = useRouter();
  const sales = isSales(role);
  useEffect(() => {
    if (!loading && !sales) router.replace(homePath(role));
  }, [loading, sales, role, router]);

  if (loading || !sales || gate.loading) {
    return (
      <div aria-busy="true" className="space-y-4">
        <Skeleton className="h-8 w-40" />
        <Skeleton className="h-28 w-full" />
        <Skeleton className="h-40 w-full" />
      </div>
    );
  }
  if (gate.data) return <Shift data={gate.data} />;
  return (
    <>
      <PageHead title="My shift" />
      {gate.refused ? <EmptyState page title="You do not take shifts" text="Only members of a Sales team hold profiles." /> : <ErrorState text="Could not load your shift." onRetry={() => void gate.refetch()} />}
    </>
  );
}

function Shift({ data }: { data: StartData }) {
  const qc = useQueryClient();
  const { ai } = useFeatures();
  const lead = isLeadViewer(useAccess().data);
  const { add, release, takeOver, end } = useShiftActions();
  const start = useStartWithProfiles();
  const [picked, setPicked] = useState<ProfileHit[]>([]);
  const [shiftId, setShiftId] = useState(data.currentShiftId ?? data.shifts[0]?.id ?? '');
  const [error, setError] = useState<string | null>(null);
  const [failed, setFailed] = useState<StartFailure[]>([]);
  const [ending, setEnding] = useState(false);

  const session = data.session as Session | null;
  const busy = add.isPending || release.isPending || takeOver.isPending || end.isPending || start.isPending;
  const rows = session
    ? session.holds.map((h) => ({ id: h.profileId, name: h.profileName, small: h.isTemporary ? 'Until the end of this shift' : null }))
    : picked.map((p) => ({ id: p.id, name: p.name, small: p.state === 'TAKEN' ? 'You take it over when the shift starts' : null }));

  const clear = () => {
    setError(null);
    setFailed([]);
  };
  const fail = (e: unknown) => setError(errorLine(e));
  // The page turns at once; the reload behind every action brings the rest.
  const show = (next: ShiftSession | null) => qc.setQueryData<StartData>(SHIFT_START_KEY, (d) => d && { ...d, session: next });

  const onAdd = (hit: ProfileHit) => {
    clear();
    if (!session) return setPicked((v) => [...v.filter((p) => p.id !== hit.id), hit]);
    const done = { onSuccess: () => showShiftNotice(`You now hold ${hit.name}.`), onError: fail };
    if (hit.state === 'TAKEN') takeOver.mutate(hit.id, done);
    else add.mutate(hit.id, done);
  };
  const onRemove = (p: { id: string; name: string }) => {
    clear();
    if (!session) return setPicked((v) => v.filter((x) => x.id !== p.id));
    release.mutate(p.id, { onSuccess: () => showShiftNotice(`${p.name} released.`), onError: fail });
  };
  const onStart = () => {
    clear();
    start.mutate(
      { shiftId, profileIds: picked.map((p) => p.id) },
      {
        onSuccess: (r) => {
          showShiftNotice(`Shift started. You hold ${plural(r?.holds?.length ?? 0, 'profile')}.`);
          // The server leaves out the name of a profile the person may not see; they typed this one themselves.
          setFailed((r?.failed ?? []).map((f) => ({ ...f, name: f.name ?? picked.find((p) => p.id === f.profileId)?.name ?? null })));
          setPicked([]);
          if (r) show(r);
        },
        onError: fail,
      },
    );
  };
  const onEnd = () => {
    clear();
    end.mutate(undefined, {
      onSuccess: () => {
        showShiftNotice('Shift ended.');
        show(null);
      },
      onError: fail,
      onSettled: () => setEnding(false),
    });
  };

  return (
    <>
      <PageHead title="My shift" sub={session ? `${session.shiftName} shift, ${clock(session.startedAt)} to ${clock(session.plannedEndAt)}` : 'You are not on shift'}>
        {session && (
          <Button type="button" variant="outline" disabled={busy} onClick={() => setEnding(true)}>
            End shift
          </Button>
        )}
      </PageHead>

      {(error || failed.length > 0) && (
        <div role="alert" className="mb-[18px]">
          <IssueLineBox>
            {error && <p>{error}</p>}
            {failed.map((f) => (
              <p key={f.profileId}>
                <b>{f.name ?? 'One profile'}</b> was not added. {errorLine(new ApiError(409, f.message))}
              </p>
            ))}
          </IssueLineBox>
        </div>
      )}

      {session && ai && session.handoverNote && (
        <Box title="Handover note">
          <HandoverNote note={session.handoverNote} fallback={session.handoverText || plural(session.openRequests, 'open ticket')} />
        </Box>
      )}

      <ProfileFinder mine={rows.map((r) => r.id)} busy={busy} limited={data.limited} onAdd={onAdd} />

      <Box title="On my shift" count={rows.length}>
        {rows.length === 0 ? (
          <EmptyState icon={UserRound} title="No profiles yet" />
        ) : (
          <Paged rows={rows} label="Pages of my profiles">
            {(shown) => (
          <ul aria-label="On my shift" className="divide-y divide-line">
            {shown.map((p) => (
              <li key={p.id} className="flex items-center gap-3 py-2.5">
                <ProfileMark name={p.name} />
                <span className="min-w-0 flex-1">
                  <b className="block font-medium [overflow-wrap:anywhere]">{p.name}</b>
                  {p.small && <small className="f-small">{p.small}</small>}
                </span>
                <Button type="button" variant="outline" size="sm" disabled={busy} aria-label={`Remove ${p.name}`} onClick={() => onRemove(p)}>
                  Remove
                </Button>
              </li>
            ))}
          </ul>
            )}
          </Paged>
        )}
      </Box>

      {!session && (
        <Box title="Shift">
          {data.shifts.length === 0 ? (
            <p className="text-ink-2">No shift times are set up yet. Ask the Super Admin.</p>
          ) : (
            <>
              <div role="radiogroup" aria-label="Shift" className="f-picks">
                {data.shifts.map((s) => (
                  <label key={s.id} className="f-pick">
                    <input type="radio" name="my-shift" className="accent-brand" checked={s.id === shiftId} onChange={() => setShiftId(s.id)} />
                    <span>
                      <b>{s.name}</b>
                      <small className="f-small">{shiftHint(s)}</small>
                    </span>
                  </label>
                ))}
              </div>
              <Button type="button" className="mt-4" disabled={busy || !shiftId} onClick={onStart}>
                Start shift
              </Button>
            </>
          )}
        </Box>
      )}

      {session && ending && (
        <Dialog title="End shift?" onClose={() => setEnding(false)}>
          <p className="text-sm text-ink">{endShiftText(session.openRequests, lead)}</p>
          <div className="mt-5 flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setEnding(false)}>
              Cancel
            </Button>
            <Button type="button" disabled={end.isPending} onClick={onEnd}>
              End shift
            </Button>
          </div>
        </Dialog>
      )}
    </>
  );
}
