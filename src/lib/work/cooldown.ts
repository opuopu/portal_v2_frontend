import { useCallback, useEffect, useRef, useState } from 'react';

/** The server allows one refresh per 30 seconds (ADR 0039). */
export const SYNC_COOLDOWN_S = 30;

/** Counts down from `seconds` after `start()`; `left` is 0 when idle. */
export function useCooldown(seconds = SYNC_COOLDOWN_S): { left: number; start: () => void } {
  const [left, setLeft] = useState(0);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);
  const stop = () => {
    if (timer.current) clearInterval(timer.current);
    timer.current = null;
  };
  const start = useCallback(() => {
    if (timer.current) clearInterval(timer.current);
    const end = Date.now() + seconds * 1000;
    setLeft(seconds);
    timer.current = setInterval(() => {
      const n = Math.ceil((end - Date.now()) / 1000);
      if (n <= 0) {
        if (timer.current) clearInterval(timer.current);
        timer.current = null;
        setLeft(0);
      } else setLeft(n);
    }, 1000);
  }, [seconds]);
  useEffect(() => stop, []);
  return { left, start };
}
