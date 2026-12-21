'use client';

import { useState } from 'react';
import { Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { useDeleteThread } from '@/lib/flow/api';
import { errorText } from '@/lib/org/org';
import { cn } from '@/lib/utils';

type Thread = { projectId: string; client: string; orderNumber: string | null };

function Confirm({ thread, onClose, onDone }: { thread: Thread; onClose: () => void; onDone: () => void }) {
  const remove = useDeleteThread(thread.projectId, onDone);
  return (
    <Dialog title="Delete this thread?" onClose={onClose}>
      <p className="text-ink-2">
        {[thread.client, thread.orderNumber].filter(Boolean).join(' · ')}. Its messages and files are deleted too. This cannot be undone.
      </p>
      {remove.isError && (
        <p role="alert" className="mt-3 text-sm text-late-text">
          {errorText(remove.error)}
        </p>
      )}
      <div className="mt-5 flex justify-end gap-2">
        <Button type="button" variant="outline" onClick={onClose}>
          Cancel
        </Button>
        <Button type="button" variant="destructive" disabled={remove.isPending} onClick={() => remove.mutate()}>
          {remove.isPending ? 'Deleting…' : 'Delete'}
        </Button>
      </div>
    </Dialog>
  );
}

/** ADR 0109: the bin on a thread that has no team yet. The server says who sees it (`canDelete`); it asks once. */
export function DeleteThread({ thread, onDone, className }: { thread: Thread; onDone: () => void; className?: string }) {
  const [asking, setAsking] = useState(false);
  return (
    <>
      <button
        type="button"
        aria-label={`Delete thread of ${thread.client}`}
        title="Delete thread"
        onClick={() => setAsking(true)}
        className={cn('inline-grid h-9 w-9 shrink-0 place-items-center rounded-md text-ink-2 hover:bg-chip-danger-bg hover:text-late focus-visible:outline-[3px] focus-visible:outline-amber', className)}
      >
        <Trash2 aria-hidden className="h-[18px] w-[18px]" strokeWidth={1.8} />
      </button>
      {asking && (
        <Confirm
          thread={thread}
          onClose={() => setAsking(false)}
          onDone={() => {
            setAsking(false);
            onDone();
          }}
        />
      )}
    </>
  );
}
