'use client';

import Link from 'next/link';
import { ChevronRight } from 'lucide-react';
import { PageHeader } from '@/components/ui/page';
import { useAccess, type Access } from '@/lib/auth/access';
import { mayEditShifts } from '@/components/settings/shift-times';
import { useTicketHours } from '@/components/settings/ticket-hours';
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
  { href: '/more/announcements', label: 'Announcements', about: 'News for the whole company.' },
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

export default function MorePage() {
  const { data } = useAccess();
  // T-305: Settings also holds Ticket hours, which Leads and above may read. Without a flag for it, one call asks the server.
  const settingsByFlag = mayEditShifts(data) || data?.systemRole === 'SUPER_ADMIN';
  const hours = useTicketHours(undefined, !!data && !settingsByFlag);
  const show = (m: Module) => (m.href === '/more/settings' ? settingsByFlag || hours.isSuccess : !m.show || m.show(data));
  const shown = isAdmin(data)
    ? ADMIN_ORDER.flatMap((href) => MODULES.filter((m) => m.href === href && show(m)).map((m) => ({ ...m, ...ADMIN_WORDS[href] })))
    : MODULES.filter(show);
  return (
    <section className="mx-auto flex w-full max-w-5xl flex-col gap-5">
      <PageHeader title="More" subtitle="Tools, logs and settings you may use." />
      <ul className="divide-y divide-line overflow-hidden rounded-xl bg-paper shadow-card">
        {shown.map((m) => (
          <li key={m.href}>
            <Link href={m.href} className="flex items-center gap-3 px-4 py-3 hover:bg-surface-2 focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-accent-bar/35 focus-visible:ring-inset">
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-3">
                  <span className="text-[15px] font-medium text-ink">{m.label}</span>
                  {(m.href === '/more/sheet-problems' || (isAdmin(data) && m.href === '/more/sync')) && <ProblemCount />}
                </span>
                <span className="block text-[13px] text-ink-2">{m.about}</span>
              </span>
              <ChevronRight aria-hidden strokeWidth={1.75} className="h-4 w-4 shrink-0 text-icon" />
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
