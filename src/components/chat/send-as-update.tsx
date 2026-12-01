'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { MIN_TEXT, type WorkMe } from '@/lib/work/v2';

/**
 * "Send as update" on a message in a project group (ADR 0033): posts the text to the project's My Work history.
 * Operation sends a work update, Sales a client message. A person with no side cannot post, so the dialog
 * explains that instead of showing a form.
 */
export function SendAsUpdateDialog({ projectId, text, onClose }: { projectId: string; text: string; onClose: () => void }) {
  const qc = useQueryClient();
  const me = useQuery({ queryKey: ['work', 'me'], queryFn: () => api.request<WorkMe>('/work/me'), retry: false });
  const side = me.data?.sides[0] ?? null;
  const [body, setBody] = useState(text.slice(0, 2500));
  const [done, setDone] = useState(false);
  const send = useMutation({
    mutationFn: () =>
      api.request<unknown>(`/work/projects/${projectId}/items`, {
        method: 'POST',
        body: { kind: side === 'SALES' ? 'CLIENT_MESSAGE' : 'WORK_UPDATE', body: body.trim() },
      }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['work'] });
      setDone(true);
    },
  });

  if (done) {
    return (
      <Dialog title="Update sent" onClose={onClose}>
        <p className="text-sm">The update is on the project in My Work.</p>
        <div className="mt-5 flex justify-end gap-2">
          <Button type="button" variant="outline" onClick={onClose}>
            Back to chat
          </Button>
          <Button asChild>
            <Link href="/my-work">Open My Work</Link>
          </Button>
        </div>
      </Dialog>
    );
  }

  return (
    <Dialog title="Send as update" onClose={onClose}>
      {me.isLoading && <p className="text-sm text-ink-2">Loading…</p>}
      {me.isError && (
        <p role="alert" className="text-sm text-late-text">
          This could not be loaded.
        </p>
      )}
      {me.isSuccess && !side && <p className="text-sm text-ink-2">You are not on Operation or Sales, so you cannot send updates.</p>}
      {side && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            send.mutate();
          }}
        >
          <label htmlFor="send-as-update-text" className="text-[13px] font-medium">
            {side === 'SALES' ? 'Message for Operation' : 'Update for Sales'}
          </label>
          <textarea placeholder="Add a note (optional)"
            id="send-as-update-text"
            value={body}
            onChange={(e) => setBody(e.target.value)}
            rows={6}
            maxLength={4000}
            className="mt-1 w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
          />
          {send.isError && (
            <p role="alert" className="mt-2 text-sm text-late-text">
              {send.error instanceof Error ? send.error.message : 'It could not be sent.'}
            </p>
          )}
          <div className="mt-5 flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={body.trim().length < MIN_TEXT || send.isPending}>
              Send
            </Button>
          </div>
        </form>
      )}
    </Dialog>
  );
}
