'use client';

import { createPortal } from 'react-dom';
import { Button } from '@/components/ui/button';

/**
 * WhatsApp's delete dialog. "Delete for me" is always there; "Delete for everyone" only where the rule
 * allows it (own message, or Owner or Admin). It is moved to the page body so the message list cannot clip it.
 */
export function DeleteDialog({ title, onForMe, onForEveryone, onCancel }: { title: string; onForMe: () => void; onForEveryone?: () => void; onCancel: () => void }) {
  return createPortal(
    <div className="animate-in fade-in duration-150 fixed inset-0 z-40 flex items-center justify-center bg-ink/40 p-4" onClick={(e) => e.stopPropagation()}>
      <div role="alertdialog" aria-label="Delete this message?" className="animate-in fade-in zoom-in-95 duration-150 w-full max-w-sm rounded-lg bg-background p-6">
        <h3 className="text-lg font-medium">{title}</h3>
        {onForEveryone && <p className="mt-2 text-sm text-ink-2">With Delete for everyone, people in this chat see &ldquo;This message was deleted&rdquo;.</p>}
        <div className="mt-6 flex flex-col items-end gap-2">
          {onForEveryone && (
            <Button type="button" variant="destructive" onClick={onForEveryone}>
              Delete for everyone
            </Button>
          )}
          <Button type="button" variant="destructive" onClick={onForMe}>
            Delete for me
          </Button>
          <Button type="button" variant="outline" onClick={onCancel}>
            Cancel
          </Button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
