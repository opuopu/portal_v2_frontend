'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useQuery } from '@tanstack/react-query';
import { ChevronLeft, ChevronRight, Download, X } from 'lucide-react';
import { api } from '@/lib/api';
import type { Attachment } from '@/lib/chat/messages';
import { formatSize } from '@/lib/chat/upload';

// A download link lives for 2 minutes on the server, so one is reused for a little under that.
const LINK_LIFETIME_MS = 90_000;

export const useLink = (key: string, enabled = true) =>
  useQuery({
    queryKey: ['chat', 'file', key],
    enabled,
    staleTime: LINK_LIFETIME_MS,
    gcTime: LINK_LIFETIME_MS,
    queryFn: async () => (await api.request<{ url: string }>(`/files/download-url?key=${encodeURIComponent(key)}`)).url,
  });

export const open = async (key: string) => {
  const { url } = await api.request<{ url: string }>(`/files/download-url?key=${encodeURIComponent(key)}`);
  window.open(url, '_blank', 'noopener,noreferrer');
};

/** Full-screen view of the images of one message. Escape closes, the arrow keys move, focus stays inside. */
function ImageViewer({ images, start, onClose }: { images: Attachment[]; start: number; onClose: () => void }) {
  const [index, setIndex] = useState(start);
  const current = images[index];
  const link = useLink(current.key);
  const closeButton = useRef<HTMLButtonElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const move = useCallback((step: number) => setIndex((i) => (i + step + images.length) % images.length), [images.length]);

  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    closeButton.current?.focus();
    return () => before?.focus?.();
  }, []);

  useEffect(() => {
    const keys = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      else if (e.key === 'ArrowRight' && images.length > 1) move(1);
      else if (e.key === 'ArrowLeft' && images.length > 1) move(-1);
      else if (e.key === 'Tab') {
        // Keep Tab inside the viewer.
        const items = Array.from(box.current?.querySelectorAll<HTMLElement>('button, a[href]') ?? []);
        if (items.length === 0) return;
        const first = items[0];
        const last = items[items.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    document.addEventListener('keydown', keys);
    return () => document.removeEventListener('keydown', keys);
  }, [onClose, move, images.length]);

  const round = 'flex h-10 w-10 items-center justify-center rounded-full bg-background text-foreground hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-ring';
  return createPortal(
    <div className="animate-in fade-in duration-150 fixed inset-0 z-50 flex flex-col bg-ink/90" onClick={(e) => e.stopPropagation()} onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={box} role="dialog" aria-modal="true" aria-label={`Image ${current.name}`} className="flex min-h-0 flex-1 flex-col" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
        <div className="flex items-center justify-between gap-3 px-4 py-3 text-background">
          <p className="min-w-0 truncate text-sm">
            {current.name}
            {images.length > 1 && <span className="ml-2 text-sm opacity-80">{`${index + 1} of ${images.length}`}</span>}
          </p>
          <div className="flex shrink-0 gap-2">
            {link.data && (
              <a href={link.data} download={current.name} rel="noopener noreferrer" aria-label={`Download ${current.name}`} className={round}>
                <Download aria-hidden className="h-5 w-5" />
              </a>
            )}
            <button ref={closeButton} type="button" aria-label="Close" className={round} onClick={onClose}>
              <X aria-hidden className="h-5 w-5" />
            </button>
          </div>
        </div>
        <div className="relative flex min-h-0 flex-1 items-center justify-center px-14 pb-6" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
          {images.length > 1 && (
            <button type="button" aria-label="Previous image" className={`${round} absolute left-3`} onClick={() => move(-1)}>
              <ChevronLeft aria-hidden className="h-6 w-6" />
            </button>
          )}
          {link.data ? (
            // A short-lived private link, so the Next.js image optimiser is not used.
            // eslint-disable-next-line @next/next/no-img-element
            <img src={link.data} alt={current.name} className="max-h-full max-w-full object-contain" />
          ) : link.isError ? (
            <p role="alert" className="text-background">This image could not be loaded.</p>
          ) : (
            <p className="text-background">Loading…</p>
          )}
          {images.length > 1 && (
            <button type="button" aria-label="Next image" className={`${round} absolute right-3`} onClick={() => move(1)}>
              <ChevronRight aria-hidden className="h-6 w-6" />
            </button>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}

function Thumbnail({ a, onOpen }: { a: Attachment; onOpen: () => void }) {
  const link = useLink(a.key);
  if (link.isError) return <FileCard a={a} />;
  return (
    <button type="button" aria-label={`Open ${a.name}`} className="block overflow-hidden rounded-md border border-line focus-visible:outline-2 focus-visible:outline-ring" onClick={onOpen}>
      {link.data ? (
        // A short-lived private link, so the Next.js image optimiser (which would need to fetch it) is not used.
        // eslint-disable-next-line @next/next/no-img-element
        <img src={link.data} alt={a.name} loading="lazy" className="max-h-60 max-w-full object-cover" />
      ) : (
        <span className="flex h-24 w-40 items-center justify-center bg-surface text-sm text-muted-foreground">Loading…</span>
      )}
    </button>
  );
}

/** Video and audio play in the bubble. If the link has expired it is fetched again once; after that the file card shows. */
function MediaPlayer({ a, kind }: { a: Attachment; kind: 'video' | 'audio' }) {
  const link = useLink(a.key);
  const [retried, setRetried] = useState(false);
  const [broken, setBroken] = useState(false);
  if (link.isError || broken) return <FileCard a={a} />;
  if (!link.data) return <span className="flex h-12 w-40 items-center justify-center bg-surface text-sm text-muted-foreground">Loading…</span>;
  const onError = () => {
    if (retried) return setBroken(true);
    setRetried(true);
    void link.refetch();
  };
  return kind === 'video' ? (
    <video controls preload="metadata" src={link.data} aria-label={a.name} className="max-h-60 max-w-full rounded-md" onError={onError} />
  ) : (
    <audio controls preload="metadata" src={link.data} aria-label={a.name} className="w-full max-w-xs" onError={onError} />
  );
}

function FileCard({ a }: { a: Attachment }) {
  return (
    <button
      type="button"
      aria-label={`Download ${a.name}, ${formatSize(a.size)}`}
      className="flex w-full max-w-xs items-center justify-between gap-3 rounded-md border border-line bg-background px-3 py-2 text-left hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-ring"
      onClick={() => void open(a.key)}
    >
      <span className="min-w-0">
        <span className="block truncate text-sm">{a.name}</span>
        <span className="block text-xs text-muted-foreground">{formatSize(a.size)}</span>
      </span>
      <span className="shrink-0 text-sm underline underline-offset-2">Download</span>
    </button>
  );
}

/** Images open in a viewer; video and audio play in place; everything else is a file card. A removed or unreachable file falls back to the card. */
export function Attachments({ items }: { items: Attachment[] }) {
  const [viewing, setViewing] = useState<number | null>(null);
  if (items.length === 0) return null;
  const images = items.filter((a) => a.mimeType.startsWith('image/'));
  return (
    <>
      <ul aria-label="Attachments" className="mb-1 space-y-1">
        {items.map((a) => (
          <li key={a.id}>
            {a.mimeType.startsWith('image/') ? (
              <Thumbnail a={a} onOpen={() => setViewing(images.indexOf(a))} />
            ) : a.mimeType.startsWith('video/') ? (
              <MediaPlayer a={a} kind="video" />
            ) : a.mimeType.startsWith('audio/') ? (
              <MediaPlayer a={a} kind="audio" />
            ) : (
              <FileCard a={a} />
            )}
          </li>
        ))}
      </ul>
      {viewing !== null && <ImageViewer images={images} start={viewing} onClose={() => setViewing(null)} />}
    </>
  );
}
