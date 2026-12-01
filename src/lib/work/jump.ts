'use client';

import { useEffect, useRef, useState } from 'react';

type Pager = { hasNextPage: boolean; isFetchingNextPage: boolean; isFetchNextPageError: boolean; fetchNextPage: () => unknown };

export const HIGHLIGHT_MS = 3000;

/**
 * A deep link to one row of a paged list (a notification). Keeps loading pages until the row is found or the list
 * ends, scrolls to it and returns its id for 3 seconds so the row can show a soft brand ring.
 */
export function useJumpToRow(targetId: string | null, ids: string[], pager: Pager, ready: boolean): string | null {
  const found = !!targetId && ids.includes(targetId);
  const { hasNextPage, isFetchingNextPage, isFetchNextPageError, fetchNextPage } = pager;
  // One request per loaded length, so a re-render before the page lands cannot ask twice.
  const askedAt = useRef(-1);
  const loaded = ids.length;
  useEffect(() => {
    if (!ready || !targetId || found || !hasNextPage || isFetchingNextPage || isFetchNextPageError) return;
    if (askedAt.current === loaded) return;
    askedAt.current = loaded;
    void fetchNextPage();
  }, [ready, targetId, found, hasNextPage, isFetchingNextPage, isFetchNextPageError, fetchNextPage, loaded]);

  const [lit, setLit] = useState<string | null>(null);
  useEffect(() => {
    if (!targetId || !found) return;
    document.getElementById(`row-${targetId}`)?.scrollIntoView?.({ block: 'center' });
    const on = setTimeout(() => setLit(targetId), 0);
    const off = setTimeout(() => setLit(null), HIGHLIGHT_MS);
    return () => {
      clearTimeout(on);
      clearTimeout(off);
    };
  }, [targetId, found]);
  return lit;
}
