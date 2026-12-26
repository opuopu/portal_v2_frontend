'use client';

import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Download, Plus, Send, Trash2 } from 'lucide-react';
import { Pager } from '@/components/pager';
import { Button } from '@/components/ui/button';
import { Select } from '@/components/ui/controls';
import { Dialog } from '@/components/ui/dialog';
import { Chip } from '@/components/ui/display';
import { Input } from '@/components/ui/input';
import { DateRangeFilter } from '@/components/work/project-date-filters';
import { PageError, PageLoading } from '@/components/flow/admin/states';
import { useToast } from '@/components/flow/admin/toast';
import { Box, EmptyState, PageHead } from '@/components/flow/parts';
import {
  KIND_LABEL,
  money,
  useBdtProfileOptions,
  useBdtUpdatesList,
  useDeleteBdtUpdate,
  type BdtKind,
  type BdtListFilter,
  type BdtListStatus,
  type BdtUpdate,
} from '@/lib/bdt-updates/api';
import { homePath, useFlowRole } from '@/lib/flow/role';
import { errorText } from '@/lib/org/org';
import { openAttachment } from '@/lib/update-sheet/files';
import { niceWhen } from '@/lib/when';
import { SendUpdateForm, UpdateStatusChip } from './send-update';

// ADR 0124: the one Updates list. The Super Admin and every BDT member see every update; BDT adds new ones here.
// `scope` is 'all' today. A later 'holder' scope (Sales seeing the updates of the profiles they hold) reuses this table.

export type UpdatesScope = 'all';

const SEARCH_MS = 300;
const STATUS_OPTIONS: { value: BdtListStatus; label: string }[] = [
  { value: 'ALL', label: 'All statuses' },
  { value: 'WIP', label: 'WIP' },
  { value: 'SENT', label: 'Sent' },
  { value: 'DELIVERED', label: 'Delivered' },
];

const isFiltered = (f: BdtListFilter) => !!(f.q || f.profileId || f.from || f.to || f.kind || (f.status && f.status !== 'ALL'));

