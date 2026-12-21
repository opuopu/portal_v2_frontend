'use client';

import { useEffect, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { RefreshCw } from 'lucide-react';
import { api, ApiError } from '@/lib/api';
import { Dialog } from '@/components/ui/dialog';
import { Button, buttonVariants } from '@/components/ui/button';
import { Chip } from '@/components/ui/display';
import { cn } from '@/lib/utils';
import { isWebUrl } from '@/lib/projects/types';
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
  type KamAddOrder,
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

/**
 * Add order to project: the server's own sentence for the answers it words for people (403 other team, 404 row
 * gone, 409 already in the portal, 422 fill the sheet first, 429, 503); anything else gets a plain line.
 */
const addOrderText = (e: unknown) => (e instanceof ApiError && [403, 404, 409, 422, 429, 503].includes(e.status) && e.message ? e.message : KAM_TEXT.addOrderFailed);

export const SYNC_STATUS_QUERY_KEY = ['sync', 'status'] as const;

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex gap-2 text-sm">
      <dt className="w-36 shrink-0 text-ink-2">{label}</dt>
      <dd className="min-w-0 break-words text-ink">{children}</dd>
    </div>
  );
}

/**
 * One Client User ID + Profile group. Create is off while the row is blocked, exists, or the profile is unknown.
 * T-272: a project that is already in the portal and has a new Order Number in the sheet carries the "New order"
 * mark and, for people who may import (`canAddOrder`: Sales and Super Admin), "Create new thread" (ADR 0106).
 */
