// ADR 0051: live events arrive in bursts. These keep one tab from asking the server for the same thing many
// times in a row: a debounced counts refetch, and a memory of events already counted.

export const COUNTS_DELAY_MS = 2000;
export const COUNTS_JITTER_MS = 1000;
export const COUNTS_MIN_GAP_MS = 2000;

/**
 * Schedules `run` 2 s after the first call, plus 0–1 s random jitter (so every tab does not ask at the same
 * moment), and never more than once per 2 s. Calls while one is pending are folded into it.
 */
export function createDebouncedRefetch(run: () => void, deps: { random?: () => number; now?: () => number } = {}) {
  const random = deps.random ?? Math.random;
  const now = deps.now ?? Date.now;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let last = -Infinity;
  return {
    schedule() {
      if (timer) return;
      const wait = Math.max(COUNTS_DELAY_MS + random() * COUNTS_JITTER_MS, last + COUNTS_MIN_GAP_MS - now());
      timer = setTimeout(() => {
        timer = null;
        last = now();
        run();
      }, wait);
    },
    cancel() {
      if (timer) clearTimeout(timer);
      timer = null;
    },
  };
}

/** Remembers the last `limit` event ids. `firstTime(id)` is true only the first time an id is seen. */
export function createSeenEvents(limit = 500) {
  const seen = new Set<string>();
  return {
    firstTime(id: string): boolean {
      if (seen.has(id)) return false;
      seen.add(id);
      if (seen.size > limit) seen.delete(seen.values().next().value as string);
      return true;
    },
  };
}
