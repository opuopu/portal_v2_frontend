import { Button } from '@/components/ui/button';
import type { PageMeta } from '@/lib/ops/types';

/** Previous and Next for a paged list. Shows nothing for a single page. */
export function Pager({ meta, onPage }: { meta: PageMeta | null | undefined; onPage: (page: number) => void }) {
  if (!meta || meta.totalPage <= 1) return null;
  return (
    <nav aria-label="Pages" className="flex items-center justify-between">
      <Button variant="outline" size="sm" disabled={meta.page <= 1} onClick={() => onPage(meta.page - 1)}>
        Previous
      </Button>
      <span className="text-[13px] text-muted-foreground">
        Page {meta.page} of {meta.totalPage}
      </span>
      <Button variant="outline" size="sm" disabled={meta.page >= meta.totalPage} onClick={() => onPage(meta.page + 1)}>
        Next
      </Button>
    </nav>
  );
}
