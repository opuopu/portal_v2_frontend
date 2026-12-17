'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Moon, Sun, Sunset } from 'lucide-react';
import { Chip, ProfileMark } from '@/components/ui/display';
import { Button } from '@/components/ui/button';
import { ErrorState, Skeleton } from '@/components/ui/feedback';
import { PageHeader } from '@/components/ui/page';
import { TakeOverDialog } from '@/components/shifts/shift-card';
import { useFeatures } from '@/lib/auth/features';
import { HandoverNoteDialog } from '@/components/ai/handover-note';
import type { AiRunStart } from '@/lib/ai/ai';
import { api } from '@/lib/api';
import { forViewer } from '@/lib/auth/wording';
import { cn } from '@/lib/utils';
import { heldText, plural, SHIFT_KEY, shiftError, shiftHint, showShiftNotice, TEXT, useShiftActions, useShiftGate, type ShiftSession, type StartData, type StartProfile } from '@/lib/shifts';

/** A sun, a setting sun or a moon, from the hour the shift starts. */
function ShiftIcon({ startTime }: { startTime: string }) {
  const hour = Number(startTime.slice(0, 2));
  const Icon = hour >= 5 && hour < 12 ? Sun : hour >= 12 && hour < 20 ? Sunset : Moon;
  return <Icon aria-hidden strokeWidth={1.75} className="ml-auto h-5 w-5 shrink-0 self-center text-icon" />;
}

/** Start shift: one screen after login for a Sales member who is not on shift. It can be left without starting. */
export function StartShiftScreen() {
  const gate = useShiftGate();
  const router = useRouter();
  const onShift = !!gate.data?.session;

  useEffect(() => {
    // Leads, Managers, Operation people and Viewers never see this page; a person already on shift has nothing to start.
    if (gate.refused || onShift) router.replace('/my-work');
  }, [gate.refused, onShift, router]);

  if (gate.loading || gate.refused || onShift) {
    return (
      <div className="mx-auto w-full max-w-[720px] space-y-3" aria-busy="true">
        <Skeleton className="h-8 w-40" />
        <Skeleton className="h-24 w-full" />
        <Skeleton className="h-40 w-full" />
      </div>
    );
  }
  if (!gate.data) {
    return (
      <div className="mx-auto w-full max-w-[720px]">
        <ErrorState text={TEXT.loadFailed} onRetry={() => void gate.refetch()} />
      </div>
    );
  }
  return <StartShiftForm data={gate.data} onStarted={() => router.push('/my-work')} />;
}

