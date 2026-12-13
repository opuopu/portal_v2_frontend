'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { createPortal } from 'react-dom';
import { useQuery } from '@tanstack/react-query';
import { Check, CheckCheck, ChevronDown, Forward, Star, X } from 'lucide-react';
import { api } from '@/lib/api';
import { Dialog } from '@/components/ui/dialog';
import { DeleteDialog } from './delete-dialog';
import { ForwardDialog } from './forward-dialog';
import { hasLink, LinkPreviewCard } from './link-preview';
import { initialsOf } from '@/lib/chat/format';
import { Button } from '@/components/ui/button';
import type { Message, PendingMessage } from '@/lib/chat/messages';
import { cn } from '@/lib/utils';
import { Attachments } from './attachment-view';
import { Avatar } from './avatar';
import { seenBy } from '@/lib/chat/live';
import { Linkified } from './linkify';
import { glyphOf, isManager, REACTIONS, useMessageContext } from './message-context';

// Each sender gets one steady name colour. The colours are theme tokens (globals.css); all pass 4.5 to 1 on white.
const NAME_COLOURS = [1, 2, 3, 4, 5, 6, 7, 8].map((n) => `var(--chat-name-${n})`);
export const nameColour = (id: string): string => {
  let h = 0;
  for (const ch of id) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return NAME_COLOURS[h % NAME_COLOURS.length];
};

