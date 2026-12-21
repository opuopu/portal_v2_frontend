'use client';

import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api, ApiError } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { cn } from '@/lib/utils';
import { NOBODY_HOLDING, invalidateTurn, lateByText, lateDaysOf, postTurn, type TurnAction } from '@/lib/work/ops-thread';
import { fetchWorkStage, workStageKey, type ProjectWorkStage, type ThreadTurn } from '@/lib/work/sales-desk';
import { REOPEN_MAX, REOPEN_MIN, reopenTicket, resolveError, resolveTicket } from '@/lib/work/tickets';
import { ProofPicker } from '@/components/work/proof-picker';
import { uploadProof, type ProofFile } from '@/lib/work/proof';
import { dayMonth, type ProjectHead, type ProjectView } from '@/lib/work/v2';

// T-326 / ADR 0068: the Ops thread header. One component for Member, Lead and Manager; the server's ticket scope
// decides the numbers, so they match the My tickets list and the sidebar badge.

const FOCUS = 'focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-accent-bar/35';
type Holding = NonNullable<ProjectView['holding']>;

/** The project's work stage, shared with the stage chip (one request for both). */
export const useWorkStage = (projectId: string, enabled = true) =>
  useQuery<ProjectWorkStage>({
    queryKey: workStageKey(projectId),
    queryFn: () => fetchWorkStage(projectId),
    staleTime: 60_000,
    enabled,
    retry: (count, e) => !(e instanceof ApiError) && count < 1,
  });

/** Who holds the Sales profile now. Shares the held-by line's query, so a take over or a release shows here too. */
const useHolding = (projectId: string, initial: Holding | null | undefined) =>
  useQuery({
    queryKey: ['work', 'project', projectId, 'holding'],
    queryFn: async () => (await api.request<ProjectView>(`/work/projects/${projectId}?peek=1`)).holding ?? null,
    initialData: initial ?? null,
    staleTime: 30_000,
    refetchInterval: 30_000,
    refetchOnWindowFocus: true,
    retry: false,
  });

function CountButton({ label, n, onClick }: { label: string; n: number; onClick: () => void }) {
  return (
    <button
      type="button"
      disabled={n === 0}
      onClick={onClick}
      title={n > 0 ? `Go to the first ticket: ${label.toLowerCase()}` : undefined}
      className={cn('rounded px-0.5 text-ink-2 enabled:hover:text-ink enabled:hover:underline disabled:cursor-default', FOCUS)}
    >
      {label} <span className={cn('font-semibold tabular-nums', n > 0 ? 'text-ink' : 'text-ink-3')}>{n}</span>
    </button>
  );
}

/**
 * Two short lines under the title:
 *   order    client | profile | order ID, the stage chip, progress %, the internal deadline and "Late by X d" in red
 *   people   the Sales holder (red when nobody holds), the two ticket counts (each jumps to its first ticket),
 *            the assigned person and the Lead
 * Quiet while the stage loads or when the project has no current order (the holder still shows).
 */
