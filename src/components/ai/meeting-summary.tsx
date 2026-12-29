'use client';

import { useEffect, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, CirclePlay, Copy, FileText, Flag, Plus, RotateCw, TriangleAlert, X } from 'lucide-react';
import { MeetingRecordingPanel, RECORDING_LINK_ERROR, RECORDING_LINK_MAX, recordingKey, recordingLinkError, type RecordingView } from '@/components/ai/meeting-recording';
import { Button } from '@/components/ui/button';
import { ZoomLogo } from '@/components/ui/zoom-logo';
import { ApiError, api } from '@/lib/api';
import { cn } from '@/lib/utils';
import { niceWhen } from '@/lib/when';
import type { MeetingRow } from '@/lib/work/v2';

// A past meeting's Zoom recording link and the AI summary of its transcript: the row in the order panel and the popup.

export type SummaryReason = 'NOT_ZOOM' | 'NO_TRANSCRIPT' | 'TOO_SHORT' | 'AI_BUSY' | 'FAILED';
export type MeetingSummary = {
  meetingId: string;
  status: 'NONE' | 'PENDING' | 'OK' | 'FAILED';
  reason: SummaryReason | null;
  retrying: boolean;
  canSummarise: boolean;
  recordingLink: string | null;
  recordingLinkBy: { id: string; fullName: string } | null;
  meeting: { scheduledAt: string; durationMin: number | null; client: string };
  summary: null | {
    resultId: string;
    createdAt: string;
    text: string;
    redFlags: { type: string; time: string; speaker: string; quote: string; why: string }[];
    notFlagged: { time: string; what: string }[];
  };
};

/** Under ['work','meetings'], so a change to the meetings reloads it too. */
export const summaryKey = (meetingId: string) => ['work', 'meetings', 'summary', meetingId] as const;
export const SUMMARY_POLL_MS = 8000;

const safeHttps = (v: string | null | undefined) => (v && /^https:\/\//i.test(v) ? v : null);
const serverText = (e: unknown) => (e instanceof ApiError && e.message ? e.message : "Couldn't save. Try again.");
/** "OUTSIDE_CONTACT" reads "Outside contact"; text that is already words stays. */
const flagType = (t: string) => (/^[A-Z0-9_]+$/.test(t) ? t.charAt(0) + t.slice(1).toLowerCase().replace(/_/g, ' ') : t);

export function useMeetingSummary(meetingId: string, enabled = true) {
  return useQuery({
    queryKey: summaryKey(meetingId),
    queryFn: () => api.request<MeetingSummary>(`/work/meetings/${encodeURIComponent(meetingId)}/summary`),
    enabled,
    retry: false,
    refetchInterval: (query) => (query.state.data?.status === 'PENDING' || query.state.data?.retrying ? SUMMARY_POLL_MS : false),
  });
}

/** Start, retry or write again. A 409 means it is queued already, so the new state is simply read. */
function useSummarise(meetingId: string, onError: (text: string | null) => void) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async () => {
      try {
        await api.request(`/work/meetings/${encodeURIComponent(meetingId)}/summary`, { method: 'POST' });
      } catch (e) {
        if (!(e instanceof ApiError && e.status === 409)) throw e;
      }
    },
    onMutate: () => onError(null),
    onSuccess: () => qc.invalidateQueries({ queryKey: summaryKey(meetingId) }),
    onError: (e) => onError(serverText(e)),
  });
}

const PHONE_TALL = 'max-[700px]:h-10';
const ICON_BTN = 'w-[34px] px-0 max-[700px]:w-10';

function RecordingLink({ href }: { href: string }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className="inline-flex shrink-0 items-center gap-[5px] text-[13px] font-medium text-link underline max-[700px]:min-h-10"
    >
      <CirclePlay aria-hidden className="h-[15px] w-[15px]" />
      Recording
    </a>
  );
}

function ErrorLine({ text }: { text: string | null }) {
  return text ? (
    <p role="alert" className="text-xs text-chip-danger-ink">
      {text}
    </p>
  ) : null;
}

function Working() {
  return (
    <span role="status" className="inline-flex items-center gap-1.5 rounded-full bg-[var(--warn-tint)] px-2.5 py-1 text-[13px] text-[var(--warn-text)]">
      <span aria-hidden className="h-3 w-3 animate-spin rounded-full border-2 border-[var(--amber)] border-t-transparent motion-reduce:animate-none" />
      Summarising · about 3 min
    </span>
  );
}

