'use client';

import { requestListSync } from '@/lib/work/paging';
import { useState } from 'react';
import Link from 'next/link';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { ApiError } from '@/lib/api/client';
import { useAccess } from '@/lib/auth/access';
import { Dialog } from '@/components/ui/dialog';
import { cn } from '@/lib/utils';
import { SYNC_STATUS_KEY, clock, type ProjectView, type Side, type SyncStatus, type TeamChoice } from '@/lib/work/v2';

type Flags = { amountMissing?: boolean; noTeam?: boolean } | null | undefined;

/** Amber chip for Sales when the sheet has no amount; grey chip when no team is set. */
export function ProjectChips({ p, side, className }: { p: Flags; side: Side | null; className?: string }) {
  const amber = !!p?.amountMissing && side === 'SALES';
  const grey = !!p?.noTeam;
  if (!amber && !grey) return null;
  return (
    <span className={cn('flex flex-wrap items-center gap-1', className)}>
      {amber && <span className="rounded-full bg-chip-danger-bg px-2 py-[1px] text-xs font-semibold text-chip-danger-ink">Amount missing in KAM sheet</span>}
      {grey && <span className="rounded-full bg-subtle px-2 py-[1px] text-xs font-semibold text-ink-2">No team assigned yet</span>}
    </span>
  );
}

export const useIsSuperAdmin = () => useAccess().data?.systemRole === 'SUPER_ADMIN';

/** Last good sync, and for Super Admin the time it started failing. */
export function useSyncStatus() {
  return useQuery({ queryKey: SYNC_STATUS_KEY, queryFn: () => api.request<SyncStatus>('/work/sync-status'), retry: false, refetchInterval: 120_000 });
}

/** The words for a failed refresh: the API's own message (429, 403) or a plain fallback. */
export const syncError = (e: unknown) => (e instanceof ApiError && e.status !== 0 && e.message ? e.message : "Couldn't reach the KAM sheet. Showing saved data.");

/** Super Admin only: a thin bar across the app while the KAM sync keeps failing. */
export function KamSyncWarning() {
  const superAdmin = useIsSuperAdmin();
  const q = useQuery({ queryKey: SYNC_STATUS_KEY, queryFn: () => api.request<SyncStatus>('/work/sync-status'), retry: false, refetchInterval: 120_000, enabled: superAdmin });
  if (!superAdmin || !q.data?.failingSince) return null;
  const last = q.data.lastSuccessAt ? ` · last success ${clock(q.data.lastSuccessAt)}` : '';
  return (
    <div role="alert" className="flex flex-wrap items-center justify-center gap-x-3 bg-chip-danger-bg px-4 py-1 text-center text-sm text-chip-danger-ink">
      <span>{`KAM sync failing since ${clock(q.data.failingSince)}${last}`}</span>
      <Link href="/more/sync-log" className="font-semibold underline">
        Sync log
      </Link>
    </div>
  );
}

/** Pick the project's Operation team from the allowed list. */
export function ChangeTeamDialog({
  projectId,
  currentId,
  onClose,
  onDone,
}: {
  projectId: string;
  currentId?: string | null;
  onClose: () => void;
  /** `projectId`: the thread the order is in now (ADR 0106). */
  onDone: (r: { teamId: string; teamName: string; projectId?: string; project: ProjectView | null }) => void;
}) {
  const qc = useQueryClient();
  const choices = useQuery({ queryKey: ['work', 'team-choices'], queryFn: () => api.request<TeamChoice[]>('/work/team-choices') });
  const [pick, setPick] = useState(currentId ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const save = async () => {
    setBusy(true);
    setError('');
    try {
      const r = await api.request<{ teamId: string; teamName: string; projectId?: string; project: ProjectView | null }>(`/work/projects/${projectId}/team`, { method: 'PATCH', body: { teamId: pick } });
      requestListSync();
      onDone(r);
    } catch (e) {
      setError(e instanceof ApiError && e.message ? e.message : "Couldn't save. Try again.");
      setBusy(false);
    }
  };
  return (
    <Dialog title="Change team" onClose={onClose}>
      <label className="flex flex-col gap-1 text-sm text-ink">
        Operation team
        <select aria-label="Team" value={pick} onChange={(e) => setPick(e.target.value)} className="h-10 rounded-lg border border-line bg-paper px-3">
          <option value="">Pick a team</option>
          {(choices.data ?? []).map((t) => (
            <option key={t.id} value={t.id}>
              {t.name}
            </option>
          ))}
        </select>
      </label>
      {error && (
        <p role="alert" className="mt-2 text-sm text-chip-danger-ink">
          {error}
        </p>
      )}
      <div className="mt-4 flex justify-end gap-2">
        <button type="button" onClick={onClose} className="h-11 rounded-md border border-line bg-paper px-4 text-sm">
          Cancel
        </button>
        <button type="button" disabled={busy || !pick || pick === currentId} onClick={() => void save()} className="h-11 rounded-md bg-brand px-4 text-sm font-semibold text-white disabled:opacity-50">
          Save team
        </button>
      </div>
    </Dialog>
  );
}
