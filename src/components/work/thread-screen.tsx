'use client';

import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useQueryClient } from '@tanstack/react-query';
import { ArrowLeft } from 'lucide-react';
import { api } from '@/lib/api';
import { cn } from '@/lib/utils';
import { mergeOwn } from '@/lib/work/history';
import { UNDO_MS, type ProjectView } from '@/lib/work/v2';
import { backLabel, safeFrom } from '@/lib/work/thread-link';
import type { OrderPage } from '@/lib/flow/types';
import { ProjectPane, projectKey, type Notify } from '@/components/work/work-project';

type Toast = { key: number; text: string; undoItemId?: string; error?: boolean };

const ring = 'focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-accent-bar/35';

/**
 * One project's thread on a page of its own, opened from a My dashboard tab. Back returns to that tab, so a
 * project that is not in the person's My Work list (no thread opened yet) still opens and leads back.
 */
export function ThreadScreen({ projectId, item, from, order }: { projectId: string; item: string | null; from: string | null; /** ADR 0102: drawn as the order page, which has its own way back. */ order?: OrderPage }) {
  const router = useRouter();
  const qc = useQueryClient();
  const back = safeFrom(from);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const seq = useRef(0);
  const [offline, setOffline] = useState(() => typeof navigator !== 'undefined' && !navigator.onLine);

  useEffect(() => {
    const on = () => setOffline(false);
    const off = () => setOffline(true);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    return () => {
      window.removeEventListener('online', on);
      window.removeEventListener('offline', off);
    };
  }, []);

  const notify: Notify = useCallback((t) => {
    const key = ++seq.current;
    setToasts((l) => [...l.slice(-2), { key, ...t }]);
    setTimeout(() => setToasts((l) => l.filter((x) => x.key !== key)), UNDO_MS);
  }, []);

  const undo = async (t: Toast) => {
    setToasts((l) => l.filter((x) => x.key !== t.key));
    try {
      const v = await api.request<ProjectView>(`/work/items/${t.undoItemId}/undo`, { method: 'POST', body: {} });
      qc.setQueryData(projectKey(projectId), mergeOwn(qc.getQueryData<ProjectView>(projectKey(projectId)), v));
      notify({ text: 'Undone' });
    } catch {
      notify({ text: "Couldn't save. Try again.", error: true });
    }
  };

  return (
    <div className="flex h-[calc(100dvh-var(--shell-top)-var(--shell-banner,0px))] min-h-[420px] flex-col">
      {!order && <nav className="shrink-0 border-b border-line bg-paper px-4 py-2">
        <Link href={back} className={cn('inline-flex items-center gap-1.5 rounded text-sm font-medium text-ink-2 hover:text-ink', ring)}>
          <ArrowLeft aria-hidden className="h-4 w-4" />
          {back === '/orders' ? 'Orders' : backLabel(back)}
        </Link>
      </nav>}
      {offline && (
        <p role="status" className="shrink-0 bg-chip-warn-bg px-4 py-1 text-center text-sm text-ink">
          You&apos;re offline. Changes will send when you&apos;re back.
        </p>
      )}
      <div className="flex min-h-0 flex-1 flex-col">
        <ProjectPane projectId={projectId} focusId={item} notify={notify} offline={offline} order={order} onBack={() => router.push(back)} onClosed={() => router.push('/my-work')} />
      </div>
      <div aria-live="polite" className="pointer-events-none fixed inset-x-0 bottom-[190px] z-40 flex flex-col items-center gap-2">
        {toasts.map((t) => (
          <div
            key={t.key}
            role={t.error ? 'alert' : 'status'}
            className={cn('pointer-events-auto flex items-center gap-3 rounded-full px-4 py-2 text-sm text-white', t.error ? 'bg-chip-danger-ink' : 'bg-ink')}
          >
            {t.text}
            {t.undoItemId && (
              <button type="button" onClick={() => void undo(t)} className="font-bold underline">
                Undo
              </button>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
