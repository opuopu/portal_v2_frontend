'use client';

import { useMemo } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { patchRows } from './live';

// ADR 0043: mute notifications per project. Muted: no toast, sound, browser notification or push for that project;
// Activity and all counts still update. The My Work header toggle and the row icons use these hooks.

export const MUTES_KEY = ['notifications', 'mutes'] as const;

type Mutes = { projectIds: string[] };

/** The set of project ids the person muted (empty until loaded). */
export function useMutedProjects(): Set<string> {
  const q = useQuery({ queryKey: MUTES_KEY, queryFn: () => api.request<Mutes>('/notifications/mutes'), staleTime: 5 * 60_000 });
  return useMemo(() => new Set(q.data?.projectIds ?? []), [q.data]);
}

/** Whether one project is muted, and a toggle that updates at once and rolls back if the server refuses. */
export function useProjectMute(projectId: string | null | undefined) {
  const qc = useQueryClient();
  const muted = useMutedProjects();
  const isMuted = !!projectId && muted.has(projectId);
  const m = useMutation({
    mutationFn: async (next: boolean) => {
      if (!projectId) return;
      await api.request(`/notifications/mutes/${projectId}`, { method: next ? 'PUT' : 'DELETE' });
    },
    onMutate: async (next: boolean) => {
      await qc.cancelQueries({ queryKey: MUTES_KEY });
      const before = qc.getQueryData<Mutes>(MUTES_KEY);
      const ids = new Set(before?.projectIds ?? []);
      if (projectId) {
        if (next) ids.add(projectId);
        else ids.delete(projectId);
      }
      qc.setQueryData<Mutes>(MUTES_KEY, { projectIds: [...ids] });
      return { before };
    },
    onError: (_err, _next, ctx) => {
      if (ctx?.before) qc.setQueryData(MUTES_KEY, ctx.before);
    },
    onSuccess: (_d, next) => {
      // ADR 0047: the loaded rows of this project change in place.
      if (projectId) patchRows(qc, (r) => ((r.payload as { projectId?: unknown } | null)?.projectId === projectId ? { ...r, muted: next } : r));
    },
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: MUTES_KEY });
    },
  });
  return {
    muted: isMuted,
    setMuted: (next: boolean) => m.mutate(next),
    toggle: () => m.mutate(!isMuted),
    pending: m.isPending,
  };
}
