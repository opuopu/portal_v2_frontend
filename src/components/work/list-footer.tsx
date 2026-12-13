'use client';

import { useSentinel } from '@/lib/work/paging';

/**
 * ADR 0041: the end of a paged list. Scrolling near it asks for the next page; while that loads, 3 skeleton rows;
 * if it fails, "Couldn't load more · Retry" in the same spot.
 */
export function ListFooter({
  hasMore,
  loading,
  failed,
  onMore,
  card = false,
}: {
  hasMore: boolean;
  loading: boolean;
  failed: boolean;
  onMore: () => void;
  /** Card lists (Issues, Meetings) use card-shaped skeletons. */
  card?: boolean;
}) {
  const ref = useSentinel(() => {
    if (hasMore && !loading && !failed) onMore();
  }, hasMore && !failed);
  if (!hasMore && !loading) return null;
  return (
    <div ref={ref}>
      {failed ? (
        <p role="alert" className="px-4 py-3 text-center text-[13px] text-[var(--mw-text-2)]">
          Couldn&apos;t load more ·{' '}
          <button type="button" onClick={onMore} className="font-medium text-[var(--mw-text)] underline focus-visible:outline-2 focus-visible:outline-ring">
            Retry
          </button>
        </p>
      ) : loading ? (
        <div aria-label="Loading more" className="flex flex-col">
          {Array.from({ length: 3 }, (_, i) =>
            card ? (
              <div key={i} className="mt-3 h-[88px] animate-pulse rounded-xl bg-paper" />
            ) : (
              <div key={i} className="flex items-center gap-3 border-b border-[var(--mw-divider)] px-4 py-[10px]">
                <div className="h-[46px] w-[46px] shrink-0 animate-pulse rounded-full bg-[var(--mw-page)]" />
                <div className="flex flex-1 flex-col gap-2">
                  <div className="h-3 w-[60%] animate-pulse rounded bg-[var(--mw-page)]" />
                  <div className="h-3 w-[85%] animate-pulse rounded bg-[var(--mw-page)]" />
                </div>
              </div>
            ),
          )}
        </div>
      ) : (
        <div className="h-px" />
      )}
    </div>
  );
}