export function StartShiftForm({ data, onStarted }: { data: StartData; onStarted: () => void }) {
  const { start, takeOver } = useShiftActions();
  const [taking, setTaking] = useState<StartProfile | null>(null);
  const [shiftId, setShiftId] = useState<string>(data.currentShiftId ?? data.shifts[0]?.id ?? '');
  const [ticked, setTicked] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  // T-317: the AI handover note shows once, then the person carries on to My Work.
  const [note, setNote] = useState<AiRunStart | null>(null);
  // T-337: no handover note (box or dialog) while FEATURE_AI is off.
  const { ai } = useFeatures();
  // A profile someone took a moment ago is no longer ticked.
  const free = new Set(data.profiles.filter((p) => !p.holder).map((p) => p.id));
  const chosen = ticked.filter((id) => free.has(id));

  const toggle = (id: string) => {
    setError(null);
    setTicked((v) => (v.includes(id) ? v.filter((x) => x !== id) : [...v, id]));
  };

  const submit = () => {
    if (chosen.length === 0 || !shiftId) {
      setError(TEXT.nothingTicked);
      return;
    }
    setError(null);
    start.mutate(
      { shiftId, profileIds: chosen },
      {
        onSuccess: (session) => {
          showShiftNotice(`Shift started. You hold ${plural(session?.holds?.length ?? chosen.length, 'profile')}.`);
          if (ai && session?.handoverNote) setNote(session.handoverNote);
          else onStarted();
        },
        onError: (e) => setError(shiftError(e)),
      },
    );
  };

  // The ticked free profiles start the shift first; with none ticked, the take over opens the shift itself
  // (changeover: nobody waits for the outgoing holder to release).
  const confirmTakeOver = async (p: StartProfile) => {
    setError(null);
    let started = false;
    try {
      if (chosen.length > 0 && shiftId) {
        await start.mutateAsync({ shiftId, profileIds: chosen });
        started = true;
      }
      const session = await takeOver.mutateAsync(!started && shiftId ? { profileId: p.id, shiftId } : p.id);
      showShiftNotice(`You now hold ${p.name}.`);
      if (ai && session?.handoverNote) setNote(session.handoverNote);
      else onStarted();
    } catch (e) {
      // Once the shift is open this page closes, so the line is shown as a notice.
      if (started) {
        showShiftNotice(shiftError(e));
        onStarted();
      } else setError(shiftError(e));
    } finally {
      setTaking(null);
    }
  };

  return (
    <form
      className="mx-auto flex w-full max-w-[720px] flex-col gap-5"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <PageHeader title="Start shift" subtitle="Pick your shift and the profiles you will run. You can leave this page without starting." />

      <fieldset>
        <legend className="mb-3 font-display text-xl font-semibold text-ink">Shift</legend>
        <div className="flex flex-col gap-2 sm:flex-row">
          {data.shifts.map((s) => {
            const on = s.id === shiftId;
            return (
              <label key={s.id} className={cn('flex min-w-0 flex-1 cursor-pointer items-start gap-3 rounded-xl border px-4 py-3', on ? 'border-brand bg-brand-soft' : 'border-line bg-paper hover:bg-surface-2')}>
                <input type="radio" name="shift" className="mt-1 accent-brand" checked={on} onChange={() => setShiftId(s.id)} />
                <span className="min-w-0">
                  <span className="block text-sm font-semibold text-ink">{s.name}</span>
                  <span className="block text-xs text-ink-2">{shiftHint(s)}</span>
                </span>
                <ShiftIcon startTime={s.startTime} />
              </label>
            );
          })}
        </div>
      </fieldset>

      <section aria-labelledby="start-shift-profiles">
        <h2 id="start-shift-profiles" className="font-display text-xl font-semibold text-ink">
          Profiles
        </h2>
        <p className="mt-1 text-sm text-ink-2">Tick the profiles you will run in this shift.</p>
        {data.limited && <p className="mt-1 text-sm text-ink-2">Your Lead has limited you to these profiles.</p>}
        {data.profiles.length === 0 ? (
          <p className="mt-2 rounded-xl bg-paper shadow-card px-4 py-6 text-center text-sm text-ink-2">Your team has no profiles yet. The Super Admin adds them on the Team page.</p>
        ) : (
          <ul className="mt-3 divide-y divide-line overflow-hidden rounded-xl bg-paper shadow-card">
            {data.profiles.map((p) => {
              const held = p.holder;
              const on = !held && chosen.includes(p.id);
              return (
                <li key={p.id} className={cn('flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-3', on && 'bg-brand-soft')}>
                  <label className={cn('flex min-w-0 flex-1 items-center gap-3', held ? 'text-ink-2' : 'cursor-pointer')}>
                    <input type="checkbox" className="h-[18px] w-[18px] shrink-0 accent-brand" checked={on} disabled={!!held} onChange={() => toggle(p.id)} aria-label={p.name} />
                    <ProfileMark name={p.name} />
                    <span className="min-w-0">
                      <span className="block text-sm font-semibold break-words text-ink">{p.name}</span>
                      <span className="block text-xs text-ink-2">{plural(p.openProjects, 'open project')}</span>
                    </span>
                  </label>
                  {held ? <span className="text-sm text-ink-2">{heldText(held)}</span> : <Chip tone="done">Free</Chip>}
                  {held && !held.isMe && (
                    <Button type="button" variant="outline" size="sm" disabled={start.isPending || takeOver.isPending} onClick={() => setTaking(p)}>
                      Take over
                    </Button>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {ai && (
        <section aria-labelledby="start-shift-handover">
          <h2 id="start-shift-handover" className="font-display text-xl font-semibold text-ink">
            Handover note
          </h2>
          <p className="mt-3 rounded-xl bg-sun px-4 py-3 text-sm whitespace-pre-line text-sun-ink">{data.handover?.text || 'Nothing open on these profiles.'}</p>
        </section>
      )}

      {note && <HandoverNoteDialog note={note} fallback={data.handover?.text || 'Nothing open on these profiles.'} onClose={onStarted} />}
      {taking && <TakeOverDialog profile={taking} pending={start.isPending || takeOver.isPending} onClose={() => setTaking(null)} onConfirm={() => void confirmTakeOver(taking)} />}

      <div className="flex flex-col gap-2">
        {error && (
          <p role="alert" className="text-sm text-chip-danger-ink">
            {error}
          </p>
        )}
        <Button type="submit" size="lg" className="w-full sm:w-auto sm:self-start" disabled={start.isPending || data.profiles.length === 0}>
          Start shift
        </Button>
      </div>
    </form>
  );
}

// ───────────── T-331 / ADR 0069 §4: the Start your shift card on a Sales member's dashboard ─────────────

export type StartFailure = { profileId: string; name: string | null; message: string };
export type StartWithProfilesResult = ShiftSession & { taken: { profileId: string; name: string }[]; failed: StartFailure[] };

/** POST /shifts/session/start-with-profiles: the shift opens and the ticked profiles are taken in one step. */
export function useStartWithProfiles() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { shiftId: string; profileIds: string[] }) =>
      api.request<StartWithProfilesResult>('/shifts/session/start-with-profiles', { method: 'POST', body: input }),
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: SHIFT_KEY });
      void qc.invalidateQueries({ queryKey: ['work'] });
    },
  });
}

/**
 * One card: the shift choice and the profiles this person may hold (their Lead's list, or every team profile when
 * there is no list), each Free or Held by X. A held profile ticked here is taken over (ADR 0064). Start opens the
 * shift and takes them together; any profile that could not be taken comes back in `failed`.
 */
export function StartShiftCard({ data, onStarted }: { data: StartData; onStarted: (r: StartWithProfilesResult) => void }) {
  const run = useStartWithProfiles();
  const [shiftId, setShiftId] = useState<string>(data.currentShiftId ?? data.shifts[0]?.id ?? '');
  const [ticked, setTicked] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const takeable = data.profiles.filter((p) => !p.holder?.isMe);
  const chosen = ticked.filter((id) => takeable.some((p) => p.id === id));

  const toggle = (id: string) => {
    setError(null);
    setTicked((v) => (v.includes(id) ? v.filter((x) => x !== id) : [...v, id]));
  };
  const submit = () => {
    if (!shiftId) return setError('Pick a shift.');
    setError(null);
    run.mutate(
      { shiftId, profileIds: chosen },
      {
        onSuccess: (r) => {
          showShiftNotice(`Shift started. You hold ${plural(r?.holds?.length ?? 0, 'profile')}.`);
          if (r) onStarted(r);
        },
        onError: (e) => setError(shiftError(e)),
      },
    );
  };

  return (
    <form
      aria-labelledby="start-card-title"
      className="flex flex-col gap-5 rounded-2xl bg-paper shadow-card p-5"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <div>
        <h2 id="start-card-title" className="text-lg font-semibold text-ink">
          Start your shift
        </h2>
        <p className="mt-1 text-sm text-ink-2">Pick your shift and tick the profiles you will run.</p>
      </div>

      {data.shifts.length === 0 ? (
        <p className="text-sm text-ink-2">No shift times are set up yet. {forViewer('Ask your Lead.')}</p>
      ) : (
        <fieldset>
          <legend className="mb-2 text-sm font-medium text-ink-2">Shift</legend>
          <div className="flex flex-col gap-2 sm:flex-row">
            {data.shifts.map((s) => {
              const on = s.id === shiftId;
              return (
                <label key={s.id} className={cn('flex min-w-0 flex-1 cursor-pointer items-start gap-3 rounded-xl border px-4 py-3', on ? 'border-brand bg-brand-soft' : 'border-line bg-surface hover:bg-surface-2')}>
                  <input type="radio" name="start-card-shift" className="mt-1 accent-brand" checked={on} onChange={() => setShiftId(s.id)} />
                  <span className="min-w-0">
                    <span className="block text-sm font-semibold text-ink">{s.name}</span>
                    <span className="block text-xs text-ink-2">{shiftHint(s)}</span>
                  </span>
                  <ShiftIcon startTime={s.startTime} />
                </label>
              );
            })}
          </div>
        </fieldset>
      )}

      <fieldset>
        <legend className="mb-2 text-sm font-medium text-ink-2">{data.limited ? 'Your profiles' : 'Team profiles'}</legend>
        {takeable.length === 0 ? (
          <p className="rounded-xl border border-line px-4 py-4 text-center text-sm text-ink-2">No profiles to take. {forViewer('Ask your Lead.')}</p>
        ) : (
          <ul className="divide-y divide-line overflow-hidden rounded-xl border border-line">
            {takeable.map((p) => {
              const on = chosen.includes(p.id);
              return (
                <li key={p.id} className={cn('px-4 py-3', on && 'bg-brand-soft')}>
                  <label className="flex min-w-0 cursor-pointer items-center gap-3">
                    <input type="checkbox" className="h-[18px] w-[18px] shrink-0 accent-brand" checked={on} onChange={() => toggle(p.id)} aria-label={p.name} />
                    <ProfileMark name={p.name} />
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-semibold break-words text-ink">{p.name}</span>
                      {p.holder && <span className="block text-xs text-ink-2">{`${heldText(p.holder)}${on ? ', you will take it over' : ''}`}</span>}
                    </span>
                    {!p.holder && <Chip tone="done">Free</Chip>}
                  </label>
                </li>
              );
            })}
          </ul>
        )}
      </fieldset>

      <div className="flex flex-col gap-2">
        {error && (
          <p role="alert" className="text-sm text-chip-danger-ink">
            {error}
          </p>
        )}
        <Button type="submit" size="lg" className="w-full sm:w-auto sm:self-start" disabled={run.isPending || data.shifts.length === 0}>
          {chosen.length > 0 ? `Start shift with ${plural(chosen.length, 'profile')}` : 'Start shift'}
        </Button>
      </div>
    </form>
  );
}
