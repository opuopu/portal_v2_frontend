import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import type { PageMeta } from '@/lib/ops/types';
import type { ProofFile } from '@/lib/work/proof';

// ADR 0103: the Proof log (Super Admin and Viewer).

export type Person = { id: string; fullName: string; employeeId?: string };

export type SentRow = {
  id: string;
  sentAt: string;
  sentBy: Person | null;
  proof: ProofFile | null;
  project: { id: string; name: string; clientUserId: string; profileName: string };
  orderNumber: string | null;
  message: { id: string; kind: string; delivery: boolean; body: string; writtenBy: Person; writtenAt: string; qcBy: Person | null; qcAt: string | null; files: ProofFile[] } | null;
};
export type IssueRow = {
  id: string;
  orderNumber: string;
  clientName: string;
  profileName: string | null;
  summary: string;
  status: string;
  project: { id: string; name: string } | null;
  raisedBy: Person;
  raisedAt: string;
  screenshotUrl: string | null;
  raisedFiles: ProofFile[];
  resolved: { by: Person; at: string; note: string | null; proof: ProofFile[] } | null;
};
export type ProofKind = 'sent' | 'issues';

export const PROOF_LOG_KEY = ['proof-log'] as const;
export const useProofLog = (kind: ProofKind, q: string, page: number) =>
  useQuery({
    queryKey: [...PROOF_LOG_KEY, kind, q, page],
    queryFn: async () => {
      const r = await api.requestFull<{ kind: ProofKind; items: unknown[] }, PageMeta>(`/work/proof-log?kind=${kind}&page=${page}&limit=20${q ? `&q=${encodeURIComponent(q)}` : ''}`);
      return { kind: r.data.kind, items: r.data.items, meta: r.meta };
    },
    placeholderData: keepPreviousData,
  });
