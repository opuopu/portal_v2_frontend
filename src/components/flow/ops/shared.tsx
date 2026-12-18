'use client';

import { useEffect, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { Skeleton, TOAST_MS, Toast } from '@/components/ui/feedback';
import { ApiError } from '@/lib/api';
import type { GroupRow, MemberRow } from '@/lib/flow/types';

/** The words for a refused call: the server's sentence for a plain refusal, otherwise a short general one. */
export function errText(e: unknown): string {
  if (e instanceof ApiError && e.status >= 400 && e.status < 500 && e.message) return e.message;
  return 'Something went wrong. Try again.';
}

/** A short message at the bottom of the screen. `show` it; `node` goes once in the screen. */
export function useToast(): { node: ReactNode; show: (text: string) => void } {
  const [text, setText] = useState<string | null>(null);
  useEffect(() => {
    if (!text) return;
    const t = setTimeout(() => setText(null), TOAST_MS);
    return () => clearTimeout(t);
  }, [text]);
  return {
    show: setText,
    node: text ? (
      <div className="fixed inset-x-0 bottom-6 z-50 flex justify-center px-4">
        <Toast>{text}</Toast>
      </div>
    ) : null,
  };
}

export function PageLoading() {
  return (
    <div aria-busy="true" className="space-y-4">
      <Skeleton className="h-8 w-56" />
      <Skeleton className="h-28 w-full" />
      <Skeleton className="h-56 w-full" />
    </div>
  );
}

/** A figure in a table: a link to the orders it counts, or a plain 0. */
export function CountLink({ n, href, tone }: { n: number; href: string; tone?: 'R' | 'Y' }) {
  if (n === 0) return <span className="text-ink-3">0</span>;
  return (
    <Link href={href} className={`f-link${tone === 'R' ? ' text-late' : ''}`}>
      {n}
    </Link>
  );
}

type Counted = Pick<GroupRow | MemberRow, 'open' | 'inProgress' | 'issues' | 'overdue' | 'inQc' | 'delivered'>;

/** The six number columns of the Teams and Members tables. `filter` is the query that picks one team or member. */
export function CountCells({ row, filter }: { row: Counted; filter: string }) {
  const q = (more: string) => `/orders?${filter}${more}`;
  return (
    <>
      <td>
        <CountLink n={row.open} href={q('')} />
      </td>
      <td>
        <CountLink n={row.inProgress} href={q('&status=inProgress')} />
      </td>
      <td>
        <CountLink n={row.issues} href={q('&tab=issues')} />
      </td>
      <td>
        <CountLink n={row.overdue} href={q('&tab=overdue')} tone="R" />
      </td>
      <td>
        <CountLink n={row.inQc} href={q('&status=inQc')} />
      </td>
      <td>
        <CountLink n={row.delivered} href={q('&tab=delivered&status=delivered')} />
      </td>
    </>
  );
}

export const COUNT_HEADS = ['Open', 'In progress', 'Issues', 'Overdue', 'In QC', 'Delivered'];

/** The KAM facts of an order, in a grey strip. */
export function KamFacts({ items }: { items: [string, string | null][] }) {
  return (
    <dl className="f-kam">
      {items.map(([k, v]) => (
        <div key={k}>
          <dt>{k}</dt>
          <dd>{v || '—'}</dd>
        </div>
      ))}
    </dl>
  );
}
