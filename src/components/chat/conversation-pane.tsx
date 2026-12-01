'use client';

import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { AlertCircle, ArrowLeft, BellOff, MoreVertical, PanelLeft, Trash2, X } from 'lucide-react';
import { api } from '@/lib/api';
import { useSession } from '@/lib/auth/session';
import { conversationPhoto, conversationTitle, isMuted } from '@/lib/chat/format';
import { Avatar } from './avatar';
import { useMute } from '@/lib/chat/hooks';
import { MUTE_CHOICES } from './conversation-list';
import { useChatLayout } from './chat-shell';
import { firstUnreadId } from '@/lib/chat/messages';
import { seenBy, typingText, usePresence, useReadCursors, useTyping, useTypingSender } from '@/lib/chat/live';
import { useMessages } from '@/lib/chat/use-messages';
import { useUploads } from '@/lib/chat/use-uploads';
import { useStarredIds, useToggleStar } from '@/lib/chat/stars';
import type { Conversation } from '@/lib/chat/types';
import { useConnectionState } from '@/lib/realtime/chat-events';
import { useMemo, useState } from 'react';
import { Button } from '@/components/ui/button';
import { SharedItemsDialog } from './chat-info';
import { GroupInfoDialog } from './group-info';
import { Composer, type ReplyTarget } from './composer';
import { MessageCtx } from './message-context';
import { PinnedStrip } from './pinned-strip';
import { MessageList } from './message-list';
import { DeleteDialog } from './delete-dialog';
import { RaiseIssueDialog } from './raise-issue';
import { SendAsUpdateDialog } from './send-as-update';

export const conversationKey = (id: string) => ['chat', 'conversation', id] as const;

export const useConversation = (id: string) =>
  useQuery({ queryKey: conversationKey(id), queryFn: () => api.request<Conversation>(`/conversations/${id}`), retry: false });

