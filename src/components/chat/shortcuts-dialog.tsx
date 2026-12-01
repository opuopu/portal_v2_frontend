'use client';

import { Dialog } from '@/components/ui/dialog';

const SHORTCUTS: { keys: string; does: string }[] = [
  { keys: 'Enter', does: 'Send the message' },
  { keys: 'Shift + Enter', does: 'New line' },
  { keys: 'Up arrow (empty message box)', does: 'Edit your last message' },
  { keys: 'Ctrl + K', does: 'Go to a group' },
  { keys: 'Escape', does: 'Close the open chat' },
  { keys: '?', does: 'Show this list' },
];

export function ShortcutsDialog({ onClose }: { onClose: () => void }) {
  return (
    <Dialog title="Keyboard shortcuts" onClose={onClose}>
      <dl className="divide-y divide-line">
        {SHORTCUTS.map((s) => (
          <div key={s.keys} className="flex items-center justify-between gap-4 py-2 text-sm">
            <dt className="text-ink-2">{s.does}</dt>
            <dd>
              <kbd className="rounded border border-line bg-surface px-1.5 py-0.5 text-xs">{s.keys}</kbd>
            </dd>
          </div>
        ))}
      </dl>
    </Dialog>
  );
}
