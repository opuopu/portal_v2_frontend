'use client';

import Link from 'next/link';
import { PageHeader } from '@/components/ui/page';
import { useAccess } from '@/lib/auth/access';
import { cn } from '@/lib/utils';

export type SyncTab = 'sheet' | 'problems' | 'runs' | 'alerts';
const TABS: { value: SyncTab; label: string; href: string }[] = [
  { value: 'sheet', label: 'Sheet', href: '/more/sync' },
  { value: 'problems', label: 'Problems', href: '/more/sheet-problems' },
  { value: 'runs', label: 'Sync log', href: '/more/sync-log' },
  { value: 'alerts', label: 'System log', href: '/more/system-log' },
];

/** ADR 0098: one Sync page for the Super Admin. Everyone else sees the single page they may open, as before. */
export function SyncTabs({ current }: { current: SyncTab }) {
  if (useAccess().data?.systemRole !== 'SUPER_ADMIN') return null;
  return (
    <div className="mb-5 space-y-3">
      <PageHeader title="Sync" subtitle="The KAM sheet of this month, what did not import, and the logs." />
      <nav aria-label="Sync sections" className="flex gap-5 overflow-x-auto border-b border-line">
        {TABS.map((t) => (
          <Link
            key={t.value}
            href={t.href}
            aria-current={t.value === current ? 'page' : undefined}
            className={cn(
              '-mb-px border-b-2 px-0.5 pb-2 text-[14px] whitespace-nowrap focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-accent-bar/35',
              t.value === current ? 'border-brand font-medium text-brand' : 'border-transparent text-ink-2 hover:text-ink',
            )}
          >
            {t.label}
          </Link>
        ))}
      </nav>
    </div>
  );
}
