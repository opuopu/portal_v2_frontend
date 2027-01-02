'use client';

import { useEffect, useRef, useState } from 'react';
import { Copy, Mail, MessageCircle, Send, Share2 } from 'lucide-react';
import { shareLink, shareTargets, shareText } from '@/lib/flow/share';
import type { OrderRow } from '@/lib/flow/types';
import { cn } from '@/lib/utils';

// ADR 0153: Share beside Send message (order page) and Open order (thread). A phone opens its own share sheet; a
// computer gets a small popover with WhatsApp, Telegram, Email, Copy link and the text.

type Props = {
  order: Pick<OrderRow, 'projectId' | 'orderId' | 'orderNumber' | 'client' | 'service' | 'dueAt' | 'status' | 'team' | 'assignee' | 'assignees'>;
  notify: (t: { text: string; error?: boolean }) => void;
  className?: string;
};

const isPhone = () => typeof navigator !== 'undefined' && typeof navigator.share === 'function' && typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches;

export function ShareOrder({ order, notify, className }: Props) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => !box.current?.contains(e.target as Node) && setOpen(false);
    const key = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', away);
    document.addEventListener('keydown', key);
    return () => {
      document.removeEventListener('mousedown', away);
      document.removeEventListener('keydown', key);
    };
  }, [open]);

  const click = () => {
    const now = shareText(order, window.location.origin);
    if (isPhone()) {
      // Closing the share sheet without picking anything is not an error.
      void navigator.share({ title: order.client, text: now }).catch(() => undefined);
      return;
    }
    setText(now);
    setOpen((o) => !o);
  };

  const copyLink = () =>
    void navigator.clipboard.writeText(shareLink(order, window.location.origin)).then(
      () => {
        notify({ text: 'Link copied' });
        setOpen(false);
      },
      () => notify({ text: "Couldn't copy. Select the link and copy it.", error: true }),
    );

  const targets = shareTargets(text, `${order.client}${order.orderNumber ? ` · ${order.orderNumber}` : ''}`);
  const target = 'flex flex-col items-center gap-1.5 rounded-lg px-1 py-2 text-xs text-ink-2 hover:bg-subtle hover:text-ink focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-accent-bar/35';
  const disc = 'flex h-10 w-10 items-center justify-center rounded-full bg-mint text-primary';

  return (
    <div ref={box} className="relative">
      <button
        type="button"
        aria-label="Share"
        title="Share"
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={click}
        className={cn(
          'inline-flex h-9 w-9 items-center justify-center rounded-md border border-line bg-paper text-ink-2 hover:bg-subtle hover:text-ink focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-accent-bar/35',
          open && 'bg-subtle text-ink',
          className,
        )}
      >
        <Share2 aria-hidden className="h-4 w-4" />
      </button>
      {open && (
        <div role="dialog" aria-label="Share this order" className="absolute top-full right-0 z-40 mt-2 w-[320px] max-w-[calc(100vw-24px)] rounded-xl border border-line bg-paper p-4 shadow-[var(--pop-shadow)]">
          <p className="mb-2 text-sm font-semibold text-ink">Share this order</p>
          <p data-testid="share-text" className="rounded-lg border border-line bg-wash px-3 py-2 text-[13px] leading-relaxed whitespace-pre-line text-ink [overflow-wrap:anywhere]">
            {text}
          </p>
          <div className="mt-3 grid grid-cols-4 gap-1">
            <a href={targets.whatsapp} target="_blank" rel="noopener noreferrer" className={target} onClick={() => setOpen(false)}>
              <span className={disc}>
                <MessageCircle aria-hidden className="h-[18px] w-[18px]" />
              </span>
              WhatsApp
            </a>
            <a href={targets.telegram} target="_blank" rel="noopener noreferrer" className={target} onClick={() => setOpen(false)}>
              <span className={disc}>
                <Send aria-hidden className="h-[18px] w-[18px]" />
              </span>
              Telegram
            </a>
            <a href={targets.email} className={target} onClick={() => setOpen(false)}>
              <span className={disc}>
                <Mail aria-hidden className="h-[18px] w-[18px]" />
              </span>
              Email
            </a>
            <button type="button" className={target} onClick={copyLink}>
              <span className={disc}>
                <Copy aria-hidden className="h-[18px] w-[18px]" />
              </span>
              Copy link
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
