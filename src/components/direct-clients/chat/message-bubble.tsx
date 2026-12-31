'use client';

import { Fragment, useState, type ReactNode } from 'react';
import { FileText, Lock, MoreHorizontal } from 'lucide-react';
import { FILE_REMOVED } from '@/lib/chat/file-viewer';
import { formatSize } from '@/lib/chat/upload';
import type { DcMessage } from '@/lib/direct-clients/types';
import { cn } from '@/lib/utils';
import { clockOf } from './format';
import { LinkifiedText } from '@/components/ui/linkified-text';

const STATUS = { QUEUED: 'Sending', SENT: 'Sent', DELIVERED: 'Delivered', READ: 'Read', FAILED: 'Failed' } as const;
const action = 'h-10 rounded-md border border-line bg-paper px-3 text-xs text-ink hover:bg-subtle focus-visible:outline-[3px] focus-visible:outline-amber md:h-7';

function Files({ items, onOpen }: { items: DcMessage['attachments']; onOpen: (id: string, from: HTMLElement) => void }) {
  return (
    <ul className="space-y-1">
      {items.map((a) => (
        <li key={a.id}>
          {a.state === 'READY' && a.url ? (
            <a
              href={a.url}
              target="_blank"
              rel="noopener noreferrer"
              onClick={(e) => {
                e.preventDefault();
                onOpen(a.id, e.currentTarget);
              }}
              className="block rounded-md focus-visible:outline-[3px] focus-visible:outline-amber"
            >
              {a.mimeType.startsWith('image/') ? (
                // A short-lived private link, so the Next.js image optimiser is not used.
                // eslint-disable-next-line @next/next/no-img-element
                <img src={a.url} alt={a.fileName} className="max-h-60 max-w-full rounded-md object-contain" />
              ) : (
                <span className="flex min-h-10 items-center gap-2 text-sm text-ink">
                  <FileText aria-hidden className="h-4 w-4 shrink-0 text-ink-2" />
                  <span className="min-w-0">{`${a.fileName} · ${formatSize(a.size)}`}</span>
                </span>
              )}
            </a>
          ) : (
            <span className={cn('block text-sm', a.state === 'FAILED' ? 'text-late-text' : 'text-ink-2')}>
              {a.removed
                ? `${a.fileName} · ${formatSize(a.size)} · ${FILE_REMOVED}`
                : `${a.fileName} · ${a.state === 'FAILED' ? 'could not be downloaded' : 'downloading…'}`}
            </span>
          )}
        </li>
      ))}
    </ul>
  );
}

/** The message text with the client's contact details marked, or the server's "hidden" labels in their place. */
function ContactText({ text, contact }: { text: string; contact: DcMessage['contact'] }) {
  const parts: ReactNode[] = [];
  let from = 0;
  for (const s of [...(contact?.spans ?? [])].sort((a, b) => a.start - b.start)) {
    if (s.start < from || s.end <= s.start || s.end > text.length) continue;
    if (s.start > from) parts.push(<Fragment key={from}><LinkifiedText text={text.slice(from, s.start)} /></Fragment>);
    const value = text.slice(s.start, s.end);
    parts.push(
      contact!.hidden ? (
        <span key={s.start} className="rounded-sm bg-subtle px-1.5 py-0.5 text-ink-2">
          <Lock aria-hidden className="mr-1 inline h-3 w-3 align-[-1px]" />
          {value}
        </span>
      ) : (
        <span key={s.start} title="Private: only people with contact access see this" className="rounded-sm bg-brand-soft px-1 py-0.5 text-chip-done-ink">
          <LinkifiedText text={value} />
        </span>
      ),
    );
    from = s.end;
  }
  if (from === 0) return <LinkifiedText text={text} />;
  if (from < text.length) parts.push(<Fragment key={from}><LinkifiedText text={text.slice(from)} /></Fragment>);
  return <>{parts}</>;
}

type Props = {
  message: DcMessage;
  canReply: boolean;
  retrying: boolean;
  onReply: (m: DcMessage) => void;
  onRetry: (m: DcMessage) => void;
  /** Opens the file viewer; `from` is the clicked file, where focus returns on close. */
  onOpenFile: (attachmentId: string, from: HTMLElement) => void;
  onJump: (messageId: string) => void;
};

