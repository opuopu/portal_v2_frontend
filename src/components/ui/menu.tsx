'use client';

import { useEffect, useRef, useState } from 'react';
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
 * The list is drawn in a portal at a fixed spot under the button (above it near the bottom of the window), so a
 * table's scroll box never clips it, and each item stays on one line.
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
  const [at, setAt] = useState<{ top: number; left?: number; right?: number; up: boolean } | null>(null);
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
    const r = box.current?.getBoundingClientRect();
    if (r) {
      // About 36px a row plus padding: open upward when that would not fit below.
      const need = items.length * 36 + 16;
      const up = r.bottom + need > window.innerHeight && r.top > need;
      const top = up ? r.top - 4 : r.bottom + 4;
      setAt(text ? { top, left: r.left, up } : { top, right: window.innerWidth - r.right, up });
    }
    setOpen(true);
  };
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
          className="flex h-8 w-8 items-center justify-center rounded-md text-ink-2 hover:bg-subtle focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-accent-bar/35 disabled:opacity-50"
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
            style={at ? { position: 'fixed', top: at.top, left: at.left, right: at.right, transform: at.up ? 'translateY(-100%)' : undefined } : undefined}
            className={cn('z-50 min-w-44 rounded-xl bg-paper p-1 shadow-md', !at && 'absolute top-full right-0 mt-1')}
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
                  'flex h-9 w-full items-center rounded-lg px-3 text-left text-[13px] whitespace-nowrap hover:bg-surface-2 focus-visible:bg-surface-2 focus-visible:outline-none',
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
