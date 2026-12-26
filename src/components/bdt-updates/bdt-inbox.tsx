'use client';

import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, Check, Copy, Download, Inbox } from 'lucide-react';
import { Pager } from '@/components/pager';
import { Button } from '@/components/ui/button';
import { Chip } from '@/components/ui/display';
import { ProofPicker } from '@/components/work/proof-picker';
import { copyText, KIND_LABEL, money, useBdtInbox, useMarkBdtSent, type BdtStatus, type BdtUpdate } from '@/lib/bdt-updates/api';
import { openAttachment } from '@/lib/update-sheet/files';
import { cn } from '@/lib/utils';
import { niceWhen } from '@/lib/when';
import { uploadProof } from '@/lib/work/proof';
import { PageError, PageLoading } from '@/components/flow/admin/states';
import { EmptyState, Tabs } from '@/components/flow/parts';
import { StatusChipBdt } from './send-update';

// ADR 0123: the holder side of BDT's Send update, inside Messages under the BDT filter. To send, then Mark sent with proof.

/** The left column under the BDT filter: To send and Sent, one row per update. */
export function BdtUpdateList({
  selectedId,
  wantId = null,
  onSelect,
}: {
  selectedId: string | null;
  /** From a notification link: opens this one once it is listed. */
  wantId?: string | null;
  onSelect: (u: BdtUpdate) => void;
}) {
  const [status, setStatus] = useState<BdtStatus>('OPEN');
  const [page, setPage] = useState(1);
  const list = useBdtInbox(status, page);
  const data = list.data?.data;
  const rows = data ?? [];
  const meta = list.data?.meta ?? null;
  const counts = meta?.counts;
  const asked = useRef(false);
  useEffect(() => {
    if (asked.current || !wantId || selectedId) return;
    const hit = data?.find((r) => r.id === wantId);
    if (hit) {
      asked.current = true;
      onSelect(hit);
    }
  }, [wantId, selectedId, data, onSelect]);
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="shrink-0 px-3.5 pt-1">
        <Tabs
          label="BDT updates"
          value={status}
          onChange={(s) => {
            setStatus(s);
            setPage(1);
          }}
          options={[
            { value: 'OPEN', label: 'To send', count: counts?.open },
            { value: 'SENT', label: 'Sent', count: counts?.sent },
          ]}
        />
      </div>
      <div aria-busy={list.isPlaceholderData} className={cn('min-h-0 flex-1 overflow-y-auto', list.isPlaceholderData && 'opacity-60')}>
        {list.isPending ? (
          <PageLoading />
        ) : list.isError && !list.data ? (
          <PageError text="The BDT updates could not be loaded." onRetry={() => void list.refetch()} />
        ) : rows.length === 0 ? (
          <EmptyState icon={Inbox} title={status === 'OPEN' ? 'Nothing to send' : 'Nothing sent yet'} text={status === 'OPEN' ? 'New updates from BDT show here.' : undefined} />
        ) : (
          <ul aria-label="BDT updates">
            {rows.map((u) => {
              const open = u.id === selectedId;
              return (
                <li key={u.id} className="border-b border-line last:border-b-0">
                  <button
                    type="button"
                    aria-current={open ? 'true' : undefined}
                    onClick={() => onSelect(u)}
                    className={cn(
                      'flex w-full items-start gap-3 border-l-[3px] px-3.5 py-3 text-left focus-visible:outline-[3px] focus-visible:-outline-offset-[3px] focus-visible:outline-amber',
                      open ? 'border-accent-bar bg-subtle' : 'border-transparent hover:bg-subtle',
                    )}
                  >
                    <span className="min-w-0 flex-1">
                      <span className="flex items-baseline justify-between gap-2">
                        <b className="min-w-0 truncate font-semibold">{u.clientName}</b>
                        <span className="shrink-0 text-[12px] whitespace-nowrap text-ink-2">{niceWhen(u.status === 'SENT' ? (u.sentAt ?? u.createdAt) : u.createdAt)}</span>
                      </span>
                      <small className="f-small block truncate">{[KIND_LABEL[u.kind], u.profile.name, u.orderRef].join(' · ')}</small>
                      <span className="block truncate text-sm text-ink-2">{`${u.from.name} (BDT): ${u.message}`}</span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
      {meta && meta.totalPage > 1 && (
        <div className="shrink-0 border-t border-line px-3.5">
          <Pager compact meta={meta} onPage={setPage} />
        </div>
      )}
    </div>
  );
}

function Fact({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-ink-2">{label}</dt>
      <dd className="truncate text-sm font-medium">{children}</dd>
    </div>
  );
}

/** Mark sent: one proof file (required) and a note, then Save. */
function MarkSent({ id, onDone }: { id: string; onDone: (u: BdtUpdate) => void }) {
  const [open, setOpen] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const mark = useMarkBdtSent();
  const save = async () => {
    if (!file) return setError('Add a screenshot or PDF as proof.');
    setBusy(true);
    setError(null);
    try {
      const proof = await uploadProof(file, 'BDT_UPDATE_FILE');
      onDone(await mark.mutateAsync({ id, proof, note: note.trim() || undefined }));
    } catch (e) {
      setError(e instanceof Error && e.message ? e.message : "Couldn't save. Try again.");
    } finally {
      setBusy(false);
    }
  };
  if (!open)
    return (
      <Button type="button" onClick={() => setOpen(true)}>
        <Check aria-hidden className="h-4 w-4" />
        Mark sent
      </Button>
    );
  return (
    <div role="group" aria-label="Proof of sending" className="w-full max-w-[460px] rounded-lg border border-line bg-paper p-3">
      <ProofPicker file={file} onChange={setFile} />
      <label className="mt-2 grid gap-1 text-sm font-medium">
        Note (optional)
        <input
          maxLength={1000}
          value={note}
          onChange={(e) => setNote(e.target.value)}
          className="h-[38px] rounded-md border border-line bg-paper px-3 text-sm font-normal focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-accent-bar/35"
        />
      </label>
      {error && (
        <p role="alert" className="mt-1.5 text-xs text-late">
          {error}
        </p>
      )}
      <div className="mt-2 flex justify-end gap-1.5">
        <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={() => setOpen(false)}>
          Cancel
        </Button>
        <Button type="button" size="sm" disabled={busy || !file} onClick={() => void save()}>
          {busy ? 'Saving…' : 'Save'}
        </Button>
      </div>
    </div>
  );
}

/** The right side: everything about one update, Copy message, the file, and Mark sent. */
export function BdtUpdateDetail({ update, onBack }: { update: BdtUpdate; /** Small screens: back to the list. */ onBack?: () => void }) {
  const [u, setU] = useState(update);
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(copyText(u));
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  };
  return (
    <article aria-label={`BDT ${KIND_LABEL[u.kind].toLowerCase()} for ${u.clientName}`} className="h-full overflow-y-auto p-5">
      {onBack && (
        <button type="button" onClick={onBack} className="mb-3 inline-flex items-center gap-1 text-sm font-medium text-link min-[1100px]:hidden">
          <ArrowLeft aria-hidden className="h-4 w-4" />
          Back to updates
        </button>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <Chip tone={u.kind === 'DELIVERY' ? 'new' : 'neutral'}>{KIND_LABEL[u.kind]}</Chip>
        <StatusChipBdt status={u.status} />
        <span className="ml-auto text-xs text-ink-2">{niceWhen(u.createdAt)}</span>
      </div>
      <h2 className="mt-2 text-xl font-semibold [overflow-wrap:anywhere]">{u.clientName}</h2>
      <dl className="mt-3 grid grid-cols-2 gap-3 rounded-lg border border-line bg-paper p-3 min-[700px]:grid-cols-4">
        <Fact label="Profile">{u.profile.name}</Fact>
        <Fact label="Order ID">{u.orderRef}</Fact>
        <Fact label="Amount">{money(u.amount) || '—'}</Fact>
        <Fact label="From">{`${u.from.name} (BDT)`}</Fact>
      </dl>
      <div className="mt-3 rounded-lg border border-line bg-paper p-3">
        <p className="text-sm whitespace-pre-wrap [overflow-wrap:anywhere]">{u.message}</p>
        <div className="mt-3 flex flex-wrap gap-2">
          <Button type="button" variant="outline" size="sm" onClick={() => void copy()}>
            <Copy aria-hidden className="h-4 w-4" />
            {copied ? 'Copied' : 'Copy message'}
          </Button>
          {u.file && (
            <Button type="button" variant="outline" size="sm" onClick={() => void openAttachment(u.file!.key)}>
              <Download aria-hidden className="h-4 w-4" />
              {u.file.name}
            </Button>
          )}
        </div>
      </div>
      <div className="mt-4 flex flex-wrap items-center gap-2">
        {u.status === 'SENT' ? (
          <>
            <p role="status" className="text-sm font-medium text-pine">
              Sent · proof added
            </p>
            <span className="text-xs text-ink-2">{[u.sentBy && `by ${u.sentBy.name}`, u.sentAt && niceWhen(u.sentAt), u.proofNote].filter(Boolean).join(' · ')}</span>
            {u.proof && (
              <Button type="button" variant="ghost" size="sm" onClick={() => void openAttachment(u.proof!.key)}>
                Open proof
              </Button>
            )}
          </>
        ) : (
          <MarkSent id={u.id} onDone={setU} />
        )}
      </div>
    </article>
  );
}