function Messages({ conversation, myId, aroundId, onRaise, onSendAsUpdate }: { conversation: Conversation; myId: string; aroundId: string | null; onRaise: (text?: string) => void; onSendAsUpdate: (text: string) => void }) {
  const m = useMessages(conversation.id, myId, aroundId);
  const [replyTo, setReplyTo] = useState<ReplyTarget | null>(null);
  const uploads = useUploads();
  const [dragging, setDragging] = useState(false);
  const [editRequest, setEditRequest] = useState<string | null>(null);
  const [selected, setSelected] = useState<Set<string> | null>(null);
  const [confirmHide, setConfirmHide] = useState(false);
  const starredIds = useStarredIds(conversation.id);
  const star = useToggleStar(conversation.id);
  const starred = useMemo(() => starredIds.data ?? new Set<string>(), [starredIds.data]);
  const projectId = conversation.type === 'PROJECT' ? conversation.projectId : null;
  const unreadFrom = conversation.unreadCount > 0 ? firstUnreadId(m.state.items, conversation.lastReadMessageId, myId) : null;
  const members = useMemo(() => conversation.members.map((p) => ({ userId: p.userId, fullName: p.fullName, avatarKey: p.avatarKey ?? null })), [conversation.members]);
  const readers = useReadCursors(conversation.id, conversation.members);
  const sendTyping = useTypingSender(conversation.id);
  // Newest message of mine that someone has seen: "Seen by" shows under it in a group.
  const lastSeenOwnId = useMemo(() => {
    const mine = [...m.state.items].reverse().find((x) => x.sender.id === myId && !x.deleted && seenBy(x.id, readers, myId).length > 0);
    return mine?.id ?? null;
  }, [m.state.items, readers, myId]);

  // "@all" is for group and project chats; in a large ordinary group only an Owner or Admin may use it (the server decides).
  const canMentionAll = conversation.type === 'PROJECT' || (conversation.type === 'GROUP' && (conversation.members.length <= 5 || conversation.myRole === 'OWNER' || conversation.myRole === 'ADMIN'));
  // Up arrow in an empty box: edit my newest message that can still be edited.
  const editLast = () => {
    const last = [...m.state.items].reverse().find((x) => x.sender.id === myId && !x.deleted && x.type === 'TEXT' && Boolean(x.body));
    if (last) setEditRequest(last.id);
  };

  const jumpTo = (id: string) => {
    const el = document.getElementById(`m-${id}`);
    el?.scrollIntoView({ block: 'center' });
    el?.classList.add('bg-accent-soft');
    setTimeout(() => el?.classList.remove('bg-accent-soft'), 1500);
  };
  const ctx = useMemo(
    () => ({
      myId,
      myRole: conversation.myRole,
      members,
      readers,
      lastSeenOwnId,
      react: (id: string, emoji: string, active: boolean) => void m.react(id, emoji, active),
      edit: m.edit,
      remove: m.remove,
      hide: m.hide,
      selected,
      startSelect: (id: string) => setSelected(new Set([id])),
      toggleSelect: (id: string) =>
        setSelected((s) => {
          const next = new Set(s ?? []);
          if (next.has(id)) next.delete(id);
          else next.add(id);
          return next;
        }),
      pin: m.pin,
      reply: (msg: { id: string; sender: { fullName: string }; body: string | null }) =>
        setReplyTo({ id: msg.id, name: msg.sender.fullName, preview: (msg.body ?? '').slice(0, 120) }),
      jumpTo,
      starred,
      toggleStar: (id: string, on: boolean) => star.mutate({ id, on }),
      projectId,
      raiseIssue: onRaise,
      sendAsUpdate: onSendAsUpdate,
      editRequest,
      clearEditRequest: () => setEditRequest(null),
    }),
    // m's callbacks are stable; the rest come from the conversation.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [myId, conversation.myRole, members, readers, lastSeenOwnId, projectId, onRaise, onSendAsUpdate, m.react, m.edit, m.remove, m.hide, m.pin, editRequest, selected, starred, star.mutate],
  );
  return (
    <MessageCtx.Provider value={ctx}>
      <div
        className="relative flex min-h-0 flex-1 flex-col"
        onDragOver={(e) => {
          if (e.dataTransfer?.types?.includes('Files')) {
            e.preventDefault();
            setDragging(true);
          }
        }}
        onDragLeave={(e) => {
          if (e.currentTarget === e.target) setDragging(false);
        }}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          uploads.add(Array.from(e.dataTransfer?.files ?? []), uploads.items.length);
        }}
      >
        {dragging && (
          <div className="absolute inset-0 z-20 flex items-center justify-center border-2 border-dashed border-accent-bar bg-background/90 text-sm" aria-hidden>
            Drop files to attach them
          </div>
        )}
      <PinnedStrip conversationId={conversation.id} onJump={jumpTo} />
      {star.isError && (
        <p role="alert" className="border-b border-line bg-late-bg px-4 py-1 text-center text-sm text-late-text">
          {star.error instanceof Error ? star.error.message : 'Could not change the star.'}
        </p>
      )}
      {m.actionError && (
        <p role="alert" className="border-b border-line bg-late-bg px-4 py-1 text-center text-sm text-late-text">
          {m.actionError}
        </p>
      )}
      <MessageList
        rows={m.rows}
        myId={myId}
        isGroup
        loaded={m.state.loaded}
        hasMoreBefore={m.state.hasMoreBefore}
        loadingOlder={m.loadingOlder}
        loadError={m.loadError}
        firstUnreadId={unreadFrom}
        focusId={aroundId}
        hasMoreAfter={m.state.hasMoreAfter}
        onLoadNewer={m.loadNewer}
        onJumpLatest={m.jumpToLatest}
        loadOlder={m.loadOlder}
        onRetry={m.retry}
        onDiscard={m.discard}
      />
      {selected ? (
        <div className="flex h-[62px] shrink-0 items-center gap-4 bg-surface px-4">
          <button type="button" aria-label="Cancel selection" className="flex h-10 w-10 items-center justify-center rounded-full text-ink-2 hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-ring" onClick={() => setSelected(null)}>
            <X aria-hidden className="h-5 w-5" />
          </button>
          <span className="flex-1 text-base">{`${selected.size} selected`}</span>
          <button type="button" aria-label="Delete selected messages" disabled={selected.size === 0} className="flex h-10 w-10 items-center justify-center rounded-full text-ink-2 hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-ring disabled:opacity-50" onClick={() => setConfirmHide(true)}>
            <Trash2 aria-hidden className="h-5 w-5" />
          </button>
        </div>
      ) : (
      <div className="relative shrink-0">
      <TypingLine c={conversation} myId={myId} />
      <Composer
        key={conversation.id}
        conversationId={conversation.id}
        myId={myId}
        members={members}
        replyTo={replyTo}
        onCancelReply={() => setReplyTo(null)}
        uploads={uploads}
        canMentionAll={canMentionAll}
        onEditLast={editLast}
        onTyping={sendTyping}
        onSend={(body, options) => void m.send(body, options)}
      />
      </div>
      )}
      {confirmHide && selected && (
        <DeleteDialog
          title={selected.size === 1 ? 'Delete message?' : `Delete ${selected.size} messages?`}
          onForMe={() => void m.hide([...selected]).then((ok) => { if (ok) { setConfirmHide(false); setSelected(null); } })}
          onCancel={() => setConfirmHide(false)}
        />
      )}
      </div>
    </MessageCtx.Provider>
  );
}

