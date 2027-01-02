'use client';

import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Archive, Funnel, MessageSquare, Pin, PinOff } from 'lucide-react';
import { Pager } from '@/components/pager';
import { Select } from '@/components/ui/controls';
import { Avatar } from '@/components/ui/display';
import { Input } from '@/components/ui/input';
import { MAX_PINS, TOO_MANY_PINS, useBdtProfiles, useConversations, usePinChat, usePins } from '@/lib/flow/api';
import { chatPath } from '@/lib/flow/old-links';
import { useFlowRole } from '@/lib/flow/role';
import type { ConversationRow, MessagesTab } from '@/lib/flow/types';
import { cn } from '@/lib/utils';
import { niceWhen } from '@/lib/when';
import { plainMentions } from '@/lib/work/mentions';
import { PageError, PageLoading } from './admin/states';
import { useToast } from './admin/toast';
import { sayError } from './order/order-files';
import { BellLink } from '@/components/shell/top-bar';
import { InboxContext } from './order/inbox';
import { OrderPage } from './order-page';
import { EmptyState } from './parts';

const LIMIT = 20;
const SIDE = { OPERATION: 'Operation', SALES: 'Sales' } as const;
const FILTER_BTN = 'inline-flex items-center gap-1.5 rounded-md px-2 py-1 font-medium focus-visible:outline-[3px] focus-visible:outline-amber';

/** How long a finger rests on a chat before its menu opens, and how far it may move meanwhile. */
const LONG_PRESS_MS = 500;
const LONG_PRESS_SLOP = 10;

/** ADR 0156: a long press on a phone opens the chat's menu. Moving the finger (scrolling) cancels it. */
function useLongPress(onLongPress: (() => void) | undefined) {
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const start = useRef<{ x: number; y: number } | null>(null);
  const fired = useRef(false);
  const touch = useRef(false);
  const stop = () => {
    clearTimeout(timer.current);
    start.current = null;
  };
  useEffect(() => () => clearTimeout(timer.current), []);
  if (!onLongPress) return {};
  return {
    onPointerDown: (e: ReactPointerEvent) => {
      touch.current = e.pointerType === 'touch';
      fired.current = false;
      if (!touch.current) return;
      start.current = { x: e.clientX, y: e.clientY };
      clearTimeout(timer.current);
      timer.current = setTimeout(() => {
        fired.current = true;
        start.current = null;
        onLongPress();
      }, LONG_PRESS_MS);
    },
    onPointerMove: (e: ReactPointerEvent) => {
      if (start.current && Math.hypot(e.clientX - start.current.x, e.clientY - start.current.y) > LONG_PRESS_SLOP) stop();
    },
    onPointerUp: stop,
    onPointerCancel: stop,
    onPointerLeave: stop,
    // The press opened the menu: it does not also open the chat or the phone's own link menu.
    onClick: (e: React.MouseEvent) => {
      if (fired.current) e.preventDefault();
      fired.current = false;
    },
    onContextMenu: (e: React.MouseEvent) => {
      if (touch.current) e.preventDefault();
    },
  };
}

