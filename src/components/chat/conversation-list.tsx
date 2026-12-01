'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { BellOff, ChevronDown, Pin, Plus, Search, Star, ChevronsUpDown } from 'lucide-react';
import { useSession } from '@/lib/auth/session';
import { conversationPhoto, conversationTitle, formatListTime, isMuted, previewOf } from '@/lib/chat/format';
import { readDraft } from '@/lib/chat/draft';
import { useConversations, useLiveConversations, useMarkUnread, useMute, usePin } from '@/lib/chat/hooks';
import type { Conversation, MuteDuration } from '@/lib/chat/types';
import { cn } from '@/lib/utils';
import { Avatar } from './avatar';
import { EnableDesktopNotifications } from './chat-notifier';
import { SearchPanel } from './search-panel';
import { StarredDialog } from './starred-dialog';
import { ProjectGroupDialog } from './project-group-dialog';
import { Input } from '@/components/ui/input';

export const MUTE_CHOICES: { value: MuteDuration; label: string }[] = [
  { value: '8h', label: 'Mute for 8 hours' },
  { value: '1w', label: 'Mute for 1 week' },
  { value: 'always', label: 'Mute always' },
  { value: 'off', label: 'Unmute' },
];

function Row({ c, myId, active }: { c: Conversation; myId: string; active: boolean }) {
  const mute = useMute();
  const [open, setOpen] = useState(false);
  const markUnread = useMarkUnread();
  const pin = usePin();
  const pinned = Boolean(c.pinnedAt) && !c.isArchived;
  const title = conversationTitle(c);
  const muted = isMuted(c);
  // An unsent draft replaces the preview, except in the chat that is open.
  const draft = active ? '' : readDraft(c.id).trim();
  return (
    <li className={cn('group relative', active && 'bg-brand-soft')}>
      <Link
        href={`/chat/${c.id}`}
        aria-current={active ? 'page' : undefined}
        className="flex h-16 items-center gap-3 px-3 hover:bg-surface focus-visible:outline-2 focus-visible:outline-ring"
      >
        <Avatar name={title} photoKey={conversationPhoto(c)} className="h-10 w-10 text-sm" />
        <span className="flex h-full min-w-0 flex-1 flex-col justify-center border-b border-line">
          <span className="flex items-baseline justify-between gap-2">
            <span className={cn('truncate text-sm leading-6', c.unreadCount > 0 && !muted ? 'font-semibold' : 'font-medium')}>{title}</span>
            <span className={cn('shrink-0 text-xs', c.unreadCount > 0 && !muted ? 'text-brand' : 'text-ink-3')}>{formatListTime(c.lastMessageAt)}</span>
          </span>
          <span className="flex items-center justify-between gap-2">
            {draft ? (
              <span className="truncate text-[13px] text-ink-2">
                <span className="text-accent-bar">Draft: </span>
                {draft}
              </span>
            ) : (
              <span className="truncate text-[13px] leading-5 text-ink-2">{previewOf(c, myId)}</span>
            )}
            <span className="flex shrink-0 items-center gap-1">
              {muted && <BellOff aria-label="Muted" className="h-3.5 w-3.5 text-muted-foreground" />}
              {pinned && <Pin aria-label="Pinned" className="h-3.5 w-3.5 text-muted-foreground" />}
              {c.unreadCount > 0 && (
                <span className={cn('flex h-5 min-w-5 items-center justify-center rounded-full px-1.5 text-xs font-medium', muted ? 'bg-surface-2 text-ink-2' : 'bg-accent-bar text-white')} aria-label={`${c.unreadCount} unread`}>
                  {c.unreadCount > 99 ? '99+' : c.unreadCount}
                </span>
              )}
            </span>
          </span>
        </span>
      </Link>
      <button
        type="button"
        aria-label={`Options for ${title}`}
        aria-expanded={open}
        className="absolute top-8 right-3 flex h-8 w-8 items-center justify-center rounded-full bg-surface text-ink-2 opacity-100 hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring md:opacity-0 md:group-focus-within:opacity-100 md:group-hover:opacity-100"
        onClick={() => setOpen((v) => !v)}
      >
        <ChevronDown aria-hidden className="h-5 w-5" />
      </button>
      {open && (
        <ul role="menu" className="animate-in fade-in zoom-in-95 duration-100 chat-menu-shadow absolute top-[60px] right-3 z-10 w-52 rounded-lg bg-background py-2">
          {!c.isArchived && (
            <li role="none">
              <button
                role="menuitem"
                type="button"
                className="block w-full px-3 py-2 text-left text-sm hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-ring"
                onClick={() => pin.mutate({ id: c.id, pinned: !pinned }, { onSuccess: () => setOpen(false) })}
              >
                {pinned ? 'Unpin chat' : 'Pin chat'}
              </button>
              {pin.isError && (
                <p role="alert" className="px-3 pb-2 text-xs text-late-text">
                  {pin.error instanceof Error ? pin.error.message : 'Could not pin this chat'}
                </p>
              )}
            </li>
          )}
          {MUTE_CHOICES.filter((m) => (m.value === 'off' ? muted : true)).map((m) => (
            <li key={m.value} role="none">
              <button
                role="menuitem"
                type="button"
                className="block w-full px-3 py-2 text-left text-sm hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-ring"
                onClick={() => {
                  setOpen(false);
                  mute.mutate({ id: c.id, duration: m.value });
                }}
              >
                {m.label}
              </button>
            </li>
          ))}
          {c.unreadCount === 0 && !active && (
            <li role="none">
              <button
                role="menuitem"
                type="button"
                className="block w-full px-3 py-2 text-left text-sm hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-ring"
                onClick={() => {
                  setOpen(false);
                  markUnread.mutate(c.id);
                }}
              >
                Mark as unread
              </button>
            </li>
          )}
        </ul>
      )}
    </li>
  );
}

