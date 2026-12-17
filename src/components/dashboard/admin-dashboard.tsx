'use client';

// ADR 0098: the Super Admin's landing page. Cards on top, then one table per side, worst team first. Every number opens
// its own list with the same teams picked.
import Link from 'next/link';
import { useEffect } from 'react';
import { useQuery } from '@tanstack/react-query';
import { CircleCheck, Clock, FileWarning, Flag, FolderKanban, Headset, Hourglass, UserX } from 'lucide-react';
import { SideFilters } from '@/components/work/side-filters';
import { ErrorState } from '@/components/ui/feedback';
import { PageHeader } from '@/components/ui/page';
import { Table, Td, Th, Tr } from '@/components/ui/table';
import { api } from '@/lib/api';
import type { PageMeta, SyncIssue } from '@/lib/sync/types';
import { cn } from '@/lib/utils';
import { adminHref, useAdminDashboard, worstFirst, type AdminCounts, type AdminRow } from '@/lib/work/admin-dashboard';
import { useSideFilters } from '@/lib/work/side-filters';
import { count, NeedsNow, type Need } from './needs-now';
import { STAT_TINT, StatBoxes, TeamSummarySkeleton, type StatBox } from './team-summary';

type Key = keyof AdminCounts;
type Col = { key: Key; label: string; tone?: 'danger' | 'warn' };
const OPS_COLS: Col[] = [
  { key: 'running', label: 'Running' },
  { key: 'late', label: 'Late', tone: 'danger' },
  { key: 'atRisk', label: 'Due in 2 days', tone: 'warn' },
  { key: 'waitingOnOps', label: 'Waiting on Operation' },
  { key: 'waitingOnSales', label: 'Waiting on Sales' },
  { key: 'qcWaiting', label: 'QC waiting' },
  { key: 'openIssues', label: 'Open issues' },
  { key: 'delivered', label: 'Delivered' },
];
const SALES_COLS: Col[] = [
  { key: 'running', label: 'Running' },
  { key: 'late', label: 'Late', tone: 'danger' },
  { key: 'atRisk', label: 'Due in 2 days', tone: 'warn' },
  { key: 'waitingOnSales', label: 'Waiting on Sales' },
  { key: 'waitingOnOps', label: 'Waiting on Operation' },
  { key: 'openIssues', label: 'Open issues' },
  { key: 'needsSomeone', label: 'Profiles with nobody' },
  { key: 'delivered', label: 'Delivered' },
];

