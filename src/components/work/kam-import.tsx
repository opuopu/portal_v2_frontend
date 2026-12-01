'use client';

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { RefreshCw } from 'lucide-react';
import { api, ApiError } from '@/lib/api';
import { Dialog } from '@/components/ui/dialog';
import { Button, buttonVariants } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import type { SyncStatus } from '@/lib/sync/types';
import {
  KAM_TEXT,
  blockedText,
  createdText,
  kamMoney,
  severalRowsText,
  sheetRowsText,
  statusDoneText,
  statusLabel,
  teamNote,
  type KamImportCreate,
  type KamImportRow,
  type KamImportSearch,
  type SyncStatusNowResult,
} from '@/lib/work/kam-import';

// ADR 0058: Sales imports a project from the current month's KAM tab; the status sync only changes status.

const FIELD =
  'w-full rounded-lg border border-input bg-background px-3 py-2 text-sm text-ink placeholder:text-ink-3 focus-visible:border-brand focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-accent-bar/35';

/** The API's own message (422, 409, 503, 429), or a plain fallback. */
const apiText = (e: unknown) => (e instanceof ApiError && e.status !== 0 && e.message ? e.message : "Couldn't reach the server. Try again.");

export const SYNC_STATUS_QUERY_KEY = ['sync', 'status'] as const;

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex gap-2 text-[13px]">
      <dt className="w-36 shrink-0 text-ink-2">{label}</dt>
      <dd className="min-w-0 break-words text-ink">{children}</dd>
    </div>
  );
}

/** One Client User ID + Profile group. Create is off while the row is blocked, exists, or the profile is unknown. */
export function KamCard({
  row,
  busy,
  error,
  onCreate,
  onOpen,
}: {
  row: KamImportRow;
  busy: boolean;
  error: string;
  onCreate: () => void;
  onOpen: (id: string, name: string) => void;
}) {
  const note = teamNote(row);
  const blocked = row.missing.length > 0;
  const canCreate = !row.existing && row.profileKnown && !blocked && !busy;
  return (
    <li aria-label={`${row.profileName} card`} className="rounded-lg border border-line bg-paper p-3">
      <p className="mb-2 text-[14px] font-semibold text-ink">{row.name}</p>
      <dl className="flex flex-col gap-1">
        <Row label="Profile">{row.profileName}</Row>
        <Row label="Total Project Value">{kamMoney(row.totalValueCents)}</Row>
        <Row label="Instruction Sheet">
          {row.instructionUrl ? (
            <a href={row.instructionUrl} target="_blank" rel="noopener noreferrer" className="text-brand underline underline-offset-2">
              {row.instructionUrl}
            </a>
          ) : (
            '—'
          )}
        </Row>
        <Row label="Delivered By">
          {row.deliveredBy?.trim() ? row.deliveredBy : '—'}
          {row.teamName ? ` → ${row.teamName}` : ''}
        </Row>
      </dl>
      <p className="mt-2 text-[12px] text-ink-3">
        {sheetRowsText(row.sheetRows)}
        {row.rowCount > 1 && ` · ${severalRowsText(row.rowCount)}`}
      </p>
      {note && <p className="mt-2 text-[13px] text-ink-2">{note}</p>}
      {!row.profileKnown && (
        <p role="alert" className="mt-2 text-[13px] text-chip-danger-ink">
          {KAM_TEXT.profileMissing}
        </p>
      )}
      {blocked && (
        <p role="alert" className="mt-2 text-[13px] text-chip-danger-ink">
          {blockedText(row.missing)}
        </p>
      )}
      {error && (
        <p role="alert" className="mt-2 text-[13px] text-chip-danger-ink">
          {error}
        </p>
      )}
      <div className="mt-3 flex items-center justify-end gap-2">
        {row.existing ? (
          <>
            <span className="text-[13px] text-ink-2">{KAM_TEXT.exists}</span>
            <span aria-hidden className="text-ink-3">
              ·
            </span>
            <button type="button" onClick={() => onOpen(row.existing!.id, row.existing!.name)} className="text-[13px] font-semibold text-brand underline underline-offset-2">
              {KAM_TEXT.openProject}
            </button>
          </>
        ) : (
          <button type="button" disabled={!canCreate} onClick={onCreate} className={buttonVariants({ size: 'sm' })}>
            {busy ? 'Creating…' : KAM_TEXT.create}
          </button>
        )}
      </div>
    </li>
  );
}

