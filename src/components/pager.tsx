import { Button } from '@/components/ui/button';
import type { PageMeta } from '@/lib/ops/types';

/** Previous and Next for a paged list. Shows nothing for a single page. */
export function Pager({ meta, onPage }: { meta: PageMeta | null | undefined; onPage: (page: number) => void }) {
  if (!meta || meta.totalPage <= 1) return null;
  const from = (meta.page - 1) * meta.limit + 1;
  return (
    <nav aria-label="Pages" className="flex flex-wrap items-center justify-between gap-3">
      <span className="text-sm text-ink-2">{meta.total > 0 && meta.limit > 0 && `${from} to ${Math.min(meta.total, from + meta.limit - 1)} of ${meta.total}`}</span>
      <div className="flex items-center gap-3">
      <Button variant="outline" size="sm" disabled={meta.page <= 1} onClick={() => onPage(meta.page - 1)}>
        Previous
      </Button>
      <span className="text-sm text-ink-2 max-sm:hidden">
        Page {meta.page} of {meta.totalPage}
      </span>
      <Button variant="outline" size="sm" disabled={meta.page >= meta.totalPage} onClick={() => onPage(meta.page + 1)}>
        Next
      </Button>
      </div>
    </nav>
  );
}
