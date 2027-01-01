'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { FileText, ImageIcon, Plus, SendHorizontal, Smile, X } from 'lucide-react';
import type { SendOptions } from '@/lib/chat/messages';
import type { useUploads } from '@/lib/chat/use-uploads';
import { MAX_FILES, formatSize } from '@/lib/chat/upload';
import { readDraft, writeDraft } from '@/lib/chat/draft';
import { Avatar } from './avatar';
import { EmojiPicker } from './emoji-picker';
import type { Person } from './message-context';
import { MAX_UPLOAD_TEXT, UPLOAD_ACCEPT } from '@/lib/files/prepare';

export const MAX_LENGTH = 4000;
const MAX_SUGGESTIONS = 6;
/** The "@all" entry in the mention list. It is not a person, so it never goes in mentionIds. */
export const ALL_ENTRY: Person = { userId: '__all__', fullName: 'all' };
const MENTION_ALL = /(^|\s)@all(?=$|[\s.,!?;:])/i;

/** A small picture of an image waiting to be sent. The temporary address is released when it goes. */
function FileThumb({ file }: { file: File }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    const made = URL.createObjectURL(file);
    // The address is a browser resource that must be released, so it is created and revoked here together.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setUrl(made);
    return () => URL.revokeObjectURL(made);
  }, [file]);
  // eslint-disable-next-line @next/next/no-img-element
  return url ? <img src={url} alt="" className="h-12 w-12 shrink-0 rounded-md object-cover" /> : <span aria-hidden className="h-12 w-12 shrink-0 rounded-md bg-surface" />;
}

export type ReplyTarget = { id: string; name: string; preview: string };

type Props = {
  conversationId: string;
  myId?: string;
  /** Only members of this conversation can be mentioned. */
  members?: Person[];
  replyTo?: ReplyTarget | null;
  onCancelReply?: () => void;
  /** The files waiting to go with the next message. */
  uploads?: ReturnType<typeof useUploads>;
  /** "@all" is offered for chats where the person may use it. */
  canMentionAll?: boolean;
  /** Up arrow in an empty box asks to edit the person's last message. */
  onEditLast?: () => void;
  /** Called while the person types, so the others can see "typing…". The caller limits how often it sends. */
  onTyping?: () => void;
  onSend: (body: string, options?: SendOptions) => void;
};

/** The "@query" being typed just before the cursor, if any. */
const mentionQuery = (text: string, cursor: number): { start: number; query: string } | null => {
  const m = /(^|\s)@([^\s@]{0,30})$/.exec(text.slice(0, cursor));
  return m ? { start: cursor - m[2].length - 1, query: m[2] } : null;
};

