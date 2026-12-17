import Link from 'next/link';
import { ChevronRight } from 'lucide-react';

// T-380: the lists that used to sit under a dashboard, as one quiet row of links to their own page.

export type QuickLink = { label: string; href: string; count?: number };

export function QuickLinks({ links }: { links: QuickLink[] }) {
  return (
    <nav aria-label="More lists" className="flex flex-wrap gap-2">
      {links.map((l) => (
        <Link
          key={l.href}
          href={l.href}
          className="inline-flex h-10 items-center gap-2 rounded-xl bg-paper px-4 text-sm font-semibold text-link shadow-card hover:bg-surface-2 focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-accent-bar/35"
        >
          {l.label}
          {typeof l.count === 'number' && <span className="font-medium tabular-nums text-ink-2">{l.count}</span>}
          <ChevronRight aria-hidden strokeWidth={1.75} className="h-4 w-4 text-ink-3" />
        </Link>
      ))}
    </nav>
  );
}
