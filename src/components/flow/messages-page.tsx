'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Archive, MessageSquare } from 'lucide-react';
import { Pager } from '@/components/pager';
import { Avatar } from '@/components/ui/display';
import { Input } from '@/components/ui/input';
import { useConversations } from '@/lib/flow/api';
import { chatPath } from '@/lib/flow/old-links';
import type { ConversationRow, MessagesTab } from '@/lib/flow/types';
import { cn } from '@/lib/utils';
import { niceWhen } from '@/lib/when';
import { PageError, PageLoading } from './admin/states';
import { BellLink } from '@/components/shell/top-bar';
import { InboxContext } from './order/inbox';
import { OrderPage } from './order-page';
import { EmptyState } from './parts';

const LIMIT = 20;
const SIDE = { OPERATION: 'Operation', SALES: 'Sales' } as const;

/** One conversation: the client, who wrote last and what, and how many messages are unread. */
function Conversation({ c, open }: { c: ConversationRow; open: boolean }) {
  const fresh = c.unread > 0;
  const name = c.clientName || c.name;
  return (
    <li className="border-b border-line last:border-b-0">
      <Link
        href={chatPath(c.projectId)}
        scroll={false}
        aria-current={open ? 'true' : undefined}
        className={cn('flex items-start gap-3 border-l-[3px] px-3.5 py-3 focus-visible:outline-[3px] focus-visible:-outline-offset-[3px] focus-visible:outline-amber', open ? 'border-accent-bar bg-subtle' : 'border-transparent hover:bg-subtle')}
      >
        <Avatar name={name} />
        <span className="min-w-0 flex-1">
          <span className="flex items-baseline justify-between gap-2">
            <b title={name} className={cn('min-w-0 truncate', fresh ? 'font-semibold' : 'font-medium')}>
              {name}
            </b>
            {c.last && <span className="shrink-0 text-[12px] whitespace-nowrap text-ink-2">{niceWhen(c.last.at)}</span>}
          </span>
          {c.orderNumber !== name && <small className="f-small block truncate">{c.orderNumber}</small>}
          <span className="flex items-center gap-2">
            <span className={cn('min-w-0 flex-1 truncate text-sm', fresh ? 'text-ink' : 'text-ink-2')}>
              {c.last ? `${c.last.mine ? 'You' : `${c.last.byName} (${SIDE[c.last.side]})`}: ${c.last.text}` : 'No messages yet'}
            </span>
            {fresh && (
              <span aria-label={`${c.unread} unread`} className="min-w-[21px] shrink-0 rounded-full bg-amber px-1.5 py-px text-center text-[12px] font-semibold text-amber-ink">
                {c.unread > 99 ? '99+' : c.unread}
              </span>
            )}
          </span>
        </span>
      </Link>
    </li>
  );
}

/**
 * /messages: every project on the left, the newest message first, and the conversation of `?project=` beside it.
 * Opening one marks it read. On a small screen the list and the conversation take turns.
 */
export function MessagesPage() {
  const openId = useSearchParams()?.get('project') || null;
  const [tab, setTab] = useState<MessagesTab>('all');
  const [text, setText] = useState('');
  const [q, setQ] = useState('');
  const [page, setPage] = useState(1);
  useEffect(() => {
    const t = setTimeout(() => {
      setQ(text.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(t);
  }, [text]);

  const list = useConversations({ tab, q, page, limit: LIMIT });
  const meta = list.data?.meta;
  const rows = list.data?.rows ?? [];
  // Null for a Super Admin or Viewer: they follow every project, so a total says nothing.
  const unread = meta?.unread ?? (meta ? null : 0);
  const inArchive = tab === 'archived';
  // The list can get shorter than the page that is open: step back to one that exists.
  if (meta && !list.isPlaceholderData && page > 1 && page > meta.totalPage) setPage(Math.max(1, meta.totalPage));

  return (
    <div className="flex h-[calc(100dvh-var(--shell-top)-var(--shell-banner,0px))] min-h-[420px]">
      <section aria-label="Chats" className={cn('flex w-full min-w-0 flex-col border-line bg-paper min-[1100px]:w-[360px] min-[1100px]:shrink-0 min-[1100px]:border-r', openId && 'max-[1099px]:hidden')}>
        <div className="shrink-0 border-b border-line px-3.5 pt-3.5 pb-3">
          <div className="mb-3 flex min-h-7 items-center gap-2.5">
            <h1 className="text-xl font-semibold">Messages</h1>
            <div className="-my-2 -mr-1 ml-auto max-[1099px]:hidden">
              <BellLink />
            </div>
          </div>
          <Input type="search" aria-label="Search projects by client or order" placeholder="Search client or order" maxLength={100} value={text} onChange={(e) => setText(e.target.value)} />
          <div className="mt-2 -mb-1 flex items-center justify-between gap-3 text-[13px]">
            <span className={unread ? 'font-semibold text-mine-text' : 'text-ink-2'}>{unread === null ? 'All projects' : `${unread} unread`}</span>
            <button
              type="button"
              aria-pressed={inArchive}
              onClick={() => {
                setTab(inArchive ? 'all' : 'archived');
                setPage(1);
              }}
              className={cn('inline-flex items-center gap-1.5 rounded-md px-2 py-1 font-medium focus-visible:outline-[3px] focus-visible:outline-amber', inArchive ? 'bg-mint text-pine' : 'text-ink-2 hover:bg-subtle hover:text-ink')}
            >
              <Archive aria-hidden className="h-4 w-4" />
              Archived
              {!!meta?.archived && <span>{meta.archived}</span>}
              {!!meta?.archivedUnread && (
                <span aria-label={`${meta.archivedUnread} unread in Archived`} className="min-w-[19px] rounded-full bg-amber px-1 text-center text-[11px] leading-[19px] font-semibold text-amber-ink">
                  {meta.archivedUnread}
                </span>
              )}
            </button>
          </div>
        </div>
        <div aria-busy={list.isPlaceholderData} className={cn('min-h-0 flex-1 overflow-y-auto', list.isPlaceholderData && 'opacity-60')}>
          {list.isPending ? (
            <PageLoading />
          ) : list.isError && !list.data ? (
            <PageError text="The messages could not be loaded." onRetry={() => void list.refetch()} />
          ) : rows.length === 0 ? (
            <EmptyState icon={MessageSquare} title={q ? 'No project found' : inArchive ? 'Nothing archived' : 'No projects yet'} text={q ? 'Try another client or order number.' : inArchive ? 'Open a chat and choose Archive for me in the ⋯ menu.' : undefined} />
          ) : (
            <ul aria-label="Conversations">
              {rows.map((c) => (
                <Conversation key={c.projectId} c={c} open={c.projectId === openId} />
              ))}
            </ul>
          )}
        </div>
        {meta && meta.totalPage > 1 && (
          <div className="shrink-0 border-t border-line px-3.5">
            <Pager compact meta={meta} onPage={setPage} />
          </div>
        )}
      </section>
      <section aria-label="Conversation" className={cn('min-w-0 flex-1', !openId && 'hidden items-center justify-center min-[1100px]:flex')}>
        {openId ? (
          <InboxContext.Provider value={true}>
            <OrderPage key={openId} projectId={openId} />
          </InboxContext.Provider>
        ) : (
          <EmptyState icon={MessageSquare} title="Pick a project" text="Choose a project on the left to read and write." />
        )}
      </section>
    </div>
  );
}