/** The left column of Chat: every conversation, newest first, live. */
export function ConversationList({ onQuickSwitch }: { onQuickSwitch?: () => void }) {
  const { user } = useSession();
  const params = useParams<{ id?: string }>();
  const openId = params?.id ?? null;
  const myId = user?.id ?? '';
  const [showArchived, setShowArchived] = useState(false);
  const [dialog, setDialog] = useState<'group' | 'starred' | null>(null);
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState<'all' | 'unread' | 'groups'>('all');
  const active = useConversations(false);
  const archived = useConversations(true);
  useLiveConversations(myId, openId);

  const all = (showArchived ? archived : active).data ?? [];
  const unreadChats = all.filter((c) => c.unreadCount > 0).length;
  const list = showArchived ? all : filter === 'unread' ? all.filter((c) => c.unreadCount > 0) : filter === 'groups' ? all.filter((c) => c.type === 'GROUP') : all;
  const loading = (showArchived ? archived : active).isLoading;

  return (
    <div className="flex h-full flex-col">
      <div className="flex h-[59px] shrink-0 items-center justify-between gap-2 bg-surface px-4">
        <h1 className="text-xl font-semibold text-ink">Chat</h1>
        <div className="flex gap-1">
          <button type="button" aria-label="Starred messages" title="Starred messages" className="flex h-10 w-10 items-center justify-center rounded-full text-ink-2 hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-ring" onClick={() => setDialog('starred')}>
            <Star aria-hidden className="h-5 w-5" />
          </button>
          {/* "New chat" became "New group" (ADR 0030): chat holds groups only. */}
          <button type="button" aria-label="New group" title="New group (pick the client and order)" className="flex h-10 w-10 items-center justify-center rounded-full bg-brand text-white hover:bg-brand-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring" onClick={() => setDialog('group')}>
            <Plus aria-hidden className="h-6 w-6" />
          </button>
        </div>
      </div>
      <EnableDesktopNotifications />
      <div className="flex items-center gap-1 px-3 py-2">
        <div className="relative flex-1">
          <Search aria-hidden className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-ink-2" />
          <Input className="pl-10" aria-label="Search groups and messages" type="search" value={q} placeholder="Search groups and messages" onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.key === 'Escape' && setQ('')} />
        </div>
        {onQuickSwitch && (
          <button type="button" title="Quick switch (Ctrl+K)" aria-label="Go to a group (Ctrl+K)" className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-ink-2 hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-ring" onClick={onQuickSwitch}>
            <ChevronsUpDown aria-hidden className="h-5 w-5" />
          </button>
        )}
      </div>
      {q.trim() !== '' ? (
        <div className="min-h-0 flex-1">
          <SearchPanel q={q} openId={openId} onDone={() => setQ('')} />
        </div>
      ) : (
      <>
      {!showArchived && (
        <div role="group" aria-label="Filter chats" className="flex gap-2 px-3 pb-2">
          {([
            { v: 'all', label: 'All' },
            { v: 'unread', label: unreadChats > 0 ? `Unread ${unreadChats}` : 'Unread' },
            { v: 'groups', label: 'Groups' },
          ] as const).map((f) => (
            <button
              key={f.v}
              type="button"
              aria-pressed={filter === f.v}
              className={cn('rounded-full border px-3 py-1 text-sm focus-visible:outline-2 focus-visible:outline-ring', filter === f.v ? 'border-transparent bg-accent-soft font-medium text-brand' : 'border-line text-ink-2 hover:bg-surface')}
              onClick={() => setFilter(f.v)}
            >
              {f.label}
            </button>
          ))}
        </div>
      )}
      <div role="tablist" aria-label="Conversation lists" className="flex border-b border-line text-sm">
        {[
          { v: false, label: 'Chats' },
          { v: true, label: `Archived${archived.data?.length ? ` (${archived.data.length})` : ''}` },
        ].map((t) => (
          <button
            key={String(t.v)}
            role="tab"
            type="button"
            aria-selected={showArchived === t.v}
            className={cn('flex-1 border-b-2 px-3 py-2.5 focus-visible:outline-2 focus-visible:outline-ring', showArchived === t.v ? 'border-brand font-medium text-brand' : 'border-transparent text-ink-2')}
            onClick={() => setShowArchived(t.v)}
          >
            {t.label}
          </button>
        ))}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">
        {loading ? (
          <p className="p-4 text-sm text-muted-foreground">Loading chats…</p>
        ) : list.length === 0 ? (
          <p className="p-4 text-sm text-muted-foreground">
            {showArchived ? 'No archived groups.' : 'No groups yet. Make one with New group.'}
          </p>
        ) : (
          <ul aria-label={showArchived ? 'Archived conversations' : 'Conversations'}>
            {list.map((c) => (
              <Row key={c.id} c={c} myId={myId} active={c.id === openId} />
            ))}
          </ul>
        )}
      </div>
      </>
      )}
      {dialog === 'group' && <ProjectGroupDialog onClose={() => setDialog(null)} />}
      {dialog === 'starred' && <StarredDialog myId={myId} onClose={() => setDialog(null)} />}
    </div>
  );
}
