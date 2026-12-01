'use client';

import { useMemo, useRef, useState } from 'react';
import { EMOJI_CATEGORIES, findEmoji, type EmojiCategory } from '@/lib/chat/emoji';
import { cn } from '@/lib/utils';

const COLUMNS = 8;

/** Emoji in groups with a search box. Arrow keys move through the grid; the caller closes it on Escape. */
export function EmojiPicker({ onPick }: { onPick: (emoji: string) => void }) {
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<EmojiCategory | null>(null);
  const grid = useRef<HTMLDivElement>(null);
  const shown = useMemo(() => findEmoji(query, query.trim() ? null : (category ?? 'Smileys')), [query, category]);

  const onGridKey = (e: React.KeyboardEvent) => {
    const step = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: COLUMNS, ArrowUp: -COLUMNS }[e.key];
    if (!step) return;
    const buttons = Array.from(grid.current?.querySelectorAll<HTMLButtonElement>('button') ?? []);
    const at = buttons.indexOf(document.activeElement as HTMLButtonElement);
    if (at < 0) return;
    e.preventDefault();
    buttons[Math.min(buttons.length - 1, Math.max(0, at + step))]?.focus();
  };

  return (
    <div role="group" aria-label="Emoji" className="animate-in fade-in slide-in-from-bottom-1 duration-150 absolute bottom-full left-0 mb-2 w-72 rounded-lg border border-line bg-background p-2">
      <input
        type="search"
        aria-label="Search emoji"
        placeholder="Search emoji"
        value={query}
        className="mb-2 h-9 w-full rounded-full border border-transparent bg-surface px-3 text-sm focus-visible:border-ring focus-visible:outline-2 focus-visible:outline-ring"
        onChange={(e) => setQuery(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') {
            e.preventDefault();
            grid.current?.querySelector<HTMLButtonElement>('button')?.focus();
          }
        }}
      />
      {!query.trim() && (
        <div role="group" aria-label="Emoji groups" className="mb-1 flex gap-1 overflow-x-auto">
          {EMOJI_CATEGORIES.map((c) => (
            <button
              key={c}
              type="button"
              aria-pressed={(category ?? 'Smileys') === c}
              className={cn('shrink-0 rounded-full px-2.5 py-1 text-xs focus-visible:outline-2 focus-visible:outline-ring', (category ?? 'Smileys') === c ? 'bg-accent-soft font-medium text-brand' : 'text-ink-2 hover:bg-surface')}
              onClick={() => setCategory(c)}
            >
              {c}
            </button>
          ))}
        </div>
      )}
      <div ref={grid} className="grid max-h-44 grid-cols-8 gap-0.5 overflow-y-auto" onKeyDown={onGridKey}>
        {shown.map((x) => (
          <button key={x.e} type="button" aria-label={x.e} title={x.k.split(' ')[0]} className="flex h-8 w-8 items-center justify-center rounded text-xl hover:bg-surface focus-visible:outline-2 focus-visible:outline-ring" onMouseDown={(ev) => ev.preventDefault()} onClick={() => onPick(x.e)}>
            {x.e}
          </button>
        ))}
      </div>
      {shown.length === 0 && <p className="py-3 text-center text-sm text-ink-2">No emoji found</p>}
    </div>
  );
}
