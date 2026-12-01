'use client';

import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import type { Access } from '@/lib/auth/access';
import { Button } from '@/components/ui/button';
import { Field } from '@/components/auth/field';
import { TextAreaField } from './text-area';
import type { Entry } from '@/lib/update-sheet/types';

type AccessLike = Pick<Access, 'systemRole' | 'toolPermissions'> | undefined;

/** What each button needs. Hidden, not greyed, when the person lacks it. The server checks again. */
export const can = (access: AccessLike) => ({
  tlCheck: !!access?.toolPermissions?.includes('UPDATE_SHEET_TL_CHECK'),
  done: !!access?.toolPermissions?.includes('UPDATE_SHEET_DONE'),
  create: !!access?.toolPermissions?.includes('UPDATE_SHEET_CREATE'),
  // The sales note has no tool permission; the server limits it to sales people and Super Admin.
  salesNote: !!access && access.systemRole !== 'VIEWER',
});

export function EntryActions({
  entry,
  access,
  onChanged,
}: {
  entry: Entry;
  access: AccessLike;
  onChanged?: () => void;
}) {
  const allowed = can(access);
  const qc = useQueryClient();
  const [panel, setPanel] = useState<'done' | 'note' | null>(null);
  const [text, setText] = useState('');

  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ['update-sheet'] });
    onChanged?.();
  };
  const tl = useMutation({
    mutationFn: () => api.request(`/update-sheet/${entry.id}/tl-check`, { method: 'POST' }),
    onSuccess: refresh,
  });
  const submit = useMutation({
    mutationFn: () =>
      panel === 'done'
        ? api.request(`/update-sheet/${entry.id}/mark-sent`, { method: 'POST', body: { reference: text } })
        : api.request(`/update-sheet/${entry.id}/sales-note`, { method: 'POST', body: { note: text } }),
    onSuccess: () => {
      setPanel(null);
      setText('');
      refresh();
    },
  });

  const showDone = allowed.done && !entry.sentAt;
  const showNote = allowed.salesNote && !entry.sentAt;
  if (!allowed.tlCheck && !showDone && !showNote) return null;
  const error = tl.error ?? submit.error;
  const open = (p: 'done' | 'note') => {
    setPanel(p);
    setText('');
    submit.reset();
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2">
        {allowed.tlCheck && (
          <Button type="button" variant="outline" disabled={tl.isPending} onClick={() => tl.mutate()}>
            {entry.tlCheckedAt ? 'Remove TL check' : 'TL check'}
          </Button>
        )}
        {showDone && (
          <Button type="button" variant="outline" onClick={() => open('done')}>
            Done
          </Button>
        )}
        {showNote && (
          <Button type="button" variant="outline" onClick={() => open('note')}>
            Sales note
          </Button>
        )}
      </div>
      {panel && (
        <form
          className="space-y-3 rounded-xl border border-line p-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (text.trim()) submit.mutate();
          }}
        >
          {panel === 'done' ? (
            <Field id="sent-ref" label="Reference (where it was sent)" value={text} onChange={(e) => setText(e.target.value)} autoFocus />
          ) : (
            <TextAreaField id="sales-note" label="Note for the team" value={text} onChange={(e) => setText(e.target.value)} autoFocus />
          )}
          <div className="flex gap-2">
            <Button type="submit" size="sm" disabled={!text.trim() || submit.isPending}>
              {panel === 'done' ? 'Mark as sent' : 'Save note'}
            </Button>
            <Button type="button" size="sm" variant="ghost" onClick={() => setPanel(null)}>
              Cancel
            </Button>
          </div>
        </form>
      )}
      {error && (
        <p role="alert" className="text-[13px] text-late-text">
          {error.message}
        </p>
      )}
    </div>
  );
}
