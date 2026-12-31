'use client';

import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import type { Kind, OptionGroup, PeoplePanelData, PeopleSaveBody } from './people-panel-state';

// The chat's "People in this chat" panel: one read, option lists per dropdown, one save.

export const peoplePanelKey = (clientId: string) => ['dc', 'people-panel', clientId] as const;

export const usePeoplePanel = (clientId: string, enabled = true) =>
  useQuery({
    enabled,
    queryKey: peoplePanelKey(clientId),
    queryFn: () => api.request<PeoplePanelData>(`/direct-clients/${clientId}/people-panel`),
    // A refetch in the background must not wipe unsaved changes.
    staleTime: Infinity,
    refetchOnWindowFocus: false,
  });

export type OptionsQuery = { kind: Kind; managerIds?: string[]; teamIds?: string[]; salesTeamIds?: string[]; q?: string };

export function optionsPath(clientId: string, o: OptionsQuery): string {
  const p = new URLSearchParams({ kind: o.kind });
  if (o.managerIds?.length) p.set('managerIds', o.managerIds.join(','));
  if (o.teamIds?.length) p.set('teamIds', o.teamIds.join(','));
  if (o.salesTeamIds?.length) p.set('salesTeamIds', o.salesTeamIds.join(','));
  if (o.q) p.set('q', o.q);
  return `/direct-clients/${clientId}/people-panel/options?${p.toString()}`;
}

export const usePeopleOptions = (clientId: string, o: OptionsQuery, enabled: boolean) =>
  useQuery({
    queryKey: [...peoplePanelKey(clientId), 'options', o],
    queryFn: () => api.request<{ groups: OptionGroup[] }>(optionsPath(clientId, o)),
    enabled,
    placeholderData: keepPreviousData,
  });

export function useSavePeoplePanel(clientId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: PeopleSaveBody) => api.request<PeoplePanelData>(`/direct-clients/${clientId}/people-panel`, { method: 'PUT', body }),
    onSuccess: (data) => {
      qc.setQueryData(peoplePanelKey(clientId), data);
      // The client page header and the lists name the Ops Manager and teams.
      void qc.invalidateQueries({ queryKey: ['dc', 'client', clientId] });
      void qc.invalidateQueries({ queryKey: ['dc', 'clients'] });
    },
  });
}
