'use client';

import Link from 'next/link';
import { BACK_TO_MORE, PageHeader } from '@/components/ui/page';
import { useAccess } from '@/lib/auth/access';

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
    <div className="mb-6 space-y-5">
      <PageHeader back={BACK_TO_MORE} title="Sync" subtitle="The KAM sheet of this month, what did not import, and the logs." />
      <nav aria-label="Sync sections" className="f-tabs mb-0!">
        {TABS.map((t) => (
          <Link
            key={t.value}
            href={t.href}
            aria-current={t.value === current ? 'page' : undefined}
          >
            {t.label}
          </Link>
        ))}
      </nav>
    </div>
  );
}

/** The title of one Sync section: a full page header for a person who has only that page, and a quiet one under the Sync tabs. */
export function SyncTitle({ title, subtitle, actions }: { title: string; subtitle?: string; actions?: React.ReactNode }) {
  const tabs = useAccess().data?.systemRole === 'SUPER_ADMIN';
  if (!tabs) return <PageHeader back={BACK_TO_MORE} title={title} subtitle={subtitle} actions={actions} />;
  return (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div className="min-w-0">
        <h2>{title}</h2>
        {subtitle && <p className="mt-0.5 text-sm text-ink-2">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  );
}
