'use client';

import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { MoreHorizontal } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

export interface MenuItem {
  label: string;
  onSelect: () => void;
  danger?: boolean;
}

/**
 * The row actions menu for tables. Popover shadow; Escape, an outside click, a scroll or a resize close it.
 * The list is drawn in a portal at a fixed spot by the button, so a table's scroll box never clips it. It always
 * stays fully inside the window, and a long item wraps inside it.
 */
export function RowMenu({
  items,
  label = 'Actions',
  text,
  disabled = false,
}: {
  items: MenuItem[];
  label?: string;
  /** A text button ("Move") instead of the ⋯ icon; the list then opens from its left edge. */
  text?: string;
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [at, setAt] = useState<{ top: number; left: number; up: boolean } | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => {
      const t = e.target as Node;
      if (!box.current?.contains(t) && !list.current?.contains(t)) setOpen(false);
    };
    const key = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    const close = () => setOpen(false);
    document.addEventListener('mousedown', away);
    document.addEventListener('keydown', key);
    window.addEventListener('scroll', close, true);
    window.addEventListener('resize', close);
    return () => {
      document.removeEventListener('mousedown', away);
      document.removeEventListener('keydown', key);
      window.removeEventListener('scroll', close, true);
      window.removeEventListener('resize', close);
    };
  }, [open]);
  const toggle = () => {
    if (open) return setOpen(false);
    setAt(null);
    setOpen(true);
  };
  // The list is first drawn hidden at the window's corner to measure it, then placed so all of it stays on screen:
  // under the button (above it when there is no room below), from the button's left edge for a text button, and
  // to the left of the button when it would pass the right edge.
  useLayoutEffect(() => {
    if (!open || !list.current || !box.current) return;
    const r = box.current.getBoundingClientRect();
    const m = list.current.getBoundingClientRect();
    const gap = 8;
    const w = window.innerWidth;
    const h = window.innerHeight;
    let left = text ? r.left : r.right - m.width;
    if (left + m.width > w - gap) left = r.right - m.width;
    left = Math.max(gap, Math.min(left, w - gap - m.width));
    const up = r.bottom + 4 + m.height > h - gap && r.top - 4 - m.height >= gap;
    const top = up ? r.top - 4 : Math.max(gap, Math.min(r.bottom + 4, h - gap - m.height));
    setAt({ top, left, up });
  }, [open, text]);
  return (
    <div ref={box} className="relative inline-block">
      {text ? (
        <Button size="sm" variant="outline" aria-label={label} aria-haspopup="menu" aria-expanded={open} disabled={disabled} onClick={toggle}>
          {text}
        </Button>
      ) : (
        <button
          type="button"
          aria-label={label}
          aria-haspopup="menu"
          aria-expanded={open}
          disabled={disabled}
          onClick={toggle}
          className="flex h-9 w-9 items-center justify-center rounded-md text-ink-2 hover:bg-subtle focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-accent-bar/35 disabled:opacity-50"
        >
          <MoreHorizontal aria-hidden className="h-4 w-4" />
        </button>
      )}
      {open &&
        createPortal(
          <div
            ref={list}
            role="menu"
            // A portal still bubbles React events to the row: keep a click here from also opening the row.
            onClick={(e) => e.stopPropagation()}
            style={at ? { position: 'fixed', top: at.top, left: at.left, transform: at.up ? 'translateY(-100%)' : undefined } : { position: 'fixed', top: 0, left: 0, visibility: 'hidden' }}
            className="z-50 min-w-44 max-w-[min(20rem,calc(100vw-16px))] rounded-lg bg-paper p-1.5 shadow-md"
          >
            {items.map((it) => (
              <button
                key={it.label}
                type="button"
                role="menuitem"
                onClick={() => {
                  setOpen(false);
                  it.onSelect();
                }}
                className={cn(
                  'flex min-h-10 w-full items-center rounded-md px-3 py-2 text-left text-sm break-words hover:bg-surface-2 focus-visible:bg-surface-2 focus-visible:outline-none',
                  it.danger ? 'text-chip-danger-ink' : 'text-ink',
                )}
              >
                {it.label}
              </button>
            ))}
          </div>,
          document.body,
        )}
    </div>
  );
}
