'use client';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import { PanelRight } from 'lucide-react';
import type { OrderPage } from '@/lib/flow/types';
import { chatPath } from '@/lib/flow/old-links';
import { cn } from '@/lib/utils';

// T-404: the order panel beside the chat in Messages. One icon opens and closes it, its left edge drags to resize,
// and both are remembered in this browser.

const OPEN_KEY = 'inbox-panel-open';
const WIDTH_KEY = 'inbox-panel-width';
export const PANEL_MIN = 280;
export const PANEL_MAX = 520;
export const PANEL_DEFAULT = 320;

const read = (key: string): string | null => {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
};
const write = (key: string, value: string) => {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* private mode: not remembered */
  }
};
export const clampWidth = (w: number): number => Math.min(PANEL_MAX, Math.max(PANEL_MIN, Math.round(w)));

export function useInboxPanel() {
  // Read once on first render (a client component); no effect, so no second render.
  const [open, setOpenState] = useState(() => read(OPEN_KEY) !== '0');
  const [width, setWidthState] = useState(() => {
    const w = Number(read(WIDTH_KEY));
    return Number.isFinite(w) && w > 0 ? clampWidth(w) : PANEL_DEFAULT;
  });
  const setOpen = useCallback((v: boolean) => {
    setOpenState(v);
    write(OPEN_KEY, v ? '1' : '0');
  }, []);
  const setWidth = useCallback((w: number) => {
    const c = clampWidth(w);
    setWidthState(c);
    write(WIDTH_KEY, String(c));
  }, []);
  return { open, setOpen, width, setWidth };
}

export type InboxPanelState = ReturnType<typeof useInboxPanel>;

export function PanelToggle({ panel, className }: { panel: InboxPanelState; className?: string }) {
  return (
    <button
      type="button"
      aria-label={panel.open ? 'Hide order panel' : 'Show order panel'}
      aria-pressed={panel.open}
      title="Order panel"
      onClick={() => panel.setOpen(!panel.open)}
      className={cn(
        'flex h-9 w-9 shrink-0 items-center justify-center rounded-md border focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-accent-bar/35 max-[1100px]:hidden',
        panel.open ? 'border-brand bg-brand-soft text-brand' : 'border-line text-ink-2 hover:bg-subtle',
        className,
      )}
    >
      <PanelRight aria-hidden className="h-[18px] w-[18px]" />
    </button>
  );
}

export function InboxPanel({ panel, order, children }: { panel: InboxPanelState; order: OrderPage; children: ReactNode }) {
  const router = useRouter();
  const drag = useRef<{ x: number; w: number } | null>(null);
  const [live, setLive] = useState<number | null>(null);

  useEffect(() => {
    const move = (e: PointerEvent) => {
      if (!drag.current) return;
      setLive(clampWidth(drag.current.w + (drag.current.x - e.clientX)));
    };
    const up = (e: PointerEvent) => {
      if (!drag.current) return;
      panel.setWidth(drag.current.w + (drag.current.x - e.clientX));
      drag.current = null;
      setLive(null);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    return () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
    };
  }, [panel]);

  if (!panel.open) return null;
  const width = live ?? panel.width;
  const orders = [
    { orderId: order.orderId, label: order.orderNumber ?? order.client },
    // `siblings` holds this order too: list it once.
    ...order.siblings.filter((s) => s.orderId !== order.orderId).map((s) => ({
      orderId: s.orderId,
      label: s.orderNumber ?? s.label,
    })),
  ];

  return (
    <div data-inbox-panel className="relative flex min-h-0 shrink-0 flex-col border-l border-line bg-paper max-[1100px]:hidden" style={{ width }}>
      <div
        role="separator"
        aria-orientation="vertical"
        aria-label="Resize order panel"
        aria-valuemin={PANEL_MIN}
        aria-valuemax={PANEL_MAX}
        aria-valuenow={width}
        tabIndex={0}
        onPointerDown={(e) => {
          e.preventDefault();
          drag.current = { x: e.clientX, w: width };
        }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowLeft') panel.setWidth(width + 20);
          if (e.key === 'ArrowRight') panel.setWidth(width - 20);
        }}
        className="group absolute top-0 bottom-0 -left-1.5 z-10 flex w-3 cursor-col-resize touch-none items-center justify-center focus-visible:outline-none"
      >
        <span className="h-10 w-1 rounded-full bg-line group-hover:bg-ink-3 group-focus-visible:bg-brand" />
      </div>
      {orders.length > 1 && (
        <div className="shrink-0 px-5 pt-3 max-[700px]:px-4">
          <label className="sr-only" htmlFor="inbox-panel-order">
            Order
          </label>
          <select
            id="inbox-panel-order"
            value={order.orderId}
            onChange={(e) => router.push(chatPath(order.projectId, { order: e.target.value }))}
            className="h-9 w-full rounded-md border border-line bg-paper px-2 text-sm"
          >
            {orders.map((o) => (
              <option key={o.orderId} value={o.orderId}>
                {o.label}
              </option>
            ))}
          </select>
        </div>
      )}
      {children}
    </div>
  );
}
