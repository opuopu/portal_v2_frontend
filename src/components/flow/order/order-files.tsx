'use client';

import { useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { api, ApiError } from '@/lib/api';
import { useOrderFiles, useRemoveOrderFile, useSaveOrderFile } from '@/lib/flow/api';
import type { OrderFileRow } from '@/lib/flow/types';
import { openAttachment } from '@/lib/update-sheet/files';
import { niceDay } from '@/lib/when';
import { UPLOAD_ACCEPT, prepareFiles } from '@/lib/files/prepare';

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

function FileRow({ orderId, row, canAdd }: { orderId: string; row: OrderFileRow; canAdd: boolean }) {
  const save = useSaveOrderFile(orderId);
  const remove = useRemoveOrderFile(orderId);
  const [link, setLink] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const pick = useRef<HTMLInputElement>(null);
  const file = row.file;

  const run = async (work: () => Promise<unknown>, failed?: string) => {
    setBusy(true);
    setError(null);
    try {
      await work();
      setLink(null);
    } catch (e) {
      setError(sayError(e, failed));
    } finally {
      setBusy(false);
    }
  };
  const saveLink = () => {
    const url = (link ?? '').trim();
    if (!/^https?:\/\/[^\s/?#]+\.\S+$/i.test(url)) return setError('Paste the full link, starting with https://');
    void run(() => save.mutateAsync({ label: row.label, url }));
  };

  return (
    <li className="border-b border-[var(--row-line)] py-3 last:border-0">
      <div className="flex items-center justify-between gap-3">
        <span className="min-w-0 font-medium text-ink">{row.label}</span>
        <span className={`f-chip ${file ? 'G' : 'Y'}`}>{file ? 'Added' : 'Missing'}</span>
      </div>
      {file && (
        <p className="mt-0.5 text-sm [overflow-wrap:anywhere]">
          {file.url && /^https?:\/\//i.test(file.url) ? (
            <a href={file.url} target="_blank" rel="noopener noreferrer" className="f-link">
              {file.name ?? 'Open the link'}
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
      )}
      {canAdd && link === null && (
        <div className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1 text-sm">
          <button type="button" className="f-link" disabled={busy} onClick={() => setLink('')}>
            {file ? 'Change link' : 'Add a link'}
          </button>
          <button type="button" className="f-link" disabled={busy} onClick={() => pick.current?.click()}>
            {busy ? 'Saving…' : 'Upload a file'}
          </button>
          {file && (
            <button type="button" className="f-link" disabled={busy} onClick={() => void run(() => remove.mutateAsync(file.id))}>
              Remove
            </button>
          )}
        </div>
      )}
      {link !== null && (
        <form
          className="mt-2 flex items-center gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            saveLink();
          }}
        >
          <Input type="url" autoFocus value={link} maxLength={2000} placeholder="https://" aria-label={`Link for ${row.label}`} className="min-w-0 flex-1" onChange={(e) => setLink(e.target.value)} />
          <Button type="submit" size="sm" disabled={busy}>
            Save
          </Button>
          <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={() => setLink(null)}>
            Cancel
          </Button>
        </form>
      )}
      <input
        ref={pick}
        type="file"
        accept={UPLOAD_ACCEPT}
        hidden
        aria-label={`File for ${row.label}`}
        onChange={(e) => {
          const chosen = e.target.files?.[0];
          e.target.value = '';
          if (chosen)
            void run(async () => {
              const [f] = await prepareFiles([chosen]);
              if (f) await save.mutateAsync({ label: row.label, ...(await uploadOrderFile(f)) });
            }, "The upload did not finish. Try the file again.");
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

/** The files an order needs before its Delivery: each one a link or an upload. */
export function OrderFileList({ orderId }: { orderId: string }) {
  const q = useOrderFiles(orderId);
  if (!q.data)
    return q.isError ? (
      <p role="alert" className="text-sm text-ink-2">
        The files could not be loaded.{' '}
        <button type="button" className="f-link" onClick={() => void q.refetch()}>
          Try again
        </button>
      </p>
    ) : (
      <p className="text-sm text-ink-2">Loading…</p>
    );
  if (q.data.files.length === 0) return <p className="text-sm text-ink-2">This order needs no files.</p>;
  return (
    <ul aria-label="Required files">
      {q.data.files.map((f) => (
        <FileRow key={f.label} orderId={orderId} row={f} canAdd={q.data.canAdd} />
      ))}
    </ul>
  );
}
