'use client';

import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { TOAST_MS, Toast } from '@/components/ui/feedback';

/** One short message at the bottom of the screen. `show` replaces the one on screen. */
export function useToast(): { show: (text: string) => void; node: ReactNode } {
  const [text, setText] = useState('');
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const show = useCallback((t: string) => {
    setText(t);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setText(''), TOAST_MS);
  }, []);
  useEffect(() => () => clearTimeout(timer.current), []);
  const node = text ? (
    <div aria-live="polite" className="pointer-events-none fixed inset-x-0 bottom-6 z-40 flex justify-center px-4">
      <Toast>{text}</Toast>
    </div>
  ) : null;
  return { show, node };
}
