'use client';

import { useEffect, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ChevronRight, RefreshCw, Search } from 'lucide-react';
import { api, ApiError } from '@/lib/api';
import { Dialog } from '@/components/ui/dialog';
import { Button, buttonVariants } from '@/components/ui/button';
import { Avatar } from '@/components/ui/display';
import { cn } from '@/lib/utils';
import type { SyncStatus } from '@/lib/sync/types';
import {
  KAM_TEXT,
  blockedText,
  createdText,
  orderLines,
  statusDoneText,
  statusLabel,
  type KamAddOrder,
  type KamImportCreate,
  type KamImportRow,
  type KamImportSearch,
  type SyncStatusNowResult,
} from '@/lib/work/kam-import';

// ADR 0058: Sales imports a project from the current month's KAM tab; the status sync only changes status.

/** The API's own message (422, 409, 503, 429), or a plain fallback. */
const apiText = (e: unknown) => (e instanceof ApiError && e.status !== 0 && e.message ? e.message : "Couldn't reach the server. Try again.");

/**
 * Add order to project: the server's own sentence for the answers it words for people (403 other team, 404 row
 * gone, 409 already in the portal, 422 fill the sheet first, 429, 503); anything else gets a plain line.
 */
const addOrderText = (e: unknown) => (e instanceof ApiError && [403, 404, 409, 422, 429, 503].includes(e.status) && e.message ? e.message : KAM_TEXT.addOrderFailed);

export const SYNC_STATUS_QUERY_KEY = ['sync', 'status'] as const;

/** One Client User ID + Profile group: who it is, the threads it has, and one button for what is new in the sheet. */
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
  const known = !!row.existing;
  const news = known ? (row.newOrders ?? []) : [];
  const mayAdd = news.length > 0 && canAddOrder && !!onAddOrder;
  // What the sheet still needs, until the server has answered. A client with a thread is held up only by its new order.
  const missing = known ? (mayAdd ? (news.find((o) => o.missing.length > 0)?.missing ?? []) : []) : row.missing;
  const problem = error || (missing.length > 0 ? blockedText(missing) : '');
  // ADR 0127: a profile the portal does not have yet is added with the thread.
  const newProfile = !known && !row.profileKnown && !problem;
  const canCreate = !busy && row.missing.length === 0;
  // Two threads without a team look the same, so those carry their order number.
  const teamless = row.threads.filter((t) => !t.team).length;
  return (
    <li aria-label={`${row.profileName} card`} className="py-5 first:pt-0 last:pb-0">
      <div className="flex items-center gap-3">
        <Avatar name={row.clientUserId} />
        <div className="min-w-0">
          <p className="font-semibold text-ink [overflow-wrap:anywhere]">{row.clientUserId}</p>
          <p className="text-sm text-ink-2 [overflow-wrap:anywhere]">{row.profileName}</p>
        </div>
        <p aria-label="Order numbers" title={row.orderNumbers.join(', ')} className="ml-auto max-w-[45%] shrink-0 text-right text-sm text-ink-2">
          {orderLines(row.orderNumbers).map((n) => (
            <span key={n} className="block truncate">
              {n}
            </span>
          ))}
        </p>
      </div>
      {row.threads.length > 0 && (
        <>
          <p className="mt-5 mb-2 text-sm font-medium text-ink-2">Threads</p>
          <ul aria-label="Threads" className="divide-y divide-[var(--row-line)] overflow-hidden rounded-xl border border-line">
            {row.threads.map((t) => (
              <li key={t.id}>
                <button
                  type="button"
                  onClick={() => onOpen(t.id, t.name)}
                  className="flex min-h-[52px] w-full items-center gap-3 px-4 text-left font-medium text-ink hover:bg-subtle focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-accent-bar/35 focus-visible:ring-inset"
                >
                  {t.team ? <span className="min-w-0 truncate">{t.team}</span> : <span className="f-chip Y">{KAM_TEXT.needsTeam}</span>}
                  {!t.team && teamless > 1 && t.orderNumber && <span className="min-w-0 truncate text-sm font-normal text-ink-2">{t.orderNumber}</span>}
                  <span className="ml-auto flex shrink-0 items-center gap-1 text-sm text-link">
                    Open
                    <ChevronRight aria-hidden className="h-4 w-4" />
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
      {newProfile && <p className="mt-4 text-sm text-ink-2">{KAM_TEXT.profileNew}</p>}
      {problem && (
        <p role="alert" className="mt-4 text-sm text-chip-danger-ink">
          {problem}
        </p>
      )}
      {!known || mayAdd ? (
        <Button type="button" className="mt-5 h-12 w-full text-base" disabled={known ? busy : !canCreate} onClick={known ? onAddOrder : onCreate}>
          {busy ? 'Creating…' : KAM_TEXT.create}
        </Button>
      ) : (
        news.length === 0 && <p className="mt-5 text-center text-sm text-ink-2">{KAM_TEXT.nothingNew}</p>
      )}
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
        // Someone else made it first: read it again, now with its thread.
        await search();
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
    <Dialog title="New order" onClose={onClose}>
      <form onSubmit={(e) => void search(e)} className="relative" noValidate>
        <Search aria-hidden className="pointer-events-none absolute top-1/2 left-4 h-[18px] w-[18px] -translate-y-1/2 text-ink-2" />
        <input
          id="kam-client"
          aria-label={KAM_TEXT.searchLabel}
          className="h-12 w-full rounded-[10px] border border-input bg-background pr-24 pl-11 text-base text-ink placeholder:text-ink-2 focus-visible:border-brand focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-accent-bar/35"
          placeholder={KAM_TEXT.searchPlaceholder}
          autoComplete="off"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <button
          type="submit"
          disabled={searching || !query.trim()}
          className="absolute top-[5px] right-[5px] h-[38px] rounded-md bg-mint px-4 text-sm font-medium text-pine hover:bg-done-tint focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-accent-bar/35 disabled:opacity-60"
        >
          {KAM_TEXT.searchButton}
        </button>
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
      {rows && rows.length === 0 && !notHeld && <p className="mt-5 text-center text-sm text-ink-2">{KAM_TEXT.noMatch}</p>}
      {rows && rows.length > 0 && (
        <ul aria-label="KAM rows" className="mt-5 divide-y divide-[var(--row-line)]">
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
      {onMaintenance && rows && rows.length === 0 && (
        <button type="button" onClick={onMaintenance} className="mx-auto mt-1 flex min-h-10 items-center text-sm font-medium text-link hover:underline">
          Add maintenance project
        </button>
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
