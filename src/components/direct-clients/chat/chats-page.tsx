'use client';

import { useCallback } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { ErrorState, Skeleton } from '@/components/ui/feedback';
import { CHATS_HREF, useDcLive, useDcMe } from '@/lib/direct-clients/chat-api';
import { cn } from '@/lib/utils';
import { ChatList } from './chat-list';
import { Conversation } from './conversation';

/** /direct-clients/chats: the chats on the left, the chat of `?client=` beside them. On a small screen they take turns. */
export function DirectChatsPage() {
  const openId = useSearchParams()?.get('client') || null;
  const router = useRouter();
  const me = useDcMe();
  const removed = useCallback(() => router.replace(CHATS_HREF), [router]);
  useDcLive(openId, removed);

  if (me.isPending) {
    return (
      <div role="status" aria-label="Loading" className="space-y-3 p-4">
        <Skeleton className="h-11 max-w-sm" />
        <Skeleton className="h-40 max-w-sm" />
      </div>
    );
  }
  if (!me.data) {
    return (
      <div className="p-4">
        <ErrorState text="Direct Clients could not be loaded." onRetry={() => void me.refetch()} />
      </div>
    );
  }
  const member = me.data.nav.topLevelTab;
  if (!member && !me.data.nav.chats) return <p className="p-6 text-sm text-ink-2">You do not have access to client chats. Ask the Super Admin.</p>;

  return (
    <div className="flex h-[calc(100dvh-var(--shell-top)-var(--shell-banner,0px))] min-h-[420px]">
      <section aria-label="Chats" className={cn('w-full min-w-0 border-line bg-paper min-[1100px]:shrink-0 min-[1100px]:border-r', member ? 'min-[1100px]:w-[360px]' : 'min-[1100px]:w-[300px]', openId && 'max-[1099px]:hidden')}>
        <ChatList openId={openId} member={member} unread={me.data.unread} />
      </section>
      <section aria-label="Conversation" className={cn('min-w-0 flex-1', openId ? 'flex' : 'hidden items-center justify-center bg-page min-[1100px]:flex')}>
        {openId ? <Conversation key={openId} clientId={openId} member={member} /> : <p className="p-6 text-sm text-ink-2">Choose a client on the left to read and write.</p>}
      </section>
    </div>
  );
}
