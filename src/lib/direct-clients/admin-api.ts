'use client';

import { keepPreviousData, useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import type { DcClientDetail, DcClientRow, DcPeoplePanel, DcRoleTag, Ref, WaTemplate } from './types';

// The Direct Clients admin calls (ADR 0140, direct-clients-api.md). Keys start with 'dc'.

export type PageMeta = { page: number; limit: number; total: number; totalPage: number };
export type Option = { id: string; name: string };

export type DcMe = {
  roles: DcRoleTag[];
  access: { useChats: boolean; manageClients: boolean; automation: boolean };
  nav: { chats: boolean; clients: boolean; automation: boolean; access: boolean; settings: boolean; topLevelTab: boolean };
  unread: number;
};

export type ClientsQuery = { page: number; limit: number; search: string; opsManagerId: string; teamId: string; salesTeamId: string; tab: 'all' | 'unassigned' | 'archived' };
export type ClientsMeta = PageMeta & { unassignedCount?: number; needsTeam?: { id: string; label: string }[] };

export type NumberInput = { country: string; number: string };
export type NumberCheck = { valid: boolean; e164: string | null; country: string | null; countryName: string | null; error?: string; duplicate?: { clientId: string; label: string } };

export type NewClient = NumberInput & {
  name: string;
  projectName: string;
  opsManagerId?: string;
  teamId?: string;
  salesTeamId?: string;
  firstMessage: { templateId: string; variables: Record<string, string>; consent: true } | { skip: true };
};
export type ClientPatch = Partial<NumberInput> & { name?: string; projectName?: string };

export type PeopleSave = {
  opsManagerId: string | null;
  teamId: string | null;
  salesTeamId: string | null;
  opsMemberIds: string[];
  otherTeamIds: string[];
  salesMemberIds: string[];
};

export type AccessFlags = { useChats: boolean; manageClients: boolean; automation: boolean };
export type AccessRow = { kind: 'group'; teamId: string; teamName: string } | ({ kind: 'person'; userId: string; name: string; role: string } & AccessFlags);

export type Reminder = { id: string; enabled: boolean; after: number; unit: 'minutes' | 'hours'; notify: 'EVERYONE' | 'TEAM_LEADER' | 'MANAGERS' };
export type AutomationInput = { reminders: Reminder[]; autoReplyEnabled: boolean; autoReplyText: string; restartTemplateId: string | null };
export type Automation = AutomationInput & { restartTemplate: WaTemplate | null };

type Secret = { set: boolean; last4: string | null };
export type WaSettings = {
  webhookUrl: string;
  accessToken: Secret;
  appSecret: Secret;
  verifyToken: Secret;
  phoneNumberId: string | null;
  wabaId: string | null;
  displayNumber: string | null;
  live: boolean;
  lastCheck: { at: string; ok: boolean; error: string | null } | null;
  secretsKeyMissing: boolean;
  /** The approved template a test message uses; null when none is approved yet. */
  testTemplate: { name: string; language: string } | null;
};

/** Where "Open chat" goes. The chat screens are built separately. */
export const chatHref = (clientId: string): string => `/direct-clients/chats?client=${encodeURIComponent(clientId)}`;
export const clientHref = (clientId: string): string => `/direct-clients/clients/${encodeURIComponent(clientId)}`;

const qs = (params: Record<string, string | number>): string => {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== '') p.set(k, String(v));
  return p.toString();
};

const refreshClients = (qc: QueryClient) => qc.invalidateQueries({ queryKey: ['dc'] });

export const useDcMe = () => useQuery({ queryKey: ['dc', 'me'], queryFn: () => api.request<DcMe>('/direct-clients/me') });

export const useClients = (query: ClientsQuery) =>
  useQuery({
    queryKey: ['dc', 'clients', query],
    queryFn: () => api.requestFull<DcClientRow[], ClientsMeta>(`/direct-clients?${qs(query)}`),
    placeholderData: keepPreviousData,
  });

export const useClientFilters = (enabled: boolean) =>
  useQuery({ queryKey: ['dc', 'filters'], enabled, queryFn: () => api.request<{ opsManagers: Ref[]; teams: Ref[]; salesTeams: Ref[] }>('/direct-clients/filters') });

export const useClient = (id: string) => useQuery({ queryKey: ['dc', 'client', id], queryFn: () => api.request<DcClientDetail>(`/direct-clients/${id}`) });

const options = (list: Ref[]): Option[] => list.filter((r): r is Option => r !== null);

export const useOpsManagers = (enabled = true) =>
  useQuery({ queryKey: ['dc', 'options', 'managers'], enabled, queryFn: async () => options(await api.request<Ref[]>('/direct-clients/options/ops-managers')) });
export const useTeamOptions = (opsManagerId: string) =>
  useQuery({
    queryKey: ['dc', 'options', 'teams', opsManagerId],
    enabled: !!opsManagerId,
    queryFn: async () => options(await api.request<Ref[]>(`/direct-clients/options/teams?${qs({ opsManagerId })}`)),
  });
export const useSalesTeams = () =>
  useQuery({ queryKey: ['dc', 'options', 'sales'], queryFn: async () => options(await api.request<Ref[]>('/direct-clients/options/sales-teams')) });
export const useOtherPeople = (search: string, excludeTeamId: string, enabled: boolean) =>
  useQuery({
    queryKey: ['dc', 'options', 'people', search, excludeTeamId],
    enabled,
    queryFn: () => api.request<{ id: string; name: string; team: string }[]>(`/direct-clients/options/people?${qs({ search, excludeTeamId })}`),
    placeholderData: keepPreviousData,
  });

