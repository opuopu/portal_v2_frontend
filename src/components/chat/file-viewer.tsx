'use client';

import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { ChevronLeft, ChevronRight, Copy, Download, ExternalLink, Maximize, X, ZoomIn, ZoomOut } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Toast, TOAST_MS } from '@/components/ui/feedback';
import { cn } from '@/lib/utils';
import { clampZoom, copyFile, downloadFile, extLabel, FILE_REMOVED, formatBytes, isGone, kindOf, sentLabel, stepZoom, type ViewerFile } from '@/lib/chat/file-viewer';

export type { ViewerFile } from '@/lib/chat/file-viewer';

type Props = {
  /** This chat's files, in the order they were sent. */
  files: ViewerFile[];
  startId: string;
  onClose: () => void;
  /** The file that was clicked; focus goes back to it on close. */
  returnFocus?: HTMLElement | null;
};

/** A link is reused for actions for a minute; the server's link lives two. */
const LINK_REUSE_MS = 60_000;
const SWIPE_PX = 50;
const FOCUSABLE = 'button:not([disabled]), a[href], object, [tabindex]:not([tabindex="-1"])';

const iconBtn =
  'inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-white/10 text-white hover:bg-white/20 disabled:pointer-events-none disabled:opacity-40 focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-accent-bar/60';

function IconButton({ label, onClick, disabled, className, children }: { label: string; onClick: () => void; disabled?: boolean; className?: string; children: ReactNode }) {
  return (
    <button type="button" aria-label={label} title={label} disabled={disabled} onClick={onClick} className={cn(iconBtn, className)}>
      {children}
    </button>
  );
}

type Link = { id: string; url: string; at: number };
type Status = 'loading' | 'ready' | 'error';

/**
 * Opens a chat file large on top of the chat: pictures and PDFs zoom, other files offer Download and Open in new tab.
 * ‹ › and the arrow keys move through this chat's files; Esc, × or a click on the dark area closes it.
 */
