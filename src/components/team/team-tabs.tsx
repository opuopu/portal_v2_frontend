'use client';

import Link from 'next/link';
import { cn } from '@/lib/utils';
import type { OrgMe } from '@/lib/org/org';

export type TeamTab = 'structure' | 'people' | 'designations';

/** The Team area's page tabs. Each tab is shown only to the roles that could open that page before. */
export function TeamTabs({ me, current }: { me?: OrgMe; current: TeamTab }) {
  const tabs: { value: TeamTab; label: string; href: string }[] = [{ value: 'structure', label: 'Structure', href: '/team' }];
  if (me?.canListUsers) tabs.push({ value: 'people', label: 'People and access', href: '/users' });
  if (me?.canEditDesignations || current === 'designations') tabs.push({ value: 'designations', label: 'Designations', href: '/team/designations' });
  if (tabs.length < 2) return null;
  return (
    <nav aria-label="Team sections" className="flex gap-5 overflow-x-auto border-b border-line">
      {tabs.map((t) => {
        const on = t.value === current;
        return (
          <Link
            key={t.value}
            href={t.href}
            aria-current={on ? 'page' : undefined}
            className={cn(
              '-mb-px border-b-2 px-0.5 pb-2 text-[14px] whitespace-nowrap focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-accent-bar/35',
              on ? 'border-brand font-medium text-brand' : 'border-transparent text-ink-2 hover:text-ink',
            )}
          >
            {t.label}
          </Link>
        );
      })}
    </nav>
  );
}
