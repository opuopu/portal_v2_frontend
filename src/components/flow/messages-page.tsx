'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { MessageSquare } from 'lucide-react';
import { Pager } from '@/components/pager';
import { Input } from '@/components/ui/input';
import { useConversations } from '@/lib/flow/api';
import { orderPath } from '@/lib/flow/old-links';
import { useFlowRole } from '@/lib/flow/role';
import type { ConversationRow, MessagesTab } from '@/lib/flow/types';
import { cn } from '@/lib/utils';
import { niceWhen } from '@/lib/when';
import { PageError, PageLoading } from './admin/states';
import { Box, EmptyState, PageHead, Tabs } from './parts';

const LIMIT = 20;
const SIDE = { OPERATION: 'Operation', SALES: 'Sales' } as const;

/** One conversation: the client, who wrote last and what, and how many messages are unread. */
function Conversation({ c }: { c: ConversationRow }) {
  const fresh = c.unread > 0;
  return (
    <li className="border-b border-line last:border-b-0">
      <Link href={orderPath(c.projectId)} className="flex items-center gap-3 rounded-md px-1 py-3 hover:bg-subtle focus-visible:outline-[3px] focus-visible:outline-amber">
        <span className="min-w-0 flex-1">
          <span className="flex flex-wrap items-baseline gap-x-2">
            <b className={cn('[overflow-wrap:anywhere]', fresh ? 'font-semibold' : 'font-medium')}>{c.clientName || c.name}</b>
            <small className="f-small">{c.orderNumber}</small>
          </span>
          <span className={cn('block truncate text-sm', fresh ? 'text-ink' : 'text-ink-2')}>
            {c.last.mine ? 'You' : `${c.last.byName} (${SIDE[c.last.side]})`}: {c.last.text}
          </span>
        </span>
        <span className="flex shrink-0 flex-col items-end gap-1">
          <span className="text-[13px] whitespace-nowrap text-ink-2">{niceWhen(c.last.at)}</span>
          {fresh && (
            <span aria-label={`${c.unread} unread`} className="min-w-[21px] rounded-full bg-amber px-1.5 py-px text-center text-[12px] font-semibold text-amber-ink">
              {c.unread > 99 ? '99+' : c.unread}
            </span>
          )}
        </span>
      </Link>
    </li>
  );
}

/** /messages: every conversation the person can open, the newest message first. Opening one marks it read. */
export function MessagesPage() {
  const { role } = useFlowRole();
  // Someone who follows every project starts on All; a team starts on what is new.
  const everything = role === 'SUPER_ADMIN' || role === 'VIEWER';
  const [picked, setPicked] = useState<MessagesTab | null>(null);
  const tab = picked ?? (everything ? 'all' : 'unread');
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
  // Reading the last conversation of the last page leaves that page empty: step back to one that exists.
  if (meta && !list.isPlaceholderData && page > 1 && page > meta.totalPage) setPage(Math.max(1, meta.totalPage));

  return (
    <>
      <PageHead title="Messages" />
      <Tabs
        label="Messages"
        options={[
          { value: 'unread', label: 'Unread', count: meta?.tabs.unread },
          { value: 'all', label: 'All', count: meta?.tabs.all },
        ]}
        value={tab}
        onChange={(t) => {
          setPicked(t);
          setPage(1);
        }}
      />
      <Input type="search" aria-label="Search messages by client or order" placeholder="Client or order number" maxLength={100} className="mb-4 w-72 max-w-full" value={text} onChange={(e) => setText(e.target.value)} />
      {list.isPending ? (
        <PageLoading />
      ) : list.isError && !list.data ? (
        <PageError text="The messages could not be loaded." onRetry={() => void list.refetch()} />
      ) : rows.length === 0 ? (
        <EmptyState page icon={MessageSquare} title={q ? 'No conversation found' : tab === 'unread' ? 'No new messages' : 'No messages yet'} text={q ? 'Try another client or order number.' : undefined} />
      ) : (
        <div aria-busy={list.isPlaceholderData} className={list.isPlaceholderData ? 'opacity-60' : undefined}>
          <Box>
            <ul aria-label="Conversations">
              {rows.map((c) => (
                <Conversation key={c.projectId} c={c} />
              ))}
            </ul>
          </Box>
          <Pager meta={meta} onPage={setPage} />
        </div>
      )}
    </>
  );
}
