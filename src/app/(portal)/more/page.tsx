'use client';

import Link from 'next/link';
import { Activity, ChevronRight, ClipboardList, IdCard, Layers, Megaphone, MessageSquareWarning, RefreshCw, ScrollText, Send, Settings, TriangleAlert, type LucideIcon } from 'lucide-react';
import { PageHeader } from '@/components/ui/page';
import { useAccess, type Access } from '@/lib/auth/access';
import { mayEditShifts } from '@/components/settings/shift-times';
import { useTicketHours } from '@/components/settings/ticket-hours';
import { SHOW_ANNOUNCEMENTS } from '@/lib/ops/types';
import { ProblemCount } from '@/components/sync/problem-count';

type Module = { href: string; label: string; about: string; show?: (a: Access | undefined) => boolean };

const isAdmin = (a: Access | undefined) => a?.systemRole === 'SUPER_ADMIN';
// ADR 0098: what the Super Admin finds under More, in this order. The other pages are only off the list: Update Sheet,
// Stations and Announcements still open by address, and the problem list and logs are tabs of Sync.
const ADMIN_ORDER = ['/more/profiles', '/more/sync', '/more/settings', '/more/complaints', '/more/audit-log'];
const ADMIN_WORDS: Record<string, Pick<Module, 'label' | 'about'>> = {
  '/more/profiles': { label: 'Profiles', about: 'Sales profiles and the team each one belongs to.' },
  '/more/sync': { label: 'Sync', about: 'The KAM sheet: this month, team names, problems and logs.' },
};

// Add a row here for each module that lives under More. A module the person may not use is left out.
const MODULES: Module[] = [
  { href: '/more/update-sheet', label: 'Update Sheet', about: 'Daily updates to clients and sellers, with team lead check.' },
  {
    href: '/more/stations',
    label: 'Stations',
    about: "Your sales team's profiles, grouped into stations.",
    show: (a) => !!a?.capabilities?.canOpenStations,
  },
  {
    href: '/more/profiles',
    label: 'Profiles',
    about: 'Add a Sales profile, rename it, give it a team, and see the log.',
    show: (a) => !!a?.capabilities?.canManageProfiles,
  },
  { href: '/more/settings', label: 'Settings', about: 'Shift times and ticket hours.', show: mayEditShifts },
  { href: '/more/complaints', label: 'Complaints', about: 'Raise a complaint and follow what happens to it.' },
  { href: '/more/announcements', label: 'Announcements', about: 'News for the whole company.', show: () => SHOW_ANNOUNCEMENTS },
  {
    href: '/more/sync',
    label: 'Sheet sync',
    // ADR 0088: rows that did not import are listed once, under Sheet problems.
    about: 'Register the month, run a status sync and map team names.',
    show: (a) => !!(a?.capabilities?.canRegisterSheet || a?.capabilities?.canSyncStatus || a?.capabilities?.canMapTeamNames),
  },
  {
    href: '/more/sheet-problems',
    label: 'Sheet problems',
    about: 'Rows from the KAM sheet that did not import, and what to fix in the sheet.',
    show: (a) => !!(a?.capabilities?.canRegisterSheet || a?.capabilities?.canMapTeamNames),
  },
  { href: '/more/sync-log', label: 'Sync log', about: 'Every KAM sheet sync and what it did.', show: (a) => a?.systemRole === 'SUPER_ADMIN' },
  // ADR 0047 (T-218): technical alerts (failed jobs and syncs) live here, never in Activity.
  { href: '/more/system-log', label: 'System log', about: 'Failed background jobs and sheet syncs.', show: (a) => a?.systemRole === 'SUPER_ADMIN' },
  { href: '/more/audit-log', label: 'Audit log', about: 'Who changed what, and when.', show: (a) => !!a?.capabilities?.canReadAuditLog },
];

const ICONS: Record<string, LucideIcon> = {
  '/more/update-sheet': Send,
  '/more/stations': Layers,
  '/more/profiles': IdCard,
  '/more/settings': Settings,
  '/more/complaints': MessageSquareWarning,
  '/more/announcements': Megaphone,
  '/more/sync': RefreshCw,
  '/more/sheet-problems': TriangleAlert,
  '/more/sync-log': ScrollText,
  '/more/system-log': Activity,
  '/more/audit-log': ClipboardList,
};
/** The tools a person works with; everything else goes under "Other". */
const FOR_WORK = new Set(['/more/update-sheet', '/more/stations', '/more/profiles', '/more/sync', '/more/sheet-problems']);

export default function MorePage() {
  const { data } = useAccess();
  // T-305: Settings also holds Ticket hours, which Leads and above may read. Without a flag for it, one call asks the server.
  const settingsByFlag = mayEditShifts(data) || data?.systemRole === 'SUPER_ADMIN';
  const hours = useTicketHours(undefined, !!data && !settingsByFlag);
  const show = (m: Module) => (m.href === '/more/settings' ? settingsByFlag || hours.isSuccess : !m.show || m.show(data));
  const shown = isAdmin(data)
    ? ADMIN_ORDER.flatMap((href) => MODULES.filter((m) => m.href === href && show(m)).map((m) => ({ ...m, ...ADMIN_WORDS[href] })))
    : MODULES.filter(show);
  const groups = [
    { title: 'For your work', items: shown.filter((m) => FOR_WORK.has(m.href)) },
    { title: 'Other', items: shown.filter((m) => !FOR_WORK.has(m.href)) },
  ].filter((g) => g.items.length > 0);
  return (
    <section className="mx-auto flex w-full max-w-5xl flex-col gap-7">
      <PageHeader title="More" subtitle="Tools, logs and settings you may use." />
      {groups.map((g) => (
        <div key={g.title} className="flex flex-col gap-3">
          <h2 className="text-xl font-semibold text-ink">{g.title}</h2>
          <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {g.items.map((m) => {
              const Icon = ICONS[m.href] ?? Settings;
              return (
                <li key={m.href}>
                  <Link href={m.href} className="flex h-full items-center gap-3.5 rounded-xl bg-paper p-4 shadow-card hover:bg-surface focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-accent-bar/35">
                    <span aria-hidden className="inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-[14px] bg-brand-soft text-link">
                      <Icon strokeWidth={1.75} className="h-[22px] w-[22px]" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="flex flex-wrap items-center gap-x-3">
                        <span className="text-base font-semibold text-ink">{m.label}</span>
                        {(m.href === '/more/sheet-problems' || (isAdmin(data) && m.href === '/more/sync')) && <ProblemCount />}
                      </span>
                      <span className="block text-sm text-ink-2">{m.about}</span>
                    </span>
                    <ChevronRight aria-hidden strokeWidth={1.75} className="h-4 w-4 shrink-0 text-icon" />
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </section>
  );
}
