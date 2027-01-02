'use client';

import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { SHIFT_KEY } from '@/lib/shifts';
import { FLOW_KEY, MESSAGES_KEY, invalidateFlow } from './keys';
import type { PageMeta } from '@/lib/ops/types';
import type {
  BdtLogRow,
  BdtOrderEdit,
  BdtOrderInput,
  Checklist,
  ConversationRow,
  MessagesMeta,
  MessagesTab,
  OrderFiles,
  OrderPage,
  OrderRow,
  OrdersMeta,
  OrdersTab,
  Overview,
  PinnedRow,
  Person,
  ProfileHit,
  ProjectType,
  RestrictedWords,
  SalesOverview,
  SheetTeam,
  StatusKey,
  TaskDraft,
  TeamChoice,
  Unit,
} from './types';

// ADR 0102: every call of the version 2 screens. Live events reload them through invalidateFlow
// (lib/realtime/holder-events.ts and the notifications provider).

const enc = encodeURIComponent;
const queryOf = (o: object): string => {
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(o)) if (v !== undefined && v !== null && v !== '') sp.set(k, String(v));
  const s = sp.toString();
  return s ? `?${s}` : '';
};
type On = { enabled?: boolean };

// ───────────── Dashboards and orders ─────────────

export const useOverview = ({ enabled = true }: On = {}) =>
  useQuery({ queryKey: [...FLOW_KEY, 'overview'], queryFn: () => api.request<Overview>('/flow/overview'), enabled });

export const useSalesOverview = ({ enabled = true }: On = {}) =>
  useQuery({ queryKey: [...FLOW_KEY, 'sales-overview'], queryFn: () => api.request<SalesOverview>('/flow/sales-overview'), enabled });

export type OrdersQuery = { tab?: OrdersTab; status?: StatusKey; serviceLineId?: string; teamId?: string; assigneeId?: string; /** ADR 0104: the order date, both days included (YYYY-MM-DD). */ from?: string; to?: string; profileId?: string; q?: string; /** A KAM month as YYYY-MM; left out, the current one. */ month?: string; page?: number; limit?: number };

/** One page of orders. The last page stays on screen while the next one loads. */
export const useOrders = (query: OrdersQuery = {}, { enabled = true }: On = {}) =>
  useQuery({
    queryKey: [...FLOW_KEY, 'orders', query],
    queryFn: async () => {
      const r = await api.requestFull<OrderRow[], OrdersMeta>(`/flow/orders${queryOf(query)}`);
      return { rows: r.data, meta: r.meta };
    },
    placeholderData: keepPreviousData,
    enabled,
  });

/** Month filter: the KAM months of Settings › KAM sheet, newest first; `current` marks the current one. */
export type KamMonth = { month: string; current: boolean };
export const useKamMonths = () =>
  useQuery({ queryKey: [...FLOW_KEY, 'months'], queryFn: async () => { const d = await api.request<KamMonth[]>('/flow/months'); return Array.isArray(d) ? d : []; }, staleTime: 5 * 60_000 });

/** The teams and people the caller may filter the Orders page by (empty for a role with no filter). */
export type OrderFilterChoices = { teams: Unit[]; members: { id: string; name: string; teamIds: string[] }[] };
export const useOrderFilters = ({ enabled = true }: On = {}) =>
  useQuery({ queryKey: [...FLOW_KEY, 'order-filters'], queryFn: () => api.request<OrderFilterChoices>('/flow/order-filters'), enabled, staleTime: 5 * 60_000 });

/** The conversations of the Messages page, the newest message first. */
export const useConversations = (query: { tab: MessagesTab; q?: string; /** ADR 0104: only running BDT orders. */ bdt?: '1'; profileId?: string; /** Only chats with unread messages. */ unread?: '1'; /** Only chats with an unread @mention of me. */ mentions?: '1'; page: number; limit: number }) =>
  useQuery({
    queryKey: [...MESSAGES_KEY, query],
    queryFn: async () => {
      const r = await api.requestFull<ConversationRow[], MessagesMeta>(`/work/messages${queryOf(query)}`);
      return { rows: r.data, meta: r.meta };
    },
    placeholderData: keepPreviousData,
  });

// ───────────── Pinned chats (ADR 0156) ─────────────

export const MAX_PINS = 5;
export const TOO_MANY_PINS = `You can pin up to ${MAX_PINS} chats. Unpin one first.`;
/** Under MESSAGES_KEY, so whatever reloads Messages (a new message, an archive) reloads the pins too. */
export const PINS_KEY = [...MESSAGES_KEY, 'pins'] as const;

