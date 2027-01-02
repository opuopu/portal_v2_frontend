'use client';

import { createContext, useContext, useEffect } from 'react';
import { X } from 'lucide-react';
import type { Item } from '@/lib/work/v2';
import { plainMentions } from '@/lib/work/mentions';

// ADR 0153: Reply in order and message threads. The ⋯ menu of a message starts it; the message shows above the box;
// the sent reply shows a quote that scrolls to the original and lights it up briefly.

/** `start` is set where the person can write in this thread; without it the menu has no Reply. */
export const ReplyContext = createContext<{ start: ((item: Item) => void) | null }>({ start: null });
export const useReplyStart = () => useContext(ReplyContext).start;

const FLASH_MS = 1600;

/** Scrolls to the original message and lights it up briefly. Nothing happens when it is not loaded on the page. */
export function jumpToItem(id: string): void {
  const el = document.getElementById(`item-${id}`);
  if (!el) return;
  el.scrollIntoView({ behavior: 'smooth', block: 'center' });
  el.setAttribute('data-reply-flash', 'true');
  setTimeout(() => el.removeAttribute('data-reply-flash'), FLASH_MS);
}

const NOT_THERE = 'This message is no longer available';

/** The quote on top of a sent reply. */
export function ReplyQuote({ quote }: { quote: NonNullable<Item['replyTo']> }) {
  return (
    <button
      type="button"
      onClick={() => jumpToItem(quote.id)}
      aria-label={`Replying to ${quote.author}. Show the message`}
      className="mb-1.5 block w-full rounded-md border-l-[3px] border-primary bg-ink/5 px-2.5 py-1.5 text-left hover:bg-ink/10 focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-accent-bar/35"
    >
      <span className="block text-[13px] font-semibold text-primary">{quote.author}</span>
      <span className="line-clamp-2 text-[13px] text-ink-2 [overflow-wrap:anywhere]">{quote.body === null ? NOT_THERE : plainMentions(quote.body)}</span>
    </button>
  );
}

/** "Replying to {name}" above the message box; × or Esc cancels. */
export function ReplyingBar({ item, onCancel }: { item: Item; onCancel: () => void }) {
  useEffect(() => {
    const key = (e: KeyboardEvent) => e.key === 'Escape' && onCancel();
    document.addEventListener('keydown', key);
    return () => document.removeEventListener('keydown', key);
  }, [onCancel]);
  return (
    <div data-replying className="mb-2 flex items-start gap-2 rounded-md border-l-[3px] border-primary bg-wash px-3 py-1.5">
      <div className="min-w-0 flex-1">
        <p className="text-[13px] font-semibold text-primary">Replying to {item.createdBy.fullName}</p>
        <p className="truncate text-[13px] text-ink-2">{plainMentions(item.body, item.mentions) || 'A message with files'}</p>
      </div>
      <button type="button" aria-label="Cancel reply" onClick={onCancel} className="-mr-1 flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-ink-2 hover:bg-subtle hover:text-ink">
        <X aria-hidden className="h-4 w-4" />
      </button>
    </div>
  );
}
