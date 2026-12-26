'use client';

import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import type { ProofFile } from '@/lib/work/proof';
import { COUNTS_KEY } from '@/lib/work/v2';

// ADR 0123: BDT's one-way Send update and the holder side's To send / Sent.

export type BdtKind = 'UPDATE' | 'DELIVERY';
export type BdtStatus = 'OPEN' | 'SENT';
export type Who = { id: string; name: string };
export type BdtFile = ProofFile;

export type BdtUpdate = {
  id: string;
  kind: BdtKind;
  status: BdtStatus;
  profile: Who;
  team: string | null;
  clientName: string;
  orderRef: string;
  amount: number | null;
  message: string;
  file: BdtFile | null;
  from: Who;
  to: Who;
  createdAt: string;
  sentAt: string | null;
  sentBy: Who | null;
  proof: BdtFile | null;
  proofNote: string | null;
  /** ADR 0124: on the Updates list, true when the caller added it and it is still WIP. */
  canDelete?: boolean;
};

export type BdtProfileHit = { id: string; name: string; team: string | null; holder: Who | null; goesTo: (Who & { via: 'HOLDER' | 'TEAM_HEAD' }) | null };
export type BdtPageMeta = { page: number; limit: number; total: number; totalPage: number; counts?: { open: number; sent: number } };
export type SendInput = { kind: BdtKind; profileId: string; clientName: string; orderRef: string; amount: number | null; message: string; file: BdtFile | null };

export const BDT_UPDATES_KEY = ['bdt-updates'] as const;
export const BDT_PROFILE_MIN = 2;

/** Profiles whose name holds what was typed, with who holds each and where an update would go. */
export function useBdtUpdateProfiles(q: string) {
  const term = q.trim();
  return useQuery({
    queryKey: [...BDT_UPDATES_KEY, 'profiles', term.toLowerCase()],
    queryFn: ({ signal }) => api.request<BdtProfileHit[]>(`/bdt-updates/profiles?q=${encodeURIComponent(term)}`, { signal }),
    enabled: term.length >= BDT_PROFILE_MIN,
  });
}

export function useMyBdtUpdates(page = 1, limit = 20) {
  return useQuery({
    queryKey: [...BDT_UPDATES_KEY, 'mine', page, limit],
    queryFn: () => api.requestFull<BdtUpdate[], BdtPageMeta>(`/bdt-updates/mine?page=${page}&limit=${limit}`),
    placeholderData: keepPreviousData,
  });
}

export function useBdtInbox(status: BdtStatus, page = 1, { enabled = true }: { enabled?: boolean } = {}) {
  return useQuery({
    queryKey: [...BDT_UPDATES_KEY, 'inbox', status, page],
    queryFn: () => api.requestFull<BdtUpdate[], BdtPageMeta>(`/bdt-updates/inbox?status=${status}&page=${page}&limit=20`),
    placeholderData: keepPreviousData,
    enabled,
  });
}

/** ADR 0124: the Updates list's filters. Status words: WIP, then Sent (an update) or Delivered (a delivery). */
export type BdtListStatus = 'ALL' | 'WIP' | 'SENT' | 'DELIVERED';
export type BdtListFilter = { from?: string; to?: string; q?: string; profileId?: string; status?: BdtListStatus; kind?: BdtKind };
export const BDT_LIST_LIMIT = 30;

const listQuery = (page: number, f: BdtListFilter): string => {
  const p = new URLSearchParams({ page: String(page), limit: String(BDT_LIST_LIMIT) });
  for (const k of ['from', 'to', 'q', 'profileId', 'kind'] as const) if (f[k]) p.set(k, f[k]!);
  if (f.status && f.status !== 'ALL') p.set('status', f.status);
  return p.toString();
};

/** GET /bdt-updates: every update, for the Super Admin and BDT. */
export function useBdtUpdatesList(page: number, filter: BdtListFilter) {
  return useQuery({
    queryKey: [...BDT_UPDATES_KEY, 'all', page, filter],
    queryFn: () => api.requestFull<BdtUpdate[], BdtPageMeta>(`/bdt-updates?${listQuery(page, filter)}`),
    placeholderData: keepPreviousData,
  });
}

/** The profiles that have updates, for the profile filter. */
export function useBdtProfileOptions() {
  return useQuery({ queryKey: [...BDT_UPDATES_KEY, 'profile-options'], queryFn: () => api.request<Who[]>('/bdt-updates/profile-options') });
}

/** ADR 0124: only the person who added it, only while WIP. */
export function useDeleteBdtUpdate() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.request<{ id: string }>(`/bdt-updates/${id}`, { method: 'DELETE' }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: BDT_UPDATES_KEY }),
  });
}

/** WIP until the Sales person marks it done with proof; then Sent for an update and Delivered for a delivery. */
export const statusWord = (u: Pick<BdtUpdate, 'kind' | 'status'>): 'WIP' | 'Sent' | 'Delivered' => (u.status === 'OPEN' ? 'WIP' : u.kind === 'DELIVERY' ? 'Delivered' : 'Sent');

export function useSendBdtUpdate() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: SendInput) => api.request<BdtUpdate>('/bdt-updates', { method: 'POST', body }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: BDT_UPDATES_KEY }),
  });
}

export function useMarkBdtSent() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, proof, note }: { id: string; proof: BdtFile; note?: string }) =>
      api.request<BdtUpdate>(`/bdt-updates/${id}/sent`, { method: 'POST', body: note ? { proof, note } : { proof } }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: BDT_UPDATES_KEY });
      void qc.invalidateQueries({ queryKey: COUNTS_KEY });
    },
  });
}

export const KIND_LABEL: Record<BdtKind, string> = { UPDATE: 'Update', DELIVERY: 'Delivery' };
export const money = (n: number | null): string => (n === null ? '' : `$${n.toLocaleString('en-US', { minimumFractionDigits: n % 1 ? 2 : 0, maximumFractionDigits: 2 })}`);

/** The text Copy message puts on the clipboard: what the holder pastes to the client. */
export const copyText = (u: Pick<BdtUpdate, 'message'>): string => u.message;