/** One conversation: the client, who wrote last and what, and how many messages are unread. */
function Conversation({ c, open, unreadOnly, pin, onMenu }: { c: ConversationRow; open: boolean; unreadOnly: boolean; /** ADR 0156: null where a chat cannot be pinned (Archived). */ pin: { pinned: boolean; onToggle: () => void } | null; onMenu?: () => void }) {
  const fresh = c.unread > 0;
  const name = c.clientName || c.name;
  const pinned = !!pin?.pinned;
  const press = useLongPress(onMenu);
  return (
    <li className="group relative border-b border-line last:border-b-0">
      <Link
        href={unreadOnly ? `${chatPath(c.projectId)}&unread=1` : chatPath(c.projectId)}
        scroll={false}
        aria-current={open ? 'true' : undefined}
        data-chat={c.projectId}
        {...press}
        className={cn('flex items-start gap-3 border-l-[3px] px-3.5 py-3 [-webkit-touch-callout:none] pointer-coarse:select-none focus-visible:outline-[3px] focus-visible:-outline-offset-[3px] focus-visible:outline-amber', open ? 'border-accent-bar bg-subtle' : 'border-transparent hover:bg-subtle')}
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
          {/* Room for the pin button, which shows on hover with a mouse and stays on a pinned chat. */}
          <span className={cn('flex items-center gap-2', pin && 'pointer-fine:group-focus-within:pr-9 pointer-fine:group-hover:pr-9', pinned && 'pointer-fine:pr-9')}>
            <span className={cn('min-w-0 flex-1 truncate text-sm', fresh ? 'text-ink' : 'text-ink-2')}>
              {c.last ? `${c.last.mine ? 'You' : `${c.last.byName} (${c.bdt && c.last.side === 'OPERATION' ? 'BDT' : SIDE[c.last.side]})`}: ${plainMentions(c.last.text)}` : 'No messages yet'}
            </span>
            {!!c.unreadMentions && (
              <span aria-label="You were mentioned" title="You were mentioned" data-mention-badge className="flex h-[21px] w-[21px] shrink-0 items-center justify-center rounded-full bg-primary text-[12px] font-semibold text-primary-foreground">
                @
              </span>
            )}
            {pinned && <Pin aria-hidden className="h-3.5 w-3.5 shrink-0 fill-current text-pine pointer-fine:hidden" />}
            {fresh && (
              <span aria-label={`${c.unread} unread`} className="min-w-[21px] shrink-0 rounded-full bg-amber px-1.5 py-px text-center text-[12px] font-semibold text-amber-ink">
                {c.unread > 99 ? '99+' : c.unread}
              </span>
            )}
          </span>
        </span>
      </Link>
      {pin && (
        <button
          type="button"
          aria-pressed={pinned}
          aria-label={pinned ? `Unpin ${name}` : `Pin ${name} to top`}
          title={pinned ? 'Unpin' : 'Pin to top'}
          onClick={pin.onToggle}
          className={cn(
            'absolute right-3 bottom-2 hidden h-8 w-8 items-center justify-center rounded-md border border-line focus-visible:opacity-100 focus-visible:outline-[3px] focus-visible:outline-amber pointer-fine:flex',
            pinned ? 'bg-mint text-pine' : 'bg-paper text-ink-2 opacity-0 group-focus-within:opacity-100 group-hover:opacity-100 hover:text-ink',
          )}
        >
          <Pin aria-hidden className={cn('h-4 w-4', pinned && 'fill-current')} />
        </button>
      )}
    </li>
  );
}