/** One WhatsApp message. The client is on the left; ours are on the right with who wrote them. */
export function MessageBubble({ message: m, canReply, retrying, onReply, onRetry, onOpenFile, onJump }: Props) {
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState('');
  if (m.kind === 'SYSTEM') return <p className="mx-auto max-w-[80%] rounded-full bg-subtle px-3 py-1 text-center text-xs text-ink-2 [overflow-wrap:anywhere]">{m.body}</p>;
  const ours = m.direction === 'OUT';
  const failed = m.sendStatus === 'FAILED';
  const meta = [clockOf(m.createdAt), m.edited && !m.clientDeleted && 'edited', ours && !failed && m.sendStatus && STATUS[m.sendStatus]].filter(Boolean).join(' · ');
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(m.body ?? '');
      setCopied('Copied');
    } catch {
      setCopied('Could not copy');
    }
  };
  return (
    <div className={cn('group flex flex-col gap-1', ours ? 'items-end' : 'items-start')}>
      {open && !m.clientDeleted && (
        <div className="flex flex-wrap items-center justify-end gap-2">
          {canReply && (
            <button type="button" className={action} onClick={() => (onReply(m), setOpen(false))}>
              Reply
            </button>
          )}
          {m.body && (
            <button type="button" className={action} onClick={() => void copy()}>
              {copied || 'Copy'}
            </button>
          )}
          {ours && <span className="text-xs text-ink-2">{"Sent messages can't be edited or deleted on WhatsApp"}</span>}
        </div>
      )}
      <div className={cn('flex max-w-full items-center gap-1', ours && 'flex-row-reverse')}>
        <div
          className={cn(
            'min-w-0 rounded-xl border px-3 py-2 [overflow-wrap:anywhere] md:max-w-[68%]',
            'w-fit max-w-[calc(100%-44px)] md:max-w-[min(68%,560px)]',
            ours ? 'rounded-tr-sm' : 'rounded-tl-sm',
            failed ? 'border-late bg-paper' : ours ? 'border-transparent bg-mine-tint' : 'border-line bg-paper',
          )}
        >
          <p className={cn('text-xs font-semibold', ours ? 'text-mine-text' : 'text-theirs-text')}>{m.author}</p>
          {m.replyTo && !m.clientDeleted && (
            <button type="button" onClick={() => onJump(m.replyTo!.id)} className="my-1 block min-h-10 w-full rounded-md border-l-[3px] border-theirs bg-paper/60 px-2 py-1 text-left text-xs text-ink-2 focus-visible:outline-[3px] focus-visible:outline-amber md:min-h-0">
              <b className="text-theirs-text">{m.replyTo.author}</b>
              {` · ${m.replyTo.body ?? 'Message deleted'}`}
            </button>
          )}
          {m.clientDeleted ? (
            <p className="text-sm italic text-ink-2">Client deleted this message</p>
          ) : (
            <>
              <Files items={m.attachments} onOpen={onOpenFile} />
              {m.body && (
                <p className="text-sm leading-normal whitespace-pre-wrap">
                  <ContactText text={m.body} contact={m.contact} />
                </p>
              )}
            </>
          )}
          <p className="text-right text-[11px] text-ink-2">{meta}</p>
          {failed && (
            <p className="mt-1 flex flex-wrap items-center justify-between gap-2 text-xs text-late-text">
              <span className="flex flex-wrap gap-1">
                <b className="font-semibold">Failed</b>
                <span>{m.failReason ?? 'WhatsApp did not accept it'}</span>
              </span>
              {/* A file the nightly job removed cannot be sent again. */}
              {!m.attachments.some((a) => a.removed) && (
                <button type="button" disabled={retrying} onClick={() => onRetry(m)} className="h-10 rounded-md border border-late px-3 font-medium hover:bg-late-tint focus-visible:outline-[3px] focus-visible:outline-amber disabled:opacity-50 md:h-7">
                  Retry
                </button>
              )}
            </p>
          )}
        </div>
        {!m.clientDeleted && (canReply || Boolean(m.body)) && (
          <button
            type="button"
            aria-label="Message options"
            aria-expanded={open}
            onClick={() => {
              setOpen((v) => !v);
              setCopied('');
            }}
            className={cn('grid h-10 w-10 shrink-0 place-items-center rounded-full text-ink-2 hover:bg-subtle focus-visible:opacity-100 focus-visible:outline-[3px] focus-visible:outline-amber md:opacity-0 md:group-hover:opacity-100', open && 'md:opacity-100')}
          >
            <MoreHorizontal aria-hidden className="h-4 w-4" />
          </button>
        )}
      </div>
    </div>
  );
}