function reasonText(reason: SummaryReason | null): React.ReactNode {
  if (reason === 'NOT_ZOOM') return 'This link is not a Zoom recording we can open. Check the link, then Retry.';
  if (reason === 'NO_TRANSCRIPT')
    return (
      <>
        No transcript in this recording. In Zoom, turn on <b className="font-semibold">Audio transcript</b> for cloud recordings, then Retry.
      </>
    );
  if (reason === 'TOO_SHORT') return 'The transcript is empty or too short to summarise.';
  if (reason === 'AI_BUSY') return 'AI is busy. We will try again in a few minutes.';
  return 'The summary could not be written. Try again.';
}

function FailedBox({ reason }: { reason: SummaryReason | null }) {
  return (
    <div
      role="alert"
      className="flex items-start gap-2 rounded-lg border border-[var(--late-tint)] bg-[var(--note-red)] px-2.5 py-2 text-xs leading-normal text-[var(--note-red-ink)]"
    >
      <TriangleAlert aria-hidden className="h-[15px] w-[15px] shrink-0 text-late" />
      <span>{reasonText(reason)}</span>
    </div>
  );
}

// ───────────── The row ─────────────

/** What a completed meeting shows under its name. An older upload or AI result (T-316) keeps its own panel. */
export function PastMeeting({ meeting, onSummary }: { meeting: MeetingRow; onSummary: (meetingId: string) => void }) {
  const id = meeting.id;
  const qc = useQueryClient();
  const [draft, setDraft] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const link = safeHttps(saved ?? meeting.recordingLink);
  const q = useMeetingSummary(id, !!link);
  const s = q.data;
  const older = useQuery({
    queryKey: recordingKey(id),
    queryFn: () => api.request<RecordingView>(`/work/meetings/${id}/recording`),
    enabled: !link || s?.status === 'NONE',
    retry: false,
  });
  const summarise = useSummarise(id, setError);
  const save = useMutation({
    mutationFn: async (value: string) => {
      await api.request(`/work/meetings/${id}/recording-link`, { method: 'PUT', body: { link: value } });
      // The link is kept even when the summary cannot be queued.
      setSaved(value);
      setDraft(null);
      await api.request(`/work/meetings/${id}/summary`, { method: 'POST' }).catch((e) => {
        if (!(e instanceof ApiError && e.status === 409)) throw e;
      });
    },
    onMutate: () => setError(null),
    onError: (e) => setError(serverText(e)),
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: ['work', 'meetings'] });
      void qc.invalidateQueries({ queryKey: recordingKey(id) });
    },
  });

  if (older.data && (older.data.recording || older.data.result))
    return (
      <div className="[&>div]:mt-2">
        <MeetingRecordingPanel meetingId={id} recordingLink={meeting.recordingLink} canSetRecordingLink={meeting.canSetRecordingLink} />
      </div>
    );

  if (draft !== null)
    return (
      <form
        noValidate
        className="mt-2 flex flex-col gap-1.5"
        onSubmit={(e) => {
          e.preventDefault();
          const value = draft.trim();
          const bad = value ? recordingLinkError(value) : RECORDING_LINK_ERROR;
          if (bad) return setError(bad);
          save.mutate(value);
        }}
      >
        <label className="flex flex-col gap-1 text-xs font-medium">
          Zoom recording link
          <textarea
            rows={3}
            autoFocus
            value={draft}
            maxLength={RECORDING_LINK_MAX}
            placeholder="https://"
            aria-invalid={!!error}
            className="w-full resize-y rounded-lg border border-input bg-paper px-2.5 py-2 text-[13px] font-normal [overflow-wrap:anywhere] focus-visible:border-brand focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-brand/15 aria-[invalid=true]:border-chip-danger-ink"
            onChange={(e) => {
              setDraft(e.target.value);
              setError(null);
            }}
          />
        </label>
        <span className="text-[11px] text-ink-2">The AI reads the meeting transcript from this link and writes a summary.</span>
        <ErrorLine text={error} />
        <div className="flex gap-2">
          <Button type="submit" size="sm" className={PHONE_TALL} disabled={save.isPending}>
            {save.isPending ? 'Saving…' : 'Save and summarise'}
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            aria-label="Cancel"
            title="Cancel"
            className={cn(ICON_BTN, PHONE_TALL)}
            disabled={save.isPending}
            onClick={() => setDraft(null)}
          >
            <X aria-hidden className="h-[15px] w-[15px]" />
          </Button>
        </div>
      </form>
    );

  const edit = () => {
    setError(null);
    setDraft(link ?? '');
  };

  if (!link)
    return meeting.canSetRecordingLink ? (
      <div className="mt-2">
        <Button type="button" size="sm" variant="outline" className={cn('gap-1.5', PHONE_TALL)} onClick={edit}>
          <Plus aria-hidden className="h-3.5 w-3.5" />
          Recording link
        </Button>
      </div>
    ) : older.isLoading ? null : (
      <p className="mt-2 text-sm text-ink-2">No recording yet</p>
    );

  const working = save.isPending || s?.status === 'PENDING';
  const busy = !!s?.retrying && s.reason === 'AI_BUSY';
  const failed = !save.isPending && (s?.status === 'FAILED' || busy);
  const flags = s?.summary?.redFlags.length ?? 0;
  const ready = !working && !!s?.summary;
  return (
    <div className="mt-2 flex flex-col gap-1.5">
      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1.5">
        {ready && (
          <Button type="button" size="sm" className={cn('gap-1.5', PHONE_TALL)} onClick={() => onSummary(id)}>
            <FileText aria-hidden className="h-3.5 w-3.5" />
            Summary
          </Button>
        )}
        <RecordingLink href={link} />
        {working && !busy && <Working />}
        {ready && flags > 0 && (
          <span className="inline-flex items-center gap-1 rounded-full bg-chip-danger-bg px-[9px] py-[3px] text-xs font-semibold text-chip-danger-ink">
            <Flag aria-hidden className="h-3 w-3" />
            {flags === 1 ? '1 red flag' : `${flags} red flags`}
          </span>
        )}
      </div>
      {failed && s && (
        <>
          <FailedBox reason={s.reason} />
          {s.canSummarise && (
            <div className="flex gap-2">
              {!s.retrying && (
                <Button type="button" size="sm" className={cn('gap-1.5', PHONE_TALL)} disabled={summarise.isPending} onClick={() => summarise.mutate()}>
                  <RotateCw aria-hidden className="h-3.5 w-3.5" />
                  Retry
                </Button>
              )}
              <Button type="button" size="sm" variant="outline" className={PHONE_TALL} onClick={edit}>
                Change link
              </Button>
            </div>
          )}
        </>
      )}
      {/* A link saved before there were summaries. */}
      {!save.isPending && s?.status === 'NONE' && s.canSummarise && (
        <div className="flex gap-2">
          <Button type="button" size="sm" className={PHONE_TALL} disabled={summarise.isPending} onClick={() => summarise.mutate()}>
            Summarise
          </Button>
          <Button type="button" size="sm" variant="outline" className={PHONE_TALL} onClick={edit}>
            Change link
          </Button>
        </div>
      )}
      <ErrorLine text={error} />
    </div>
  );
}