const pad = (n: number) => String(n).padStart(2, '0');
export const clock = (iso: string) => {
  const d = new Date(iso);
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

/** Text with @Name for people who were mentioned shown in bold. */
function Body({ text, mentioned, everyone }: { text: string; mentioned: string[]; everyone: boolean }) {
  const names = everyone ? [...mentioned, 'all'] : mentioned;
  if (names.length === 0) return <Linkified text={text} />;
  const escaped = names.map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  const parts = text.split(new RegExp(`(@(?:${escaped.join('|')}))`, 'g'));
  return (
    <>
      {parts.map((p, i) =>
        i % 2 === 1 ? (
          <strong key={i} className="font-semibold text-brand">
            {p}
          </strong>
        ) : (
          <Linkified key={i} text={p} />
        ),
      )}
    </>
  );
}

type Common = { mine: boolean; showSender: boolean };

function Actions({ m, mine, onEdit, open, setOpen }: { m: Message; mine: boolean; onEdit: () => void; open: boolean; setOpen: (v: boolean) => void }) {
  const ctx = useMessageContext();
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false);
    };
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', away);
    document.addEventListener('keydown', esc);
    return () => {
      document.removeEventListener('mousedown', away);
      document.removeEventListener('keydown', esc);
    };
  }, [open, setOpen]);
  const [confirming, setConfirming] = useState(false);
  const [info, setInfo] = useState(false);
  const [forwarding, setForwarding] = useState(false);
  const manager = isManager(ctx);
  const canEdit = mine && m.type === 'TEXT' && Boolean(m.body);
  const canDelete = mine || manager;
  const label = `Message options for message from ${m.sender.fullName}`;

  if (confirming) {
    return (
      <DeleteDialog
        title="Delete message?"
        onForMe={() => void ctx.hide([m.id]).then(() => setConfirming(false))}
        onForEveryone={canDelete ? () => void ctx.remove(m.id).then(() => setConfirming(false)) : undefined}
        onCancel={() => setConfirming(false)}
      />
    );
  }
  return (
    <div ref={box} className="absolute top-0.5 right-1 z-10">
      <button
        type="button"
        aria-label={label}
        aria-expanded={open}
        className={cn('flex h-6 w-6 items-center justify-center rounded-full text-bubble-meta opacity-100 focus-visible:outline-2 focus-visible:outline-ring md:opacity-0 md:group-hover:opacity-100 md:focus-visible:opacity-100', mine ? 'md:bg-bubble-out' : 'md:bg-paper')}
        onClick={() => setOpen(!open)}
      >
        <ChevronDown aria-hidden className="h-5 w-5" />
      </button>
      {open && (
        <div role="menu" aria-label="Message actions" className="animate-in fade-in zoom-in-95 duration-100 absolute right-0 z-10 mt-1 w-64">
          <div role="group" aria-label="React" className="mb-2 flex justify-between rounded-full border border-line bg-background px-2 py-1">
            {REACTIONS.map((r) => {
              const has = m.reactions.find((x) => x.emoji === r.key)?.userIds.includes(ctx.myId) ?? false;
              return (
                <button
                  key={r.key}
                  type="button"
                  role="menuitemcheckbox"
                  aria-label={`${has ? 'Remove' : 'React with'} ${r.label}`}
                  aria-checked={has}
                  className={cn('flex h-9 w-9 items-center justify-center rounded-full text-2xl hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-ring', has && 'bg-accent-soft')}
                  onClick={() => {
                    setOpen(false);
                    ctx.react(m.id, r.key, !has);
                  }}
                >
                  {r.glyph}
                </button>
              );
            })}
          </div>
          <div className="chat-menu-shadow rounded-lg bg-background py-2">
          {mine && !m.deleted && <MenuItem onClick={() => (setOpen(false), setInfo(true))}>Message info</MenuItem>}
          <MenuItem onClick={() => (setOpen(false), ctx.reply(m))}>Reply</MenuItem>
          {m.body && <MenuItem onClick={() => (setOpen(false), void navigator.clipboard?.writeText(m.body ?? ''))}>Copy</MenuItem>}
          {m.type !== 'SYSTEM' && <MenuItem onClick={() => (setOpen(false), setForwarding(true))}>Forward</MenuItem>}
          {manager && <MenuItem onClick={() => (setOpen(false), void ctx.pin(m.id, !m.pinned))}>{m.pinned ? 'Unpin' : 'Pin'}</MenuItem>}
          {m.type !== 'SYSTEM' && <MenuItem onClick={() => (setOpen(false), ctx.toggleStar(m.id, !ctx.starred.has(m.id)))}>{ctx.starred.has(m.id) ? 'Unstar' : 'Star'}</MenuItem>}
          {canEdit && <MenuItem onClick={() => (setOpen(false), onEdit())}>Edit</MenuItem>}
          {ctx.projectId && m.type === 'TEXT' && m.body && <MenuItem onClick={() => (setOpen(false), ctx.raiseIssue(m.body ?? ''))}>Raise issue</MenuItem>}
          {ctx.projectId && m.type === 'TEXT' && m.body && <MenuItem onClick={() => (setOpen(false), ctx.sendAsUpdate(m.body ?? ''))}>Send as update</MenuItem>}
          <MenuItem onClick={() => (setOpen(false), ctx.startSelect(m.id))}>Select</MenuItem>
          <MenuItem onClick={() => (setOpen(false), setConfirming(true))}>Delete</MenuItem>
          </div>
        </div>
      )}
      {info && <InfoDialog m={m} onClose={() => setInfo(false)} />}
      {forwarding && createPortal(<div onClick={(e) => e.stopPropagation()}><ForwardDialog m={m} onClose={() => setForwarding(false)} /></div>, document.body)}
    </div>
  );
}

type Version = { body: string; at: string; current: boolean };

/** The earlier versions of an edited message, newest first. Anyone in the chat can open it. */
function EditHistoryDialog({ m, onClose }: { m: Message; onClose: () => void }) {
  const history = useQuery({
    queryKey: ['chat', 'edits', m.id, m.editedAt],
    queryFn: () => api.request<{ versions: Version[] }>(`/messages/${m.id}/edits`),
    retry: false,
  });
  const versions = history.data?.versions ?? [];
  return createPortal(
    // Clicks inside must not reach the message bubble, which would open its menu.
    <div onClick={(e) => e.stopPropagation()}>
      <Dialog title="Edit history" onClose={onClose}>
        {history.isLoading ? (
          <p className="text-sm text-ink-2">Loading…</p>
        ) : history.isError ? (
          <p role="alert" className="text-sm text-late-text">The edit history could not be loaded.</p>
        ) : versions.length === 0 ? (
          <p className="text-sm text-ink-2">No earlier versions are kept for this message.</p>
        ) : (
          <ol aria-label="Versions" className="max-h-80 space-y-3 overflow-y-auto">
            {versions.map((v) => (
              <li key={v.at} className="rounded-lg bg-surface px-3 py-2">
                <p className="text-xs text-ink-2">
                  {v.current ? 'Current · ' : ''}
                  {new Date(v.at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })} at {clock(v.at)}
                </p>
                <p className="mt-1 whitespace-pre-wrap break-words text-sm">{v.body}</p>
              </li>
            ))}
          </ol>
        )}
      </Dialog>
    </div>,
    document.body,
  );
}