export function OpsThreadHeader({
  projectId,
  holding,
  onJump,
}: {
  projectId: string;
  project: ProjectHead;
  holding: Holding | null | undefined;
  /** A count was pressed: the message of the first ticket in that bucket, or null when it is a system ticket. */
  onJump: (itemId: string | null) => void;
}) {
  const q = useWorkStage(projectId);
  const h = useHolding(projectId, holding).data;
  const s = q.data?.workStage ?? null;
  const deadline = s ? (s.internalDeadlineAt ?? s.deadlineAt) : null;
  const lateDays = s?.late === undefined ? (s && s.stage !== 'DELIVERED' && s.stage !== 'DONE' ? lateDaysOf(deadline) : 0) : s.late ? (s.lateDays ?? lateDaysOf(deadline)) : 0;
  const us = q.data?.waitingOnUs ?? 0;
  const sales = q.data?.waitingOnSales ?? 0;
  const first = q.data?.firstTicketItem;
  if (!s && !h) return null;
  // 2026-12-11: one quiet line, most important first: progress, deadline (late in red), who works on it, who holds
  // the profile. The full wording stays in each part's tooltip.
  const parts: React.ReactNode[] = [];
  if (s) {
    parts.push(
      <span key="progress" className="tabular-nums text-ink">
        {Math.round(s.progress ?? 0)}%
      </span>,
      <span key="deadline" title={deadline ? `Internal deadline ${dayMonth(deadline)}` : 'No internal deadline'}>
        {deadline ? `Internal ${dayMonth(deadline)}` : 'No internal deadline'}
        {lateDays > 0 && (
          <span data-late className="ml-1.5 font-semibold text-chip-danger-ink">
            {lateByText(lateDays)}
          </span>
        )}
      </span>,
      <span key="people" data-people>
        <span className={s.assignee ? 'text-ink' : 'font-medium text-chip-warn-ink'} title="Assigned">
          {s.assignee?.name ?? 'Nobody assigned'}
        </span>
        {s.lead && <span title="Team Lead"> (Lead: {s.lead.name})</span>}
      </span>,
    );
    if (!q.data?.turn && (us > 0 || sales > 0)) {
      parts.push(
        <span key="counts" data-ticket-counts className="inline-flex items-center gap-1.5">
          <CountButton label="Waiting on us" n={us} onClick={() => onJump(first?.waitingOnUs ?? null)} />
          <span aria-hidden>·</span>
          <CountButton label="Waiting on Sales" n={sales} onClick={() => onJump(first?.waitingOnSales ?? null)} />
        </span>,
      );
    }
  }
  // A Client issue keeps its turn line, for Resolve and Reopen; the plain "Waiting on …" line is not shown.
  if (q.data?.turn && hasIssueAction(q.data.turn)) parts.push(<TurnLine key="issue" projectId={projectId} turn={q.data.turn} onJump={onJump} />);
  if (h) {
    parts.push(
      <span
        key="holder"
        role="status"
        data-holder
        title={h.holder ? `Sales: ${h.holder.name}` : NOBODY_HOLDING}
        className={cn('inline-flex items-center gap-1.5', h.holder ? 'text-ink' : 'font-medium text-chip-danger-ink')}
      >
        {/* A live dot: a soft ring pings out of it; still for people who ask for less motion. */}
        <span aria-hidden data-live-dot className="relative inline-flex h-2 w-2 shrink-0">
          <span className={cn('absolute inset-0 animate-ping rounded-full opacity-60 motion-reduce:animate-none', h.holder ? 'bg-accent' : 'bg-chip-danger-ink')} />
          <span className={cn('relative h-2 w-2 rounded-full', h.holder ? 'bg-accent' : 'bg-chip-danger-ink')} />
        </span>
        {h.holder ? `Sales: ${h.holder.name}` : 'No Sales holder'}
      </span>,
    );
  }
  return (
    <div data-ops-header data-ops-order className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-ink-2">
      {parts.map((part, n) => (
        <span key={n} className="inline-flex items-center gap-2">
          {n > 0 && (
            <span aria-hidden className="text-ink-3">
              ·
            </span>
          )}
          {part}
        </span>
      ))}
    </div>
  );
}

// ───────── T-333 / ADR 0070: whose turn ─────────

/** Write the new turn into the work-stage answer at once, then ask every count again. */
export const useTurnDone = (projectId: string) => {
  const qc = useQueryClient();
  return (turn?: ThreadTurn) => {
    if (turn) qc.setQueryData<ProjectWorkStage>(workStageKey(projectId), (cur) => (cur ? { ...cur, turn } : cur));
    invalidateTurn(qc);
  };
};

/** Sales reopens a Client issue closed less than 48 hours ago, with a reason. */
export function ReopenDialog({ projectId, ticketId, onClose }: { projectId: string; ticketId: string; onClose: () => void }) {
  const done = useTurnDone(projectId);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const text = reason.trim();
  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      await reopenTicket(ticketId, text);
      done();
      onClose();
    } catch (e) {
      setError(e instanceof ApiError && e.status >= 400 && e.status < 500 && e.message ? e.message : "Couldn't reopen the issue. Try again.");
      setBusy(false);
    }
  };
  return (
    <Dialog title="Reopen client issue" subtitle="Say what is still wrong. Operation sees it in the thread." onClose={onClose}>
      <textarea
        rows={3}
        value={reason}
        maxLength={REOPEN_MAX}
        aria-label="Reason"
        onChange={(e) => setReason(e.target.value)}
        className="w-full resize-none rounded-lg border border-input bg-background p-3 text-sm leading-normal text-ink placeholder:text-ink-3 focus-visible:border-brand focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-accent-bar/35"
      />
      {error && (
        <p role="alert" className="mt-2 text-sm text-chip-danger-ink">
          {error}
        </p>
      )}
      <div className="mt-4 flex justify-end gap-2">
        <Button type="button" variant="outline" onClick={onClose}>
          Close
        </Button>
        <Button type="button" disabled={busy || text.length < REOPEN_MIN} onClick={() => void save()}>
          {busy ? 'Reopening…' : 'Reopen'}
        </Button>
      </div>
    </Dialog>
  );
}

