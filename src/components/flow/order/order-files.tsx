'use client';

import { useRef, useState } from 'react';
import { Plus, Trash2, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { api, ApiError } from '@/lib/api';
import { useOrderFiles, useRemoveOrderFile, useSaveOrderFile } from '@/lib/flow/api';
import type { OrderFileRow } from '@/lib/flow/types';
import { openAttachment } from '@/lib/update-sheet/files';
import { niceDay } from '@/lib/when';
import { UPLOAD_ACCEPT, prepareFiles } from '@/lib/files/prepare';

// ADR 0132: an order's files are optional. The list opens with one empty row; the round + adds another row,
// each with a title the member types. × cancels a row not saved yet; the bin deletes an added file after a check.

/** The server's own line for a refusal; a short general one for anything else. */
export const sayError = (e: unknown, other = "Couldn't save. Try again."): string => (e instanceof ApiError && e.status >= 400 && e.status < 500 && e.message ? e.message : other);

type Ticket = { url: string; key: string; method?: string; headers: Record<string, string> };

/** Puts a file in storage through a presigned address and returns its key. */
async function uploadOrderFile(file: File): Promise<{ key: string; name: string; contentType: string; size: number }> {
  const contentType = file.type || 'application/octet-stream';
  const ticket = await api.request<Ticket>('/files/upload-url', { method: 'POST', body: { purpose: 'ORDER_FILE', fileName: file.name, contentType, size: file.size } });
  const res = await fetch(ticket.url, { method: ticket.method ?? 'PUT', headers: ticket.headers, body: file });
  if (!res.ok) throw new Error('upload failed');
  return { key: ticket.key, name: file.name, contentType, size: file.size };
}

const ICON = 'grid size-8 flex-none place-items-center rounded-lg text-ink-3 hover:bg-[var(--chip-plain)] hover:text-late disabled:opacity-50';

/** A file already on the order: its title, the link or file, who added it, and the bin. */
function AddedRow({ orderId, row, canAdd }: { orderId: string; row: OrderFileRow; canAdd: boolean }) {
  const remove = useRemoveOrderFile(orderId);
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const file = row.file;
  if (!file) return null;
  const del = async () => {
    setBusy(true);
    setError(null);
    try {
      await remove.mutateAsync(file.id);
    } catch (e) {
      setError(sayError(e, "Couldn't delete. Try again."));
      setBusy(false);
      setAsking(false);
    }
  };
  return (
    <li className="border-b border-[var(--row-line)] py-3 last:border-0">
      <div className="flex items-center justify-between gap-3">
        <span className="min-w-0 font-medium text-ink [overflow-wrap:anywhere]">{row.label}</span>
        <span className="flex flex-none items-center gap-1.5">
          <span className="f-chip G">Added</span>
          {canAdd && !asking && (
            <button type="button" className={ICON} aria-label={`Delete ${row.label}`} title="Delete this file" onClick={() => setAsking(true)}>
              <Trash2 className="size-4" aria-hidden />
            </button>
          )}
        </span>
      </div>
      <p className="mt-0.5 text-sm [overflow-wrap:anywhere]">
        {file.url && /^https?:\/\//i.test(file.url) ? (
          <a href={file.url} target="_blank" rel="noopener noreferrer" className="f-link">
            {file.name ?? file.url}
          </a>
        ) : file.key ? (
          <button type="button" className="f-link text-left" onClick={() => void openAttachment(file.key ?? '').catch((e) => setError(sayError(e, "Couldn't open the file. Try again.")))}>
            {file.name ?? 'Open the file'}
          </button>
        ) : null}
        <small className="f-small">
          {file.addedBy}, {niceDay(file.addedAt)}
        </small>
      </p>
      {asking && (
        <div className="mt-2 flex flex-wrap items-center gap-2 text-sm">
          <span className="mr-1 text-ink">Delete this file?</span>
          <Button type="button" size="sm" variant="destructive" disabled={busy} onClick={() => void del()}>
            {busy ? 'Deleting…' : 'Delete'}
          </Button>
          <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={() => setAsking(false)}>
            Keep
          </Button>
        </div>
      )}
      {error && (
        <p role="alert" className="mt-1.5 text-sm text-late">
          {error}
        </p>
      )}
    </li>
  );
}

