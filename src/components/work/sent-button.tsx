'use client';

import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { uploadProof, type ProofFile } from '@/lib/work/proof';
import { ProofPicker } from './proof-picker';

/** The small round answers under a message: Acknowledged, Done, Sent. */
export const ANSWER =
  'h-8 rounded-full border border-[var(--mw-btn-border)] bg-paper px-3.5 text-[13px] font-medium text-ink hover:bg-surface disabled:opacity-60 focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-accent-bar/35 max-[799px]:h-10';

/**
 * ADR 0103: Sent. A click opens a small box right under it for one image or PDF; nothing is marked sent without it.
 * It sits in a wrapping row, so the box takes the line below the buttons.
 */
export function SentButton({ disabled, onSend }: { disabled?: boolean; onSend: (proof: ProofFile) => Promise<void> }) {
  const [open, setOpen] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const close = () => {
    setOpen(false);
    setFile(null);
    setError(null);
  };
  const save = async () => {
    if (!file) return;
    setBusy(true);
    setError(null);
    try {
      await onSend(await uploadProof(file, 'SENT_PROOF'));
      close();
    } catch (e) {
      setError(e instanceof Error && e.message ? e.message : "Couldn't save. Try again.");
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <button type="button" disabled={disabled || busy} aria-expanded={open} onClick={() => (open ? close() : setOpen(true))} className={cn(ANSWER)}>
        Sent
      </button>
      {open && (
        <div role="group" aria-label="Proof of sending" className="basis-full">
          <div className="w-full max-w-[400px] rounded-lg border border-line bg-paper p-2.5">
            <ProofPicker file={file} onChange={setFile} />
            {error && (
              <p role="alert" className="mt-1.5 text-xs text-late">
                {error}
              </p>
            )}
            <div className="mt-2 flex justify-end gap-1.5">
              <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={close}>
                Cancel
              </Button>
              <Button type="button" size="sm" disabled={busy || !file} onClick={() => void save()}>
                {busy ? 'Saving…' : 'Save'}
              </Button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
