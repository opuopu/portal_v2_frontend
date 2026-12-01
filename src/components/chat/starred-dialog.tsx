'use client';

import Link from 'next/link';
import { useInfiniteQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import type { Message } from '@/lib/chat/messages';

type Item = { message: Message; conversation: { id: string; type: string; title: string } };
type Page = { items: Item[]; nextBefore: string | null };

const day = (iso: string) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });

/** Everything the person has starred, newest message first. "Show" opens the message in its chat. */
export function StarredDialog({ myId, onClose }: { myId: string; onClose: () => void }) {
  const qc = useQueryClient();
  const list = useInfiniteQuery({
    queryKey: ['chat', 'starred'],
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) => api.request<Page>(`/chat/starred${pageParam ? `?before=${pageParam}` : ''}`),
    getNextPageParam: (last) => last.nextBefore ?? undefined,
    retry: false,
  });
  const items = list.data?.pages.flatMap((p) => p.items) ?? [];

  const remove = async (item: Item) => {
    await api.request(`/messages/${item.message.id}/star`, { method: 'DELETE' });
    void qc.invalidateQueries({ queryKey: ['chat', 'starred'] });
    void qc.invalidateQueries({ queryKey: ['chat', 'stars', item.conversation.id] });
  };

  return (
    <Dialog title="Starred messages" onClose={onClose}>
      <div className="max-h-96 overflow-y-auto">
        {list.isLoading ? (
          <p className="text-sm text-ink-2">Loading…</p>
        ) : list.isError ? (
          <p role="alert" className="text-sm text-late-text">Your starred messages could not be loaded.</p>
        ) : items.length === 0 ? (
          <p className="text-sm text-ink-2">No starred messages yet. Open a message&rsquo;s menu and choose Star to keep it here.</p>
        ) : (
          <ul aria-label="Starred messages" className="divide-y divide-line">
            {items.map((i) => (
              <li key={i.message.id} className="py-3">
                <p className="text-xs text-ink-2">
                  {i.conversation.title} · {i.message.sender.id === myId ? 'You' : i.message.sender.fullName} · {day(i.message.createdAt)}
                </p>
                <p className="mt-1 line-clamp-3 whitespace-pre-wrap break-words text-sm">{i.message.body ?? (i.message.attachments[0]?.name ?? 'Attachment')}</p>
                <div className="mt-1 flex gap-3 text-sm">
                  <Link href={`/chat/${i.conversation.id}?m=${i.message.id}`} className="underline underline-offset-2 focus-visible:outline-2 focus-visible:outline-ring" onClick={onClose}>
                    Show
                  </Link>
                  <button type="button" aria-label={`Remove star from message in ${i.conversation.title}`} className="text-ink-2 underline underline-offset-2 focus-visible:outline-2 focus-visible:outline-ring" onClick={() => void remove(i)}>
                    Unstar
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
        {list.hasNextPage && (
          <div className="mt-3 flex justify-center">
            <Button type="button" size="sm" variant="outline" disabled={list.isFetchingNextPage} onClick={() => void list.fetchNextPage()}>
              {list.isFetchingNextPage ? 'Loading…' : 'Load more'}
            </Button>
          </div>
        )}
      </div>
    </Dialog>
  );
}