/** Who has seen my message, like WhatsApp's "Message info". Read positions come from the live read cursors. */
function InfoDialog({ m, onClose }: { m: Message; onClose: () => void }) {
  const ctx = useMessageContext();
  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', esc);
    return () => document.removeEventListener('keydown', esc);
  }, [onClose]);
  const seenIds = seenBy(m.id, ctx.readers, ctx.myId);
  const others = ctx.members.filter((p) => p.userId !== ctx.myId);
  const read = others.filter((p) => seenIds.includes(p.userId));
  const waiting = others.filter((p) => !seenIds.includes(p.userId));
  const sent = new Date(m.createdAt);
  return createPortal(
    <div className="animate-in fade-in duration-150 fixed inset-0 z-40 flex items-center justify-center bg-ink/40 p-4" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div role="dialog" aria-modal="true" aria-label="Message info" className="animate-in fade-in zoom-in-95 duration-150 max-h-[80vh] w-full max-w-sm overflow-y-auto rounded-lg bg-background">
        <div className="flex items-center gap-3 border-b border-line bg-surface px-4 py-3">
          <button type="button" aria-label="Close" className="flex h-9 w-9 items-center justify-center rounded-full text-ink-2 hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-ring" onClick={onClose}>
            <X aria-hidden className="h-5 w-5" />
          </button>
          <h3 className="text-lg font-medium">Message info</h3>
        </div>
        <div className="bg-chat-wallpaper p-4">
          <p className="ml-auto max-w-[85%] whitespace-pre-wrap break-words rounded-lg bg-bubble-out px-2.5 py-1.5 text-sm">{m.body ?? 'Attachment'}</p>
        </div>
        <p className="px-4 pt-3 text-sm text-ink-2">
          Sent {sent.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })} at {clock(m.createdAt)}
        </p>
        <section aria-label="Read by" className="px-4 py-3">
          <h4 className="mb-1 flex items-center gap-2 text-sm font-medium">
            <CheckCheck aria-hidden className="h-4 w-4 text-tick-read" /> Read by
          </h4>
          {read.length === 0 ? (
            <p className="text-sm text-ink-2">No one yet</p>
          ) : (
            <ul>
              {read.map((p) => (
                <li key={p.userId} className="flex items-center gap-3 py-1 text-sm">
                  <Avatar name={p.fullName} photoKey={p.avatarKey} className="h-8 w-8 text-xs" />
                  {p.fullName}
                </li>
              ))}
            </ul>
          )}
        </section>
        {waiting.length > 0 && (
          <section aria-label="Not read yet" className="border-t border-line px-4 py-3">
            <h4 className="mb-1 flex items-center gap-2 text-sm font-medium">
              <Check aria-hidden className="h-4 w-4" /> Not read yet
            </h4>
            <ul>
              {waiting.map((p) => (
                <li key={p.userId} className="flex items-center gap-3 py-1 text-sm text-ink-2">
                  <Avatar name={p.fullName} photoKey={p.avatarKey} className="h-8 w-8 text-xs" />
                  {p.fullName}
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </div>,
    document.body,
  );
}

function MenuItem({ onClick, children }: { onClick: () => void; children: React.ReactNode }) {
  return (
    <button type="button" role="menuitem" className="block w-full px-6 py-2.5 text-left text-[14.5px] leading-5 hover:bg-surface focus-visible:outline-2 focus-visible:outline-ring" onClick={onClick}>
      {children}
    </button>
  );
}

function Editor({ m, onDone }: { m: Message; onDone: () => void }) {
  const ctx = useMessageContext();
  const [text, setText] = useState(m.body ?? '');
  const [busy, setBusy] = useState(false);
  const save = async () => {
    const body = text.trim();
    if (!body || body === m.body) return onDone();
    setBusy(true);
    const mentionIds = ctx.members.filter((p) => p.userId !== ctx.myId && body.includes(`@${p.fullName}`)).map((p) => p.userId);
    const ok = await ctx.edit(m.id, body, mentionIds);
    setBusy(false);
    if (ok) onDone();
  };
  return (
    <div className="space-y-2">
      <label className="sr-only" htmlFor={`edit-${m.id}`}>
        Edit message
      </label>
      <textarea placeholder="Edit your message"
        id={`edit-${m.id}`}
        autoFocus
        value={text}
        rows={2}
        maxLength={4000}
        className="w-full resize-none rounded-md border border-input bg-background px-2 py-1 text-sm focus-visible:outline-2 focus-visible:outline-ring"
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.shiftKey) {
            e.preventDefault();
            void save();
          }
          if (e.key === 'Escape') onDone();
        }}
      />
      <div className="flex justify-end gap-2">
        <Button type="button" size="sm" variant="outline" onClick={onDone}>
          Cancel
        </Button>
        <Button type="button" size="sm" disabled={busy || !text.trim()} onClick={() => void save()}>
          Save
        </Button>
      </div>
    </div>
  );
}