/**
 * The thread header's one turn line, the server's words ("Waiting on Ops · 6m — preview",
 * "Client issue open · 2h — text", "All clear"). An open Client issue has Resolve for Operation; Sales may Reopen a
 * closed one for 48 hours. Pressing the line goes to the latest unanswered message.
 */
export function TurnLine({ projectId, turn, onJump }: { projectId: string; turn: ThreadTurn; onJump?: (itemId: string | null) => void }) {
  const done = useTurnDone(projectId);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reopening, setReopening] = useState(false);
  const issue = turn.clientIssue;
  const tone = issue ? 'font-medium text-chip-danger-ink' : turn.side === null ? 'text-chip-done-ink' : turn.canAct ? 'font-medium text-ink' : 'text-ink-2';
  const dot = issue ? 'bg-chip-danger-ink' : turn.side === null ? 'bg-chip-done-ink' : turn.canAct ? 'bg-chip-danger-ink' : 'bg-chip-ack-ink';
  const target = issue?.itemId ?? turn.latestItemId;
  const resolve = async () => {
    if (!issue) return;
    setBusy(true);
    setError(null);
    try {
      await resolveTicket(issue.ticketId);
      done();
    } catch (e) {
      setError(resolveError(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <span data-turn-line className="inline-flex min-w-0 max-w-full flex-wrap items-center gap-x-2 gap-y-1">
      <span aria-hidden className={cn('h-2 w-2 shrink-0 rounded-full', dot)} />
      {onJump && target ? (
        <button type="button" onClick={() => onJump(target)} title="Go to the message" className={cn('min-w-0 truncate rounded text-left hover:underline', tone, FOCUS)}>
          {turn.line}
        </button>
      ) : (
        <span role="status" className={cn('min-w-0 truncate', tone)}>
          {turn.line}
        </span>
      )}
      {issue && turn.canResolveIssue && (
        <Button type="button" size="sm" className="h-6 px-2 text-xs" disabled={busy} onClick={() => void resolve()}>
          Resolve
        </Button>
      )}
      {!issue && turn.reopenable && (
        <Button type="button" variant="outline" size="sm" className="h-6 px-2 text-xs" onClick={() => setReopening(true)}>
          Reopen
        </Button>
      )}
      {error && (
        <span role="alert" className="text-chip-danger-ink">
          {error}
        </span>
      )}
      {reopening && turn.reopenable && <ReopenDialog projectId={projectId} ticketId={turn.reopenable.ticketId} onClose={() => setReopening(false)} />}
    </span>
  );
}

/** The Sales thread header's turn line (Operation reads it inside OpsThreadHeader). Quiet until the server sends one. */
/** ADR 0079: the turn line shows only while a Client issue is open (Resolve); Reopen moved to the thread's menu. */
export const hasIssueAction = (t: ThreadTurn): boolean => !!t.clientIssue;

export function ThreadTurnLine({ projectId, onJump }: { projectId: string; onJump?: (itemId: string | null) => void }) {
  const turn = useWorkStage(projectId).data?.turn;
  if (!turn || !hasIssueAction(turn)) return null;
  return (
    <div className="mt-1.5 text-xs">
      <TurnLine projectId={projectId} turn={turn} onJump={onJump} />
    </div>
  );
}

/** The answers to the latest message and Close ticket, in one quiet row over the composer (T-380: the list's tabs already say whose turn it is). */
export function TurnPanel({ projectId, turn, closing, onClose, onDone }: { projectId: string; turn: ThreadTurn; closing: boolean; onClose: () => void; onDone?: () => void }) {
  if (!turn.canAct) return null;
  return (
    <section aria-label="Answer the latest message" data-turn-panel className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-2">
      <TurnButtons projectId={projectId} turn={turn} onDone={onDone} />
      {turn.canClear && (
        <button type="button" disabled={closing} onClick={onClose} className={cn('h-10 rounded-md px-2 text-sm font-semibold text-brand-pressed underline underline-offset-4 disabled:opacity-60', FOCUS)}>
          {closing ? 'Closing…' : 'Close ticket'}
        </button>
      )}
    </section>
  );
}

const TURN_ERROR = "Couldn't save. Try again.";

/**
 * Under the latest message (T-339 / ADR 0073): the receiver's Acknowledged and Done (the thread leaves their My
 * tickets and waits on nobody until the next message), Close for either side (ADR 0085: it ends the ticket, the thread
 * stays in Projects) and, for a Sales receiver, Sent to client.
 */
/** `onDone`: the thread pulls its new events, so the log line under the message shows at once (2026-12-14). */
export function TurnButtons({ projectId, turn, onDone }: { projectId: string; turn: ThreadTurn; onDone?: () => void }) {
  const done = useTurnDone(projectId);
  const [busy, setBusy] = useState<TurnAction | null>(null);
  const [asking, setAsking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // T-337: Sent to client is part of FEATURE_CLIENT_UPDATES (the server also sends canSendToClient false).
  // Close lives in the thread's ⋯ menu (always there); under the message only the receiver's answers show.
  if (!turn.canAct) return null;
  // 2026-12-14: an answer already pressed on this message is not offered again; its log line sits under the message.
  const pressed = new Set<string>(turn.marked ?? []);
  const offer = (action: TurnAction) => !pressed.has(action);
  const showSent = turn.canSendToClient && offer('SENT_TO_CLIENT');
  if (!offer('ACKNOWLEDGED') && !offer('DONE') && !showSent && !error) return null;
  const act = async (action: TurnAction, proof?: ProofFile) => {
    setBusy(action);
    setError(null);
    try {
      const r = await postTurn(projectId, action, proof);
      done(r?.turn);
      onDone?.();
    } catch (e) {
      setError(e instanceof ApiError && e.status >= 400 && e.status < 500 && e.message ? e.message : TURN_ERROR);
    } finally {
      setBusy(null);
    }
  };
  const btn = (action: TurnAction, label: string) => (
    <button
      key={action}
      type="button"
      disabled={busy !== null}
      onClick={() => (action === 'SENT_TO_CLIENT' ? setAsking(true) : void act(action))}
      className={cn('h-10 rounded-md border-[1.5px] border-[var(--mw-btn-border)] bg-paper px-3 text-sm font-semibold text-ink hover:bg-surface disabled:opacity-60 min-[800px]:px-4', FOCUS)}
    >
      {label}
    </button>
  );
  return (
    <div data-turn-buttons role="group" aria-label="Reply to this message" className="flex flex-wrap items-center gap-1.5">
      {offer('ACKNOWLEDGED') && btn('ACKNOWLEDGED', 'Acknowledged')}
      {offer('DONE') && btn('DONE', 'Done')}
      {showSent && btn('SENT_TO_CLIENT', 'Sent to client')}
      {error && (
        <span role="alert" className="text-xs text-chip-danger-ink">
          {error}
        </span>
      )}
      {asking && (
        <SentProofDialog
          onClose={() => setAsking(false)}
          onSave={async (proof) => {
            setAsking(false);
            await act('SENT_TO_CLIENT', proof);
          }}
        />
      )}
    </div>
  );
}

/** ADR 0103: Sent to client asks for the screenshot of the sent message before it is saved. */
function SentProofDialog({ onClose, onSave }: { onClose: () => void; onSave: (proof: ProofFile) => Promise<void> }) {
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const save = async () => {
    if (!file) return;
    setBusy(true);
    setError(null);
    try {
      await onSave(await uploadProof(file, 'SENT_PROOF'));
    } catch (e) {
      setError(e instanceof Error && e.message ? e.message : TURN_ERROR);
      setBusy(false);
    }
  };
  return (
    <Dialog title="Sent to client" subtitle="Add the proof, then save" onClose={onClose}>
      <ProofPicker file={file} onChange={setFile} label="Proof that it was sent" />
      {error && (
        <p role="alert" className="mt-2 text-sm text-late">
          {error}
        </p>
      )}
      <div className="mt-5 flex justify-end gap-2">
        <Button type="button" variant="outline" disabled={busy} onClick={onClose}>
          Cancel
        </Button>
        <Button type="button" disabled={busy || !file} onClick={() => void save()}>
          {busy ? 'Saving…' : 'Mark as sent'}
        </Button>
      </div>
    </Dialog>
  );
}