/** Enter sends, Shift+Enter adds a line. The draft is kept per conversation. */
export function Composer({ conversationId, myId, members = [], replyTo, onCancelReply, uploads, canMentionAll = false, onEditLast, onTyping, onSend }: Props) {
  // The parent remounts this for each conversation (key), so the draft is read once on open.
  const [text, setText] = useState(() => readDraft(conversationId));
  const [cursor, setCursor] = useState(0);
  const [picked, setPicked] = useState<Person[]>([]);
  const [active, setActive] = useState(0);
  const [dismissed, setDismissed] = useState(false);
  const area = useRef<HTMLTextAreaElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const photoInput = useRef<HTMLInputElement>(null);
  const bar = useRef<HTMLDivElement>(null);
  const [menu, setMenu] = useState<'attach' | 'emoji' | null>(null);

  useEffect(() => {
    const el = area.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 160)}px`;
  }, [text]);

  // Replying puts the cursor in the box.
  useEffect(() => {
    if (replyTo) area.current?.focus();
  }, [replyTo]);

  // The attach and emoji menus close on a click elsewhere or Escape.
  useEffect(() => {
    if (!menu) return;
    const away = (e: MouseEvent) => {
      if (!bar.current?.contains(e.target as Node)) setMenu(null);
    };
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setMenu(null);
    document.addEventListener('mousedown', away);
    document.addEventListener('keydown', esc);
    return () => {
      document.removeEventListener('mousedown', away);
      document.removeEventListener('keydown', esc);
    };
  }, [menu]);

  const trigger = useMemo(() => mentionQuery(text, cursor), [text, cursor]);
  const suggestions = useMemo(() => {
    if (!trigger || dismissed) return [];
    const q = trigger.query.toLowerCase();
    const people = members.filter((p) => p.userId !== myId && p.fullName.toLowerCase().includes(q));
    const everyone = canMentionAll && 'all'.startsWith(q) ? [ALL_ENTRY] : [];
    return [...everyone, ...people].slice(0, MAX_SUGGESTIONS);
  }, [trigger, dismissed, members, myId, canMentionAll]);

  const change = (value: string, at: number) => {
    setText(value);
    setCursor(at);
    setActive(0);
    setDismissed(false);
    writeDraft(conversationId, value);
    if (value) onTyping?.();
  };

  const insertEmoji = (emoji: string) => {
    const el = area.current;
    const at = el ? el.selectionStart : text.length;
    const to = el ? el.selectionEnd : text.length;
    const next = `${text.slice(0, at)}${emoji}${text.slice(to)}`;
    change(next, at + emoji.length);
    requestAnimationFrame(() => {
      el?.focus();
      el?.setSelectionRange(at + emoji.length, at + emoji.length);
    });
  };

  const choose = (p: Person) => {
    if (!trigger) return;
    const before = text.slice(0, trigger.start);
    const after = text.slice(cursor);
    const insert = `@${p.fullName} `;
    const next = `${before}${insert}${after}`;
    setPicked((l) => (l.some((x) => x.userId === p.userId) ? l : [...l, p]));
    change(next, before.length + insert.length);
    requestAnimationFrame(() => {
      area.current?.focus();
      area.current?.setSelectionRange(before.length + insert.length, before.length + insert.length);
    });
  };

  const files = uploads?.ready ?? [];
  const canSend = (text.trim().length > 0 || files.length > 0) && text.length <= MAX_LENGTH && !uploads?.busy && !uploads?.failed;

  const submit = () => {
    const body = text.trim();
    if (!canSend) return;
    // Only people whose @Name is still in the text are mentioned.
    const mentionIds = picked.filter((p) => p.userId !== ALL_ENTRY.userId && body.includes(`@${p.fullName}`)).map((p) => p.userId);
    const mentionAll = canMentionAll && MENTION_ALL.test(body);
    onSend(body, { ...(replyTo ? { replyToId: replyTo.id } : {}), ...(mentionIds.length ? { mentionIds } : {}), ...(mentionAll ? { mentionAll: true } : {}), ...(files.length ? { attachments: files } : {}) });
    uploads?.clear();
    setPicked([]);
    onCancelReply?.();
    change('', 0);
  };

  const left = MAX_LENGTH - text.length;
  return (
    <form
      data-popup-avoid
      className="shrink-0 bg-surface px-4 py-[10px]"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      {replyTo && (
        <div className="mb-2 flex items-center justify-between gap-2 rounded-lg border-l-4 border-accent-bar bg-paper px-3 py-1.5 text-sm">
          <span className="min-w-0 truncate">
            <span className="font-medium">Replying to {replyTo.name}: </span>
            {replyTo.preview}
          </span>
          <button type="button" aria-label="Cancel reply" className="flex h-8 w-8 items-center justify-center rounded-full text-ink-2 hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-ring" onClick={onCancelReply}>
            <X aria-hidden className="h-4 w-4" />
          </button>
        </div>
      )}
      {uploads && (uploads.items.length > 0 || uploads.refusals.length > 0) && (
        <div className="mb-2 space-y-1" aria-label="Files to send">
          {uploads.refusals.map((r) => (
            <p key={r} role="alert" className="text-sm text-late-text">
              {r}
            </p>
          ))}
          <ul className="space-y-1">
            {uploads.items.map((u) => (
              <li key={u.localId} className="flex items-center gap-2 rounded-lg bg-paper px-3 py-1.5 text-sm">
                {u.file.type.startsWith('image/') && <FileThumb file={u.file} />}
                <span className="min-w-0 flex-1 truncate">
                  {u.file.name} <span className="text-muted-foreground">{formatSize(u.file.size)}</span>
                </span>
                {u.status === 'uploading' && (
                  <>
                    <progress value={u.progress} max={100} aria-label={`Uploading ${u.file.name}`} className="h-2 w-24" />
                    <span className="w-9 text-right text-xs">{u.progress}%</span>
                    <button type="button" className="underline underline-offset-2 focus-visible:outline-2 focus-visible:outline-ring" onClick={() => uploads.cancel(u.localId)}>
                      Cancel
                    </button>
                  </>
                )}
                {u.status === 'done' && (
                  <>
                    <span className="text-xs text-done-text">Ready</span>
                    <button type="button" aria-label={`Remove ${u.file.name}`} className="px-1 text-ink-2 hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring" onClick={() => uploads.cancel(u.localId)}>
                      ×
                    </button>
                  </>
                )}
                {u.status === 'failed' && (
                  <>
                    <span role="alert" className="text-xs text-late-text">
                      {u.error ?? 'Not uploaded'}
                    </span>
                    <button type="button" className="underline underline-offset-2 focus-visible:outline-2 focus-visible:outline-ring" onClick={() => uploads.retry(u)}>
                      Retry
                    </button>
                    <button type="button" aria-label={`Remove ${u.file.name}`} className="px-1 text-ink-2 hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring" onClick={() => uploads.cancel(u.localId)}>
                      ×
                    </button>
                  </>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
      <div ref={bar} className="relative flex items-end gap-1.5">
        {uploads && (
          <>
            <input
              ref={fileInput}
              type="file"
              accept={UPLOAD_ACCEPT}
              multiple
              hidden
              aria-label="Choose files"
              onChange={(e) => {
                uploads.add(Array.from(e.target.files ?? []), uploads.items.length);
                e.target.value = '';
              }}
            />
            <input
              ref={photoInput}
              type="file"
              accept="image/*"
              multiple
              hidden
              aria-label="Choose photos"
              onChange={(e) => {
                uploads.add(Array.from(e.target.files ?? []), uploads.items.length);
                e.target.value = '';
              }}
            />
            <button type="button" aria-label={`Attach files, up to ${MAX_FILES}, ${MAX_UPLOAD_TEXT} each`} aria-haspopup="menu" aria-expanded={menu === 'attach'} title={`Attach (${MAX_UPLOAD_TEXT} each)`} className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-ink-2 hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-ring" onClick={() => setMenu((v) => (v === 'attach' ? null : 'attach'))}>
              <Plus aria-hidden className="h-6 w-6" />
            </button>
            {menu === 'attach' && (
              <div role="menu" aria-label="Attach" className="animate-in fade-in slide-in-from-bottom-1 duration-150 chat-menu-shadow absolute bottom-full left-0 mb-2 w-52 rounded-lg bg-background py-1">
                <button type="button" role="menuitem" className="flex w-full items-center gap-3 px-3 py-2 text-left text-sm hover:bg-surface focus-visible:outline-2 focus-visible:outline-ring" onClick={() => (setMenu(null), photoInput.current?.click())}>
                  <ImageIcon aria-hidden className="h-5 w-5 text-brand" /> Photos and videos
                </button>
                <button type="button" role="menuitem" className="flex w-full items-center gap-3 px-3 py-2 text-left text-sm hover:bg-surface focus-visible:outline-2 focus-visible:outline-ring" onClick={() => (setMenu(null), fileInput.current?.click())}>
                  <FileText aria-hidden className="h-5 w-5 text-brand" /> Document
                </button>
              </div>
            )}
          </>
        )}
        {suggestions.length > 0 && (
          <ul role="listbox" aria-label="Mention someone" className="absolute bottom-full left-0 mb-1 w-64 rounded-md border border-line bg-background py-1">
            {suggestions.map((p, i) => (
              <li key={p.userId} role="option" aria-selected={i === active}>
                <button
                  type="button"
                  tabIndex={-1}
                  className={`flex w-full items-center gap-2 px-3 py-1.5 text-left text-sm hover:bg-surface-2 ${i === active ? 'bg-accent-soft' : ''}`}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => choose(p)}
                >
                  {p.userId === ALL_ENTRY.userId ? (
                    <>
                      <span className="font-medium">@all</span> <span className="text-ink-2">notify everyone</span>
                    </>
                  ) : (
                    <>
                      <Avatar name={p.fullName} photoKey={p.avatarKey} className="h-7 w-7 text-xs" />
                      <span className="truncate">{p.fullName}</span>
                    </>
                  )}
                </button>
              </li>
            ))}
          </ul>
        )}
        <button type="button" aria-label="Emoji" aria-haspopup="true" aria-expanded={menu === 'emoji'} title="Emoji" className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-ink-2 hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-ring" onClick={() => setMenu((v) => (v === 'emoji' ? null : 'emoji'))}>
          <Smile aria-hidden className="h-5 w-5" />
        </button>
        {menu === 'emoji' && <EmojiPicker onPick={insertEmoji} />}
        <label htmlFor={`composer-${conversationId}`} className="sr-only">
          Message
        </label>
        <textarea
          id={`composer-${conversationId}`}
          ref={area}
          rows={1}
          value={text}
          placeholder="Type a message"
          aria-autocomplete={members.length > 0 ? 'list' : undefined}
          className="max-h-40 min-h-[42px] w-full resize-none rounded-[21px] border border-transparent bg-paper px-3 py-[10px] text-sm leading-[20px] placeholder:text-muted-foreground focus-visible:border-ring focus-visible:outline-2 focus-visible:outline-ring"
          onChange={(e) => change(e.target.value, e.target.selectionStart)}
          onSelect={(e) => setCursor(e.currentTarget.selectionStart)}
          onPaste={(e) => {
            // A pasted screenshot or file becomes an attachment; pasted text pastes as usual.
            const pasted = Array.from(e.clipboardData?.files ?? []);
            if (uploads && pasted.length > 0) {
              e.preventDefault();
              uploads.add(pasted, uploads.items.length);
            }
          }}
          onKeyDown={(e) => {
            if (suggestions.length > 0) {
              if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
                e.preventDefault();
                setActive((a) => (a + (e.key === 'ArrowDown' ? 1 : -1) + suggestions.length) % suggestions.length);
                return;
              }
              if (e.key === 'Enter' || e.key === 'Tab') {
                e.preventDefault();
                choose(suggestions[active]);
                return;
              }
              if (e.key === 'Escape') {
                e.preventDefault();
                setDismissed(true);
                return;
              }
            }
            if (e.key === 'ArrowUp' && text === '' && onEditLast && !e.nativeEvent.isComposing) {
              e.preventDefault();
              onEditLast();
              return;
            }
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              submit();
            }
          }}
        />
        <button type="submit" aria-label="Send" title="Send (Enter)" disabled={!canSend} className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-brand hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:text-muted-foreground disabled:opacity-60 disabled:hover:bg-transparent">
          <SendHorizontal aria-hidden className="h-5 w-5" />
        </button>
      </div>
      {left < 200 && (
        <p role="status" className={left < 0 ? 'mt-1 text-sm text-late-text' : 'mt-1 text-sm text-muted-foreground'}>
          {left < 0 ? `${-left} characters too many` : `${left} characters left`}
        </p>
      )}
    </form>
  );
}