/** One message from the server. */
export function MessageItem({ message: m, mine, showSender, startsRun = showSender }: Common & { message: Message; startsRun?: boolean }) {
  const ctx = useMessageContext();
  const [fwd, setFwd] = useState(false);
  const [editingHere, setEditingHere] = useState(false);
  const editing = editingHere || ctx.editRequest === m.id;
  const setEditing = (on: boolean) => {
    setEditingHere(on);
    if (!on && ctx.editRequest === m.id) ctx.clearEditRequest();
  };
  const [menuOpen, setMenuOpen] = useState(false);
  const [history, setHistory] = useState(false);
  const press = useRef<ReturnType<typeof setTimeout> | null>(null);
  const stopPress = () => {
    if (press.current) clearTimeout(press.current);
    press.current = null;
  };

  if (m.type === 'SYSTEM') {
    return (
      <div className="my-3 flex justify-center">
        <p className="bubble-shadow max-w-[80%] rounded-lg bg-paper/90 px-3 py-1 text-center text-xs leading-5 text-ink-2 [overflow-wrap:anywhere]">
          <Linkified text={m.body ?? ''} /> <span className="text-xs">{clock(m.createdAt)}</span>
          {ctx.projectId && m.clientId.startsWith('issue-') && (
            <>
              {' '}
              <Link href={`/issues?projectId=${ctx.projectId}`} className="font-medium text-brand underline underline-offset-2 focus-visible:outline-2 focus-visible:outline-ring">
                Open issues
              </Link>
            </>
          )}
        </p>
      </div>
    );
  }
  const selecting = ctx.selected !== null;
  const picked = ctx.selected?.has(m.id) ?? false;
  const seen = mine ? seenBy(m.id, ctx.readers, ctx.myId) : [];
  const seenNames = seen.map((id) => ctx.members.find((p) => p.userId === id)?.fullName.split(' ')[0]).filter((n): n is string => Boolean(n));
  const inlineMeta = Boolean(m.body) && !m.deleted && !editing;
  const metaWidth = 48 + (mine ? 20 : 0) + (m.editedAt ? 36 : 0) + (m.pinned ? 42 : 0) + (ctx.starred.has(m.id) ? 16 : 0);
  const mentioned = m.mentionIds.map((id) => ctx.members.find((p) => p.userId === id)?.fullName).filter((n): n is string => Boolean(n));
  return (
    <div
      className={cn('animate-in fade-in duration-200 group flex flex-col', mine ? 'items-end' : 'items-start', selecting && 'cursor-pointer', selecting && picked && 'bg-accent-soft/60')}
      onClick={selecting ? () => ctx.toggleSelect(m.id) : undefined}
    >
      <div className={cn('flex w-full items-start gap-2', mine && 'justify-end')}>
        {selecting && <input type="checkbox" aria-label="Select message" checked={picked} onChange={() => ctx.toggleSelect(m.id)} onClick={(e) => e.stopPropagation()} className="mt-2 h-[18px] w-[18px] shrink-0 accent-brand" />}
      {!mine && (
        <span aria-hidden className={cn('flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-paper text-[11px] font-medium text-ink-2', !showSender && 'invisible')}>
          {initialsOf(m.sender.fullName)}
        </span>
      )}
      <div className={cn('relative flex max-w-[85%] items-center gap-1.5 sm:max-w-[65%]', mine && 'flex-row-reverse')}>
        <div
          onContextMenu={(e) => {
            if (m.deleted || editing || selecting) return;
            e.preventDefault();
            setMenuOpen(true);
          }}
          onClick={(e) => {
            // A click on the bubble opens the menu; links, buttons and a text selection keep their own behaviour.
            if (m.deleted || editing || menuOpen || selecting) return;
            if ((e.target as HTMLElement).closest('a, button, input, textarea')) return;
            if (window.getSelection()?.toString()) return;
            setMenuOpen(true);
          }}
          onTouchStart={() => {
            if (m.deleted || editing) return;
            stopPress();
            press.current = setTimeout(() => setMenuOpen(true), 500);
          }}
          onTouchEnd={stopPress}
          onTouchMove={stopPress}
          className={cn('bubble-shadow relative min-w-0 rounded-lg px-[9px] pt-1.5 pb-2 text-sm leading-[1.45] text-chat-text [overflow-wrap:anywhere]', mine ? 'bg-bubble-out' : 'bg-paper', startsRun && (mine ? 'rounded-tr-none' : 'rounded-tl-none'), !mine && m.mentionIds.includes(ctx.myId) && 'outline outline-1 outline-brand', m.pinned && 'border-l-4 border-l-accent-bar')}>
          {showSender && !mine && <span className="block pr-6 text-[12.5px] leading-[1.4] font-medium" style={{ color: nameColour(m.sender.id) }}>{m.sender.fullName}</span>}
          {m.forwarded && !m.deleted && <span className="mb-0.5 block text-xs italic text-bubble-meta">Forwarded</span>}
          {m.replyTo && !m.deleted && (
            <button
              type="button"
              aria-label={`Go to the message from ${m.replyTo.sender.fullName}`}
              className="mb-1 block w-full rounded-md border-l-4 bg-ink/[0.06] px-2.5 py-1.5 text-left text-sm text-ink-2 focus-visible:outline-2 focus-visible:outline-ring"
              style={{ borderLeftColor: nameColour(m.replyTo.sender.id) }}
              onClick={() => ctx.jumpTo(m.replyTo!.id)}
            >
              <span className="block text-[13px] font-medium" style={{ color: nameColour(m.replyTo.sender.id) }}>{m.replyTo.sender.id === ctx.myId ? 'You' : m.replyTo.sender.fullName}</span>
              <span className="block truncate">{m.replyTo.deleted ? 'This message was deleted' : m.replyTo.body}</span>
            </button>
          )}
          {m.deleted ? (
            <p className="text-sm italic text-bubble-meta">{m.deletedByAdmin ? 'This message was deleted by an admin' : 'This message was deleted'}</p>
          ) : editing ? (
            <Editor m={m} onDone={() => setEditing(false)} />
          ) : (
            <>
              <Attachments items={m.attachments} />
              {hasLink(m.body) && <LinkPreviewCard messageId={m.id} />}
              {m.body && (
                <p className="whitespace-pre-wrap text-sm leading-[1.45] text-chat-text [overflow-wrap:anywhere]">
                  <Body text={m.body} mentioned={mentioned} everyone={m.mentionIds.length > 1 && /(^|\s)@all\b/.test(m.body)} />
                  <span aria-hidden className="inline-block" style={{ width: metaWidth }} />
                </p>
              )}
            </>
          )}
          {!editing && (
            <p className={cn('flex items-center justify-end gap-1.5 text-[11px] text-bubble-meta', inlineMeta ? 'absolute right-[9px] bottom-1' : '-mb-0.5 mt-0.5')}>
              {ctx.starred.has(m.id) && !m.deleted && <Star aria-label="Starred" role="img" className="h-3 w-3 fill-current" />}
              {m.pinned && <span>pinned</span>}
              {m.editedAt && !m.deleted && (
                <button type="button" aria-label="Edit history" className="underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-ring" onClick={() => setHistory(true)}>
                  edited
                </button>
              )}
              <span>{clock(m.createdAt)}</span>
              {mine && !m.deleted && <Check aria-label="Sent" role="img" className="h-4 w-4" />}
            </p>
          )}
        </div>
        {!m.deleted && !editing && !selecting && <Actions m={m} mine={mine} onEdit={() => setEditing(true)} open={menuOpen} setOpen={setMenuOpen} />}
        {!m.deleted && !editing && m.attachments.length > 0 && (
          <button type="button" aria-label="Forward this media" className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-paper text-bubble-meta opacity-100 focus-visible:outline-2 focus-visible:outline-ring md:opacity-0 md:group-hover:opacity-100 md:focus-visible:opacity-100" onClick={() => setFwd(true)}>
            <Forward aria-hidden className="h-4 w-4" />
          </button>
        )}
        {fwd && createPortal(<div onClick={(e) => e.stopPropagation()}><ForwardDialog m={m} onClose={() => setFwd(false)} /></div>, document.body)}
        {history && !m.deleted && <EditHistoryDialog m={m} onClose={() => setHistory(false)} />}
      </div>
      </div>
      {mine && ctx.lastSeenOwnId === m.id && seenNames.length > 0 && (
        <p className="mt-0.5 px-1 text-xs text-ink-2">
          Seen by {seenNames.slice(0, 3).join(', ')}
          {seenNames.length > 3 ? ` and ${seenNames.length - 3} more` : ''}
        </p>
      )}
      {m.reactions.length > 0 && !m.deleted && (
        <ul aria-label="Reactions" className={cn('relative z-10 -mt-2 flex flex-wrap gap-1', mine ? 'mr-4' : 'ml-11')}>
          {m.reactions.map((r) => {
            const has = r.userIds.includes(ctx.myId);
            return (
              <li key={r.emoji}>
                <button
                  type="button"
                  aria-pressed={has}
                  aria-label={`${glyphOf(r.emoji)} ${r.count}${has ? ', yours' : ''}`}
                  className={cn('rounded-full border px-2 py-0.5 text-sm focus-visible:outline-2 focus-visible:outline-ring', has ? 'border-accent-bar bg-accent-soft' : 'border-line bg-background hover:bg-surface-2')}
                  onClick={() => ctx.react(m.id, r.emoji, !has)}
                >
                  {glyphOf(r.emoji)} {r.count}
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

/** A message still being sent, or one that failed. The text stays on screen until it is sent or discarded. */
export function PendingItem({ pending, startsRun = false, onRetry, onDiscard }: { pending: PendingMessage; startsRun?: boolean; onRetry: (clientId: string) => void; onDiscard: (clientId: string) => void }) {
  const failed = pending.status === 'failed';
  return (
    <div className="flex flex-col items-end">
      <div className={cn('bubble-shadow max-w-[85%] rounded-lg border px-[9px] pt-1.5 pb-2 sm:max-w-[65%]', startsRun && 'rounded-tr-none', failed ? 'border-late-text bg-late-bg' : 'border-transparent bg-bubble-out opacity-80')}>
        {pending.options?.attachments?.map((a) => (
          <p key={a.key} className="mb-1 text-sm text-ink-2">
            {a.name}
          </p>
        ))}
        {pending.body && (
          <p className="whitespace-pre-wrap break-words text-sm leading-[1.45] text-chat-text">
            <Linkified text={pending.body} />
          </p>
        )}
        <p className="mt-1 flex items-center justify-end gap-2 text-[11px]">
          {failed ? (
            <>
              <span role="alert" className="text-late-text">
                Not sent
              </span>
              <Button type="button" size="sm" variant="outline" onClick={() => onRetry(pending.clientId)}>
                Retry
              </Button>
              <button type="button" className="text-ink-2 underline underline-offset-2 focus-visible:outline-2 focus-visible:outline-ring" onClick={() => onDiscard(pending.clientId)}>
                Discard
              </button>
            </>
          ) : (
            <span className="text-bubble-meta">Sending…</span>
          )}
        </p>
      </div>
    </div>
  );
}
