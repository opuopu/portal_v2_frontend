'use client';

import { useEffect, useRef } from 'react';

// 520px modal with a popover shadow. Escape closes it, focus moves in and returns on close.
export function Dialog({ title, subtitle, onClose, children, wide = false }: { title: string; /** A wider panel for content such as a details view. */ wide?: boolean; /** A grey line under the title, e.g. the project name. */ subtitle?: string; onClose: () => void; children: React.ReactNode }) {
  const panel = useRef<HTMLDivElement>(null);
  // Latest onClose, so an inline handler does not re-run the focus effect on every render.
  const close = useRef(onClose);
  useEffect(() => {
    close.current = onClose;
  }, [onClose]);

  // Runs once on open: focus moves in, Escape closes, focus returns on close.
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    (panel.current?.querySelector<HTMLElement>('input, select, textarea') ?? panel.current?.querySelector<HTMLElement>('button'))?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close.current();
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      before?.focus?.();
    };
  }, []);

  return (
    <div className="animate-in fade-in duration-150 fixed inset-0 z-30 flex items-start justify-center bg-veil p-4 sm:items-center" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={panel} role="dialog" aria-modal="true" aria-label={title} className={`animate-in fade-in zoom-in-95 duration-150 w-full max-h-[90dvh] overflow-y-auto ${wide ? 'max-w-[720px]' : 'max-w-[520px]'} page-theme rounded-2xl bg-paper p-6 shadow-md`}>
        <div className="mb-4 flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h2>{title}</h2>
            {subtitle && <p className="mt-0.5 truncate text-sm text-ink-2">{subtitle}</p>}
          </div>
          <button type="button" aria-label="Close" className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md text-xl leading-none text-ink-2 hover:bg-subtle hover:text-ink focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-accent-bar/35" onClick={onClose}>
            ×
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}