const when = (iso: string) => new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: 'Asia/Dhaka' }).format(new Date(iso));
const monthName = (day: string) => new Intl.DateTimeFormat('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(day));

function TeamTable({ title, rows, cols, href, dim }: { title: string; rows: AdminRow[]; cols: Col[]; href: (r: AdminRow, k: Key) => string; dim: boolean }) {
  return (
    <section aria-label={title} className={cn('rounded-2xl bg-paper shadow-card', dim && 'opacity-60')}>
      <h2 className="px-5 pt-4 pb-2 text-base font-semibold text-ink">
        {title} <span className="text-sm font-normal text-ink-3">{rows.length}</span>
      </h2>
      {rows.length === 0 ? (
        <p className="px-5 pb-5 text-sm text-ink-2">No team matches the filters.</p>
      ) : (
        <div className="relative overflow-x-auto px-2 pb-2">
          <Table className="min-w-[860px]">
            <thead>
              <tr>
                <Th className="min-w-[170px]">Team</Th>
                {cols.map((c) => (
                  <Th key={c.key} className="text-right">
                    {c.label}
                  </Th>
                ))}
              </tr>
            </thead>
            <tbody>
              {[...rows].sort(worstFirst).map((r) => (
                <Tr key={r.teamId}>
                  <Td className="py-2">
                    <span className="block font-medium text-ink">{r.teamName}</span>
                    {r.parentName && <span className="block text-xs text-ink-3">{r.parentName}</span>}
                  </Td>
                  {cols.map((c) => {
                    const n = r[c.key];
                    return (
                      <Td key={c.key} className="text-right">
                        <Link
                          href={href(r, c.key)}
                          aria-label={`${r.teamName}, ${c.label}: ${n}`}
                          className={cn(
                            'inline-flex h-8 min-w-8 items-center justify-end rounded-md px-2 tabular-nums hover:underline focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-accent-bar/35',
                            n === 0 ? 'text-ink-3' : c.tone === 'danger' ? 'font-semibold text-late-text' : c.tone === 'warn' ? 'font-semibold text-mine-text' : 'font-medium text-ink',
                          )}
                        >
                          {n}
                        </Link>
                      </Td>
                    );
                  })}
                </Tr>
              ))}
            </tbody>
          </Table>
        </div>
      )}
    </section>
  );
}

export function AdminDashboardScreen() {
  const f = useSideFilters();
  const board = useAdminDashboard(f);
  // The same query as the "not imported" count on the sync pages.
  const problems = useQuery({
    queryKey: ['sync', 'problem-count'],
    queryFn: () => api.requestFull<SyncIssue[], PageMeta>('/sync-issues?limit=1&scope=main'),
    refetchInterval: 120_000,
    retry: false,
  });
  // The picked teams stay in the address, so Back from a list returns to the same view.
  const { ops, sales } = f;
  useEffect(() => {
    const sp = new URLSearchParams();
    if (ops.length) sp.set('ops', ops.join(','));
    if (sales.length) sp.set('sales', sales.join(','));
    const q = sp.toString().replace(/%2C/g, ',');
    window.history.replaceState(null, '', q ? `/dashboard?${q}` : '/dashboard');
  }, [ops, sales]);

  const d = board.data;
  const t = d?.totals;
  const to = (k: Key) => adminHref(k, { ops, sales });
  const boxes: StatBox[] = t
    ? [
        { key: 'late', label: 'Late projects', value: t.late, icon: Clock, tint: STAT_TINT.danger, tone: 'danger', hint: `${t.atRisk} more due in 2 days`, href: to('late') },
        { key: 'openIssues', label: 'Open issues', value: t.openIssues, icon: Flag, tint: STAT_TINT.danger, hint: 'Not resolved yet', href: to('openIssues') },
        { key: 'waitingOnOps', label: 'Waiting on Operation', value: t.waitingOnOps, icon: Hourglass, tint: STAT_TINT.warn, hint: 'Open tickets', href: to('waitingOnOps') },
        { key: 'waitingOnSales', label: 'Waiting on Sales', value: t.waitingOnSales, icon: Headset, tint: STAT_TINT.ack, hint: 'Open tickets', href: to('waitingOnSales') },
        { key: 'qcWaiting', label: 'QC waiting', value: t.qcWaiting, icon: CircleCheck, tint: STAT_TINT.neutral, hint: 'Submitted for QC', href: to('qcWaiting') },
        { key: 'needsSomeone', label: 'Profiles with nobody', value: t.needsSomeone, icon: UserX, tint: STAT_TINT.warn, tone: 'warn', hint: 'A client is waiting', href: to('needsSomeone') },
        { key: 'running', label: 'Running projects', value: t.running, icon: FolderKanban, tint: STAT_TINT.neutral, hint: `${t.delivered} delivered this month`, href: to('running') },
        { key: 'problems', label: 'Sheet problems', value: problems.data?.meta?.total ?? 0, icon: FileWarning, tint: STAT_TINT.neutral, hint: 'Rows not imported', href: '/more/sheet-problems' },
      ]
    : [];
  const subtitle = d ? [d.month ? `${monthName(d.month)} KAM sheet` : 'No KAM sheet is set', d.lastSyncAt ? `synced ${when(d.lastSyncAt)}` : 'not synced yet'].join(' · ') : undefined;
  const noOps = d && ops.length === 0 ? d.noOperationTeam : 0;
  const noSales = d && sales.length === 0 ? d.noSalesTeam : 0;

  const sheetRows = problems.data?.meta?.total ?? 0;
  // ADR 0100: only what the Super Admin alone can settle comes first; late work is last because the teams handle it.
  const needs: Need[] = t
    ? [
        { key: 'needsSomeone', icon: UserX, count: t.needsSomeone, text: count(t.needsSomeone, 'profile has a client waiting and nobody on it', 'profiles have a client waiting and nobody on them'), detail: 'Give each one to a Sales person.', href: to('needsSomeone') },
        { key: 'noOps', icon: FolderKanban, count: noOps, text: count(noOps, 'project has no Operation team', 'projects have no Operation team'), detail: 'Set Delivered By in the KAM sheet, then sync.', href: adminHref('running', { sales }, { scope: 'noteam' }) },
        { key: 'problems', icon: FileWarning, count: sheetRows, text: count(sheetRows, 'sheet row was not imported', 'sheet rows were not imported'), detail: 'Fix them so no order is missed.', href: '/more/sheet-problems' },
        { key: 'openIssues', icon: Flag, count: t.openIssues, text: count(t.openIssues, 'issue is open', 'issues are open'), detail: 'Not resolved yet.', href: to('openIssues') },
        { key: 'late', icon: Clock, count: t.late, text: count(t.late, 'project is late', 'projects are late'), detail: `${t.atRisk} more due in 2 days.`, href: to('late') },
      ]
    : [];

  return (
    <section className="w-full space-y-6">
      <PageHeader title="Dashboard" subtitle={subtitle} />
      <SideFilters state={f} />
      {board.isError && !d ? (
        <ErrorState text="Couldn't load the dashboard." onRetry={() => void board.refetch()} />
      ) : !d ? (
        <TeamSummarySkeleton />
      ) : (
        <>
          <NeedsNow needs={needs} />
          <StatBoxes boxes={boxes} className="xl:grid-cols-4" />
          {(noOps > 0 || noSales > 0) && (
            <p className="text-sm text-ink-2">
              Running projects in no table row:{' '}
              {noOps > 0 && (
                <Link href={adminHref('running', { sales }, { scope: 'noteam' })} className="font-medium text-ink underline underline-offset-2">
                  {noOps} with no Operation team
                </Link>
              )}
              {noOps > 0 && noSales > 0 && ' · '}
              {noSales > 0 && (
                <Link href={adminHref('running', { ops }, { scope: 'nosales' })} className="font-medium text-ink underline underline-offset-2">
                  {noSales} with no Sales team
                </Link>
              )}
            </p>
          )}
          <TeamTable title="Operation teams" rows={d.operation} cols={OPS_COLS} dim={board.isPlaceholderData} href={(r, k) => adminHref(k, { ops: [r.teamId], sales })} />
          <TeamTable title="Sales teams" rows={d.sales} cols={SALES_COLS} dim={board.isPlaceholderData} href={(r, k) => adminHref(k, { ops, sales: [r.teamId] })} />
        </>
      )}
    </section>
  );
}
