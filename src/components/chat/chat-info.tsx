'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useInfiniteQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import type { Attachment } from '@/lib/chat/messages';
import { formatSize } from '@/lib/chat/upload';
import { cn } from '@/lib/utils';
import { open as openFile, useLink } from './attachment-view';

type Kind = 'media' | 'files' | 'links';
type Who = { id: string; fullName: string };
type SharedItem = { messageId: string; createdAt: string; sender: Who; attachment?: Attachment; url?: string };
type Page = { items: SharedItem[]; nextBefore: string | null };

const TABS: { kind: Kind; label: string; empty: string }[] = [
  { kind: 'media', label: 'Media', empty: 'No photos or videos have been shared yet.' },
  { kind: 'files', label: 'Files', empty: 'No files have been shared yet.' },
  { kind: 'links', label: 'Links', empty: 'No links have been shared yet.' },
];

const day = (iso: string) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });

function Tile({ a }: { a: Attachment }) {
  const link = useLink(a.key, a.mimeType.startsWith('image/'));
  const image = a.mimeType.startsWith('image/');
  return (
    <button type="button" aria-label={`Open ${a.name}`} className="flex h-24 w-full items-center justify-center overflow-hidden rounded-md border border-line bg-surface text-xs text-ink-2 focus-visible:outline-2 focus-visible:outline-ring" onClick={() => void openFile(a.key)}>
      {image && link.data ? (
        // A short-lived private link, so the Next.js image optimiser is not used.
        // eslint-disable-next-line @next/next/no-img-element
        <img src={link.data} alt="" loading="lazy" className="h-full w-full object-cover" />
      ) : (
        <span className="px-1 break-all">{a.name}</span>
      )}
    </button>
  );
}

/** Photos and videos, other files and links shared in a chat, newest first. */
export function SharedItems({ conversationId, onNavigate }: { conversationId: string; onNavigate: () => void }) {
  const [kind, setKind] = useState<Kind>('media');
  const list = useInfiniteQuery({
    queryKey: ['chat', 'shared', conversationId, kind],
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) => api.request<Page>(`/conversations/${conversationId}/shared?kind=${kind}${pageParam ? `&before=${pageParam}` : ''}`),
    getNextPageParam: (last) => last.nextBefore ?? undefined,
    retry: false,
  });
  const items = list.data?.pages.flatMap((p) => p.items) ?? [];
  const empty = TABS.find((t) => t.kind === kind)!.empty;
  return (
    <section aria-label="Media, files and links">
      <div role="tablist" aria-label="Shared items" className="flex border-b border-line text-sm">
        {TABS.map((t) => (
          <button key={t.kind} role="tab" type="button" aria-selected={kind === t.kind} className={cn('flex-1 border-b-2 px-3 py-2 focus-visible:outline-2 focus-visible:outline-ring', kind === t.kind ? 'border-brand font-medium text-brand' : 'border-transparent text-ink-2')} onClick={() => setKind(t.kind)}>
            {t.label}
          </button>
        ))}
      </div>
      <div className="mt-3 max-h-80 overflow-y-auto">
        {list.isLoading ? (
          <p className="text-sm text-ink-2">Loading…</p>
        ) : list.isError ? (
          <p role="alert" className="text-sm text-late-text">This could not be loaded.</p>
        ) : items.length === 0 ? (
          <p className="text-sm text-ink-2">{empty}</p>
        ) : kind === 'media' ? (
          <ul aria-label="Photos and videos" className="grid grid-cols-3 gap-2">
            {items.map((i) => (
              <li key={i.attachment!.id}>
                <Tile a={i.attachment!} />
              </li>
            ))}
          </ul>
        ) : (
          <ul aria-label={kind === 'files' ? 'Files' : 'Links'} className="divide-y divide-line">
            {items.map((i) => (
              <li key={`${i.messageId}-${i.attachment?.id ?? i.url}`} className="flex items-center gap-3 py-2">
                <div className="min-w-0 flex-1">
                  {i.attachment ? (
                    <button type="button" className="block max-w-full truncate text-left text-sm underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-ring" onClick={() => void openFile(i.attachment!.key)}>
                      {i.attachment.name}
                    </button>
                  ) : (
                    <a href={i.url} target="_blank" rel="noopener noreferrer" className="block truncate text-sm text-brand underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-ring">
                      {i.url}
                    </a>
                  )}
                  <p className="text-xs text-ink-2">
                    {i.sender.fullName} · {day(i.createdAt)}
                    {i.attachment ? ` · ${formatSize(i.attachment.size)}` : ''}
                  </p>
                </div>
                <Link href={`/chat/${conversationId}?m=${i.messageId}`} className="shrink-0 text-sm underline underline-offset-2 focus-visible:outline-2 focus-visible:outline-ring" onClick={onNavigate}>
                  Show
                </Link>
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
    </section>
  );
}

/** Media, files and links for a group, from the header menu. */
export function SharedItemsDialog({ conversationId, onClose }: { conversationId: string; onClose: () => void }) {
  return (
    <Dialog title="Media, files and links" onClose={onClose}>
      <SharedItems conversationId={conversationId} onNavigate={onClose} />
    </Dialog>
  );
}