/** ADR 0156: the menu a long press opens on a phone. A tap outside or Escape closes it. */
function ChatMenu({ projectId, name, pinned, onToggle, onClose }: { projectId: string; name: string; pinned: boolean; onToggle: () => void; onClose: () => void }) {
  const item = useRef<HTMLButtonElement>(null);
  // The finger that opened the menu may still send a tap; it does not close it at once.
  const openedAt = useRef(0);
  useEffect(() => {
    openedAt.current = Date.now();
  }, []);
  useEffect(() => {
    item.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      // The menu has one item, so Tab stays on it.
      if (e.key === 'Tab') {
        e.preventDefault();
        item.current?.focus();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);
  // On close the focus goes back to the chat's row. Pinning moves the row to the other list, so it is looked up again.
  useEffect(() => {
    const focusRow = () => document.querySelector<HTMLElement>(`[data-chat="${CSS.escape(projectId)}"]`)?.focus();
    return () => {
      focusRow();
      setTimeout(() => {
        if (document.activeElement === document.body) focusRow();
      }, 100);
    };
  }, [projectId]);
  const Icon = pinned ? PinOff : Pin;
  return (
    <div role="dialog" aria-modal="true" aria-label={name} className="fixed inset-0 z-30 flex items-end justify-center bg-veil p-4" onClick={(e) => e.target === e.currentTarget && Date.now() - openedAt.current > 400 && onClose()}>
      <div role="menu" aria-label={name} className="w-full max-w-[360px] overflow-hidden rounded-2xl border border-line bg-paper">
        <p className="truncate bg-subtle px-4 py-3 font-semibold">{name}</p>
        <button
          ref={item}
          type="button"
          role="menuitem"
          onClick={() => {
            onToggle();
            onClose();
          }}
          className="flex h-12 w-full items-center gap-3 border-t border-line px-4 text-left font-medium hover:bg-subtle focus-visible:outline-[3px] focus-visible:-outline-offset-[3px] focus-visible:outline-amber"
        >
          <Icon aria-hidden className="h-4 w-4 text-pine" />
          {pinned ? 'Unpin chat' : 'Pin chat'}
        </button>
      </div>
    </div>
  );
}

/** The heading over the pinned chats and over the rest. */
function SectionHead({ title, count, pinned = false }: { title: string; count?: string; pinned?: boolean }) {
  return (
    <h2 className={cn('flex items-center justify-between border-b border-line px-3.5 py-2 text-[12px] font-semibold', pinned ? 'bg-mint text-pine' : 'bg-wash text-ink-2')}>
      <span>{title}</span>
      {count && <span>{count}</span>}
    </h2>
  );
}

/**
 * /messages: every project on the left, the newest message first, and the conversation of `?project=` beside it.
 * Opening one marks it read. On a small screen the list and the conversation take turns.
 */
export function MessagesPage() {
  const params = useSearchParams();
  const openId = params?.get('project') || null;
  // Only chats with unread messages; kept in the address (`?unread=1`) so a refresh keeps it.
  const unreadOnly = params?.get('unread') === '1';
  // Only chats with an unread @mention of me (`?mentions=1`).
  const mentionsOnly = params?.get('mentions') === '1';
  const [tab, setTab] = useState<MessagesTab>('all');
  const [text, setText] = useState('');
  const [q, setQ] = useState('');
  const [page, setPage] = useState(1);
  // ADR 0104: BDT, which has no other orders, picks a profile.
  const { role } = useFlowRole();
  const isBdt = role === 'BDT';
  // ADR 0125: BDT updates have their own page; an old notification link to Messages goes there.
  const router = useRouter();
  const oldBdtLink = params?.get('bdt') === '1';
  const oldUpdate = params?.get('update') || null;
  useEffect(() => {
    if (oldBdtLink) router.replace(oldUpdate ? `/bdt?update=${encodeURIComponent(oldUpdate)}` : '/bdt');
  }, [oldBdtLink, oldUpdate, router]);
  const [profileId, setProfileId] = useState('');
  const profiles = useBdtProfiles({ enabled: isBdt });
  useEffect(() => {
    const t = setTimeout(() => {
      setQ(text.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(t);
  }, [text]);

  const setUnreadOnly = (on: boolean) => {
    const next = new URLSearchParams(params?.toString() ?? '');
    if (on) next.set('unread', '1');
    else next.delete('unread');
    const qs = next.toString();
    router.replace(qs ? `/messages?${qs}` : '/messages', { scroll: false });
    setPage(1);
  };

  const setMentionsOnly = (on: boolean) => {
    const next = new URLSearchParams(params?.toString() ?? '');
    if (on) next.set('mentions', '1');
    else next.delete('mentions');
    const qs = next.toString();
    router.replace(qs ? `/messages?${qs}` : '/messages', { scroll: false });
    setPage(1);
  };

  // A new page starts at its top, not where the last page was scrolled to.
  const listRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (listRef.current) listRef.current.scrollTop = 0;
  }, [page]);

  const list = useConversations({ tab, q, ...(profileId ? { profileId } : {}), ...(unreadOnly ? { unread: '1' as const } : {}), ...(mentionsOnly ? { mentions: '1' as const } : {}), page, limit: LIMIT });
  const meta = list.data?.meta;
  const rows = list.data?.rows ?? [];
  const unread = meta?.unread ?? 0;
  const inArchive = tab === 'archived';
  // ADR 0156: the caller's pinned chats sit on top of the plain list. With a search, a filter or Archived the list is as before.
  const pins = usePins();
  const pinMut = usePinChat();
  const toast = useToast();
  const [menuFor, setMenuFor] = useState<ConversationRow | null>(null);
  const pinned = pins.data ?? [];
  const pinIds = new Set(pinned.map((p) => p.projectId));
  const sectioned = tab === 'all' && !q && !unreadOnly && !mentionsOnly && !profileId;
  const showPinned = sectioned && page === 1 && pinned.length > 0;
  const rest = sectioned ? rows.filter((r) => !pinIds.has(r.projectId)) : rows;
  const togglePin = (projectId: string) => {
    const on = pinIds.has(projectId);
    if (!on && pinIds.size >= MAX_PINS) return toast.show(TOO_MANY_PINS);
    pinMut.mutate({ projectId, pinned: !on }, { onError: (e) => toast.show(sayError(e)) });
  };
  const pinOf = (c: ConversationRow) => (inArchive ? null : { pinned: pinIds.has(c.projectId), onToggle: () => togglePin(c.projectId) });
  const item = (c: ConversationRow) => <Conversation key={c.projectId} c={c} open={c.projectId === openId} unreadOnly={unreadOnly} pin={pinOf(c)} onMenu={inArchive ? undefined : () => setMenuFor(c)} />;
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
            <span className={cn('mr-auto', unread ? 'font-semibold text-mine-text' : 'text-ink-2')}>{`${unread.toLocaleString('en-US')} unread`}</span>
            <button
              type="button"
              aria-pressed={unreadOnly}
              aria-label="Show unread only"
              title="Show unread only"
              onClick={() => setUnreadOnly(!unreadOnly)}
              className={cn(FILTER_BTN, 'border', unreadOnly ? 'border-primary bg-mint text-pine' : 'border-transparent text-ink-2 hover:bg-subtle hover:text-ink')}
            >
              <Funnel aria-hidden className="h-4 w-4" />
              {unreadOnly && <span>Unread</span>}
            </button>
            <button
              type="button"
              aria-pressed={mentionsOnly}
              onClick={() => setMentionsOnly(!mentionsOnly)}
              className={cn(FILTER_BTN, 'border', mentionsOnly ? 'border-primary bg-mint text-pine' : 'border-transparent text-ink-2 hover:bg-subtle hover:text-ink')}
            >
              <span aria-hidden className="font-semibold">
                @
              </span>
              Mentions
              {!!meta?.unreadMentions && <span>· {meta.unreadMentions}</span>}
            </button>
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
        {unreadOnly && (
          <div className="flex shrink-0 items-center justify-between border-b border-line bg-subtle px-3.5 py-2 text-[12px] text-ink-2">
            <span role="status">{`Showing unread chats only · ${(meta?.total ?? 0).toLocaleString('en-US')}`}</span>
            <button type="button" onClick={() => setUnreadOnly(false)} className="font-medium text-link underline focus-visible:outline-[3px] focus-visible:outline-amber">
              Show all
            </button>
          </div>
        )}
        <div ref={listRef} aria-busy={list.isPlaceholderData} className={cn('min-h-0 flex-1 overflow-y-auto', list.isPlaceholderData && 'opacity-60')}>
          {list.isPending ? (
            <PageLoading />
          ) : list.isError && !list.data ? (
            <PageError text="The messages could not be loaded." onRetry={() => void list.refetch()} />
          ) : rows.length === 0 && !showPinned ? (
            <EmptyState icon={MessageSquare} title={q || profileId ? 'No project found' : mentionsOnly ? 'No unread mentions' : unreadOnly ? 'No unread chats' : inArchive ? 'Nothing archived' : isBdt ? 'No running orders' : 'No projects yet'} text={q ? 'Try another client or order number.' : unreadOnly || mentionsOnly ? 'You are all caught up.' : inArchive ? 'Open a chat and choose Archive for me in the ⋯ menu.' : isBdt ? 'Add an order on the Orders page. Delivered ones are there too.' : undefined} />
          ) : showPinned ? (
            <>
              <SectionHead pinned title="Pinned" count={`${pinned.length} of ${MAX_PINS}`} />
              <ul aria-label="Pinned chats">{pinned.map(item)}</ul>
              {rest.length > 0 && (
                <>
                  <SectionHead title="All chats" />
                  <ul aria-label="Conversations">{rest.map(item)}</ul>
                </>
              )}
            </>
          ) : (
            <ul aria-label="Conversations">{rest.map(item)}</ul>
          )}
        </div>
        {meta && meta.totalPage > 1 && (
          <div className="shrink-0 border-t border-line px-3.5">
            <Pager compact meta={meta} onPage={setPage} />
          </div>
        )}
      </section>
      {menuFor && <ChatMenu projectId={menuFor.projectId} name={menuFor.clientName || menuFor.name} pinned={pinIds.has(menuFor.projectId)} onToggle={() => togglePin(menuFor.projectId)} onClose={() => setMenuFor(null)} />}
      {toast.node}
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
