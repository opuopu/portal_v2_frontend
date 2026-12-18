'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { Clock } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Toast, TOAST_MS } from '@/components/ui/feedback';
import { useFeatures } from '@/lib/auth/features';
import { useAccess } from '@/lib/auth/access';
import { isLeadViewer } from '@/lib/auth/wording';
import { HandoverNoteDialog } from '@/components/ai/handover-note';
import type { AiRunStart } from '@/lib/ai/ai';
import { cn } from '@/lib/utils';
import { useSession } from '@/lib/auth/session';
import {
  cardHeading,
  clearEndedByMe,
  endedByMe,
  endShiftText,
  heldText,
  plural,
  shiftError,
  shouldLandOnStartShift,
  showShiftNotice,
  TEXT,
  useShiftActions,
  useShiftGate,
  useShiftNotice,
  type StartData,
  type StartProfile,
} from '@/lib/shifts';

const linkButton = 'rounded text-sm font-medium text-brand underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-accent-bar/35 disabled:opacity-50';

/** Take over asks once: the holder is told and their open tickets on the profile move. */
export function TakeOverDialog({ profile, pending, onConfirm, onClose }: { /** `holder` is missing for a member, who is not told who holds a profile. */ profile: { name: string; holder?: { name: string } | null }; pending: boolean; onConfirm: () => void; onClose: () => void }) {
  return (
    <Dialog title={`Take over ${profile.name}?`} onClose={onClose}>
      <p className="text-sm text-ink">{profile.holder?.name ?? 'The holder'} will be told. Their open tickets on this profile move to you.</p>
      <div className="mt-5 flex justify-end gap-2">
        <Button type="button" variant="outline" onClick={onClose}>
          Cancel
        </Button>
        <Button type="button" disabled={pending} onClick={onConfirm}>
          Take over
        </Button>
      </div>
    </Dialog>
  );
}

/** The shift card in the side menu. Shown only to a Sales member. With the menu as icons it is one button that opens the card. */
export function ShiftCard({ collapsed = false, onNavigate }: { collapsed?: boolean; onNavigate?: () => void }) {
  const gate = useShiftGate();
  const [open, setOpen] = useState(false);
  if (!gate.eligible || !gate.data) return null;
  const heading = cardHeading(gate.data.session);
  if (!collapsed) {
    return (
      <div className="mx-3 mt-3">
        <ShiftCardBody data={gate.data} onNavigate={onNavigate} />
      </div>
    );
  }
  return (
    <div className="mt-3 flex justify-center">
      <button
        type="button"
        aria-label={heading}
        title={heading}
        onClick={() => setOpen(true)}
        className={cn(
          'flex h-10 w-10 items-center justify-center rounded-lg hover:bg-subtle focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-accent-bar/35',
          gate.data.session ? 'bg-brand-soft text-brand' : 'text-ink-2',
        )}
      >
        <Clock aria-hidden strokeWidth={1.75} className="h-5 w-5" />
      </button>
      {open && (
        <Dialog title="Shift" onClose={() => setOpen(false)}>
          <ShiftCardBody data={gate.data} onNavigate={() => setOpen(false)} bare />
        </Dialog>
      )}
    </div>
  );
}

