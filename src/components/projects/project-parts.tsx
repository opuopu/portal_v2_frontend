import Link from 'next/link';
import { ChevronRight } from 'lucide-react';
import { FilterPills } from '@/components/ui/page';
import { cn } from '@/lib/utils';
import {
  TAB_STATUSES,
  deadlineLabel,
  formatMoney,
  statusLabel,
  type Project,
  openCount,
  type ProjectStatus,
  type StatusCounts,
  type StatusFilter,
  type SyncStatus,
} from '@/lib/projects/types';

/** Warns when the last sync is older than 10 minutes, or when no sheet is registered (KAM-10). */
export function StaleBanner({ status }: { status: SyncStatus | undefined }) {
  if (!status) return null;
  if (!status.registered) {
    return (
      <p role="status" className="rounded-xl border border-line bg-due-bg px-4 py-3 text-[13px] text-due-text">
        No sheet is registered for this month, so no projects are being synced. Ask Super Admin or the Sales Head to register it.
      </p>
    );
  }
  if (!status.stale) return null;
  return (
    <p role="status" className="rounded-xl border border-line bg-due-bg px-4 py-3 text-[13px] text-due-text">
      Project data may be out of date.{' '}
      {status.lastSyncAt ? `Last synced ${new Date(status.lastSyncAt).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}.` : 'It has not synced yet.'}
    </p>
  );
}

/** The header note for a healthy sync: a small green dot and the time of the last sync. Stale and unregistered states are left to StaleBanner. */
export function SyncNote({ status, now = new Date() }: { status: SyncStatus | undefined; now?: Date }) {
  if (!status?.registered || status.stale || !status.lastSyncAt) return null;
  const at = new Date(status.lastSyncAt);
  const sameDay = at.toDateString() === now.toDateString();
  const short = sameDay ? at.toLocaleTimeString(undefined, { timeStyle: 'short' }) : at.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
  return (
    <p className="flex items-center gap-2 text-[13px] text-ink-2" title={at.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}>
      <span aria-hidden className="h-2 w-2 rounded-full bg-mine" />
      Sheet synced {short}
    </p>
  );
}

/** One pill per status with its count, plus All and Open (T-322: every status but Delivered and Cancelled). */
export function StatusTabs({
  counts,
  value,
  onChange,
}: {
  counts: StatusCounts | undefined;
  value: StatusFilter;
  onChange: (v: StatusFilter) => void;
}) {
  const total = counts ? Object.values(counts).reduce((a, b) => a + b, 0) : undefined;
  const options: { value: StatusFilter; label: string; count?: number }[] = [
    { value: '', label: 'All', count: total },
    { value: 'open', label: 'Open', count: counts ? openCount(counts) : undefined },
    ...TAB_STATUSES.map(([k, l]) => ({ value: k, label: l, count: counts ? counts[k] : undefined })),
  ];
  return <FilterPills label="Status" options={options} value={value} onChange={onChange} />;
}

const CHIP_TONE: Partial<Record<ProjectStatus, string>> = {
  NRA: 'bg-chip-new-bg text-chip-new-ink',
  WIP: 'bg-chip-ack-bg text-chip-ack-ink',
  REVISION: 'bg-chip-warn-bg text-chip-warn-ink',
  ISSUES: 'bg-chip-danger-bg text-chip-danger-ink',
  DELIVERED: 'bg-chip-done-bg text-chip-done-ink',
};

export function StatusChip({ status }: { status: ProjectStatus }) {
  return (
    <span className={cn('inline-flex h-6 items-center rounded-full px-2.5 text-[12px] font-medium whitespace-nowrap', CHIP_TONE[status] ?? 'bg-surface text-ink-2')}>
      {statusLabel(status)}
    </span>
  );
}

/** The column template shared by the header and every row, so the columns line up. */
const COLS = 'sm:grid-cols-[1.3fr_1.3fr_0.8fr_0.8fr_0.9fr_20px]';

/** The white table that holds the rows. The header is visual only: each row is one link that reads its cells in order. */
export function ProjectTable({ children, dim }: { children: React.ReactNode; dim?: boolean }) {
  return (
    <div className="overflow-hidden rounded-xl bg-paper shadow-card">
      <div aria-hidden className={cn('hidden h-10 items-center gap-x-4 border-b border-line bg-surface px-4 text-[12px] font-medium text-ink-2 sm:grid', COLS)}>
        <span>Client</span>
        <span>Profile</span>
        <span>Value</span>
        <span>Status</span>
        <span>Deadline</span>
        <span />
      </div>
      <ul aria-label="Projects" className={cn('divide-y divide-line transition-opacity duration-150', dim && 'opacity-60')}>
        {children}
      </ul>
    </div>
  );
}

/** One project in the list: client, profile, amount, phase and deadline, and nothing else. */
export function ProjectRow({ project, now }: { project: Project; now?: Date }) {
  const deadline = deadlineLabel(project.deadlineAt, now);
  return (
    <li>
      <Link
        href={`/projects/${project.id}`}
        className={cn(
          'grid grid-cols-[1fr_auto] items-center gap-x-4 gap-y-1 px-4 py-3 hover:bg-surface-2 focus-visible:bg-surface-2 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring sm:h-[52px] sm:py-0',
          COLS,
        )}
      >
        <span className="truncate text-sm font-medium text-ink">{project.clientUserId}</span>
        <span className="order-3 truncate text-sm text-ink-2 sm:order-none sm:text-ink">{project.profileName}</span>
        <span className="order-5 tabular-nums text-sm text-ink sm:order-none">{formatMoney(project.valueCents)}</span>
        <span className="order-2 justify-self-end sm:order-none sm:justify-self-start">
          <StatusChip status={project.status} />
        </span>
        <span className={cn('order-4 justify-self-end text-[13px] sm:order-none sm:justify-self-start', deadline.late ? 'font-medium text-late-text' : 'text-ink-2')}>{deadline.text}</span>
        <ChevronRight aria-hidden className="hidden h-4 w-4 text-icon sm:block" />
      </Link>
    </li>
  );
}

export function AssigneeList({
  assignees,
  canAssign,
  onRemove,
  busy,
}: {
  assignees: Project['assignees'];
  canAssign: boolean;
  onRemove: (userId: string) => void;
  busy?: boolean;
}) {
  if (assignees.length === 0) return <p className="text-sm text-muted-foreground">Nobody is assigned yet.</p>;
  return (
    <ul className="divide-y divide-line rounded-lg border border-line">
      {assignees.map((a) => (
        <li key={a.id} className="flex min-h-11 items-center justify-between gap-3 px-3 py-2">
          <span className="text-sm">
            {a.name} <span className="tabular-nums text-[13px] text-muted-foreground">{a.employeeId}</span>
          </span>
          {canAssign && (
            <button
              type="button"
              disabled={busy}
              onClick={() => onRemove(a.id)}
              aria-label={`Remove ${a.name}`}
              className="text-[13px] underline underline-offset-4 hover:text-ink-2 focus-visible:outline-2 focus-visible:outline-ring disabled:opacity-50"
            >
              Remove
            </button>
          )}
        </li>
      ))}
    </ul>
  );
}
