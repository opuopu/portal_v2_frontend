'use client';

import Link from 'next/link';
import type { OrgMe } from '@/lib/org/org';

export type TeamTab = 'structure' | 'people' | 'designations';

/** The Team area's page tabs. Each tab is shown only to the roles that could open that page before. */
export function TeamTabs({ me, current }: { me?: OrgMe; current: TeamTab }) {
  const tabs: { value: TeamTab; label: string; href: string }[] = [{ value: 'structure', label: 'Structure', href: '/team' }];
  if (me?.canListUsers) tabs.push({ value: 'people', label: 'People and access', href: '/users' });
  if (me?.canEditDesignations || current === 'designations') tabs.push({ value: 'designations', label: 'Designations', href: '/team/designations' });
  if (tabs.length < 2) return null;
  return (
    <nav aria-label="Team sections" className="f-tabs mb-0!">
      {tabs.map((t) => {
        const on = t.value === current;
        return (
          <Link
            key={t.value}
            href={t.href}
            aria-current={on ? 'page' : undefined}
          >
            {t.label}
          </Link>
        );
      })}
    </nav>
  );
}
