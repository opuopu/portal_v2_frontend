'use client';

import Link from 'next/link';
import { useAccess, type Access } from '@/lib/auth/access';
import { mayEditShifts } from '@/components/settings/shift-times';
import { useTicketHours } from '@/components/settings/ticket-hours';
import { ProblemCount } from '@/components/sync/problem-count';

type Module = { href: string; label: string; about: string; show?: (a: Access | undefined) => boolean };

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
    about: 'Every Sales profile: rename, assign to a team, unassigned profiles from the KAM sheet, and the log.',
    show: (a) => !!a?.capabilities?.canManageProfiles,
  },
  { href: '/more/settings', label: 'Settings', about: 'Shift times and ticket hours.', show: mayEditShifts },
  { href: '/more/complaints', label: 'Complaints', about: 'Raise a complaint and follow what happens to it.' },
  { href: '/more/announcements', label: 'Announcements', about: 'News for the whole company.' },
  {
    href: '/more/sync',
    label: 'Sheet sync',
    about: 'Register the month, run a sync and fix rows that did not import.',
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
  return (
    <section className="space-y-6">
      <h1>More</h1>
      <ul className="divide-y divide-line rounded-[10px] border border-line">
        {MODULES.filter(show).map((m) => (
          <li key={m.href}>
            <Link href={m.href} className="block px-4 py-3 hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-ring">
              <span className="flex items-center gap-3">
                <span className="text-[15px] font-medium">{m.label}</span>
                {m.href === '/more/sheet-problems' && <ProblemCount />}
              </span>
              <span className="block text-[13px] text-ink-2">{m.about}</span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