export function KamCard({
  row,
  busy,
  error,
  onCreate,
  onOpen,
  canAddOrder = false,
  onAddOrder,
}: {
  row: KamImportRow;
  busy: boolean;
  error: string;
  onCreate: () => void;
  onOpen: (id: string, name: string) => void;
  canAddOrder?: boolean;
  onAddOrder?: () => void;
}) {
  const note = teamNote(row);
  const newOrders = row.existing ? (row.newOrders ?? []) : [];
  const hasNew = newOrders.length > 0;
  const mayAdd = hasNew && canAddOrder && !!onAddOrder;
  // What the new order still needs in the sheet, until the server has answered.
  const waiting = newOrders.find((o) => o.missing.length > 0);
  // A project that exists is not blocked by its first row; only its new order can be.
  const blocked = !row.existing && row.missing.length > 0;
  const canCreate = !row.existing && row.profileKnown && !blocked && !busy;
  return (
    <li aria-label={`${row.profileName} card`} className="rounded-lg bg-paper shadow-card p-3">
      <p className="mb-2 flex flex-wrap items-center gap-2 text-sm font-semibold text-ink">
        {row.name}
        {hasNew && <Chip tone="done">{KAM_TEXT.newOrder}</Chip>}
      </p>
      <dl className="flex flex-col gap-1">
        <Row label="Profile">{row.profileName}</Row>
        <Row label="Total Project Value">{kamMoney(row.totalValueCents)}</Row>
        <Row label="Instruction Sheet">
          {row.instructionUrl && isWebUrl(row.instructionUrl) ? (
            <a href={row.instructionUrl} target="_blank" rel="noopener noreferrer" className="text-brand underline underline-offset-2">
              {row.instructionUrl}
            </a>
          ) : (
            row.instructionUrl || '—'
          )}
        </Row>
        <Row label="Delivered By">
          {row.deliveredBy?.trim() ? row.deliveredBy : '—'}
          {row.teamName ? ` → ${row.teamName}` : ''}
        </Row>
      </dl>
      {hasNew && (
        <p className="mt-2 text-sm text-ink">
          {newOrders.length === 1 ? 'New order' : 'New orders'}: <b>{newOrders.map((o) => o.orderNumber).join(', ')}</b>
        </p>
      )}
      <p className="mt-2 text-xs text-ink-3">
        {sheetRowsText(row.sheetRows)}
        {row.rowCount > 1 && ` · ${severalRowsText(row.rowCount)}`}
      </p>
      {note && (!row.existing || hasNew) && <p className="mt-2 text-sm text-ink-2">{note}</p>}
      {!row.profileKnown && (
        <p role="alert" className="mt-2 text-sm text-chip-danger-ink">
          {KAM_TEXT.profileMissing}
        </p>
      )}
      {blocked && (
        <p role="alert" className="mt-2 text-sm text-chip-danger-ink">
          {blockedText(row.missing)}
        </p>
      )}
      {mayAdd && waiting && !error && (
        <p role="alert" className="mt-2 text-sm text-chip-danger-ink">
          {blockedText(waiting.missing)}
        </p>
      )}
      {error && (
        <p role="alert" className="mt-2 text-sm text-chip-danger-ink">
          {error}
        </p>
      )}
      <div className="mt-3 flex flex-wrap items-center justify-end gap-2">
        {row.existing ? (
          <>
            <span className="text-sm text-ink-2">{KAM_TEXT.exists}</span>
            <span aria-hidden className="text-ink-3">
              ·
            </span>
            <button type="button" onClick={() => onOpen(row.existing!.id, row.existing!.name)} className="text-sm font-semibold text-brand underline underline-offset-2">
              {KAM_TEXT.openProject}
            </button>
            {mayAdd && (
              <button type="button" disabled={busy} onClick={onAddOrder} className={buttonVariants({ size: 'sm' })}>
                {busy ? 'Creating…' : KAM_TEXT.addOrder}
              </button>
            )}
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
  canAddOrder = false,
  onOrderAdded,
  initialQuery = '',
}: {
  /** T-285: opened from a From KAM search result; the cards of this Client User ID load at once. */
  initialQuery?: string;
  onClose: () => void;
  /** Opens a project that is already in the portal. */
  onOpen: (id: string, name: string) => void;
  /** After a create: the toast text and the project, opened by the caller when this person can see it. */
  onCreated: (text: string, project: { id: string; name: string }, visible: boolean) => void;
  /** Sales only: not in KAM, add a maintenance project by hand (ADR 0040). */
  onMaintenance?: () => void;
  /** T-272: this person may add a new order to a project (Sales and Super Admin; not Ops, not a Viewer). */
  canAddOrder?: boolean;
  /** After "Add order to project": the server's toast text and the project. */
  onOrderAdded?: (text: string, project: { id: string; name: string }) => void;
}) {
  const [query, setQuery] = useState(initialQuery);
  const [rows, setRows] = useState<KamImportRow[] | null>(null);
  const [notHeld, setNotHeld] = useState('');
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState('');
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [cardError, setCardError] = useState<Record<string, string>>({});
  const keyOf = (r: KamImportRow) => `${r.clientUserId}\u0000${r.profileName}`;

  const search = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const id = query.trim();
    if (!id || searching) return;
    setSearching(true);
    setSearchError('');
    setCardError({});
    try {
      const r = await api.request<KamImportSearch>(`/work/kam-import?${new URLSearchParams({ clientUserId: id }).toString()}`);
      setRows(r.rows);
      setNotHeld(r.notHeldText || '');
    } catch (err) {
      setRows(null);
      setNotHeld('');
      setSearchError(apiText(err));
    } finally {
      setSearching(false);
    }
  };

  const started = useRef(false);
  useEffect(() => {
    if (started.current || !initialQuery.trim()) return;
    started.current = true;
    void search();
    // Runs once, for the text the dialog was opened with.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const create = async (row: KamImportRow) => {
    const k = keyOf(row);
    setBusyKey(k);
    setCardError((m) => ({ ...m, [k]: '' }));
    try {
      const r = await api.request<KamImportCreate>('/work/kam-import', {
        method: 'POST',
        body: { clientUserId: row.clientUserId, profileName: row.profileName },
      });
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
      onCreated(createdText(r.threads && r.threads > 1 ? row.clientUserId : r.project.name, r.threads), r.project, visible);
    } catch (err) {
      setCardError((m) => ({ ...m, [k]: apiText(err) }));
    } finally {
      setBusyKey(null);
    }
  };

  // ADR 0106: POST /work/kam-import/order. One new order is named; several each get their thread in one go.
  const addOrder = async (row: KamImportRow) => {
    const k = keyOf(row);
    const news = row.newOrders ?? [];
    setBusyKey(k);
    setCardError((m) => ({ ...m, [k]: '' }));
    try {
      const body = {
        clientUserId: row.clientUserId,
        profileName: row.profileName,
        ...(news.length === 1 ? { orderNumber: news[0].orderNumber } : {}),
      };
      const r = await api.request<KamAddOrder>('/work/kam-import/order', {
        method: 'POST',
        body,
      });
      const added = new Set(r.added.map((a) => a.orderNumber));
      setRows((l) =>
        (l ?? []).map((x) =>
          keyOf(x) === k
            ? {
                ...x,
                newOrders: (x.newOrders ?? []).filter((o) => !added.has(o.orderNumber)),
              }
            : x,
        ),
      );
      onOrderAdded?.(r.message, r.project);
    } catch (err) {
      setCardError((m) => ({ ...m, [k]: addOrderText(err) }));
    } finally {
      setBusyKey(null);
    }
  };

  return (
    <Dialog title="Add a new order" subtitle="Find it in the KAM sheet by the client's user ID." onClose={onClose}>
      <form onSubmit={(e) => void search(e)} className="flex items-end gap-2" noValidate>
        <div className="flex min-w-0 flex-1 flex-col gap-1 text-sm text-ink">
          <label htmlFor="kam-client">{KAM_TEXT.searchLabel}</label>
          <input id="kam-client" className={FIELD} placeholder={KAM_TEXT.searchPlaceholder} autoComplete="off" value={query} onChange={(e) => setQuery(e.target.value)} />
        </div>
        <Button type="submit" disabled={searching || !query.trim()}>
          {KAM_TEXT.searchButton}
        </Button>
      </form>
      {searchError && (
        <p role="alert" className="mt-3 text-sm text-chip-danger-ink">
          {searchError}
        </p>
      )}
      {notHeld && (
        <p role="status" className="mt-3 text-sm text-ink">
          {notHeld}
        </p>
      )}
      {rows && rows.length === 0 && !notHeld && <p className="mt-3 text-sm text-ink-2">{KAM_TEXT.noMatch}</p>}
      {rows && rows.length > 0 && (
        <ul aria-label="KAM rows" className="mt-3 flex max-h-[55vh] flex-col gap-2 overflow-y-auto">
          {rows.map((r) => (
            <KamCard
              key={keyOf(r)}
              row={r}
              busy={busyKey === keyOf(r)}
              error={cardError[keyOf(r)] ?? ''}
              onCreate={() => void create(r)}
              onOpen={onOpen}
              canAddOrder={canAddOrder}
              onAddOrder={() => void addOrder(r)}
            />
          ))}
        </ul>
      )}
      {onMaintenance && rows && (
        <p className="mt-3 text-sm text-ink-2">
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
export function SyncStatusNow({ notify, className, compact = false }: { notify: (t: { text: string; error?: boolean }) => void; className?: string; compact?: boolean }) {
  const qc = useQueryClient();
  const status = useQuery({
    queryKey: SYNC_STATUS_QUERY_KEY,
    queryFn: () => api.request<SyncStatus>('/sync/status'),
    retry: false,
    refetchInterval: 60_000,
  });
  const run = useMutation({
    mutationFn: () =>
      api.request<SyncStatusNowResult>('/sync/status-now', {
        method: 'POST',
        body: {},
      }),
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
    <div className={cn('flex flex-wrap items-center text-sm text-ink-2', compact ? 'gap-1.5' : 'gap-2', className)}>
      {!compact && <span>{statusLabel(status.data.lastSyncAt)}</span>}
      <Button
        type="button"
        variant="outline"
        size="sm"
        disabled={run.isPending}
        onClick={() => run.mutate()}
        title={compact ? statusLabel(status.data.lastSyncAt) : undefined}
        className={compact ? 'h-7 gap-1 px-2 text-xs' : undefined}
      >
        <RefreshCw aria-hidden className={cn('h-3.5 w-3.5', run.isPending && 'animate-spin')} />
        {KAM_TEXT.statusButton}
      </Button>
      {/* T-320: next to Import from KAM the time is short; the full line is the button's tooltip. */}
      {compact && <span className="text-xs text-ink-3">{statusLabel(status.data.lastSyncAt).replace('Status last synced: ', 'Last ')}</span>}
    </div>
  );
}