function Filters({ filter, onChange }: { filter: BdtListFilter; onChange: (patch: BdtListFilter) => void }) {
  const profiles = useBdtProfileOptions();
  const current = filter.q ?? '';
  const [text, setText] = useState(current);
  useEffect(() => {
    const next = text.trim();
    if (next === current) return;
    const t = setTimeout(() => onChange({ q: next || undefined }), SEARCH_MS);
    return () => clearTimeout(t);
  }, [text, current, onChange]);
  return (
    <div className="mb-4 flex flex-wrap items-center gap-3">
      <DateRangeFilter from={filter.from ?? ''} to={filter.to ?? ''} onChange={(from, to) => onChange({ from: from || undefined, to: to || undefined })} />
      <Input
        type="search"
        aria-label="Search client, Order ID or message"
        placeholder="Search client, Order ID or message"
        maxLength={100}
        className="w-72 max-w-full"
        value={text}
        onChange={(e) => setText(e.target.value)}
      />
      <Select aria-label="Filter by profile" className="w-52 max-w-full" value={filter.profileId ?? ''} onChange={(e) => onChange({ profileId: e.target.value || undefined })}>
        <option value="">All profiles</option>
        {(profiles.data ?? []).map((p) => (
          <option key={p.id} value={p.id}>
            {p.name}
          </option>
        ))}
      </Select>
      <Select aria-label="Filter by status" className="w-40 max-w-full" value={filter.status ?? 'ALL'} onChange={(e) => onChange({ status: e.target.value as BdtListStatus })}>
        {STATUS_OPTIONS.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </Select>
      <Select
        aria-label="Filter by kind"
        className="w-36 max-w-full"
        value={filter.kind ?? ''}
        onChange={(e) => onChange({ kind: (e.target.value || undefined) as BdtKind | undefined })}
      >
        <option value="">All kinds</option>
        <option value="UPDATE">Update</option>
        <option value="DELIVERY">Delivery</option>
      </Select>
      {isFiltered(filter) && (
        <button
          type="button"
          className="f-link text-sm"
          onClick={() => {
            setText('');
            onChange({ q: undefined, profileId: undefined, from: undefined, to: undefined, kind: undefined, status: 'ALL' });
          }}
        >
          Clear filters
        </button>
      )}
    </div>
  );
}

function Fact({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-ink-2">{label}</dt>
      <dd className="text-sm font-medium [overflow-wrap:anywhere]">{children}</dd>
    </div>
  );
}

/** One update: the message, its file and, once done, the proof. */
export function UpdateDetail({ u, onClose }: { u: BdtUpdate; onClose: () => void }) {
  return (
    <Dialog wide title={`${KIND_LABEL[u.kind]} for ${u.clientName}`} subtitle={`${u.profile.name} · ${u.orderRef}`} onClose={onClose}>
      <div className="grid gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <Chip tone={u.kind === 'DELIVERY' ? 'new' : 'neutral'}>{KIND_LABEL[u.kind]}</Chip>
          <UpdateStatusChip status={u.status} kind={u.kind} />
          <span className="ml-auto text-xs text-ink-2">{niceWhen(u.createdAt)}</span>
        </div>
        <dl className="grid grid-cols-2 gap-3 rounded-lg border border-line p-3 min-[700px]:grid-cols-4">
          <Fact label="Amount">{money(u.amount) || '—'}</Fact>
          <Fact label="Sent by">{u.from.name}</Fact>
          <Fact label="To">{u.to.name}</Fact>
          <Fact label="Team">{u.team ?? '—'}</Fact>
        </dl>
        <div className="rounded-lg border border-line p-3">
          <p className="text-sm whitespace-pre-wrap [overflow-wrap:anywhere]">{u.message}</p>
          {u.file && (
            <Button type="button" variant="outline" size="sm" className="mt-3" onClick={() => void openAttachment(u.file!.key)}>
              <Download aria-hidden className="h-4 w-4" />
              {u.file.name}
            </Button>
          )}
        </div>
        {u.status === 'SENT' ? (
          <div className="flex flex-wrap items-center gap-2 rounded-lg border border-line p-3">
            <span className="text-sm font-medium text-pine">{u.kind === 'DELIVERY' ? 'Delivered to the client' : 'Sent to the client'}</span>
            <span className="text-xs text-ink-2">{[u.sentBy && `by ${u.sentBy.name}`, u.sentAt && niceWhen(u.sentAt), u.proofNote].filter(Boolean).join(' · ')}</span>
            {u.proof && (
              <Button type="button" variant="ghost" size="sm" onClick={() => void openAttachment(u.proof!.key)}>
                Open proof
              </Button>
            )}
          </div>
        ) : (
          <p className="text-sm text-ink-2">{`WIP: waiting for ${u.to.name} to send it to the client.`}</p>
        )}
      </div>
    </Dialog>
  );
}

/** Deleting cannot be undone, so it asks once. */
function DeleteUpdate({ u, onClose, onDone }: { u: BdtUpdate; onClose: () => void; onDone: () => void }) {
  const remove = useDeleteBdtUpdate();
  return (
    <Dialog title="Delete update" subtitle={`${u.clientName} · ${u.orderRef}`} onClose={onClose}>
      <div className="space-y-3">
        <p>The update and its file are deleted for everyone. This can&apos;t be undone.</p>
        {remove.isError && (
          <p role="alert" className="text-sm text-late-text">
            {errorText(remove.error)}
          </p>
        )}
        <div className="flex gap-2">
          <Button type="button" variant="destructive" disabled={remove.isPending} onClick={() => remove.mutate(u.id, { onSuccess: onDone })}>
            {remove.isPending ? 'Deleting…' : 'Delete'}
          </Button>
          <Button type="button" variant="ghost" onClick={onClose}>
            Keep
          </Button>
        </div>
      </div>
    </Dialog>
  );
}

/** The table, filters and paging. */
export function UpdatesList({ scope = 'all' }: { scope?: UpdatesScope }) {
  const toast = useToast();
  const [page, setPage] = useState(1);
  const [filter, setFilter] = useState<BdtListFilter>({ status: 'ALL' });
  const [open, setOpen] = useState<BdtUpdate | null>(null);
  const [deleting, setDeleting] = useState<BdtUpdate | null>(null);
  const [adding, setAdding] = useState(false);
  const q = useBdtUpdatesList(page, filter);
  const change = useCallback((patch: BdtListFilter) => {
    setFilter((f) => ({ ...f, ...patch }));
    setPage(1);
  }, []);
  const rows = q.data?.data ?? [];
  const meta = q.data?.meta;
  const filtered = isFiltered(filter);
  return (
    <>
      <PageHead title="Updates" sub="WIP until Sales sends it to the client with proof; then Sent, or Delivered for a delivery.">
        {scope === 'all' && (
          <Button type="button" onClick={() => setAdding(true)}>
            <Plus aria-hidden className="h-4 w-4" />
            Add new update
          </Button>
        )}
      </PageHead>
      <Box title="All updates" count={meta?.total ?? 0}>
        <Filters filter={filter} onChange={change} />
        {q.isPending ? (
          <PageLoading />
        ) : q.isError && !q.data ? (
          <PageError text="The updates could not be loaded." onRetry={() => void q.refetch()} />
        ) : rows.length === 0 ? (
          <EmptyState icon={Send} title={filtered ? 'No updates found' : 'No updates yet'} text={filtered ? undefined : 'Add a new update and it shows here.'} />
        ) : (
          <div className="f-scroll">
            <table aria-label="Updates" className="f-table">
              <thead>
                <tr>
                  {['Kind', 'Client', 'Profile', 'Order ID', 'Amount', 'Sent by', 'To', 'Added', 'Status'].map((h) => (
                    <th key={h} scope="col">
                      {h}
                    </th>
                  ))}
                  <th scope="col">
                    <span className="sr-only">Delete</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {rows.map((u) => (
                  <tr
                    key={u.id}
                    className="go"
                    onClick={(e) => {
                      if ((e.target as HTMLElement).closest('a, button') || window.getSelection()?.toString()) return;
                      setOpen(u);
                    }}
                  >
                    <td>{KIND_LABEL[u.kind]}</td>
                    <td>
                      <button type="button" className="f-name text-left" onClick={() => setOpen(u)}>
                        {u.clientName}
                      </button>
                    </td>
                    <td>{u.profile.name}</td>
                    <td>{u.orderRef}</td>
                    <td className="whitespace-nowrap">{money(u.amount)}</td>
                    <td>{u.from.name}</td>
                    <td>{u.to.name}</td>
                    <td className="whitespace-nowrap">{niceWhen(u.createdAt)}</td>
                    <td>
                      <UpdateStatusChip status={u.status} kind={u.kind} />
                    </td>
                    <td className="text-right">
                      {u.canDelete && u.status === 'OPEN' && (
                        <button
                          type="button"
                          aria-label={`Delete update ${u.orderRef}`}
                          title="Delete update"
                          onClick={() => setDeleting(u)}
                          className="inline-grid h-9 w-9 place-items-center rounded-md text-late hover:bg-chip-danger-bg focus-visible:outline-[3px] focus-visible:outline-amber"
                        >
                          <Trash2 aria-hidden className="h-[18px] w-[18px]" strokeWidth={1.8} />
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {meta && <Pager meta={meta} onPage={setPage} />}
      </Box>
      {open && <UpdateDetail u={open} onClose={() => setOpen(null)} />}
      {deleting && (
        <DeleteUpdate
          u={deleting}
          onClose={() => setDeleting(null)}
          onDone={() => {
            setDeleting(null);
            toast.show('Update deleted');
          }}
        />
      )}
      {adding && (
        <Dialog wide title="Add new update" onClose={() => setAdding(false)}>
          <SendUpdateForm
            onSent={(u) => {
              setAdding(false);
              toast.show(`Sent to ${u.to.name}`);
            }}
          />
        </Dialog>
      )}
      {toast.node}
    </>
  );
}

/** /bdt: the Super Admin and BDT. Anyone else goes to their own home. */
export function UpdatesPage() {
  const { role, loading } = useFlowRole();
  const router = useRouter();
  const allowed = role === 'SUPER_ADMIN' || role === 'BDT';
  useEffect(() => {
    if (!loading && !allowed) router.replace(homePath(role));
  }, [loading, allowed, role, router]);
  if (loading || !allowed) return <PageLoading />;
  return <UpdatesList />;
}