export function FileViewer({ files, startId, onClose, returnFocus }: Props) {
  const [currentId, setCurrentId] = useState(startId);
  const found = files.findIndex((f) => f.id === currentId);
  const index = found === -1 ? 0 : found;
  const current = files[index];
  const kind = current ? kindOf(current) : 'other';

  const [zoom, setZoom] = useState(1);
  const [link, setLink] = useState<Link | null>(null);
  const [status, setStatus] = useState<Status>('loading');
  const [gone, setGone] = useState(false);
  const [toast, setToast] = useState('');

  const box = useRef<HTMLDivElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const closeBtn = useRef<HTMLButtonElement>(null);
  const [fit, setFit] = useState<{ id: string; w: number; h: number } | null>(null);
  const close = useRef(onClose);
  const latest = useRef(current);
  useEffect(() => {
    close.current = onClose;
    latest.current = current;
  });

  const zoomable = (kind === 'image' || kind === 'pdf') && status !== 'error';
  const url = link && current && link.id === current.id ? link.url : null;

  // A fresh link for each file, through the same route and checks as a click in the chat today.
  const currentKey = current?.id;
  useEffect(() => {
    const file = latest.current;
    if (!file) return;
    let live = true;
    setStatus('loading');
    setGone(false);
    setZoom(1);
    file.getUrl().then(
      (u) => {
        if (!live) return;
        setLink({ id: file.id, url: u, at: Date.now() });
        if (kindOf(file) !== 'image') setStatus('ready');
      },
      (e: unknown) => {
        if (!live) return;
        setGone(isGone(e));
        setStatus('error');
      },
    );
    return () => {
      live = false;
    };
  }, [currentKey]);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(''), TOAST_MS);
    return () => clearTimeout(t);
  }, [toast]);

  const move = useCallback(
    (step: 1 | -1) => {
      const next = files[index + step];
      if (next) setCurrentId(next.id);
    },
    [files, index],
  );
  const zoomBy = useCallback((dir: 1 | -1) => setZoom((z) => stepZoom(z, dir)), []);

  // Focus moves in on open and back to the clicked file on close; the page behind does not scroll.
  useEffect(() => {
    const before = returnFocus ?? (document.activeElement as HTMLElement | null);
    closeBtn.current?.focus();
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = overflow;
      before?.focus?.();
    };
  }, [returnFocus]);

  useEffect(() => {
    const keys = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        close.current();
      } else if (e.key === 'ArrowRight') move(1);
      else if (e.key === 'ArrowLeft') move(-1);
      else if (zoomable && !e.ctrlKey && !e.metaKey && (e.key === '+' || e.key === '=')) zoomBy(1);
      else if (zoomable && !e.ctrlKey && !e.metaKey && (e.key === '-' || e.key === '_')) zoomBy(-1);
      else if (e.key === 'Tab') {
        const items = Array.from(box.current?.querySelectorAll<HTMLElement>(FOCUSABLE) ?? [])// Buttons hidden on a phone are skipped.
          .filter((el) => el.checkVisibility?.() ?? true);
        if (items.length === 0) return;
        const first = items[0];
        const last = items[items.length - 1];
        const inside = box.current?.contains(document.activeElement);
        if (!inside || (e.shiftKey && document.activeElement === first)) {
          e.preventDefault();
          (e.shiftKey ? last : first).focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    document.addEventListener('keydown', keys);
    return () => document.removeEventListener('keydown', keys);
  }, [move, zoomBy, zoomable]);

  // Ctrl + wheel zooms; the page's own zoom is held back while the pointer is over the file.
  useEffect(() => {
    const el = stage.current;
    if (!el) return;
    const wheel = (e: WheelEvent) => {
      if (!e.ctrlKey || !zoomable) return;
      e.preventDefault();
      zoomBy(e.deltaY < 0 ? 1 : -1);
    };
    el.addEventListener('wheel', wheel, { passive: false });
    return () => el.removeEventListener('wheel', wheel);
  }, [zoomBy, zoomable]);

  const say = (text: string) => setToast(text);
  const freshUrl = async (): Promise<string> => {
    if (link && current && link.id === current.id && Date.now() - link.at < LINK_REUSE_MS) return link.url;
    const u = await current.getUrl();
    setLink({ id: current.id, url: u, at: Date.now() });
    return u;
  };
  const copy = async () => {
    try {
      say(await copyFile(kind, await freshUrl()));
    } catch {
      say("This file can't be copied.");
    }
  };
  const download = async () => {
    try {
      await downloadFile(await freshUrl(), current.name);
    } catch {
      say("This file can't be downloaded.");
    }
  };
  const openTab = async () => {
    if (link && current && link.id === current.id && Date.now() - link.at < LINK_REUSE_MS) {
      window.open(link.url, '_blank', 'noopener,noreferrer');
      return;
    }
    // Opened before the wait, so the browser does not block it as a pop-up.
    const tab = window.open('', '_blank');
    try {
      const u = await freshUrl();
      if (tab) {
        tab.opener = null;
        tab.location.href = u;
      }
    } catch {
      tab?.close();
      say("This file can't be opened.");
    }
  };

  // Phone: two fingers zoom, one finger swipes to the next or previous file.
  const touch = useRef<{ x: number; y: number; dist: number; zoom: number } | null>(null);
  const distOf = (t: React.TouchList) => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
  const onTouchStart = (e: React.TouchEvent) => {
    if (e.touches.length === 2) touch.current = { x: 0, y: 0, dist: distOf(e.touches), zoom };
    else if (e.touches.length === 1) touch.current = { x: e.touches[0].clientX, y: e.touches[0].clientY, dist: 0, zoom };
  };
  const onTouchMove = (e: React.TouchEvent) => {
    const t = touch.current;
    if (!t || e.touches.length !== 2 || !zoomable) return;
    if (!t.dist) {
      touch.current = { ...t, dist: distOf(e.touches), zoom };
      return;
    }
    setZoom(clampZoom((t.zoom * distOf(e.touches)) / t.dist));
  };
  const onTouchEnd = (e: React.TouchEvent) => {
    const t = touch.current;
    touch.current = null;
    if (!t || t.dist || zoom > 1 || e.changedTouches.length !== 1) return;
    const dx = e.changedTouches[0].clientX - t.x;
    const dy = e.changedTouches[0].clientY - t.y;
    if (Math.abs(dx) > SWIPE_PX && Math.abs(dx) > Math.abs(dy) * 1.5) move(dx < 0 ? 1 : -1);
  };

  // A zoomed picture can be dragged with the mouse.
  const drag = useRef<{ x: number; y: number; left: number; top: number } | null>(null);
  const onPointerDown = (e: React.PointerEvent) => {
    if (e.pointerType !== 'mouse' || zoom <= 1 || !stage.current) return;
    drag.current = { x: e.clientX, y: e.clientY, left: stage.current.scrollLeft, top: stage.current.scrollTop };
  };
  const onPointerMove = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d || !stage.current) return;
    stage.current.scrollLeft = d.left - (e.clientX - d.x);
    stage.current.scrollTop = d.top - (e.clientY - d.y);
  };
  const endDrag = () => {
    drag.current = null;
  };


  if (!current) return null;
  const meta = [formatBytes(current.size), current.sender, sentLabel(current.sentAt)].filter(Boolean).join(' · ');
  const closeOnBackdrop = (e: React.MouseEvent) => {
    if (e.target === e.currentTarget) onClose();
  };

  const actions = (
    <div className="mt-4 flex flex-wrap justify-center gap-2">
      <Button type="button" onClick={() => void download()}>
        Download
      </Button>
      <Button type="button" variant="outline" className="border-white/40 bg-transparent text-white hover:bg-white/10" onClick={() => void openTab()}>
        Open in new tab
      </Button>
    </div>
  );

  let body: ReactNode;
  if (status === 'error') {
    body = (
      <div role="alert" className="m-auto max-w-sm px-6 text-center">
        <p>{gone ? FILE_REMOVED : "This file can't be opened here."}</p>
        {!gone && actions}
      </div>
    );
  } else if (kind === 'other') {
    body = (
      <div className="m-auto max-w-sm px-6 text-center">
        <span aria-hidden className="mx-auto mb-3 flex h-24 w-20 items-center justify-center rounded-lg bg-white/10 text-sm font-semibold">
          {extLabel(current.name)}
        </span>
        <p>No preview for this file type.</p>
        {actions}
      </div>
    );
  } else if (!url) {
    body = null;
  } else if (kind === 'image') {
    // The size that fit the screen at 100% is the base, so zooming scales from it.
    const sized = zoom !== 1 && fit?.id === current.id ? { width: fit.w * zoom, height: fit.h * zoom, maxWidth: 'none', maxHeight: 'none' } : undefined;
    body = (
      // A short-lived private link, so the Next.js image optimiser is not used.
      // eslint-disable-next-line @next/next/no-img-element
      <img
        key={current.id}
        src={url}
        alt={current.name}
        draggable={false}
        style={sized}
        onLoad={(e) => {
          setStatus('ready');
          setFit({ id: current.id, w: e.currentTarget.clientWidth, h: e.currentTarget.clientHeight });
        }}
        onError={() => setStatus('error')}
        className={cn('m-auto block max-h-full max-w-full shrink-0 object-contain select-none', status !== 'ready' && 'invisible', zoom > 1 && 'cursor-grab active:cursor-grabbing')}
      />
    );
  } else {
    body = (
      <div className="m-auto h-full shrink-0" style={{ width: `min(${960 * zoom}px, ${100 * zoom}%)`, height: `${100 * zoom}%` }}>
        <object key={current.id} data={url} type="application/pdf" aria-label={current.name} className="h-full w-full rounded-sm bg-paper">
          <div className="flex h-full items-center justify-center bg-ink text-center text-white">
            <div className="max-w-sm px-6">
              <p>This PDF needs to be opened outside the viewer on this device.</p>
              {actions}
            </div>
          </div>
        </object>
      </div>
    );
  }

  return createPortal(
    <div
      ref={box}
      role="dialog"
      aria-modal="true"
      aria-labelledby="file-viewer-name"
      aria-describedby="file-viewer-meta"
      className="animate-in fade-in duration-150 fixed inset-0 z-50 flex flex-col bg-ink text-white"
      onClick={(e) => e.stopPropagation()}
    >
      <div className="flex shrink-0 items-center gap-3 px-4 py-2.5 sm:px-6">
        <div className="min-w-0 flex-1">
          <p id="file-viewer-name" className="truncate text-[15px] font-medium">
            {current.name}
          </p>
          <p id="file-viewer-meta" className="truncate text-xs text-white/70">
            {meta}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {zoomable && (
            <div className="flex items-center gap-2 max-sm:hidden">
              <IconButton label="Zoom out" disabled={zoom <= 0.5} onClick={() => zoomBy(-1)}>
                <ZoomOut aria-hidden className="h-5 w-5" />
              </IconButton>
              <IconButton label="Fit to screen" onClick={() => setZoom(1)}>
                <Maximize aria-hidden className="h-5 w-5" />
              </IconButton>
              <IconButton label="Zoom in" disabled={zoom >= 3} onClick={() => zoomBy(1)}>
                <ZoomIn aria-hidden className="h-5 w-5" />
              </IconButton>
              <span aria-hidden className="mx-1 h-6 w-px bg-white/20" />
            </div>
          )}
          {/* Nothing to copy or download once the file was removed. */}
          {!gone && (
            <>
              <IconButton label={kind === 'image' ? 'Copy image' : 'Copy link'} onClick={() => void copy()}>
                <Copy aria-hidden className="h-5 w-5" />
              </IconButton>
              <IconButton label="Download" onClick={() => void download()}>
                <Download aria-hidden className="h-5 w-5" />
              </IconButton>
              <IconButton label="Open in new tab" onClick={() => void openTab()}>
                <ExternalLink aria-hidden className="h-5 w-5" />
              </IconButton>
            </>
          )}
          <button ref={closeBtn} type="button" aria-label="Close" title="Close" onClick={onClose} className={iconBtn}>
            <X aria-hidden className="h-5 w-5" />
          </button>
        </div>
      </div>

      <div className="relative flex min-h-0 flex-1">
        <div
          ref={stage}
          data-testid="file-viewer-stage"
          className="flex min-h-0 flex-1 overflow-auto p-4 [touch-action:pan-x_pan-y] sm:px-20 sm:py-6"
          onClick={closeOnBackdrop}
          onTouchStart={onTouchStart}
          onTouchMove={onTouchMove}
          onTouchEnd={onTouchEnd}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={endDrag}
          onPointerLeave={endDrag}
        >
          {body}
        </div>
        {status === 'loading' && kind !== 'other' && (
          <span role="status" aria-label="Loading file" className="pointer-events-none absolute inset-0 flex items-center justify-center">
            <span className="h-8 w-8 animate-spin rounded-full border-[3px] border-white/30 border-t-white motion-reduce:animate-none" />
          </span>
        )}
        {files.length > 1 && (
          <>
            <IconButton label="Previous file" disabled={index === 0} onClick={() => move(-1)} className="absolute top-1/2 left-4 h-11 w-11 -translate-y-1/2 rounded-full max-sm:hidden">
              <ChevronLeft aria-hidden className="h-6 w-6" />
            </IconButton>
            <IconButton label="Next file" disabled={index === files.length - 1} onClick={() => move(1)} className="absolute top-1/2 right-4 h-11 w-11 -translate-y-1/2 rounded-full max-sm:hidden">
              <ChevronRight aria-hidden className="h-6 w-6" />
            </IconButton>
          </>
        )}
        {toast && (
          <div className="pointer-events-none absolute inset-x-0 bottom-4 flex justify-center px-4">
            <Toast>{toast}</Toast>
          </div>
        )}
      </div>

      <div className="shrink-0 px-4 pt-2 pb-3">
        <p className="text-center text-sm text-white/80">
          {`${index + 1} of ${files.length} in this chat`}
          {zoomable && <span className="max-sm:hidden">{` · ${Math.round(zoom * 100)}%`}</span>}
        </p>
        {files.length > 1 && (
          <ul aria-label="Files in this chat" className="mt-2 flex justify-center gap-2 overflow-x-auto py-1 max-sm:justify-start">
            {files.map((f, i) => {
              const thumb = kindOf(f) === 'image' && f.thumbUrl;
              return (
                <li key={f.id} className="shrink-0">
                  <button
                    type="button"
                    aria-label={`Show ${f.name}`}
                    aria-current={i === index ? 'true' : undefined}
                    onClick={() => setCurrentId(f.id)}
                    className={cn(
                      'flex h-12 w-12 items-center justify-center overflow-hidden rounded-lg border-2 bg-white/10 text-[10px] font-semibold focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-accent-bar/60',
                      i === index ? 'border-[var(--leaf)]' : 'border-transparent hover:border-white/40',
                    )}
                  >
                    {thumb ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={thumb} alt="" className="h-full w-full object-cover" />
                    ) : (
                      extLabel(f.name)
                    )}
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>,
    document.body,
  );
}
