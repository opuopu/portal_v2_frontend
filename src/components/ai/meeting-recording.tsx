'use client';

import { useState } from 'react';
import { PlayCircle } from 'lucide-react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { ApiError, api } from '@/lib/api';
import { AI_POLL_MS, aiVisible, useAiStatus } from '@/lib/ai/ai';
import { AiDraftBox, AiStatusLine, WRITING_TEXT } from '@/components/ai/ai-bits';
import { cn } from '@/lib/utils';

// T-317 (ADR 0063, T-316), changed by T-355 (ADR 0092): a meeting's recording on the Meetings page. The recording is
// a link the Sales team adds (Zoom cloud, Google Drive and so on); everyone who sees the meeting can open it. An
// upload from before the change still opens, read-only, with its AI summary and action items.

export type MeetingTask = { id: string; text: string; done: boolean };
type Person = { id: string; fullName: string };
export type RecordingView = {
  meetingId: string;
  recordingLink?: string | null;
  canSetRecordingLink?: boolean;
  recording: { contentType: string; size: number; url?: string | null } | null;
  writing: boolean;
  lastStatus: string | null;
  result: { label: string; transcript: string; summary: string[]; actionItems: string[] } | null;
  assignee: Person | null;
  /** ADR 0155: every member of the order, earliest first. */
  assignees?: Person[];
  tasks: (MeetingTask & { assignee?: Person })[];
};
/** The order's members by name, "A, B"; `assignee` alone on an older answer. */
const forNames = (d: Pick<RecordingView, 'assignee' | 'assignees'>): string => (d.assignees ?? (d.assignee ? [d.assignee] : [])).map((p) => p.fullName).join(', ');
export const recordingKey = (meetingId: string) => ['work', 'meeting-recording', meetingId] as const;
export const MEETING_TASKS_KEY = ['work', 'meeting-tasks'] as const;

