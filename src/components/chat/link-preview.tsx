'use client';

import { useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';

type Preview = { url: string; title: string; description: string | null; siteName: string; imageUrl?: string | null };

const LINK = /https?:\/\/[^\s<>"']+/i;
export const hasLink = (text: string | null | undefined): boolean => Boolean(text && LINK.test(text));

/** True once the element has come near the screen, so history is not fetched all at once. */
const useSeen = () => {
  const ref = useRef<HTMLDivElement>(null);
  const [seen, setSeen] = useState(typeof IntersectionObserver === 'undefined');
  useEffect(() => {
    const el = ref.current;
    if (seen || !el) return;
    const io = new IntersectionObserver((entries) => entries.some((e) => e.isIntersecting) && setSeen(true), { rootMargin: '200px' });
    io.observe(el);
    return () => io.disconnect();
  }, [seen]);
  return { ref, seen };
};

/** An image at least this big goes on top of the card; a smaller one is a square on the left, as in WhatsApp. */
export const LARGE_IMAGE = { width: 300, height: 150 };

type Shape = 'measuring' | 'large' | 'small' | 'none';

/** The image arrives as a short presigned link to our own storage, so it is refreshed before the link runs out. */
const IMAGE_LINK_FRESH_MS = 90_000;

/**
 * A title, description and image for the first link in a message. The server reads the page and stores its
 * image in our own storage (T-146); nothing is loaded from the outside site. No preview, or an error, shows
 * nothing; an image that fails to load leaves the text-only card.
 */
export function LinkPreviewCard({ messageId }: { messageId: string }) {
  const { ref, seen } = useSeen();
  const q = useQuery({
    queryKey: ['chat', 'link-preview', messageId],
    enabled: seen,
    staleTime: (query) => ((query.state.data as Preview | null | undefined)?.imageUrl ? IMAGE_LINK_FRESH_MS : Infinity),
    gcTime: 30 * 60_000,
    retry: false,
    queryFn: async () => (await api.request<{ preview: Preview | null }>(`/messages/${messageId}/link-preview`)).preview,
  });
  const p = q.data;
  const [shape, setShape] = useState<Shape>('measuring');
  const image = p?.imageUrl && shape !== 'none' ? p.imageUrl : null;
  const img = (className: string) =>
    image && (
      // eslint-disable-next-line @next/next/no-img-element -- a presigned link to our own storage, not an optimisable asset
      <img
        src={image}
        alt=""
        className={className}
        onLoad={(e) => {
          if (shape !== 'measuring') return;
          const { naturalWidth: w, naturalHeight: h } = e.currentTarget;
          setShape(w >= LARGE_IMAGE.width && h >= LARGE_IMAGE.height ? 'large' : 'small');
        }}
        onError={() => setShape('none')}
      />
    );
  return (
    <div ref={ref}>
      {p && (
        <a
          href={p.url}
          target="_blank"
          rel="noopener noreferrer"
          aria-label={`Link preview: ${p.title}`}
          className="mb-1 block overflow-hidden rounded-md bg-black/[0.06] text-left focus-visible:outline-2 focus-visible:outline-ring"
        >
          {shape === 'measuring' && img('hidden')}
          {shape === 'large' && img('block max-h-[260px] w-full object-cover')}
          <span className="flex items-stretch">
            {shape === 'small' && img('h-[82px] w-[82px] shrink-0 object-cover')}
            <span className="block min-w-0 flex-1 px-2.5 py-1.5">
              <span className="block text-sm font-medium break-words line-clamp-2">{p.title}</span>
              {p.description && <span className="mt-0.5 line-clamp-2 block text-[13px] break-words text-ink-2">{p.description}</span>}
              <span className="mt-0.5 block truncate text-xs text-ink-2">{p.siteName}</span>
            </span>
          </span>
        </a>
      )}
    </div>
  );
}