/** Add project → Import from KAM: search by Client User ID, one card per group, Create. */
export function KamImportDialog({
  onClose,
  onOpen,
  onCreated,
  onMaintenance,
}: {
  onClose: () => void;
  /** Opens a project that is already in the portal. */
  onOpen: (id: string, name: string) => void;
  /** After a create: the toast text and the project, opened by the caller when this person can see it. */
  onCreated: (text: string, project: { id: string; name: string }, visible: boolean) => void;
  /** Sales only: not in KAM, add a maintenance project by hand (ADR 0040). */
  onMaintenance?: () => void;
}) {
  const [query, setQuery] = useState('');
  const [rows, setRows] = useState<KamImportRow[] | null>(null);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState('');
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [cardError, setCardError] = useState<Record<string, string>>({});
  const keyOf = (r: KamImportRow) => `${r.clientUserId}\u0000${r.profileName}`;

  const search = async (e: React.FormEvent) => {
    e.preventDefault();
    const id = query.trim();
    if (!id || searching) return;
    setSearching(true);
    setSearchError('');
    setCardError({});
    try {
      const r = await api.request<KamImportSearch>(`/work/kam-import?${new URLSearchParams({ clientUserId: id }).toString()}`);
      setRows(r.rows);
    } catch (err) {
      setRows(null);
      setSearchError(apiText(err));
    } finally {
      setSearching(false);
    }
  };

  const create = async (row: KamImportRow) => {
    const k = keyOf(row);
    setBusyKey(k);
    setCardError((m) => ({ ...m, [k]: '' }));
    try {
      const r = await api.request<KamImportCreate>('/work/kam-import', { method: 'POST', body: { clientUserId: row.clientUserId, profileName: row.profileName } });
      if (!r.created) {
        // Someone else made it first: show it as already in the portal.
        setRows((l) => (l ?? []).map((x) => (keyOf(x) === k ? { ...x, existing: r.project } : x)));
        return;
      }
      let visible = true;
      try {
        await api.request(`/work/projects/${r.project.id}`);
      } catch {
        visible = false;
      }
      onCreated(createdText(r.project.name), r.project, visible);
    } catch (err) {
      setCardError((m) => ({ ...m, [k]: apiText(err) }));
    } finally {
      setBusyKey(null);
    }
  };

  return (
    <Dialog title={KAM_TEXT.menu} onClose={onClose}>
      <form onSubmit={(e) => void search(e)} className="flex items-end gap-2" noValidate>
        <div className="flex min-w-0 flex-1 flex-col gap-1 text-[14px] text-ink">
          <label htmlFor="kam-client">{KAM_TEXT.searchLabel}</label>
          <input id="kam-client" className={FIELD} placeholder={KAM_TEXT.searchPlaceholder} autoComplete="off" value={query} onChange={(e) => setQuery(e.target.value)} />
        </div>
        <Button type="submit" disabled={searching || !query.trim()}>
          {KAM_TEXT.searchButton}
        </Button>
      </form>
      {searchError && (
        <p role="alert" className="mt-3 text-[13px] text-chip-danger-ink">
          {searchError}
        </p>
      )}
      {rows && rows.length === 0 && <p className="mt-3 text-[13px] text-ink-2">{KAM_TEXT.noMatch}</p>}
      {rows && rows.length > 0 && (
        <ul aria-label="KAM rows" className="mt-3 flex max-h-[55vh] flex-col gap-2 overflow-y-auto">
          {rows.map((r) => (
            <KamCard key={keyOf(r)} row={r} busy={busyKey === keyOf(r)} error={cardError[keyOf(r)] ?? ''} onCreate={() => void create(r)} onOpen={onOpen} />
          ))}
        </ul>
      )}
      {onMaintenance && rows && (
        <p className="mt-3 text-[13px] text-ink-2">
          Not in the KAM sheet?{' '}
          <button type="button" onClick={onMaintenance} className="font-semibold text-ink underline underline-offset-2">
            Add maintenance project
          </button>
        </p>
      )}
    </Dialog>
  );
}

/** "Sync status now" and "Status last synced: 10:42", only for people with canSyncStatus. */
export function SyncStatusNow({ notify, className }: { notify: (t: { text: string; error?: boolean }) => void; className?: string }) {
  const qc = useQueryClient();
  const status = useQuery({ queryKey: SYNC_STATUS_QUERY_KEY, queryFn: () => api.request<SyncStatus>('/sync/status'), retry: false, refetchInterval: 60_000 });
  const run = useMutation({
    mutationFn: () => api.request<SyncStatusNowResult>('/sync/status-now', { method: 'POST', body: {} }),
    onSuccess: (r) => {
      notify({ text: statusDoneText(r.changed) });
      qc.setQueryData<SyncStatus>(SYNC_STATUS_QUERY_KEY, (s) => (s ? { ...s, lastSyncAt: r.syncedAt } : s));
      void qc.invalidateQueries({ queryKey: SYNC_STATUS_QUERY_KEY });
      if (r.changed > 0) for (const k of ['project', 'list', 'open-tab']) void qc.invalidateQueries({ queryKey: ['work', k] });
    },
    onError: (e) => notify({ text: apiText(e), error: true }),
  });
  if (!status.data?.canSyncStatus) return null;
  return (
    <div className={cn('flex flex-wrap items-center gap-2 text-[13px] text-ink-2', className)}>
      <span>{statusLabel(status.data.lastSyncAt)}</span>
      <Button type="button" variant="outline" size="sm" disabled={run.isPending} onClick={() => run.mutate()}>
        <RefreshCw aria-hidden className={cn('h-3.5 w-3.5', run.isPending && 'animate-spin')} />
        {KAM_TEXT.statusButton}
      </Button>
    </div>
  );
}