// ───────────── The popup ─────────────

const FOOT_BTN =
  'inline-flex h-[30px] w-[30px] items-center justify-center rounded-lg border border-line bg-paper text-[var(--chip-plain-ink)] hover:bg-subtle disabled:opacity-50 focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-accent-bar/35 max-[700px]:h-10 max-[700px]:w-10';

export function MeetingSummaryPopup({ meetingId, onClose }: { meetingId: string; onClose: () => void }) {
  const panel = useRef<HTMLElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const close = useRef(onClose);
  useEffect(() => {
    close.current = onClose;
  }, [onClose]);
  // Focus moves in and stays in, Escape closes, focus returns where it was.
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    closeButton.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') return close.current();
      if (e.key !== 'Tab' || !panel.current) return;
      const items = panel.current.querySelectorAll<HTMLElement>('a[href], button:not(:disabled)');
      const first = items[0];
      const last = items[items.length - 1];
      const inside = panel.current.contains(document.activeElement);
      if (e.shiftKey ? !inside || document.activeElement === first : !inside || document.activeElement === last) {
        e.preventDefault();
        (e.shiftKey ? last : first)?.focus();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      before?.focus?.();
    };
  }, []);

  const q = useMeetingSummary(meetingId);
  const d = q.data;
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const summarise = useSummarise(meetingId, setError);
  const link = safeHttps(d?.recordingLink);
  const flags = d?.summary?.redFlags ?? [];
  const notFlagged = d?.summary?.notFlagged ?? [];
  const addedBy = d?.recordingLinkBy?.fullName.trim().split(/\s+/)[0];
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(d?.summary?.text ?? '');
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setError("Couldn't copy. Select the text and copy it.");
    }
  };
  const kept = notFlagged.map((n, i) => (
    <p key={i} className="flex items-start gap-1.5 text-xs text-ink-2">
      <Check aria-hidden className="mt-0.5 h-3.5 w-3.5 shrink-0 text-brand" />
      <span className="[overflow-wrap:anywhere]">
        Not flagged: {n.time} {n.what} — that is project work.
      </span>
    </p>
  ));

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-veil p-3" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <section
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-label="Meeting summary"
        className="flex max-h-[92dvh] w-full max-w-[600px] flex-col overflow-hidden rounded-2xl bg-paper text-ink shadow-2xl"
      >
        <header className="grid shrink-0 grid-cols-[auto_minmax(0,1fr)_auto_auto] items-center gap-3 border-b border-[var(--row-line)] px-5 py-[18px] max-[700px]:gap-2 max-[700px]:px-4">
          <ZoomLogo className="h-5 w-5" />
          <div className="min-w-0">
            <h2 className="text-[17px] leading-[1.3] font-semibold">Meeting summary</h2>
            {d && (
              <p className="text-xs text-ink-2">
                {[niceWhen(d.meeting.scheduledAt), d.meeting.durationMin ? `${d.meeting.durationMin}\u00a0min` : null, d.meeting.client].filter(Boolean).join(' · ')}
              </p>
            )}
          </div>
          {link ? <RecordingLink href={link} /> : <span />}
          <button
            ref={closeButton}
            type="button"
            aria-label="Close"
            onClick={onClose}
            className="flex h-8 w-8 items-center justify-center rounded-full bg-[var(--page)] text-[var(--chip-plain-ink)] hover:bg-subtle focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-accent-bar/35 max-[700px]:h-10 max-[700px]:w-10"
          >
            <X aria-hidden className="h-[15px] w-[15px]" />
          </button>
        </header>
        <div className="flex min-h-0 flex-col gap-4 overflow-y-auto p-5 max-[700px]:p-4">
          {!d &&
            (q.isError ? (
              <p role="alert" className="text-sm text-ink-2">
                The summary could not be loaded.{' '}
                <button type="button" className="f-link" onClick={() => void q.refetch()}>
                  Try again
                </button>
              </p>
            ) : (
              <p className="text-sm text-ink-2">Loading…</p>
            ))}
          {d?.status === 'PENDING' && (
            <div>
              <Working />
            </div>
          )}
          {d?.status === 'FAILED' && <FailedBox reason={d.reason} />}
          {d && !d.summary && d.status === 'NONE' && <p className="text-sm text-ink-2">No summary yet.</p>}
          {d?.summary && (
            <>
              {flags.length > 0 ? (
                <section aria-label="Red flags" className="flex shrink-0 flex-col gap-2.5 rounded-xl border-[1.5px] border-[var(--late-tint)] bg-[var(--note-red)] px-4 py-3.5">
                  <p className="flex items-center gap-2 text-sm font-semibold text-late">
                    <Flag aria-hidden className="h-4 w-4" />
                    Red flag · {flags.length} found
                  </p>
                  {flags.map((f, i) => (
                    <div key={i} className="flex flex-col gap-1 rounded-lg bg-paper px-3 py-2.5 [overflow-wrap:anywhere]">
                      <p className="text-xs font-semibold text-late">
                        {flagType(f.type)} · {f.time} · {f.speaker}
                      </p>
                      <p className="text-sm leading-normal">“{f.quote}”</p>
                      <p className="text-xs text-ink-2">{f.why}</p>
                    </div>
                  ))}
                  {kept}
                </section>
              ) : (
                <>
                  <p className="flex items-center gap-1.5 rounded-[10px] bg-[var(--mint)] px-3 py-2 text-[13px] font-medium text-[var(--done-text)]">
                    <Check aria-hidden className="h-[15px] w-[15px] shrink-0 text-brand" />
                    No red flags in this meeting
                  </p>
                  {kept}
                </>
              )}
              <section className="flex flex-col gap-1.5">
                <h3 className="text-[13px] font-semibold text-[var(--chip-plain-ink)]">Summary</h3>
                <p className="text-sm leading-[1.65] whitespace-pre-line [overflow-wrap:anywhere]">{d.summary.text}</p>
              </section>
            </>
          )}
          <ErrorLine text={error} />
        </div>
        {d?.summary && (
          <footer className="flex shrink-0 items-center justify-between gap-2 border-t border-[var(--row-line)] bg-[var(--wash)] px-5 py-3 max-[700px]:px-4">
            <span className="text-xs text-ink-2">Written by AI from the transcript{addedBy ? ` · link added by ${addedBy}` : ''}</span>
            <span className="flex shrink-0 gap-1.5">
              <button type="button" aria-label="Copy summary" title={copied ? 'Copied' : 'Copy summary'} className={FOOT_BTN} onClick={() => void copy()}>
                {copied ? <Check aria-hidden className="h-[15px] w-[15px] text-brand" /> : <Copy aria-hidden className="h-[15px] w-[15px]" />}
              </button>
              <span role="status" className="sr-only">
                {copied ? 'Copied' : ''}
              </span>
              {d.canSummarise && (
                <button
                  type="button"
                  aria-label="Summarise again"
                  title="Summarise again"
                  className={FOOT_BTN}
                  disabled={summarise.isPending || d.status === 'PENDING'}
                  onClick={() => summarise.mutate()}
                >
                  <RotateCw aria-hidden className="h-[15px] w-[15px]" />
                </button>
              )}
            </span>
          </footer>
        )}
      </section>
    </div>
  );
}