/** The three-dot menu in the conversation header. */
function HeaderMenu({ c, onInfo, onShared }: { c: Conversation; onInfo: () => void; onShared: () => void }) {
  const mute = useMute();
  const [open, setOpen] = useState(false);
  const muted = isMuted(c);
  return (
    <div className="relative">
      <button type="button" aria-label="Chat options" aria-haspopup="menu" aria-expanded={open} className="flex h-10 w-10 items-center justify-center rounded-full text-ink-2 hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-ring" onClick={() => setOpen((v) => !v)}>
        <MoreVertical aria-hidden className="h-5 w-5" />
      </button>
      {open && (
        <ul role="menu" aria-label="Chat options" className="animate-in fade-in zoom-in-95 duration-100 chat-menu-shadow absolute top-11 right-0 z-20 w-52 rounded-lg bg-background py-2">
          <li role="none">
            <button role="menuitem" type="button" className="block w-full px-3 py-2 text-left text-sm hover:bg-surface focus-visible:outline-2 focus-visible:outline-ring" onClick={() => (setOpen(false), onInfo())}>
              Group info
            </button>
          </li>
          <li role="none">
            <button role="menuitem" type="button" className="block w-full px-3 py-2 text-left text-sm hover:bg-surface focus-visible:outline-2 focus-visible:outline-ring" onClick={() => (setOpen(false), onShared())}>
              Media, files and links
            </button>
          </li>
          {MUTE_CHOICES.filter((x) => (x.value === 'off' ? muted : true)).map((x) => (
            <li key={x.value} role="none">
              <button role="menuitem" type="button" className="block w-full px-3 py-2 text-left text-sm hover:bg-surface focus-visible:outline-2 focus-visible:outline-ring" onClick={() => (setOpen(false), mute.mutate({ id: c.id, duration: x.value }))}>
                {x.label}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Line two of the header: members, team, who is online. */
function HeaderLine({ children }: { children: React.ReactNode }) {
  return <p className="flex items-center gap-1.5 text-[13px] leading-5 text-muted-foreground">{children}</p>;
}

/**
 * "Ann is typing…" just above the message box. It floats over the bottom of the messages, so nothing moves
 * when it appears or goes.
 */
function TypingLine({ c, myId }: { c: Conversation; myId: string }) {
  const typing = useTyping(c.id, myId, c.members);
  const text = typingText(typing);
  return (
    <div role="status" aria-live="polite" className="pointer-events-none absolute bottom-full left-0 right-0 flex px-4 pb-1">
      {text && <span className="truncate rounded-full bg-surface px-3 py-0.5 text-[13px] text-accent-bar">{text}</span>}
    </div>
  );
}

/** An open conversation: header, messages and the box to write in. */
export function ConversationPane({ id }: { id: string }) {
  const { user } = useSession();
  const c = useConversation(id);
  const connection = useConnectionState();
  const { online } = usePresence(id);
  const aroundId = useSearchParams()?.get('m') ?? null;
  const layout = useChatLayout();
  const [raising, setRaising] = useState<string | null>(null);
  const [asUpdate, setAsUpdate] = useState<string | null>(null);
  const [info, setInfo] = useState(false);
  const [shared, setShared] = useState(false);

  if (c.isLoading) return <p className="p-6 text-sm text-muted-foreground">Opening chat…</p>;
  if (c.isError || !c.data) {
    return (
      <div className="p-6">
        <p role="alert" className="text-sm">
          This chat is no longer available.
        </p>
        <Link href="/chat" className="mt-3 inline-block underline underline-offset-4">
          Back to chats
        </Link>
      </div>
    );
  }
  const myId = user?.id ?? '';
  const title = conversationTitle(c.data);
  const memberLine = [...c.data.members.filter((p) => p.userId !== myId).map((p) => p.fullName), 'You'].join(', ');
  const othersOnline = c.data.members.filter((p) => p.userId !== myId && online.has(p.userId));
  const onlineCount = othersOnline.length;
  return (
    <div className="flex min-h-0 flex-1">
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <header className="flex h-[59px] shrink-0 items-center gap-3 bg-surface px-4">
        <Link href="/chat" aria-label="Back to chats" className="flex h-10 w-10 items-center justify-center rounded-full text-ink-2 hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-ring md:hidden">
          <ArrowLeft aria-hidden className="h-5 w-5" />
        </Link>
        {layout && (
          <button type="button" aria-label={layout.listHidden ? 'Show chat list' : 'Hide chat list'} aria-pressed={layout.listHidden} title={layout.listHidden ? 'Show chat list' : 'Hide chat list'} className="hidden h-10 w-10 shrink-0 items-center justify-center rounded-full text-ink-2 hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-ring md:flex" onClick={layout.toggleList}>
            <PanelLeft aria-hidden className="h-5 w-5" />
          </button>
        )}
        <div role="button" tabIndex={0} aria-label="Group info" className="flex min-w-0 flex-1 cursor-pointer items-center gap-3 rounded focus-visible:outline-2 focus-visible:outline-ring" onClick={() => setInfo(true)} onKeyDown={(e) => e.key === 'Enter' && setInfo(true)}>
        <Avatar name={title} photoKey={conversationPhoto(c.data)} className="h-10 w-10 text-sm" />
        <div className="min-w-0 flex-1 text-left">
          <h2 className="truncate text-base leading-5 font-normal">{title}</h2>
          <HeaderLine>
            <span className="truncate">{memberLine}</span>
            {c.data.project?.teamName && <span className="shrink-0">{` · ${c.data.project.teamName}`}</span>}
            {onlineCount > 0 && <span className="shrink-0">{` · ${onlineCount} online`}</span>}
            {c.data.isArchived ? ' · Archived' : ''}
          </HeaderLine>
        </div>
        </div>
        {isMuted(c.data) && <BellOff aria-label="Muted" className="h-4 w-4 text-muted-foreground" />}
        {c.data.type === 'PROJECT' && c.data.projectId && (
          <Button type="button" size="sm" variant="outline" className="shrink-0" onClick={() => setRaising('')}>
            <AlertCircle aria-hidden className="h-4 w-4" /> Raise issue
          </Button>
        )}
        <HeaderMenu c={c.data} onInfo={() => setInfo(true)} onShared={() => setShared(true)} />
      </header>
      {connection !== 'connected' && (
        <p role="status" className="border-b border-line bg-due-bg px-4 py-1 text-center text-sm text-due-text">
          {connection === 'connecting' ? 'Connecting… messages you send are kept and sent as soon as possible.' : 'Offline. Messages you send will show "Not sent" until you are back.'}
        </p>
      )}
      <Messages key={`${c.data.id}:${aroundId ?? ''}`} conversation={c.data} myId={myId} aroundId={aroundId} onRaise={(text) => setRaising(text ?? '')} onSendAsUpdate={setAsUpdate} />
      {shared && <SharedItemsDialog conversationId={c.data.id} onClose={() => setShared(false)} />}
      {raising !== null && c.data.projectId && <RaiseIssueDialog projectId={c.data.projectId} initialNote={raising} onClose={() => setRaising(null)} />}
      {asUpdate !== null && c.data.projectId && <SendAsUpdateDialog projectId={c.data.projectId} text={asUpdate} onClose={() => setAsUpdate(null)} />}
    </div>
    {info && <GroupInfoDialog c={c.data} myId={myId} onClose={() => setInfo(false)} />}
    </div>
  );
}
