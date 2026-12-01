'use client';

import { useMemo, useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { conversationTitle } from '@/lib/chat/format';
import { useConversations } from '@/lib/chat/hooks';
import type { Message } from '@/lib/chat/messages';

export const MAX_FORWARD_TARGETS = 5;

type Result = { conversationId: string; ok: boolean; error?: string };

// One id per opening of the dialog, so pressing Send again after a dropped connection cannot send twice.
const newRequestId = () => (globalThis.crypto?.randomUUID?.() ?? `${Date.now()}${Math.random()}`).replace(/[^A-Za-z0-9]/g, '').slice(0, 20).padEnd(8, '0');

/** Pick up to 5 groups and send a copy of the message to each. Only groups are offered (ADR 0030). */
export function ForwardDialog({ m, onClose }: { m: Message; onClose: () => void }) {
  const chats = useConversations(false);
  const [q, setQ] = useState('');
  const [picked, setPicked] = useState<string[]>([]);
  const [requestId] = useState(newRequestId);
  const [results, setResults] = useState<Result[] | null>(null);

  const list = useMemo(() => {
    const term = q.trim().toLowerCase();
    return (chats.data ?? [])
      .map((c) => ({ c, title: conversationTitle(c) }))
      .filter((x) => !term || x.title.toLowerCase().includes(term));
  }, [chats.data, q]);
  const titleOf = (id: string) => list.find((x) => x.c.id === id)?.title ?? (chats.data ?? []).map((c) => ({ c, t: conversationTitle(c) })).find((x) => x.c.id === id)?.t ?? 'Chat';

  const send = useMutation({
    mutationFn: () => api.request<{ results: Result[] }>(`/messages/${m.id}/forward`, { method: 'POST', body: { clientId: requestId, conversationIds: picked } }),
    onSuccess: (data) => setResults(data.results),
  });

  const toggle = (id: string) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : p.length >= MAX_FORWARD_TARGETS ? p : [...p, id]));

  if (results) {
    const failed = results.filter((r) => !r.ok);
    return (
      <Dialog title="Forward message" onClose={onClose}>
        <ul aria-label="Forward results" className="divide-y divide-line">
          {results.map((r) => (
            <li key={r.conversationId} className="flex items-center justify-between gap-3 py-2 text-sm">
              <span className="min-w-0 truncate">{titleOf(r.conversationId)}</span>
              {r.ok ? <span className="shrink-0 text-sm text-done-text">Sent</span> : <span role="alert" className="shrink-0 text-sm text-late-text">{r.error ?? 'Not sent'}</span>}
            </li>
          ))}
        </ul>
        <div className="mt-4 flex justify-end gap-2">
          {failed.length > 0 && (
            <Button
              variant="outline"
              onClick={() => {
                setPicked(failed.map((f) => f.conversationId));
                setResults(null);
              }}
            >
              Try again
            </Button>
          )}
          <Button onClick={onClose}>Done</Button>
        </div>
      </Dialog>
    );
  }

  return (
    <Dialog title="Forward message" onClose={onClose}>
      <p className="mb-2 truncate rounded-lg bg-surface px-3 py-2 text-sm text-ink-2">{m.body ?? (m.attachments[0]?.name ?? 'Attachment')}</p>
      <Input aria-label="Search chats" type="search" placeholder="Search chats" value={q} onChange={(e) => setQ(e.target.value)} />
      <ul aria-label="Choose chats" className="mt-2 max-h-64 divide-y divide-line overflow-y-auto">
        {chats.isLoading && <li className="py-2 text-sm text-ink-2">Loading…</li>}
        {!chats.isLoading && list.length === 0 && <li className="py-2 text-sm text-ink-2">No chats found</li>}
        {list.map(({ c, title }) => {
          const on = picked.includes(c.id);
          const full = !on && picked.length >= MAX_FORWARD_TARGETS;
          return (
            <li key={c.id}>
              <label className="flex cursor-pointer items-center gap-3 py-2 text-sm">
                <input type="checkbox" checked={on} disabled={full} onChange={() => toggle(c.id)} className="h-4 w-4 accent-[var(--brand)]" />
                <span className="min-w-0 truncate">{title}</span>
              </label>
            </li>
          );
        })}
      </ul>
      {picked.length >= MAX_FORWARD_TARGETS && <p role="status" className="mt-2 text-sm text-ink-2">You can forward to 5 chats at a time.</p>}
      {send.isError && (
        <p role="alert" className="mt-2 text-sm text-late-text">
          {send.error instanceof Error ? send.error.message : 'Could not forward'}
        </p>
      )}
      <div className="mt-4 flex justify-end gap-2">
        <Button variant="outline" onClick={onClose}>
          Cancel
        </Button>
        <Button disabled={picked.length === 0 || send.isPending} onClick={() => send.mutate()}>
          {send.isPending ? 'Sending…' : picked.length > 1 ? `Send to ${picked.length} chats` : 'Send'}
        </Button>
      </div>
    </Dialog>
  );
}
