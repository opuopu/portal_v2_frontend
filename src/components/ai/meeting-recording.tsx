'use client';

import { useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { api } from '@/lib/api';
import { AI_POLL_MS, aiVisible, useAiStatus } from '@/lib/ai/ai';
import { AiDraftBox, AiStatusLine, PAUSED_TEXT, WRITING_TEXT, aiErrorLine } from '@/components/ai/ai-bits';
import { RECORDING_MAX_BYTES, RECORDING_SIZE_TEXT, RECORDING_TYPES, RECORDING_TYPE_TEXT, UPLOAD_FAILED_TEXT, checkFile, putFile, type UploadTicket } from '@/lib/ai/upload';
import { cn } from '@/lib/utils';

// T-317 (ADR 0063, T-316): a meeting's recording on the Meetings page. The person who ran the meeting uploads audio;
// the AI writes a transcript, a 5-line summary and action items, which become tasks for the assignee.

export type MeetingTask = { id: string; text: string; done: boolean };
export type RecordingView = {
  meetingId: string;
  recording: { contentType: string; size: number } | null;
  writing: boolean;
  lastStatus: string | null;
  result: { label: string; transcript: string; summary: string[]; actionItems: string[] } | null;
  assignee: { id: string; fullName: string } | null;
  tasks: (MeetingTask & { assignee?: { id: string; fullName: string } })[];
};
export const recordingKey = (meetingId: string) => ['work', 'meeting-recording', meetingId] as const;
export const MEETING_TASKS_KEY = ['work', 'meeting-tasks'] as const;

export function MeetingRecordingPanel({ meetingId }: { meetingId: string }) {
  const qc = useQueryClient();
  const status = useAiStatus();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const file = useRef<HTMLInputElement>(null);
  const q = useQuery({
    queryKey: recordingKey(meetingId),
    queryFn: () => api.request<RecordingView>(`/work/meetings/${meetingId}/recording`),
    enabled: open,
    retry: false,
    refetchInterval: (query) => (query.state.data?.writing ? AI_POLL_MS : false),
  });
  const upload = useMutation({
    mutationFn: async (f: File) => {
      const t = await api.request<UploadTicket>(`/work/meetings/${meetingId}/recording/upload-url`, { method: 'POST', body: { contentType: f.type, size: f.size } });
      try {
        await putFile(t, f);
      } catch {
        throw new Error('upload failed');
      }
      return api.request<{ resultId: string | null; message: string | null }>(`/work/meetings/${meetingId}/recording`, { method: 'POST', body: { key: t.key } });
    },
    onSuccess: (r) => {
      setNote(r.message);
      void qc.invalidateQueries({ queryKey: recordingKey(meetingId) });
      void qc.invalidateQueries({ queryKey: MEETING_TASKS_KEY });
    },
    onError: (e) => setError(e instanceof Error && e.message === 'upload failed' ? UPLOAD_FAILED_TEXT : aiErrorLine(e)),
  });
  if (!aiVisible(status.data)) return null;
  const paused = status.data?.reason === 'CAPPED';

  const pick = (f: File | undefined) => {
    if (!f) return;
    setError(null);
    setNote(null);
    const bad = checkFile(f, RECORDING_TYPES, RECORDING_MAX_BYTES, RECORDING_TYPE_TEXT, RECORDING_SIZE_TEXT);
    if (bad) setError(bad);
    else upload.mutate(f);
    if (file.current) file.current.value = '';
  };

  const d = q.data;
  return (
    <div className="mt-3" aria-label="Meeting recording">
      {!open ? (
        <Button type="button" variant="outline" size="sm" onClick={() => setOpen(true)}>
          Recording
        </Button>
      ) : (
        <div className="space-y-2">
          {paused ? (
            <AiStatusLine>{PAUSED_TEXT}</AiStatusLine>
          ) : (
            <div className="flex flex-wrap items-center gap-2">
              <input ref={file} type="file" accept={RECORDING_TYPES.join(',')} className="sr-only" aria-label="Meeting recording file" onChange={(e) => pick(e.target.files?.[0])} />
              <Button type="button" variant="outline" size="sm" disabled={upload.isPending} onClick={() => file.current?.click()}>
                {upload.isPending ? 'Uploading…' : d?.recording ? 'Upload a new recording' : 'Upload recording'}
              </Button>
              <span className="text-[12px] text-ink-2">MP3, M4A, WAV, OGG or WebM, up to 14 MB</span>
            </div>
          )}
          {error && <AiStatusLine alert>{error}</AiStatusLine>}
          {note && <AiStatusLine>{note}</AiStatusLine>}
          {q.isLoading && <AiStatusLine>Loading…</AiStatusLine>}
          {d?.writing && <AiStatusLine>{WRITING_TEXT}</AiStatusLine>}
          {d && !d.writing && d.lastStatus === 'FAILED' && !d.result && <AiStatusLine alert>AI could not write this. Try again.</AiStatusLine>}
          {d && !d.writing && d.result && (
            <AiDraftBox label={d.result.label}>
              <h3 className="text-[13px] font-medium text-ink">Summary</h3>
              <ul className="mt-1 list-disc pl-5 text-[13px] text-ink">
                {d.result.summary.map((l, i) => (
                  <li key={i}>{l}</li>
                ))}
              </ul>
              {d.result.actionItems.length > 0 && (
                <>
                  <h3 className="mt-2 text-[13px] font-medium text-ink">Action items{d.assignee ? ` for ${d.assignee.fullName}` : ''}</h3>
                  <ul className="mt-1 list-disc pl-5 text-[13px] text-ink">
                    {d.result.actionItems.map((l, i) => (
                      <li key={i}>{l}</li>
                    ))}
                  </ul>
                </>
              )}
              <details className="mt-2">
                <summary className="cursor-pointer text-[13px] text-brand">Transcript</summary>
                <p className="mt-1 text-[13px] break-words whitespace-pre-wrap text-ink-2">{d.result.transcript}</p>
              </details>
            </AiDraftBox>
          )}
        </div>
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
      <ul className="mt-2 divide-y divide-line rounded-xl border border-line bg-paper">
        {rows.map((t) => (
          <li key={t.id} className="flex items-start gap-3 px-3 py-2">
            <input type="checkbox" className="mt-1 h-4 w-4 accent-brand" checked={t.done} disabled={tick.isPending} aria-label={t.text} onChange={(e) => tick.mutate({ id: t.id, done: e.target.checked })} />
            <span className="min-w-0">
              <span className={cn('block text-sm break-words text-ink', t.done && 'text-ink-2 line-through')}>{t.text}</span>
              <span className="block text-[12px] text-ink-2">{[t.project.name || t.project.client, 'AI draft'].join(' · ')}</span>
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
