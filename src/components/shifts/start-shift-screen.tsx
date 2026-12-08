'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { ErrorState, Skeleton } from '@/components/ui/feedback';
import { TakeOverDialog } from '@/components/shifts/shift-card';
import { HandoverNoteDialog } from '@/components/ai/handover-note';
import type { AiRunStart } from '@/lib/ai/ai';
import { cn } from '@/lib/utils';
import { heldText, plural, shiftError, shiftHint, showShiftNotice, TEXT, useShiftActions, useShiftGate, type StartData, type StartProfile } from '@/lib/shifts';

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
      <div className="mx-auto w-full max-w-[640px] space-y-3" aria-busy="true">
        <Skeleton className="h-8 w-40" />
        <Skeleton className="h-24 w-full" />
        <Skeleton className="h-40 w-full" />
      </div>
    );
  }
  if (!gate.data) {
    return (
      <div className="mx-auto w-full max-w-[640px]">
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
          if (session?.handoverNote) setNote(session.handoverNote);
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
      if (session?.handoverNote) setNote(session.handoverNote);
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
      className="mx-auto flex w-full max-w-[640px] flex-col gap-6"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <h1>Start shift</h1>

      <fieldset>
        <legend className="mb-2 text-sm font-medium text-ink">Shift</legend>
        <div className="flex flex-col gap-2 sm:flex-row">
          {data.shifts.map((s) => {
            const on = s.id === shiftId;
            return (
              <label key={s.id} className={cn('flex min-w-0 flex-1 cursor-pointer items-start gap-2 rounded-lg border px-3 py-2', on ? 'border-brand bg-brand-soft' : 'border-line bg-paper hover:bg-surface')}>
                <input type="radio" name="shift" className="mt-1 accent-brand" checked={on} onChange={() => setShiftId(s.id)} />
                <span className="min-w-0">
                  <span className="block text-sm font-medium text-ink">{s.name}</span>
                  <span className="block text-[13px] text-ink-2">{shiftHint(s)}</span>
                </span>
              </label>
            );
          })}
        </div>
      </fieldset>

      <section aria-labelledby="start-shift-profiles">
        <h2 id="start-shift-profiles">Profiles</h2>
        <p className="mt-1 text-sm text-ink-2">Tick the profiles you will run in this shift.</p>
        {data.limited && <p className="mt-1 text-[13px] text-ink-2">Your Lead has limited you to these profiles.</p>}
        {data.profiles.length === 0 ? (
          <p className="mt-3 rounded-lg border border-line bg-paper px-4 py-6 text-center text-sm text-ink-2">Your team has no profiles yet. Ask your Lead.</p>
        ) : (
          <ul className="mt-3 divide-y divide-line rounded-lg border border-line bg-paper">
            {data.profiles.map((p) => {
              const held = p.holder;
              const on = !held && chosen.includes(p.id);
              return (
                <li key={p.id} className={cn('flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2.5', on && 'bg-brand-soft')}>
                  <label className={cn('flex min-w-0 flex-1 items-start gap-3', held ? 'text-ink-2' : 'cursor-pointer')}>
                    <input type="checkbox" className="mt-1 h-4 w-4 shrink-0 accent-brand" checked={on} disabled={!!held} onChange={() => toggle(p.id)} aria-label={p.name} />
                    <span className="min-w-0">
                      <span className="block text-sm break-words text-ink">
                        {p.name} · {plural(p.openProjects, 'open project')}
                      </span>
                      <span className={cn('block text-[13px]', held ? 'text-ink-2' : 'text-brand')}>{held ? heldText(held) : 'Free'}</span>
                    </span>
                  </label>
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

      <section aria-labelledby="start-shift-handover">
        <h2 id="start-shift-handover">Handover note</h2>
        <p className="mt-1 text-sm text-ink-2">{data.handover?.text || 'Nothing open on these profiles.'}</p>
      </section>

      {note && <HandoverNoteDialog note={note} fallback={data.handover?.text || 'Nothing open on these profiles.'} onClose={onStarted} />}
      {taking && <TakeOverDialog profile={taking} pending={start.isPending || takeOver.isPending} onClose={() => setTaking(null)} onConfirm={() => void confirmTakeOver(taking)} />}

      <div className="flex flex-col gap-2">
        {error && (
          <p role="alert" className="text-sm text-chip-danger-ink">
            {error}
          </p>
        )}
        <Button type="submit" className="w-full sm:w-auto sm:self-start" disabled={start.isPending || data.profiles.length === 0}>
          Start shift
        </Button>
      </div>
    </form>
  );
}