/** The caller's own pinned chats, the newest message first. */
export const usePins = ({ enabled = true }: On = {}) => useQuery({ queryKey: PINS_KEY, queryFn: () => api.request<PinnedRow[]>('/pins'), enabled });

/** Pins or unpins one chat for the caller only. */
export function usePinChat() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ projectId, pinned }: { projectId: string; pinned: boolean }) => api.request<{ pinned: boolean }>(`/pins/${enc(projectId)}`, { method: pinned ? 'PUT' : 'DELETE' }),
    onSettled: () => void qc.invalidateQueries({ queryKey: PINS_KEY }),
  });
}

// ───────────── BDT (ADR 0104) ─────────────

export const useBdtProfiles = ({ enabled = true }: On = {}) =>
  useQuery({ queryKey: ['bdt', 'profiles'], queryFn: () => api.request<Unit[]>('/work/bdt/profiles'), enabled });

export const BDT_PROFILE_MIN = 2;
/** The profiles whose name holds what was typed; nothing below 2 letters. */
export function useBdtProfileSearch(q: string) {
  const term = q.trim();
  return useQuery({
    queryKey: ['bdt', 'profile-search', term.toLowerCase()],
    queryFn: ({ signal }) => api.request<Unit[]>(`/work/bdt/profiles${queryOf({ q: term })}`, { signal }),
    enabled: term.length >= BDT_PROFILE_MIN,
  });
}

/** Read again each time the form opens: someone else in BDT may have edited the order. */
export const useBdtOrder = (orderId: string) =>
  useQuery({ queryKey: ['bdt', 'order', orderId], queryFn: () => api.request<BdtOrderEdit>(`/work/bdt/orders/${enc(orderId)}`), gcTime: 0, staleTime: Infinity });

/** Adds a BDT order, or with `orderId` saves the changes of one. */
export function useSaveBdtOrder(orderId?: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: BdtOrderInput) => api.request<{ projectId: string; orderId: string }>(orderId ? `/work/bdt/orders/${enc(orderId)}` : '/work/bdt/orders', { method: orderId ? 'PUT' : 'POST', body }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: MESSAGES_KEY });
      void qc.invalidateQueries({ queryKey: ['bdt', 'log'] });
      void qc.invalidateQueries({ queryKey: ['bdt', 'profiles'] });
      invalidateFlow(qc);
    },
  });
}

/** ADR 0109: the Super Admin deletes a wrong thread that has no team. `onDone` runs first, so a page of it can leave before the lists are read again. */
export function useDeleteThread(projectId: string, onDone: () => void) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => api.request<null>(`/flow/projects/${enc(projectId)}`, { method: 'DELETE' }),
    onSuccess: () => {
      onDone();
      void qc.invalidateQueries({ predicate: (q) => !JSON.stringify(q.queryKey).includes(projectId) });
    },
  });
}

/** The Super Admin deletes a wrong BDT order, with its messages and files. */
export function useDeleteBdtOrder() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (orderId: string) => api.request<null>(`/work/bdt/orders/${enc(orderId)}`, { method: 'DELETE' }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: MESSAGES_KEY });
      void qc.invalidateQueries({ queryKey: ['bdt', 'log'] });
      invalidateFlow(qc);
    },
  });
}

/** The filters of BDT orders; `from` and `to` are whole days (YYYY-MM-DD), both included. */
export type BdtFilter = { q?: string; profileId?: string; from?: string; to?: string };
export const useBdtLog = (page: number, limit: number, filter: BdtFilter = {}) =>
  useQuery({
    queryKey: ['bdt', 'log', page, limit, filter],
    queryFn: async () => {
      const r = await api.requestFull<{ items: BdtLogRow[] }, PageMeta>(`/work/bdt/log${queryOf({ page, limit, ...filter })}`);
      return { rows: r.data.items, meta: r.meta };
    },
    placeholderData: keepPreviousData,
  });

/** The order page's header. `orderId` picks one order of a project that has several. */
export const useOrderPage = (projectId: string, orderId?: string | null) =>
  useQuery({
    queryKey: [...FLOW_KEY, 'project', projectId, orderId ?? null],
    queryFn: () => api.request<OrderPage>(`/flow/projects/${enc(projectId)}${queryOf({ orderId })}`),
  });

// ───────────── Giving an order ─────────────

