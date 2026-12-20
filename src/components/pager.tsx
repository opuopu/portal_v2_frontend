'use client';

import { useState, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import type { PageMeta } from '@/lib/ops/types';

/** The page numbers to draw: the first, the last and the ones next to the current page; null is a gap. */
export const pageNumbers = (page: number, total: number): (number | null)[] => {
  const keep = [...new Set([1, page - 1, page, page + 1, total])].filter((n) => n >= 1 && n <= total).sort((a, b) => a - b);
  const out: (number | null)[] = [];
  for (const n of keep) {
    const last = out[out.length - 1];
    // A gap of one page shows that page instead of dots.
    if (typeof last === 'number' && n - last === 2) out.push(n - 1);
    else if (typeof last === 'number' && n - last > 2) out.push(null);
    out.push(n);
  }
  return out;
};

/** Under a list: how many there are, and the pages. A list of one page shows only the count. */
export function Pager({ meta, onPage, label = 'Pages', compact = false }: { meta: PageMeta | null | undefined; onPage: (page: number) => void; label?: string; /** In a narrow column: "Page 2 of 9" instead of the numbers. */ compact?: boolean }) {
  if (!meta || !meta.total) return null;
  const from = (meta.page - 1) * meta.limit + 1;
  const to = Math.min(meta.total, from + meta.limit - 1);
  const count = <span className="text-sm text-ink-2">{from <= meta.total && `${from} to ${to} of ${meta.total}`}</span>;
  if (meta.totalPage <= 1) return <div className="py-2">{count}</div>;
  return (
    <nav aria-label={label} className="flex flex-wrap items-center justify-between gap-3 py-2">
      {count}
      <div className="flex items-center gap-1.5">
        <Button type="button" variant="outline" size="sm" disabled={meta.page <= 1} onClick={() => onPage(meta.page - 1)}>
          Previous
        </Button>
        <span className={compact ? 'px-1.5 text-sm text-ink-2' : 'px-1.5 text-sm text-ink-2 sm:hidden'}>
          Page {meta.page} of {meta.totalPage}
        </span>
        {(compact ? [] : pageNumbers(meta.page, meta.totalPage)).map((n, i) =>
          n === null ? (
            <span key={`gap-${i}`} aria-hidden className="px-1 text-sm text-ink-2 max-sm:hidden">
              …
            </span>
          ) : (
            <Button
              key={n}
              type="button"
              size="sm"
              variant={n === meta.page ? 'default' : 'outline'}
              aria-label={`Page ${n}`}
              aria-current={n === meta.page ? 'page' : undefined}
              className="min-w-[34px] px-2 tabular-nums max-sm:hidden"
              onClick={() => n !== meta.page && onPage(n)}
            >
              {n}
            </Button>
          ),
        )}
        <Button type="button" variant="outline" size="sm" disabled={meta.page >= meta.totalPage} onClick={() => onPage(meta.page + 1)}>
          Next
        </Button>
      </div>
    </nav>
  );
}

/** Pages over rows that are already loaded. With one page it draws the rows and nothing else. */
export function Paged<T>({ rows, size = 10, label, children }: { rows: T[]; size?: number; label?: string; children: (shown: T[]) => ReactNode }) {
  const [page, setPage] = useState(1);
  const totalPage = Math.max(1, Math.ceil(rows.length / size));
  const at = Math.min(page, totalPage);
  return (
    <>
      {children(rows.slice((at - 1) * size, at * size))}
      {totalPage > 1 && <Pager label={label} meta={{ page: at, limit: size, total: rows.length, totalPage }} onPage={setPage} />}
    </>
  );
}
