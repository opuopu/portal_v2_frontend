'use client';

import { createContext, useCallback, useContext } from 'react';
import { usePathname } from 'next/navigation';

// A project opened from a My dashboard tab opens on its own thread page (/thread/<id>), and Back returns to the
// tab it came from. The dashboard names that place through ThreadFrom; with none, the page's own path is used.

const DASHBOARD = '/dashboard';

/** Only a path inside the portal, never another site, a protocol-relative URL or the thread page itself. */
export const safeFrom = (raw: string | null | undefined): string =>
  raw && raw.startsWith('/') && !raw.startsWith('//') && !raw.startsWith('/\\') && !raw.startsWith('/thread') ? raw : DASHBOARD;

/** "/thread/<id>?item=<item>&from=<where Back goes>" */
export const threadHref = (projectId: string, opts: { item?: string | null; from?: string | null } = {}): string => {
  const q = new URLSearchParams();
  if (opts.item) q.set('item', opts.item);
  if (opts.from) q.set('from', safeFrom(opts.from));
  const s = q.toString();
  return `/thread/${encodeURIComponent(projectId)}${s ? `?${s}` : ''}`;
};

/** The Back button's words for where it goes. */
export const backLabel = (from: string): string =>
  from.startsWith('/dashboard') || from.startsWith('/ops-desk') ? 'Back to My dashboard' : from.startsWith('/projects') ? 'Back to Projects' : 'Back';

/** Where Back should return, set by a dashboard (for the Ops desk: the tab it is on). */
export const ThreadFrom = createContext<string | null>(null);

/** The link builder for project rows on a dashboard. */
export function useThreadHref(): (projectId: string, item?: string | null) => string {
  const path = usePathname();
  const from = useContext(ThreadFrom) ?? path ?? DASHBOARD;
  return useCallback((projectId: string, item?: string | null) => threadHref(projectId, { item, from }), [from]);
}
