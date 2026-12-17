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
    <nav aria-label="Team sections" className="flex gap-1 overflow-x-auto md:gap-2">
      {tabs.map((t) => {
        const on = t.value === current;
        return (
          <Link
            key={t.value}
            href={t.href}
            aria-current={on ? 'page' : undefined}
            className={cn(
              'inline-flex h-10 items-center rounded-md px-3 text-sm md:px-3.5 font-semibold whitespace-nowrap focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-accent-bar/35',
              on ? 'bg-brand-soft text-brand-2' : 'text-ink-2 hover:bg-subtle hover:text-ink',
            )}
          >
            {t.label}
          </Link>
        );
      })}
    </nav>
  );
}
