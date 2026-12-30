'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Archive, Funnel } from 'lucide-react';
import { BellLink } from '@/components/shell/top-bar';
import { Avatar } from '@/components/ui/display';
import { ErrorState, Skeleton } from '@/components/ui/feedback';
import { Input } from '@/components/ui/input';
import { CHATS_HREF, chatHref, useDcChats, type DcFilter } from '@/lib/direct-clients/chat-api';
import type { DcChatItem } from '@/lib/direct-clients/types';
import { cn } from '@/lib/utils';
import { niceWhen } from '@/lib/when';
import { ago } from './format';

const FILTERS: { value: DcFilter; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'unread', label: 'Unread' },
  { value: 'waiting', label: 'Waiting reply' },
];
const chip = 'inline-flex h-10 items-center gap-1.5 rounded-full border px-3 text-xs font-medium focus-visible:outline-[3px] focus-visible:outline-amber min-[1100px]:h-8';

/** "You: …" or who wrote it. Beside a client's own name the Chats screen leaves the name out (design 02). */
function preview(c: DcChatItem, member: boolean): string {
  const m = c.lastMessage;
  if (!m) return 'No messages yet';
  const body = m.body ?? 'Message deleted';
  if (m.mine) return `You: ${body}`;
  return !member && (m.author === 'Client' || m.author === c.title) ? body : `${m.author}: ${body}`;
}

function Item({ c, open, member, unreadOnly }: { c: DcChatItem; open: boolean; member: boolean; unreadOnly: boolean }) {
  return (
    <li className="border-b border-line">
      <Link
        href={unreadOnly ? `${chatHref(c.clientId)}&unread=1` : chatHref(c.clientId)}
        scroll={false}
        aria-current={open ? 'true' : undefined}
        className={cn('flex items-start gap-3 px-4 py-3 focus-visible:outline-[3px] focus-visible:-outline-offset-[3px] focus-visible:outline-amber', open ? (member ? 'bg-subtle' : 'bg-brand-soft') : 'hover:bg-subtle')}
      >
        <Avatar name={c.title} size="lg" />
        <span className="min-w-0 flex-1">
          <span className="flex items-baseline justify-between gap-2">
            <b title={c.title} className={cn('min-w-0 truncate text-sm', c.unread > 0 ? 'font-semibold' : 'font-medium')}>
              {c.title}
            </b>
            {c.lastMessage && <span className="shrink-0 text-xs whitespace-nowrap text-ink-2">{member ? niceWhen(c.lastMessage.at) : ago(c.lastMessage.at)}</span>}
          </span>
          <span className="block truncate text-xs text-ink-2">{c.subtitle}</span>
          <span className="flex items-center gap-2">
            <span className={cn('min-w-0 flex-1 truncate text-[13px]', c.unread > 0 ? 'text-ink' : 'text-ink-2')}>
              {preview(c, member)}
            </span>
            {c.unread > 0 && (
              <span aria-label={`${c.unread} unread`} className={cn('min-w-[21px] shrink-0 rounded-full px-1.5 py-px text-center text-xs font-semibold', member ? 'bg-amber text-amber-ink' : 'bg-primary text-primary-foreground')}>
                {c.unread > 99 ? '99+' : c.unread}
              </span>
            )}
          </span>
        </span>
      </Link>
    </li>
  );
}

