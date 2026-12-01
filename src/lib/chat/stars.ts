import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';

// Stars are private to the person. The open chat asks the server which of its messages are starred.
export const starsKey = (conversationId: string) => ['chat', 'stars', conversationId] as const;

export const useStarredIds = (conversationId: string) =>
  useQuery({
    queryKey: starsKey(conversationId),
    queryFn: async () => new Set((await api.request<{ messageIds: string[] }>(`/conversations/${conversationId}/stars`)).messageIds),
    staleTime: 60_000,
    retry: false,
  });

/** Stars or unstars a message. The star shows at once and goes back if the server refuses. */
export const useToggleStar = (conversationId: string) => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { id: string; on: boolean }) => api.request(`/messages/${v.id}/star`, { method: v.on ? 'PUT' : 'DELETE' }),
    onMutate: async (v) => {
      await qc.cancelQueries({ queryKey: starsKey(conversationId) });
      const before = qc.getQueryData<Set<string>>(starsKey(conversationId));
      const next = new Set(before ?? []);
      if (v.on) next.add(v.id);
      else next.delete(v.id);
      qc.setQueryData(starsKey(conversationId), next);
      return { before };
    },
    onError: (_e, _v, ctx) => {
      if (ctx?.before) qc.setQueryData(starsKey(conversationId), ctx.before);
    },
    onSettled: () => void qc.invalidateQueries({ queryKey: ['chat', 'starred'] }),
  });
};
