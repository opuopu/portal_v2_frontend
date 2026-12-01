'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';

// ADR 0043: a person can mute one project's notifications (no toast, sound, pop-up or push). Rows, Activity and counts
// do not change. The list is the caller's own.

export const MUTES_KEY = ['work', 'mutes'] as const;
type Mutes = { projectIds: string[] };

export function useMutedProjects() {
  return useQuery({
    queryKey: MUTES_KEY,
    queryFn: async () => {
      const r = await api.request<Mutes | null>('/notifications/mutes');
      return Array.isArray(r?.projectIds) ? r.projectIds : [];
    },
    staleTime: 60_000,
    retry: false,
  });
}

/** Muted or not for one project, and a toggle that updates at once and rolls back if the call fails. */
export function useProjectMute(projectId: string) {
  const qc = useQueryClient();
  const list = useMutedProjects();
  const muted = (list.data ?? []).includes(projectId);
  const toggle = useMutation({
    mutationFn: (next: boolean) => api.request<unknown>(`/notifications/mutes/${projectId}`, { method: next ? 'PUT' : 'DELETE' }),
    onMutate: async (next: boolean) => {
      await qc.cancelQueries({ queryKey: MUTES_KEY });
      const before = qc.getQueryData<string[]>(MUTES_KEY) ?? [];
      qc.setQueryData<string[]>(MUTES_KEY, next ? [...before.filter((id) => id !== projectId), projectId] : before.filter((id) => id !== projectId));
      return { before };
    },
    onError: (_e, _next, ctx) => {
      if (ctx) qc.setQueryData(MUTES_KEY, ctx.before);
    },
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: MUTES_KEY });
    },
  });
  return { muted, ready: !list.isLoading && !list.isError, toggle: () => toggle.mutate(!muted), busy: toggle.isPending };
}