/** ADR 0092: the server's rule, checked first so a typo answers at once. */
export const RECORDING_LINK_MAX = 500;
export const RECORDING_LINK_ERROR = 'Paste the full recording link, starting with https://';
const HTTPS_LINK = /^https:\/\/[^\s/?#]+\.[^\s]*$/i;
export const recordingLinkError = (raw: string): string | null => {
  const v = raw.trim();
  if (!v) return null;
  return v.length > RECORDING_LINK_MAX || !HTTPS_LINK.test(v) ? RECORDING_LINK_ERROR : null;
};
const safeHttps = (v: string | null | undefined) => (v && /^https:\/\//i.test(v) ? v : null);
const saveError = (e: unknown) => (e instanceof ApiError && e.status < 500 && e.message ? e.message : "Couldn't save. Try again.");

export function MeetingRecordingPanel({
  meetingId,
  recordingLink = null,
  canSetRecordingLink = false,
}: {
  meetingId: string;
  /** From the meetings list row, shown before the recording view loads. */
  recordingLink?: string | null;
  canSetRecordingLink?: boolean;
}) {
  const qc = useQueryClient();
  const status = useAiStatus();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState('');
  const [error, setError] = useState<string | null>(null);
  const q = useQuery({
    queryKey: recordingKey(meetingId),
    queryFn: () => api.request<RecordingView>(`/work/meetings/${meetingId}/recording`),
    retry: false,
    refetchInterval: (query) => (query.state.data?.writing ? AI_POLL_MS : false),
  });
  const d = q.data;
  const link = safeHttps(d ? (d.recordingLink ?? null) : recordingLink);
  const openUrl = link ?? safeHttps(d?.recording?.url);
  const canSet = d?.canSetRecordingLink ?? canSetRecordingLink;
  const save = useMutation({
    mutationFn: (value: string) => api.request(`/work/meetings/${meetingId}/recording-link`, { method: 'PUT', body: { link: value } }),
    onSuccess: () => {
      setEditing(false);
      setError(null);
      void qc.invalidateQueries({ queryKey: recordingKey(meetingId) });
      void qc.invalidateQueries({ queryKey: ['work', 'meetings'] });
    },
    onError: (e) => setError(saveError(e)),
  });
  const startEdit = () => {
    setDraft(link ?? '');
    setError(null);
    setEditing(true);
  };
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const bad = recordingLinkError(draft);
    if (bad) return setError(bad);
    save.mutate(draft.trim());
  };
  const showAi = aiVisible(status.data) && !!d && (d.writing || !!d.result || (d.lastStatus === 'FAILED' && !!d.recording));

  return (
    <div className="mt-4 space-y-2" aria-label="Meeting recording">
      <div className="flex flex-wrap items-center gap-2">
        {openUrl && (
          <Button asChild variant="soft" size="sm">
            <a href={openUrl} target="_blank" rel="noopener noreferrer">
              <PlayCircle aria-hidden className="h-3.5 w-3.5" />
              Open recording
            </a>
          </Button>
        )}
        {canSet && !editing && (
          <Button type="button" variant="outline" size="sm" onClick={startEdit}>
            {link ? 'Change link' : 'Add recording link'}
          </Button>
        )}
        {!openUrl && !canSet && !q.isLoading && <span className="text-sm text-ink-2">No recording yet</span>}
      </div>
      {editing && (
        <form className="flex flex-wrap items-center gap-2" onSubmit={submit} noValidate>
          <Input
            type="url"
            inputMode="url"
            autoFocus
            value={draft}
            maxLength={RECORDING_LINK_MAX + 100}
            placeholder="https://"
            aria-label="Recording link"
            aria-invalid={!!error}
            className="min-w-0 flex-1 basis-60"
            onChange={(e) => {
              setDraft(e.target.value);
              setError(null);
            }}
          />
          <Button type="submit" size="sm" disabled={save.isPending}>
            {save.isPending ? 'Saving…' : 'Save'}
          </Button>
          <Button type="button" variant="ghost" size="sm" disabled={save.isPending} onClick={() => setEditing(false)}>
            Cancel
          </Button>
        </form>
      )}
      {error && <AiStatusLine alert>{error}</AiStatusLine>}
      {showAi && d && (
        <>
          {d.writing && <AiStatusLine>{WRITING_TEXT}</AiStatusLine>}
          {!d.writing && d.lastStatus === 'FAILED' && !d.result && <AiStatusLine alert>AI could not write this. Try again.</AiStatusLine>}
          {!d.writing && d.result && (
            <AiDraftBox label={d.result.label}>
              <h3 className="text-sm font-medium text-ink">Summary</h3>
              <ul className="mt-1 list-disc pl-5 text-sm text-ink">
                {d.result.summary.map((l, i) => (
                  <li key={i}>{l}</li>
                ))}
              </ul>
              {d.result.actionItems.length > 0 && (
                <>
                  <h3 className="mt-2 text-sm font-medium text-ink">Action items{forNames(d) ? ` for ${forNames(d)}` : ''}</h3>
                  <ul className="mt-1 list-disc pl-5 text-sm text-ink">
                    {d.result.actionItems.map((l, i) => (
                      <li key={i}>{l}</li>
                    ))}
                  </ul>
                </>
              )}
              <details className="mt-2">
                <summary className="cursor-pointer text-sm text-brand">Transcript</summary>
                <p className="mt-1 text-sm break-words whitespace-pre-wrap text-ink-2">{d.result.transcript}</p>
              </details>
            </AiDraftBox>
          )}
        </>
      )}
    </div>
  );
}

type MyTask = MeetingTask & { project: { id: string; name: string; client: string }; meeting: { id: string; scheduledAt: string } };

/** "Meeting tasks": the caller's action items from recorded meetings, open first, with a tick. */
export function MeetingTasksList() {
  const qc = useQueryClient();
  const [error, setError] = useState<string | null>(null);
  const q = useQuery({ queryKey: MEETING_TASKS_KEY, queryFn: () => api.request<MyTask[]>('/work/meeting-tasks'), retry: false });
  const tick = useMutation({
    mutationFn: (v: { id: string; done: boolean }) => api.request(`/work/meeting-tasks/${v.id}`, { method: 'PATCH', body: { done: v.done } }),
    onSuccess: () => {
      setError(null);
      void qc.invalidateQueries({ queryKey: MEETING_TASKS_KEY });
    },
    onError: () => setError("Couldn't save. Try again."),
  });
  const rows = Array.isArray(q.data) ? q.data : [];
  if (rows.length === 0) return null;
  return (
    <section aria-labelledby="meeting-tasks-heading" className="mt-6 max-w-3xl">
      <h2 id="meeting-tasks-heading">Meeting tasks</h2>
      {error && <AiStatusLine alert>{error}</AiStatusLine>}
      <ul className="mt-2 divide-y divide-line rounded-xl bg-paper shadow-card">
        {rows.map((t) => (
          <li key={t.id} className="flex items-start gap-3 px-3 py-2">
            <input type="checkbox" className="mt-1 h-4 w-4 accent-brand" checked={t.done} disabled={tick.isPending} aria-label={t.text} onChange={(e) => tick.mutate({ id: t.id, done: e.target.checked })} />
            <span className="min-w-0">
              <span className={cn('block text-sm break-words text-ink', t.done && 'text-ink-2 line-through')}>{t.text}</span>
              <span className="block text-xs text-ink-2">{[t.project.name || t.project.client, 'AI draft'].join(' · ')}</span>
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
