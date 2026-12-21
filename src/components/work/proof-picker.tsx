'use client';

import { useEffect, useState } from 'react';
import { Paperclip, X } from 'lucide-react';
import { cn } from '@/lib/utils';
import { acceptsProof, PROOF_ACCEPT } from '@/lib/work/proof';

/** ADR 0103: one proof file. Choose it, drop it or paste a screenshot; it can be taken off again before saving. */
export function ProofPicker({ file, onChange, label = 'Proof', hint = 'A screenshot of the message on the marketplace.' }: { file: File | null; onChange: (f: File | null) => void; label?: string; hint?: string }) {
  const [over, setOver] = useState(false);
  const [refused, setRefused] = useState(false);
  // A file dropped beside the box must not open in the browser and close the page.
  useEffect(() => {
    const hold = (e: DragEvent) => {
      if (e.dataTransfer?.types.includes('Files')) e.preventDefault();
    };
    window.addEventListener('dragover', hold);
    window.addEventListener('drop', hold);
    return () => {
      window.removeEventListener('dragover', hold);
      window.removeEventListener('drop', hold);
    };
  }, []);
  const take = (list: File[]) => {
    const f = list.find(acceptsProof) ?? null;
    setRefused(list.length > 0 && !f);
    if (f) onChange(f);
  };
  return (
    <div className="flex flex-col gap-1.5" data-proof-picker>
      <span className="text-sm font-medium text-ink">{label}</span>
      {file ? (
        <div className="flex items-center gap-2 rounded-lg border border-line bg-paper px-3 py-2 text-sm">
          <Paperclip className="h-4 w-4 shrink-0 text-ink-2" aria-hidden />
          <span className="min-w-0 flex-1 truncate">{file.name}</span>
          <button type="button" aria-label={`Remove ${file.name}`} onClick={() => onChange(null)} className="rounded p-1 text-ink-2 hover:bg-surface">
            <X className="h-4 w-4" aria-hidden />
          </button>
        </div>
      ) : (
        <div
          // A paste goes to what has the focus, so a click here is enough to paste a screenshot.
          tabIndex={0}
          role="group"
          aria-label={`${label}: drop or paste a file`}
          onDragOver={(e) => {
            e.preventDefault();
            setOver(true);
          }}
          onDragLeave={() => setOver(false)}
          onDrop={(e) => {
            e.preventDefault();
            setOver(false);
            take(Array.from(e.dataTransfer.files));
          }}
          onPaste={(e) => take(Array.from(e.clipboardData?.files ?? []))}
          className={cn('rounded-lg border border-dashed border-line px-4 py-6 text-center text-sm text-ink-2 focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-accent-bar/35', over && 'border-accent bg-surface')}
        >
          {hint} Drop it here, click and paste it, or{' '}
          <label className="cursor-pointer font-medium text-link underline">
            choose a file
            <input type="file" accept={PROOF_ACCEPT} className="sr-only" aria-label={label} onChange={(e) => take(Array.from(e.target.files ?? []))} />
          </label>
          .
        </div>
      )}
      {refused && (
        <p role="alert" className="text-xs text-late">
          Use an image or a PDF up to 25 MB.
        </p>
      )}
    </div>
  );
}
