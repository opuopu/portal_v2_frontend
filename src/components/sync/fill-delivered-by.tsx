'use client';

import { useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { errorText } from '@/lib/org/org';
import { SettingRow } from '@/components/account/account-view';
import type { SyncStatus } from '@/lib/sync/types';

/** ADR 0151: the switch for writing the portal team into empty Delivered By cells, and why writing fails when it does. */
export function FillDeliveredBy({ status }: { status: SyncStatus | undefined }) {
  const qc = useQueryClient();
  const save = useMutation({
    mutationFn: (on: boolean) => api.request<{ on: boolean }>('/sync/fill-delivered-by', { method: 'PUT', body: { on } }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['sync', 'status'] }),
  });
  const fill = status?.fillDeliveredBy;
  if (!fill) return null;
  return (
    <div className="space-y-2">
      <div className="rounded-xl bg-paper shadow-card">
        <SettingRow
          id="fill-delivered-by"
          label="Fill empty Delivered By from the portal"
          hint="When an order has a team in the portal and its Delivered By cell is empty, the sync writes the team's option from the sheet's list. Filled cells are never changed."
          checked={save.isPending ? !!save.variables : fill.on}
          disabled={save.isPending}
          onChange={(on) => save.mutate(on)}
        />
      </div>
      {fill.problem && (
        <p role="alert" className="text-sm text-late-text">
          {fill.problem}
        </p>
      )}
      {save.isError && (
        <p role="alert" className="text-sm text-late-text">
          {errorText(save.error)}
        </p>
      )}
    </div>
  );
}
