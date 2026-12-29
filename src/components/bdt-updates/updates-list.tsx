'use client';

import { useCallback, useEffect, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { Download, ExternalLink, Plus, Send, Trash2 } from 'lucide-react';
import { Pager } from '@/components/pager';
import { Button } from '@/components/ui/button';
import { Select } from '@/components/ui/controls';
import { Dialog } from '@/components/ui/dialog';
import { Chip } from '@/components/ui/display';
import { Input } from '@/components/ui/input';
import { DateRangeFilter } from '@/components/work/project-date-filters';
import { ProofPicker } from '@/components/work/proof-picker';
import { PageError, PageLoading } from '@/components/flow/admin/states';
import { useToast } from '@/components/flow/admin/toast';
import { Box, EmptyState, PageHead } from '@/components/flow/parts';
import {
  filesOf,
  KIND_LABEL,
  money,
  useBdtProfileOptions,
  useBdtUpdatesList,
  useDeleteBdtUpdate,
  useMarkBdtSent,
  type BdtFile,
  type BdtLink,
  type BdtKind,
  type BdtListFilter,
  type BdtListStatus,
  type BdtUpdate,
} from '@/lib/bdt-updates/api';
import { homePath, isSales, useFlowRole } from '@/lib/flow/role';
import { errorText } from '@/lib/org/org';
import { openAttachment } from '@/lib/update-sheet/files';
import { niceWhen } from '@/lib/when';
import { uploadProof } from '@/lib/work/proof';
import { SendUpdateForm, UpdateStatusChip } from './send-update';

// ADR 0125: one BDT updates page, the same table for three people.
// - bdt: every update; Send update opens the form in a popup; delete own WIP.
// - sales: the updates of the profiles they hold; the popup marks one sent (or delivered) with a proof file.
// - admin: every update, view only.

export type UpdatesView = 'bdt' | 'sales' | 'admin';

const SEARCH_MS = 300;
const STATUS_OPTIONS: { value: BdtListStatus; label: string }[] = [
  { value: 'ALL', label: 'All statuses' },
  { value: 'WIP', label: 'WIP' },
  { value: 'SENT', label: 'Sent' },
  { value: 'DELIVERED', label: 'Delivered' },
];
const LEAD: Record<UpdatesView, string> = {
  sales: 'Updates for the profiles you hold. Send it to the client, then mark it.',
  admin: 'Every update BDT sent and where it stands.',
  bdt: 'Every update BDT sent and where it stands. You can delete your own while it is WIP.',
};
const COLUMNS = ['Kind', 'Client', 'Profile', 'Order ID', 'Amount', 'Sent by', 'Added'];

const isFiltered = (f: BdtListFilter) => !!(f.q || f.profileId || f.from || f.to || f.kind || (f.status && f.status !== 'ALL'));
const markLabel = (kind: BdtKind) => (kind === 'DELIVERY' ? 'Mark delivered' : 'Mark sent');

function Filters({ filter, onChange, profiles: withProfiles }: { filter: BdtListFilter; onChange: (patch: BdtListFilter) => void; profiles: boolean }) {
  const profiles = useBdtProfileOptions({ enabled: withProfiles });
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
      <Input
        type="search"
        aria-label="Search client, Order ID or message"
        placeholder="Search client, Order ID or message"
        maxLength={100}
        className="w-72 max-w-full"
        value={text}
        onChange={(e) => setText(e.target.value)}
      />
      <Select aria-label="Filter by status" className="w-40 max-w-full" value={filter.status ?? 'ALL'} onChange={(e) => onChange({ status: e.target.value as BdtListStatus })}>
        {STATUS_OPTIONS.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </Select>
      {withProfiles && (
        <Select aria-label="Filter by profile" className="w-52 max-w-full" value={filter.profileId ?? ''} onChange={(e) => onChange({ profileId: e.target.value || undefined })}>
          <option value="">All profiles</option>
          {(profiles.data ?? []).map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </Select>
      )}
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
      <DateRangeFilter from={filter.from ?? ''} to={filter.to ?? ''} onChange={(from, to) => onChange({ from: from || undefined, to: to || undefined })} />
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

function KindChip({ kind }: { kind: BdtKind }) {
  return <Chip tone={kind === 'DELIVERY' ? 'new' : 'neutral'}>{KIND_LABEL[kind]}</Chip>;
}

/** One file: its name and a download icon. */
function FileRow({ f }: { f: BdtFile }) {
  return (
    <li className="flex min-h-11 items-center justify-between gap-3 rounded-lg border border-line px-3">
      <span className="min-w-0 truncate text-sm">{f.name}</span>
      <button
        type="button"
        aria-label={`Download ${f.name}`}
        title="Download"
        onClick={() => void openAttachment(f.key)}
        className="inline-grid h-9 w-9 shrink-0 place-items-center rounded-md text-pine hover:bg-subtle focus-visible:outline-[3px] focus-visible:outline-amber"
      >
        <Download aria-hidden className="h-5 w-5" strokeWidth={1.8} />
      </button>
    </li>
  );
}

/** ADR 0133: one titled link; opens in a new tab. */
function LinkRow({ l }: { l: BdtLink }) {
  return (
    <li className="flex min-h-11 items-center justify-between gap-3 rounded-lg border border-line px-3">
      <span className="min-w-0 truncate text-sm">{l.title}</span>
      <a
        href={l.url}
        target="_blank"
        rel="noopener noreferrer"
        aria-label={`Open ${l.title}`}
        title={l.url}
        className="inline-grid h-9 w-9 shrink-0 place-items-center rounded-md text-pine hover:bg-subtle focus-visible:outline-[3px] focus-visible:outline-amber"
      >
        <ExternalLink aria-hidden className="h-5 w-5" strokeWidth={1.8} />
      </a>
    </li>
  );
}

/** The light grey log: who sent it to whom, then who marked it, with the proof. */
function UpdateLog({ u }: { u: BdtUpdate }) {
  const done = u.kind === 'DELIVERY' ? 'Marked delivered' : 'Marked sent';
  return (
    <ol aria-label="Log" className="ml-1 grid gap-2 border-l border-line pl-3.5 text-xs font-normal text-ink-3">
      <li className="relative flex gap-2.5">
        <span aria-hidden className="absolute top-[5px] -left-[18px] h-[7px] w-[7px] rounded-full bg-line" />
        <span className="min-w-0 flex-1">{`${KIND_LABEL[u.kind]} sent by ${u.from.name} (BDT) to ${u.to.name}`}</span>
        <span className="shrink-0 whitespace-nowrap">{niceWhen(u.createdAt)}</span>
      </li>
      {u.status === 'SENT' && (
        <li className="relative flex gap-2.5">
          <span aria-hidden className="absolute top-[5px] -left-[18px] h-[7px] w-[7px] rounded-full bg-line" />
          <span className="min-w-0 flex-1">
            {`${done} by ${u.sentBy?.name ?? 'someone'}`}
            {u.proof && (
              <>
                {' · proof: '}
                <button type="button" aria-label={`Download proof ${u.proof.name}`} className="underline hover:text-ink" onClick={() => void openAttachment(u.proof!.key)}>
                  {u.proof.name}
                </button>
              </>
            )}
            {u.proofNote && ` · ${u.proofNote}`}
          </span>
          {u.sentAt && <span className="shrink-0 whitespace-nowrap">{niceWhen(u.sentAt)}</span>}
        </li>
      )}
    </ol>
  );
}

/** The proof step: one image or PDF, then the mark button. */
function ProofStep({ u, onBack, onDone }: { u: BdtUpdate; onBack: () => void; onDone: (u: BdtUpdate) => void }) {
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const mark = useMarkBdtSent();
  const save = async () => {
    if (!file) return setError('Add a screenshot or PDF as proof.');
    setBusy(true);
    setError(null);
    try {
      const proof = await uploadProof(file, 'BDT_UPDATE_FILE');
      onDone(await mark.mutateAsync({ id: u.id, proof }));
    } catch (e) {
      setError(e instanceof Error && e.message ? e.message : "Couldn't save. Try again.");
    } finally {
      setBusy(false);
    }
  };
  return (
    <div role="group" aria-label="Proof" className="grid gap-3.5">
      <p className="text-[13px] text-ink-2">{[u.clientName, u.orderRef, KIND_LABEL[u.kind]].filter(Boolean).join(' · ')}</p>
      <p className="text-sm">Add a screenshot that it reached the client.</p>
      <ProofPicker file={file} onChange={setFile} />
      {error && (
        <p role="alert" className="text-sm text-late">
          {error}
        </p>
      )}
      <div className="flex justify-end gap-2">
        <Button type="button" variant="outline" disabled={busy} onClick={onBack}>
          Back
        </Button>
        <Button type="button" disabled={busy || !file} onClick={() => void save()}>
          {busy ? 'Saving…' : markLabel(u.kind)}
        </Button>
      </div>
    </div>
  );
}

/** ADR 0125: the popup of one update. The holder marks it from here; BDT and the Super Admin only look. */
export function UpdatePopup({ u: first, view, onClose }: { u: BdtUpdate; view: UpdatesView; onClose: () => void }) {
  const [u, setU] = useState(first);
  const [proof, setProof] = useState(false);
  const canMark = view === 'sales' && u.status === 'OPEN';
  const files = filesOf(u);
  return (
    <Dialog title={proof ? markLabel(u.kind) : u.clientName} onClose={onClose}>
      {proof ? (
        <ProofStep
          u={u}
          onBack={() => setProof(false)}
          onDone={(next) => {
            setU(next);
            setProof(false);
          }}
        />
      ) : (
        <div className="grid gap-3.5">
          <p className="text-[13px] text-ink-2 [overflow-wrap:anywhere]">{[KIND_LABEL[u.kind], u.profile.name, u.orderRef, money(u.amount), `from ${u.from.name}`].filter(Boolean).join(' · ')}</p>
          <p className="rounded-lg bg-surface p-3 text-sm leading-relaxed whitespace-pre-wrap [overflow-wrap:anywhere]">{u.message}</p>
          {files.length > 0 && (
            <div className="grid gap-1.5">
              <span className="text-xs text-ink-2">Files</span>
              <ul aria-label="Files" className="grid gap-1.5">
                {files.map((f) => (
                  <FileRow key={f.key} f={f} />
                ))}
              </ul>
            </div>
          )}
          {(u.links ?? []).length > 0 && (
            <div className="grid gap-1.5">
              <span className="text-xs text-ink-2">Links</span>
              <ul aria-label="Links" className="grid gap-1.5">
                {(u.links ?? []).map((l, i) => (
                  <LinkRow key={`${i}-${l.url}`} l={l} />
                ))}
              </ul>
            </div>
          )}
          <UpdateLog u={u} />
          <div className="flex flex-wrap items-center gap-2.5">
            <UpdateStatusChip status={u.status} kind={u.kind} />
            {u.status === 'OPEN' && <span className="min-w-0 flex-1 text-[13px] text-ink-2">{view === 'sales' ? 'Send it to the client first, then mark it.' : `Waiting for ${u.to.name} to send it.`}</span>}
            {canMark && (
              <Button type="button" className="ml-auto" onClick={() => setProof(true)}>
                {markLabel(u.kind)}
              </Button>
            )}
          </div>
        </div>
      )}
    </Dialog>
  );
}

/** Deleting cannot be undone, so it asks once. */
function DeleteUpdate({ u, onClose, onDone }: { u: BdtUpdate; onClose: () => void; onDone: () => void }) {
  const remove = useDeleteBdtUpdate();
  return (
    <Dialog title="Delete update" subtitle={[u.clientName, u.orderRef].filter(Boolean).join(' · ')} onClose={onClose}>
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

/** The table, filters, paging and the popups. `?update=` (from a notification) opens that update once it is listed. */
export function UpdatesList({ view }: { view: UpdatesView }) {
  const toast = useToast();
  const params = useSearchParams();
  const wantId = params?.get('update') || null;
  const [page, setPage] = useState(1);
  const [filter, setFilter] = useState<BdtListFilter>({ status: 'ALL' });
  const [open, setOpen] = useState<BdtUpdate | null>(null);
  const [linkClosed, setLinkClosed] = useState(false);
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
  const linked = !linkClosed && wantId ? (rows.find((r) => r.id === wantId) ?? null) : null;
  const shown = open ?? linked;
  return (
    <>
      <PageHead title="BDT updates" sub={LEAD[view]}>
        {view === 'bdt' && (
          <Button type="button" onClick={() => setAdding(true)}>
            <Plus aria-hidden className="h-4 w-4" />
            Send update
          </Button>
        )}
      </PageHead>
      <Box title={view === 'sales' ? 'Your profiles' : 'All updates'} count={meta?.total ?? 0}>
        <Filters filter={filter} onChange={change} profiles={view !== 'sales'} />
        {q.isPending ? (
          <PageLoading />
        ) : q.isError && !q.data ? (
          <PageError text="The updates could not be loaded." onRetry={() => void q.refetch()} />
        ) : rows.length === 0 ? (
          <EmptyState
            icon={Send}
            title={filtered ? 'No updates found' : 'No updates yet'}
            text={filtered ? undefined : view === 'bdt' ? 'Send an update and it shows here.' : view === 'sales' ? 'Updates from BDT for the profiles you hold show here.' : undefined}
          />
        ) : (
          <div className="f-scroll">
            <table aria-label="BDT updates" className="f-table">
              <thead>
                <tr>
                  {COLUMNS.map((h) => (
                    <th key={h} scope="col">
                      {h}
                    </th>
                  ))}
                  <th scope="col" className="text-right">
                    Status
                  </th>
                </tr>
              </thead>
              <tbody>
                {rows.map((u) => (
                  <tr
                    key={u.id}
                    className="go"
                    tabIndex={0}
                    aria-label={[`${KIND_LABEL[u.kind]} for ${u.clientName}`, u.orderRef].filter(Boolean).join(', ')}
                    onClick={(e) => {
                      if ((e.target as HTMLElement).closest('a, button') || window.getSelection()?.toString()) return;
                      setOpen(u);
                    }}
                    onKeyDown={(e) => {
                      if (e.target !== e.currentTarget || (e.key !== 'Enter' && e.key !== ' ')) return;
                      e.preventDefault();
                      setOpen(u);
                    }}
                  >
                    <td>
                      <KindChip kind={u.kind} />
                    </td>
                    <td className="font-medium">{u.clientName}</td>
                    <td>{u.profile.name}</td>
                    <td>{u.orderRef || <span className="text-ink-3">None</span>}</td>
                    <td className="whitespace-nowrap">{money(u.amount)}</td>
                    <td>{u.from.name}</td>
                    <td className="whitespace-nowrap text-ink-2">{niceWhen(u.createdAt)}</td>
                    <td className="text-right">
                      <span className="inline-flex items-center justify-end gap-2">
                        <UpdateStatusChip status={u.status} kind={u.kind} />
                        {view === 'bdt' && u.canDelete && u.status === 'OPEN' && (
                          <button
                            type="button"
                            aria-label={`Delete update ${u.orderRef || u.clientName}`}
                            title="Delete update"
                            onClick={() => setDeleting(u)}
                            className="inline-grid h-9 w-9 place-items-center rounded-md text-late hover:bg-chip-danger-bg focus-visible:outline-[3px] focus-visible:outline-amber"
                          >
                            <Trash2 aria-hidden className="h-[18px] w-[18px]" strokeWidth={1.8} />
                          </button>
                        )}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {meta && <Pager meta={meta} onPage={setPage} />}
      </Box>
      {shown && (
        <UpdatePopup
          key={shown.id}
          u={shown}
          view={view}
          onClose={() => {
            setOpen(null);
            setLinkClosed(true);
          }}
        />
      )}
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
        <Dialog wide title="Send update" onClose={() => setAdding(false)}>
          <SendUpdateForm
            onCancel={() => setAdding(false)}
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

const viewOf = (role: string, sales: boolean): UpdatesView | null => (role === 'SUPER_ADMIN' ? 'admin' : role === 'BDT' ? 'bdt' : sales ? 'sales' : null);

/** /bdt: the Super Admin, BDT and Sales (ADR 0125). Anyone else goes to their own home. */
export function UpdatesPage() {
  const { role, loading } = useFlowRole();
  const router = useRouter();
  const view = viewOf(role, isSales(role));
  useEffect(() => {
    if (!loading && !view) router.replace(homePath(role));
  }, [loading, view, role, router]);
  if (loading || !view) return <PageLoading />;
  return <UpdatesList view={view} />;
}