/** The left column. `member` is the one-item menu of Operations members, laid out like Messages. */
export function ChatList({ openId, member, unread }: { openId: string | null; member: boolean; unread: number }) {
  // The unread filter is kept in the address (`?unread=1`) so a refresh keeps it.
  const params = useSearchParams();
  const router = useRouter();
  const unreadOnly = params?.get('unread') === '1';
  const [otherFilter, setOtherFilter] = useState<Exclude<DcFilter, 'unread'>>('all');
  const filter: DcFilter = unreadOnly ? 'unread' : otherFilter;
  const setUnreadOnly = (on: boolean) => {
    const next = new URLSearchParams(params?.toString() ?? '');
    if (on) next.set('unread', '1');
    else next.delete('unread');
    const qs = next.toString();
    router.replace(qs ? `${CHATS_HREF}?${qs}` : CHATS_HREF, { scroll: false });
  };
  const setFilter = (f: DcFilter) => {
    if (f === 'unread') return setUnreadOnly(true);
    setOtherFilter(f);
    if (unreadOnly) setUnreadOnly(false);
  };
  const [archived, setArchived] = useState(false);
  const [text, setText] = useState('');
  const [search, setSearch] = useState('');
  useEffect(() => {
    const t = setTimeout(() => setSearch(text.trim()), 300);
    return () => clearTimeout(t);
  }, [text]);

  const list = useDcChats({ filter, search, archived });
  const rows = list.data?.pages.flatMap((p) => p.items) ?? [];
  const unreadChats = list.data?.pages[0]?.total;
  const more = () => {
    if (list.hasNextPage && !list.isFetchingNextPage) void list.fetchNextPage();
  };
  const archivedButton = (
    <button
      type="button"
      aria-pressed={archived}
      onClick={() => setArchived((v) => !v)}
      className={cn(chip, member ? 'border-transparent' : 'border-line', archived ? 'bg-brand-soft text-brand-2' : 'bg-paper text-ink-2 hover:bg-subtle')}
    >
      <Archive aria-hidden className="h-4 w-4" />
      Archived
    </button>
  );
  const empty = search ? 'No chat found. Try another search.' : archived ? 'Nothing archived.' : filter === 'unread' ? 'Nothing unread.' : filter === 'waiting' ? 'Nobody is waiting for a reply.' : 'No client chats yet. A chat appears when you are added to a client.';

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="shrink-0 border-b border-line px-4 pt-4 pb-3">
        <div className="mb-3 flex min-h-7 items-center justify-between gap-2">
          <h1 className="text-xl font-semibold">{member ? 'Direct Clients' : 'Chats'}</h1>
          <div className="-my-2 -mr-1 max-[1099px]:hidden">
            <BellLink />
          </div>
        </div>
        <Input type="search" aria-label="Search chats" placeholder={member ? 'Search project' : 'Search'} maxLength={100} value={text} onChange={(e) => setText(e.target.value)} />
        {member ? (
          <div className="mt-2 flex items-center justify-between gap-2 text-[13px]">
            <span className={cn('mr-auto', unread ? 'font-semibold text-mine-text' : 'text-ink-2')}>{`${unread} unread`}</span>
            <button
              type="button"
              aria-pressed={unreadOnly}
              aria-label="Show unread only"
              title="Show unread only"
              onClick={() => setUnreadOnly(!unreadOnly)}
              className={cn(chip, unreadOnly ? 'border-primary bg-brand-soft text-brand-2' : 'border-transparent bg-paper text-ink-2 hover:bg-subtle')}
            >
              <Funnel aria-hidden className="h-4 w-4" />
              {unreadOnly && <span>Unread</span>}
            </button>
            {archivedButton}
          </div>
        ) : (
          <div role="group" aria-label="Filter chats" className="mt-2 flex flex-wrap gap-2">
            {FILTERS.map((f) => (
              <button
                key={f.value}
                type="button"
                aria-pressed={filter === f.value}
                onClick={() => setFilter(f.value)}
                className={cn(chip, filter === f.value ? 'border-transparent bg-side text-side-active' : 'border-line bg-paper text-ink-2 hover:bg-subtle')}
              >
                {f.label}
              </button>
            ))}
            {archivedButton}
          </div>
        )}
      </div>
      {unreadOnly && (
        <div className="flex shrink-0 items-center justify-between border-b border-line bg-subtle px-4 py-2 text-xs text-ink-2">
          <span role="status">{unreadChats !== undefined ? `Showing unread chats only · ${unreadChats}` : 'Showing unread chats only'}</span>
          <button type="button" onClick={() => setUnreadOnly(false)} className="font-medium text-link underline focus-visible:outline-[3px] focus-visible:outline-amber">
            Show all
          </button>
        </div>
      )}
      <div
        className="min-h-0 flex-1 overflow-y-auto"
        onScroll={(e) => {
          const el = e.currentTarget;
          if (el.scrollHeight - el.scrollTop - el.clientHeight < 200) more();
        }}
      >
        {list.isPending ? (
          <div aria-label="Loading chats" role="status" className="space-y-3 p-4">
            {[0, 1, 2, 3].map((i) => (
              <Skeleton key={i} className="h-14" />
            ))}
          </div>
        ) : list.isError && !list.data ? (
          <div className="p-4">
            <ErrorState text="The chats could not be loaded." onRetry={() => void list.refetch()} />
          </div>
        ) : rows.length === 0 && !list.hasNextPage ? (
          <p className="px-4 py-10 text-center text-sm text-ink-2">{empty}</p>
        ) : (
          <>
            <ul aria-label="Client chats">
              {rows.map((c) => (
                <Item key={c.clientId} c={c} open={c.clientId === openId} member={member} unreadOnly={unreadOnly} />
              ))}
            </ul>
            <div className="p-3 text-center text-xs text-ink-2">
              {list.hasNextPage ? (
                <button type="button" className="h-10 rounded-md px-3 font-medium text-link hover:bg-subtle focus-visible:outline-[3px] focus-visible:outline-amber" disabled={list.isFetchingNextPage} onClick={more}>
                  {list.isFetchingNextPage ? 'Loading more…' : 'Load more chats'}
                </button>
              ) : (
                'No more chats'
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