export const useTeamChoices = (orderId: string | null) =>
  useQuery({
    queryKey: [...FLOW_KEY, 'team-choices', orderId],
    queryFn: () => api.request<TeamChoice[]>(`/flow/team-choices${queryOf({ orderId })}`),
    enabled: !!orderId,
  });

/**
 * Groups team choices for the picker: "My teams" (no `line`) first, then one group per other Manager, titled
 * "Manager · Service line". With only own teams (or the Super Admin, who gets no `line`), one group with no title.
 */
export function teamGroups<T extends { line?: string; manager?: string }>(teams: T[]): { title: string; teams: T[] }[] {
  const mine = teams.filter((t) => !t.line);
  const others = teams.filter((t) => t.line);
  if (!others.length) return [{ title: '', teams }];
  const byManager = new Map<string, T[]>();
  for (const t of others) {
    const key = t.manager ?? 'No manager';
    byManager.set(key, [...(byManager.get(key) ?? []), t]);
  }
  const groups = [...byManager]
    .sort(([a], [b]) => Number(a === 'No manager') - Number(b === 'No manager'))
    .map(([manager, list]) => ({ title: `${manager} · ${[...new Set(list.map((t) => t.line))].join(', ')}`, teams: list }));
  return mine.length ? [{ title: 'My teams', teams: mine }, ...groups] : groups;
}

/**
 * The order's Delivered By, read again from the KAM sheet. Fetched on every open of Choose team and never kept
 * (no cache across opens, no retry), so a slow or failing sheet does not hold the modal up.
 */
export const useSheetTeam = (orderId: string) =>
  useQuery({
    queryKey: ['flow-sheet-team', orderId],
    queryFn: () => api.request<SheetTeam>(`/flow/orders/${enc(orderId)}/sheet-team`),
    staleTime: 0,
    gcTime: 0,
    retry: false,
    refetchOnWindowFocus: false,
  });

export function useAssignTeam() {
  const qc = useQueryClient();
  return useMutation({
    /** `teamIds[0]` is the main team. `expectNoTeam`: refuse (409) when the order got a team meanwhile.
     * `confirmMainChange`: the user confirmed moving the order to another main team; without it that is refused (409). */
    mutationFn: ({ orderId, ...body }: { orderId: string; teamIds: string[]; projectTypeId?: string; expectNoTeam?: boolean; confirmMainChange?: boolean }) =>
      api.request<{ projectId?: string; sees?: boolean; teams?: Unit[] }>(`/flow/orders/${enc(orderId)}/team`, { method: 'POST', body }),
    onSettled: () => void qc.invalidateQueries({ queryKey: ['work'] }),
  });
}

export function useAssignMember() {
  const qc = useQueryClient();
  return useMutation({
    /** ADR 0155: `assigneeIds` is the order's full set of members after the save. */
    mutationFn: ({ orderId, assigneeIds }: { orderId: string; assigneeIds: string[] }) =>
      api.request<{ message?: string; assignees?: Person[] }>(`/work/orders/${enc(orderId)}/assign`, { method: 'POST', body: { assigneeIds } }),
    onSettled: () => void qc.invalidateQueries({ queryKey: ['work'] }),
  });
}

// ───────────── Checklist ─────────────

const checklistKey = (orderId: string) => [...FLOW_KEY, 'checklist', orderId];

export const useChecklist = (orderId: string | null) =>
  useQuery({
    queryKey: checklistKey(orderId ?? ''),
    queryFn: () => api.request<Checklist>(`/flow/orders/${enc(orderId ?? '')}/checklist`),
    enabled: !!orderId,
  });

/** Every change answers the whole checklist, which is shown at once; the counts and the rail load again. */
function useChecklistChange<T>(orderId: string, send: (input: T) => { path: string; method: 'POST' | 'DELETE'; body?: unknown }) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: T) => {
      const { path, ...opts } = send(input);
      return api.request<Checklist>(`/flow/orders/${enc(orderId)}${path}`, opts);
    },
    onSuccess: (list) => qc.setQueryData(checklistKey(orderId), list),
    onSettled: () => void qc.invalidateQueries({ queryKey: ['work'] }),
  });
}
export const useConfirmChecklist = (orderId: string) =>
  useChecklistChange<TaskDraft[]>(orderId, (tasks) => ({ path: '/checklist/confirm', method: 'POST', body: { tasks } }));
