import { useCallback, useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ApiError, api } from '@/lib/api';
import { useFeatures } from '@/lib/auth/features';

// T-311 (ADR 0063): reusable AI hooks. `useAiStatus` says whether AI may be used now, `useAiRun` queues one run
// (POST /ai/runs) and `useAiResult` reads it (GET /ai/results/:id). The server sends `ai.result` (ids only) when a
// result is ready; the notifications provider passes it to `emitAiResult`. A slow poll covers a missed event.

export const AI_RESULT_EVENT = 'ai.result';
const WINDOW_EVENT = 'portal:ai-result';
export const AI_POLL_MS = 4000;

export type AiStatus = { available: boolean; reason: 'NOT_SET_UP' | 'REFUSED' | 'OFF' | 'CAPPED' | null; message: string | null };
export type AiResultStatus = 'PENDING' | 'OK' | 'FAILED' | 'CAPPED' | 'REFUSED';
export type AiResult<V = Record<string, unknown>> = {
  id: string;
  feature: string;
  projectId: string | null;
  status: AiResultStatus;
  label: string;
  message: string | null;
  text: string | null;
} & Partial<V>;
export type AiRunStart = { resultId: string; status: AiResultStatus; label: string };

export const AI_STATUS_KEY = ['ai', 'status'] as const;
export const aiResultKey = (id: string) => ['ai', 'result', id] as const;

/** Called by the notifications provider for each `ai.result` event. Returns true when the event was one. */
export function emitAiResult(data: unknown): boolean {
  if (!data || typeof data !== 'object' || (data as { type?: unknown }).type !== AI_RESULT_EVENT) return false;
  const id = (data as { resultId?: unknown }).resultId;
  if (typeof id === 'string' && typeof window !== 'undefined') window.dispatchEvent(new CustomEvent(WINDOW_EVENT, { detail: id }));
  return true;
}

/** AI hides itself when it is off or not set up; "paused for today" shows only when capped. */
export const aiVisible = (s: AiStatus | undefined): boolean => !!s && (s.available || s.reason === 'CAPPED');

/** T-337: while FEATURE_AI is off the status is never asked, so every AI part (which checks `aiVisible`) stays hidden. */
export function useAiStatus(enabled = true) {
  const { ai } = useFeatures();
  return useQuery({ queryKey: AI_STATUS_KEY, queryFn: () => api.request<AiStatus>('/ai/status'), enabled: enabled && ai, staleTime: 60_000, retry: false });
}

export function useAiResult<V = Record<string, unknown>>(resultId: string | null) {
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: aiResultKey(resultId ?? ''),
    queryFn: () => api.request<AiResult<V>>(`/ai/results/${resultId}`),
    enabled: !!resultId,
    retry: false,
    refetchInterval: (query) => (query.state.data && query.state.data.status !== 'PENDING' ? false : AI_POLL_MS),
  });
  useEffect(() => {
    if (!resultId) return;
    const on = (e: Event) => {
      if ((e as CustomEvent<string>).detail === resultId) void qc.invalidateQueries({ queryKey: aiResultKey(resultId) });
    };
    window.addEventListener(WINDOW_EVENT, on);
    return () => window.removeEventListener(WINDOW_EVENT, on);
  }, [resultId, qc]);
  return q;
}

/** Queues one run and follows its result. `run()` starts a new one; `reset()` forgets it. */
export function useAiRun<V = Record<string, unknown>>(feature: string, projectId?: string) {
  const qc = useQueryClient();
  const [resultId, setResultId] = useState<string | null>(null);
  const start = useMutation({
    mutationFn: (input?: unknown) => api.request<AiRunStart>('/ai/runs', { method: 'POST', body: { feature, ...(projectId ? { projectId } : {}), ...(input ? { input } : {}) } }),
    onSuccess: (r) => setResultId(r.resultId),
    onError: (e) => {
      if (e instanceof ApiError && e.status === 429) void qc.invalidateQueries({ queryKey: AI_STATUS_KEY });
    },
  });
  const result = useAiResult<V>(resultId);
  const run = useCallback((input?: unknown) => start.mutate(input), [start]);
  const reset = useCallback(() => {
    setResultId(null);
    start.reset();
  }, [start]);
  const waiting = start.isPending || (!!resultId && (result.isLoading || result.data?.status === 'PENDING'));
  return { run, reset, resultId, result: result.data, waiting, startError: start.error, resultError: result.error };
}
