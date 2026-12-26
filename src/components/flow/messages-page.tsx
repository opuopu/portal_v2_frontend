'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Archive, Briefcase, MessageSquare } from 'lucide-react';
import { BdtUpdateDetail, BdtUpdateList } from '@/components/bdt-updates/bdt-inbox';
import { useWorkCounts } from '@/components/notifications/unread';
import { Pager } from '@/components/pager';
import { Select } from '@/components/ui/controls';
import { Avatar } from '@/components/ui/display';
import { Input } from '@/components/ui/input';
import type { BdtUpdate } from '@/lib/bdt-updates/api';
import { useBdtProfiles, useConversations } from '@/lib/flow/api';
import { chatPath } from '@/lib/flow/old-links';
import { isSales, useFlowRole } from '@/lib/flow/role';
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
const FILTER_BTN = 'inline-flex items-center gap-1.5 rounded-md px-2 py-1 font-medium focus-visible:outline-[3px] focus-visible:outline-amber';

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
          {(c.orderNumber !== name || c.bdt || c.team) && (
            <small className="f-small block truncate">
              {c.bdt && <b className="font-semibold text-link">BDT </b>}
              {[c.orderNumber !== name && c.orderNumber, c.bdt && c.profile, c.team].filter(Boolean).join(' · ')}
            </small>
          )}
          <span className="flex items-center gap-2">
            <span className={cn('min-w-0 flex-1 truncate text-sm', fresh ? 'text-ink' : 'text-ink-2')}>
              {c.last ? `${c.last.mine ? 'You' : `${c.last.byName} (${c.bdt && c.last.side === 'OPERATION' ? 'BDT' : SIDE[c.last.side]})`}: ${c.last.text}` : 'No messages yet'}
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
  const params = useSearchParams();
  const openId = params?.get('project') || null;
  const [tab, setTab] = useState<MessagesTab>('all');
  const [text, setText] = useState('');
  const [q, setQ] = useState('');
  const [page, setPage] = useState(1);
  // ADR 0104: Sales and the Super Admin can show only the running BDT orders; BDT, which has no others, picks a profile.
  const { role } = useFlowRole();
  const isBdt = role === 'BDT';
  const picksBdt = isSales(role) || role === 'SUPER_ADMIN' || role === 'VIEWER';
  // ADR 0123: the BDT filter now lists BDT's Send updates (To send, Sent) instead of the old BDT order threads.
  const [onlyBdt, setOnlyBdt] = useState(() => params?.get('bdt') === '1');
  const [update, setUpdate] = useState<BdtUpdate | null>(null);
  const wantUpdate = params?.get('update') || null;
  const toSend = useWorkCounts()?.bdtToSend ?? 0;
  const showBdt = picksBdt && onlyBdt && tab === 'all';
  const [profileId, setProfileId] = useState('');
  const profiles = useBdtProfiles({ enabled: isBdt });
  useEffect(() => {
    const t = setTimeout(() => {
      setQ(text.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(t);
  }, [text]);

  const list = useConversations({ tab, q, ...(profileId ? { profileId } : {}), page, limit: LIMIT });
  const meta = list.data?.meta;
  const rows = list.data?.rows ?? [];
  const unread = meta?.unread ?? 0;
  const inArchive = tab === 'archived';
  // The list can get shorter than the page that is open: step back to one that exists.
  if (meta && !list.isPlaceholderData && page > 1 && page > meta.totalPage) setPage(Math.max(1, meta.totalPage));

  return (
    <div className="flex h-[calc(100dvh-var(--shell-top)-var(--shell-banner,0px))] min-h-[420px]">
      <section aria-label="Chats" className={cn('flex w-full min-w-0 flex-col border-line bg-paper min-[1100px]:w-[360px] min-[1100px]:shrink-0 min-[1100px]:border-r', (showBdt ? update : openId) && 'max-[1099px]:hidden')}>
        <div className="shrink-0 border-b border-line px-3.5 pt-3.5 pb-3">
          <div className="mb-3 flex min-h-7 items-center gap-2.5">
            <h1 className="text-xl font-semibold">Messages</h1>
            <div className="-my-2 -mr-1 ml-auto max-[1099px]:hidden">
              <BellLink />
            </div>
          </div>
          {!showBdt && <Input type="search" aria-label="Search projects by client or order" placeholder="Search client or order" maxLength={100} value={text} onChange={(e) => setText(e.target.value)} />}
          {isBdt && (
            <div className="mt-2">
              <Select
                aria-label="Profile"
                className="w-full"
                value={profileId}
                onChange={(e) => {
                  setProfileId(e.target.value);
                  setPage(1);
                }}
              >
                <option value="">All profiles</option>
                {(profiles.data ?? []).map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </Select>
            </div>
          )}
          <div className="mt-2 -mb-1 flex items-center gap-1 text-[13px]">
            <span className={cn('mr-auto', showBdt ? 'text-ink-2' : unread ? 'font-semibold text-mine-text' : 'text-ink-2')}>{showBdt ? 'Updates from BDT' : `${unread.toLocaleString('en-US')} unread`}</span>
            {picksBdt && (
              <button
                type="button"
                aria-pressed={onlyBdt && !inArchive}
                onClick={() => {
                  setOnlyBdt(inArchive || !onlyBdt);
                  setUpdate(null);
                  setTab('all');
                  setPage(1);
                }}
                className={cn(FILTER_BTN, onlyBdt && !inArchive ? 'bg-mint text-pine' : 'text-ink-2 hover:bg-subtle hover:text-ink')}
              >
                <Briefcase aria-hidden className="h-4 w-4" />
                BDT messages
                {toSend > 0 && (
                  <span aria-label={`${toSend} to send in BDT messages`} className="min-w-[19px] rounded-full bg-amber px-1 text-center text-[11px] leading-[19px] font-semibold text-amber-ink">
                    {toSend}
                  </span>
                )}
              </button>
            )}
            <button
              type="button"
              aria-pressed={inArchive}
              onClick={() => {
                setTab(inArchive ? 'all' : 'archived');
                setPage(1);
              }}
              className={cn(FILTER_BTN, inArchive ? 'bg-mint text-pine' : 'text-ink-2 hover:bg-subtle hover:text-ink')}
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
        {showBdt ? (
          <BdtUpdateList selectedId={update?.id ?? null} wantId={wantUpdate} onSelect={setUpdate} />
        ) : (
        <div aria-busy={list.isPlaceholderData} className={cn('min-h-0 flex-1 overflow-y-auto', list.isPlaceholderData && 'opacity-60')}>
          {list.isPending ? (
            <PageLoading />
          ) : list.isError && !list.data ? (
            <PageError text="The messages could not be loaded." onRetry={() => void list.refetch()} />
          ) : rows.length === 0 ? (
            <EmptyState icon={MessageSquare} title={q || profileId ? 'No project found' : inArchive ? 'Nothing archived' : isBdt ? 'No running orders' : 'No projects yet'} text={q ? 'Try another client or order number.' : inArchive ? 'Open a chat and choose Archive for me in the ⋯ menu.' : isBdt ? 'Add an order on the Orders page. Delivered ones are there too.' : undefined} />
          ) : (
            <ul aria-label="Conversations">
              {rows.map((c) => (
                <Conversation key={c.projectId} c={c} open={c.projectId === openId} />
              ))}
            </ul>
          )}
        </div>
        )}
        {!showBdt && meta && meta.totalPage > 1 && (
          <div className="shrink-0 border-t border-line px-3.5">
            <Pager compact meta={meta} onPage={setPage} />
          </div>
        )}
      </section>
      <section aria-label="Conversation" className={cn('min-w-0 flex-1', !(showBdt ? update : openId) && 'hidden items-center justify-center min-[1100px]:flex')}>
        {showBdt ? (
          update ? (
            <BdtUpdateDetail key={update.id} update={update} onBack={() => setUpdate(null)} />
          ) : (
            <EmptyState icon={Briefcase} title="Pick an update" text="Choose an update from BDT on the left to copy it and mark it sent." />
          )
        ) : openId ? (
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