/** A row not saved yet: a title, then a link or an upload. */
function NewRow({ orderId, taken, onDone, onCancel }: { orderId: string; taken: string[]; onDone: () => void; onCancel: () => void }) {
  const save = useSaveOrderFile(orderId);
  const [title, setTitle] = useState('');
  const [link, setLink] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const pick = useRef<HTMLInputElement>(null);

  /** The typed title, or a fallback; null (with the reason shown) when it is already on the order. */
  const titleFor = (fallback: string): string | null => {
    const t = (title.trim() || fallback).slice(0, 60);
    if (taken.some((l) => l.toLowerCase() === t.toLowerCase())) {
      setError('A file with this title is already here. Use another title.');
      return null;
    }
    return t;
  };
  const run = async (work: () => Promise<unknown>, failed?: string) => {
    setBusy(true);
    setError(null);
    try {
      await work();
      onDone();
    } catch (e) {
      setError(sayError(e, failed));
      setBusy(false);
    }
  };
  const saveLink = () => {
    const url = (link ?? '').trim();
    if (!/^https?:\/\/[^\s/?#]+\.\S+$/i.test(url)) return setError('Paste the full link, starting with https://');
    const label = titleFor('Link');
    if (label) void run(() => save.mutateAsync({ label, url }));
  };

  return (
    <li className="border-b border-[var(--row-line)] py-3 last:border-0">
      <div className="flex items-center gap-1.5">
        <Input value={title} maxLength={60} placeholder="Title, e.g. Source code" aria-label="File title" className="min-w-0 flex-1" disabled={busy} onChange={(e) => setTitle(e.target.value)} />
        <button type="button" className={ICON} aria-label="Cancel this file" title="Cancel" disabled={busy} onClick={onCancel}>
          <X className="size-4" aria-hidden />
        </button>
      </div>
      {link === null ? (
        <div className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1 text-sm">
          <button type="button" className="f-link" disabled={busy} onClick={() => setLink('')}>
            Add a link
          </button>
          <button type="button" className="f-link" disabled={busy} onClick={() => pick.current?.click()}>
            {busy ? 'Saving…' : 'Upload a file'}
          </button>
        </div>
      ) : (
        <form
          className="mt-2 flex items-center gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            saveLink();
          }}
        >
          <Input type="url" autoFocus value={link} maxLength={2000} placeholder="https://" aria-label="Link" className="min-w-0 flex-1" onChange={(e) => setLink(e.target.value)} />
          <Button type="submit" size="sm" disabled={busy}>
            {busy ? 'Saving…' : 'Save'}
          </Button>
          <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={() => setLink(null)}>
            Back
          </Button>
        </form>
      )}
      <input
        ref={pick}
        type="file"
        accept={UPLOAD_ACCEPT}
        hidden
        aria-label="File to upload"
        onChange={(e) => {
          const chosen = e.target.files?.[0];
          e.target.value = '';
          if (!chosen) return;
          const label = titleFor(chosen.name);
          if (label)
            void run(async () => {
              const [f] = await prepareFiles([chosen]);
              if (f) await save.mutateAsync({ label, ...(await uploadOrderFile(f)) });
            }, 'The upload did not finish. Try the file again.');
        }}
      />
      {error && (
        <p role="alert" className="mt-1.5 text-sm text-late">
          {error}
        </p>
      )}
    </li>
  );
}

/** The order's files, all optional: what is added, then rows to add more. */
export function OrderFileList({ orderId }: { orderId: string }) {
  const q = useOrderFiles(orderId);
  // null: not touched yet, so an order without files opens with one empty row.
  const [rows, setRows] = useState<number[] | null>(null);
  const next = useRef(1);
  const files = q.data?.files.filter((f) => f.file) ?? [];
  const canAdd = q.data?.canAdd ?? false;
  const open = rows ?? (canAdd && files.length === 0 ? [0] : []);
  const add = () => setRows([...open, next.current++]);
  // Only a row on screen is dropped, so a list not touched yet was the one default row.
  const drop = (id: number) => setRows((cur) => (cur ?? [0]).filter((r) => r !== id));

  return (
    <div>
      <div className="flex items-center justify-between gap-3">
        <h3 className="text-sm font-semibold text-ink">Files (optional)</h3>
        {canAdd && (
          <button type="button" aria-label="Add another file" title="Add another file" onClick={add} className="grid size-8 flex-none place-items-center rounded-full bg-primary text-primary-foreground hover:bg-brand-2 active:bg-brand-pressed">
            <Plus className="size-4" aria-hidden strokeWidth={2.5} />
          </button>
        )}
      </div>
      {!q.data ? (
        q.isError ? (
          <p role="alert" className="text-sm text-ink-2">
            The files could not be loaded.{' '}
            <button type="button" className="f-link" onClick={() => void q.refetch()}>
              Try again
            </button>
          </p>
        ) : (
          <p className="text-sm text-ink-2">Loading…</p>
        )
      ) : (
        <>
          {canAdd && <p className="mt-0.5 text-sm text-ink-2">Add a link or a file, or attach them to the message.</p>}
          {files.length === 0 && open.length === 0 ? (
            <p className="mt-1 text-sm text-ink-2">No files yet.</p>
          ) : (
            <ul aria-label="Files">
              {files.map((f) => (
                <AddedRow key={f.file?.id ?? f.label} orderId={orderId} row={f} canAdd={canAdd} />
              ))}
              {open.map((id) => (
                <NewRow key={id} orderId={orderId} taken={files.map((f) => f.label)} onDone={() => drop(id)} onCancel={() => drop(id)} />
              ))}
            </ul>
          )}
        </>
      )}
    </div>
  );
}