export const useTemplates = () => useQuery({ queryKey: ['dc', 'templates'], queryFn: () => api.request<WaTemplate[]>('/direct-clients/templates') });

export const checkNumber = (body: NumberInput | { raw: string }) => api.request<NumberCheck>('/direct-clients/check-number', { method: 'POST', body });

export function useCreateClient() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: NewClient) => api.request<DcClientDetail>('/direct-clients', { method: 'POST', body }),
    onSuccess: () => refreshClients(qc),
  });
}

export function useUpdateClient(id: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: ClientPatch) => api.request<DcClientDetail>(`/direct-clients/${id}`, { method: 'PATCH', body }),
    onSuccess: () => refreshClients(qc),
  });
}

export function useArchiveClient(id: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (archive: boolean) => api.request<DcClientDetail>(`/direct-clients/${id}/${archive ? 'archive' : 'unarchive'}`, { method: 'POST' }),
    onSuccess: () => refreshClients(qc),
  });
}

export const usePeople = (clientId: string) => useQuery({ queryKey: ['dc', 'people', clientId], queryFn: () => api.request<DcPeoplePanel>(`/direct-clients/${clientId}/people`) });

export function useSavePeople(clientId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: PeopleSave) => api.request<DcPeoplePanel>(`/direct-clients/${clientId}/people`, { method: 'PUT', body }),
    onSuccess: (panel) => {
      qc.setQueryData(['dc', 'people', clientId], panel);
      return refreshClients(qc);
    },
  });
}

export type AccessTab = 'sales' | 'operations';
export type AccessRole = 'SALES_LEADER' | 'SALES_MEMBER' | 'OPS_MANAGER' | 'TEAM_LEADER' | 'OPS_MEMBER';
/** team: a team id, or on Operations 'managers' (Ops Managers only) or 'none' (no team); '' means all. */
export type AccessFilter = { tab: AccessTab; search: string; team: string; role: AccessRole | '' };
export type AccessQuery = AccessFilter & { page: number; limit: number };
export type AccessFilterOptions = { tab: AccessTab; teams: Option[]; groups: { label: string; teams: Option[] }[]; roles: { value: AccessRole; label: string }[] };
export type AccessEveryone = { total: number; truncated: boolean; items: ({ userId: string; name: string } & AccessFlags)[] };

export const useAccessRows = (query: AccessQuery) =>
  useQuery({
    queryKey: ['dc', 'access', query],
    queryFn: () => api.requestFull<AccessRow[], PageMeta>(`/direct-clients/access?${qs(query)}`),
    placeholderData: keepPreviousData,
  });

export const useAccessFilters = (tab: AccessTab) =>
  useQuery({ queryKey: ['dc', 'access-filters', tab], queryFn: () => api.request<AccessFilterOptions>(`/direct-clients/access/filters?tab=${tab}`), staleTime: 60_000 });

/** Everyone matching the filter (not one page), for the column header ticks. */
export const loadAccessEveryone = (filter: AccessFilter) => api.request<AccessEveryone>(`/direct-clients/access/all?${qs(filter)}`);

/** The server takes 500 changes per call, so a big header tick is saved in parts. */
const ACCESS_BATCH = 500;

export function useSaveAccess() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (changes: ({ userId: string } & AccessFlags)[]) => {
      let saved = 0;
      for (let i = 0; i < changes.length; i += ACCESS_BATCH) {
        saved += (await api.request<{ saved: number }>('/direct-clients/access', { method: 'PUT', body: { changes: changes.slice(i, i + ACCESS_BATCH) } })).saved;
      }
      return { saved };
    },
    onSuccess: () => refreshClients(qc),
  });
}

export const useAutomation = (enabled: boolean) => useQuery({ queryKey: ['dc', 'automation'], enabled, queryFn: () => api.request<Automation>('/direct-clients/automation') });

export function useSaveAutomation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: AutomationInput) => api.request<Automation>('/direct-clients/automation', { method: 'PUT', body }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['dc', 'automation'] }),
  });
}

const WA_KEY = ['dc', 'whatsapp'];
export const useWaSettings = () => useQuery({ queryKey: WA_KEY, queryFn: () => api.request<WaSettings>('/whatsapp/settings') });

/** Save and test both answer with the settings. */
export function useWaSettingsAction() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (action: { save: { accessToken?: string; appSecret?: string; phoneNumberId?: string; wabaId?: string } } | { test: true }) =>
      'save' in action
        ? api.request<WaSettings>('/whatsapp/settings', { method: 'PUT', body: action.save })
        : api.request<WaSettings>('/whatsapp/settings/test', { method: 'POST' }),
    onSuccess: (data) => qc.setQueryData(WA_KEY, data),
  });
}

export function useVerifyToken() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => api.request<{ token: string }>('/whatsapp/settings/verify-token', { method: 'POST' }),
    onSuccess: () => qc.invalidateQueries({ queryKey: WA_KEY }),
  });
}

export function useSyncTemplates() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => api.request<{ synced: number; approved: number }>('/whatsapp/templates/sync', { method: 'POST' }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['dc', 'templates'] });
      // The test message's template may have changed.
      void qc.invalidateQueries({ queryKey: WA_KEY });
    },
  });
}

export const useTestMessage = () => useMutation({ mutationFn: (body: NumberInput) => api.request<{ queued: true }>('/whatsapp/test-message', { method: 'POST', body }) });