export function ShiftCardBody({ data, onNavigate, bare = false }: { data: StartData; onNavigate?: () => void; bare?: boolean }) {
  const session = data.session;
  const lead = isLeadViewer(useAccess().data);
  const { add, release, takeOver, end } = useShiftActions();
  const [taking, setTaking] = useState<StartProfile | null>(null);
  const [adding, setAdding] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<AiRunStart | null>(null);
  // T-337: no handover note while FEATURE_AI is off.
  const features = useFeatures();
  const busy = add.isPending || release.isPending || takeOver.isPending || end.isPending;
  const free = data.profiles.filter((p) => !p.holder);
  const held = data.profiles.filter((p) => p.holder && !p.holder.isMe);
  const others = free.length + held.length;
  const frame = bare ? '' : 'rounded-lg border border-line bg-surface p-3';

  if (!session) {
    return (
      <section aria-label="Shift" className={frame}>
        <p className="text-sm font-medium text-ink">Not on shift</p>
        <Button asChild size="sm" className="mt-2 w-full">
          <Link href="/my-shift" onClick={onNavigate}>
            Start shift
          </Link>
        </Button>
      </section>
    );
  }

  const fail = (e: unknown) => setError(shiftError(e));
  return (
    <section aria-label="Shift" className={frame}>
      <p className="text-sm font-medium text-ink">{cardHeading(session)}</p>
      <ul className="mt-2 flex flex-col gap-1.5">
        {session.holds.map((h) => (
          <li key={h.id} className="flex items-start justify-between gap-2">
            <span className="min-w-0">
              <span className="block text-sm break-words text-ink">{h.profileName}</span>
              {h.isTemporary && <span className="block text-xs text-ink-2">Until end of shift</span>}
            </span>
            <button
              type="button"
              className={linkButton}
              disabled={busy}
              aria-label={`Release ${h.profileName}`}
              onClick={() => {
                setError(null);
                release.mutate(h.profileId, { onSuccess: () => showShiftNotice(`${h.profileName} released.`), onError: fail });
              }}
            >
              Release
            </button>
          </li>
        ))}
      </ul>
      <button type="button" className={cn(linkButton, 'mt-2')} aria-expanded={adding} disabled={others === 0} onClick={() => setAdding((v) => !v)}>
        Add profile
      </button>
      {adding && others > 0 && (
        <ul className="mt-1 flex flex-col gap-1 rounded-md border border-line bg-paper p-1" aria-label="Profiles to add">
          {free.map((p) => (
            <li key={p.id}>
              <button
                type="button"
                disabled={busy}
                className="w-full rounded px-2 py-1 text-left text-sm break-words text-ink hover:bg-subtle focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-accent-bar/35 disabled:opacity-50"
                onClick={() => {
                  setError(null);
                  add.mutate(p.id, { onSuccess: () => setAdding(false), onError: fail });
                }}
              >
                {p.name}
              </button>
            </li>
          ))}
          {held.map((p) => (
            <li key={p.id} className="flex items-start justify-between gap-2 px-2 py-1">
              <span className="min-w-0">
                <span className="block text-sm break-words text-ink">{p.name}</span>
                <span className="block text-xs text-ink-2">{p.holder ? heldText(p.holder) : ''}</span>
              </span>
              <button type="button" className={linkButton} disabled={busy} aria-label={`Take over ${p.name}`} onClick={() => setTaking(p)}>
                Take over
              </button>
            </li>
          ))}
        </ul>
      )}
      {error && (
        <p role="alert" className="mt-2 text-sm text-chip-danger-ink">
          {error}
        </p>
      )}
      <Button type="button" variant="outline" size="sm" className="mt-3 w-full" disabled={busy} onClick={() => setConfirm(true)}>
        End shift
      </Button>
      {taking && (
        <TakeOverDialog
          profile={taking}
          pending={takeOver.isPending}
          onClose={() => setTaking(null)}
          onConfirm={() => {
            const p = taking;
            setError(null);
            takeOver.mutate(p.id, {
              onSuccess: (s) => {
                setTaking(null);
                setAdding(false);
                showShiftNotice(`You now hold ${p.name}.`);
                if (features.ai && s?.handoverNote) setNote(s.handoverNote);
              },
              onError: (e) => {
                setTaking(null);
                fail(e);
              },
            });
          }}
        />
      )}
      {note && <HandoverNoteDialog note={note} fallback={plural(session.openRequests, 'open ticket')} onClose={() => setNote(null)} />}
      {confirm && (
        <Dialog title="End shift?" onClose={() => setConfirm(false)}>
          <p className="text-sm text-ink">{endShiftText(session.openRequests, lead)}</p>
          <div className="mt-5 flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setConfirm(false)}>
              Cancel
            </Button>
            <Button
              type="button"
              disabled={end.isPending}
              onClick={() => {
                setError(null);
                end.mutate(undefined, {
                  onSuccess: () => {
                    setConfirm(false);
                    onNavigate?.();
                  },
                  onError: (e) => {
                    setConfirm(false);
                    fail(e);
                  },
                });
              }}
            >
              End shift
            </Button>
          </div>
        </Dialog>
      )}
    </section>
  );
}

const askedKey = (userId?: string) => `portal-shift-asked:${userId ?? ''}`;
const readAsked = (key: string): boolean => {
  try {
    return window.sessionStorage.getItem(key) === '1';
  } catch {
    return false;
  }
};

/**
 * Sits in the logged-in layout. After login a Sales member with no open shift lands on My shift once;
 * the page can be left without starting. Also shows the shift notices and the auto-release notice.
 */
export function ShiftLanding() {
  const gate = useShiftGate();
  const { user } = useSession();
  const router = useRouter();
  const path = usePathname() ?? '';
  const notice = useShiftNotice();
  const key = askedKey(user?.id);
  const sessionId = gate.data ? (gate.data.session?.id ?? '') : null;
  const before = useRef<string | null>(null);

  useEffect(() => {
    // Waits for the user too, so the answer is never kept under an empty key.
    if (!gate.data || !user?.id) return;
    const onShift = !!gate.data.session;
    const land = shouldLandOnStartShift({ eligible: gate.eligible, onShift, path, asked: readAsked(key) });
    try {
      // Being on the page, or being sent to it, counts as asked for this login.
      if (land || path.startsWith('/my-shift')) window.sessionStorage.setItem(key, '1');
    } catch {
      // Without storage the person is simply asked again after a reload.
    }
    if (land) router.replace('/my-shift');
  }, [gate.data, gate.eligible, path, key, router, user?.id]);

  // Logging out forgets the answer (session logout clears it), so the next login lands on My shift again. Not on
  // unmount: a reload or React's dev double mount would forget it too and send the person back on every page.

  // The shift closed without the person ending it: the 30-minute auto release.
  useEffect(() => {
    if (sessionId === null) return;
    if (before.current && sessionId === '') {
      if (endedByMe()) clearEndedByMe();
      else showShiftNotice(TEXT.autoEnded);
    }
    before.current = sessionId;
  }, [sessionId]);

  useEffect(() => {
    if (!notice) return;
    const t = window.setTimeout(() => showShiftNotice(null), TOAST_MS);
    return () => window.clearTimeout(t);
  }, [notice]);

  if (!notice) return null;
  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-6 max-md:bottom-20 z-40 flex justify-center px-4">
      <Toast>{notice.text}</Toast>
    </div>
  );
}