export const useAddTask = (orderId: string) => useChecklistChange<TaskDraft>(orderId, (body) => ({ path: '/tasks', method: 'POST', body }));
export const useRemoveTask = (orderId: string) => useChecklistChange<string>(orderId, (taskId) => ({ path: `/tasks/${enc(taskId)}`, method: 'DELETE' }));
export const useTaskDone = (orderId: string) =>
  useChecklistChange<{ taskId: string; done: boolean }>(orderId, ({ taskId, done }) => ({ path: `/tasks/${enc(taskId)}/done`, method: 'POST', body: { done } }));

// ───────────── Order files ─────────────

const filesKey = (orderId: string) => [...FLOW_KEY, 'files', orderId];

export const useOrderFiles = (orderId: string | null) =>
  useQuery({
    queryKey: filesKey(orderId ?? ''),
    queryFn: () => api.request<OrderFiles>(`/flow/orders/${enc(orderId ?? '')}/files`),
    enabled: !!orderId,
  });

/** A link, or a file already uploaded through a presigned address. */
export type OrderFileInput = { label: string; url: string } | { label: string; key: string; name: string; contentType: string; size: number };

function useFilesChange<T>(orderId: string, send: (input: T) => { path: string; method: 'PUT' | 'DELETE'; body?: unknown }) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: T) => {
      const { path, ...opts } = send(input);
      return api.request<OrderFiles>(`/flow/orders/${enc(orderId)}/files${path}`, opts);
    },
    onSuccess: (files) => qc.setQueryData(filesKey(orderId), files),
    onSettled: () => invalidateFlow(qc),
  });
}
export const useSaveOrderFile = (orderId: string) => useFilesChange<OrderFileInput>(orderId, (body) => ({ path: '', method: 'PUT', body }));
export const useRemoveOrderFile = (orderId: string) => useFilesChange<string>(orderId, (fileId) => ({ path: `/${enc(fileId)}`, method: 'DELETE' }));

// ───────────── Settings lists. Outside FLOW_KEY: live events never change them. ─────────────

const TYPES_KEY = ['flow-settings', 'project-types'] as const;
const WORDS_KEY = ['flow-settings', 'restricted-words'] as const;

export const useProjectTypes = ({ enabled = true }: On = {}) =>
  useQuery({ queryKey: TYPES_KEY, queryFn: () => api.request<ProjectType[]>('/flow/project-types'), enabled });

export type ProjectTypeInput = Partial<Pick<ProjectType, 'name' | 'matchWords' | 'tasks' | 'requiredFiles'>>;

function useTypeChange<T>(send: (input: T) => { path: string; method: 'POST' | 'PATCH' | 'DELETE'; body?: unknown }) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: T) => {
      const { path, ...opts } = send(input);
      return api.request<unknown>(`/flow/project-types${path}`, opts);
    },
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: TYPES_KEY });
      invalidateFlow(qc);
    },
  });
}
export const useAddProjectType = () => useTypeChange<ProjectTypeInput & { name: string }>((body) => ({ path: '', method: 'POST', body }));
export const useEditProjectType = () => useTypeChange<ProjectTypeInput & { id: string }>(({ id, ...body }) => ({ path: `/${enc(id)}`, method: 'PATCH', body }));
/** Switches the type off. */
export const useRemoveProjectType = () => useTypeChange<string>((id) => ({ path: `/${enc(id)}`, method: 'DELETE' }));

export const useRestrictedWords = ({ enabled = true }: On = {}) =>
  useQuery({ queryKey: WORDS_KEY, queryFn: () => api.request<RestrictedWords>('/flow/restricted-words'), enabled });

export function useSaveRestrictedWords() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (words: string[]) => api.request<RestrictedWords>('/flow/restricted-words', { method: 'PUT', body: { words } }),
    onSettled: () => void qc.invalidateQueries({ queryKey: WORDS_KEY }),
  });
}

// ───────────── Finding a profile to take ─────────────

export const PROFILE_SEARCH_MIN = 5;

/** Asks only from 5 letters on. Under the shift key, so taking or removing a profile refreshes the answer. */
export function useProfileSearch(q: string) {
  const term = q.trim();
  return useQuery({
    queryKey: [...SHIFT_KEY, 'profile-search', term],
    queryFn: ({ signal }) => api.request<ProfileHit[]>(`/shifts/profile-search${queryOf({ q: term })}`, { signal }),
    enabled: term.length >= PROFILE_SEARCH_MIN,
    staleTime: 0,
    retry: false,
  });
}
