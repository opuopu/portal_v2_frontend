import Link from 'next/link';
import { cn } from '@/lib/utils';
import {
  TAB_STATUSES,
  deadlineLabel,
  formatMoney,
  statusLabel,
  type Project,
  type ProjectStatus,
  type StatusCounts,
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

/** One tab per status with its count, plus All. A keyboard user moves with Tab and presses Enter. */
export function StatusTabs({
  counts,
  value,
  onChange,
}: {
  counts: StatusCounts | undefined;
  value: ProjectStatus | '';
  onChange: (v: ProjectStatus | '') => void;
}) {
  const total = counts ? Object.values(counts).reduce((a, b) => a + b, 0) : null;
  const tabs: [ProjectStatus | '', string, number | null][] = [
    ['', 'All', total],
    ...TAB_STATUSES.map(([k, l]) => [k, l, counts ? counts[k] : null] as [ProjectStatus, string, number | null]),
  ];
  return (
    <div role="group" aria-label="Status" className="flex flex-wrap gap-2">
      {tabs.map(([k, label, n]) => (
        <button
          key={k || 'all'}
          type="button"
          aria-pressed={value === k}
          onClick={() => onChange(k)}
          className={cn(
            'h-8 rounded-md border px-3 text-[13px] transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-ring',
            value === k ? 'border-brand bg-brand text-white' : 'border-line text-ink-2 hover:bg-surface-2',
          )}
        >
          {label}
          {n !== null && (
            <>
              {' '}
              <span className="ml-0.5 tabular-nums text-xs">{n}</span>
            </>
          )}
        </button>
      ))}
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
        className="grid gap-x-4 gap-y-1 px-4 py-3 hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-ring sm:grid-cols-[1.2fr_1.2fr_0.8fr_0.7fr_1fr] sm:items-center"
      >
        <span className="text-sm font-medium">{project.clientUserId}</span>
        <span className="text-sm">{project.profileName}</span>
        <span className="tabular-nums text-[14px]">{formatMoney(project.valueCents)}</span>
        <span>
          <span className="rounded-md border border-line px-1.5 text-xs">{statusLabel(project.status)}</span>
        </span>
        <span className={cn('text-[13px]', deadline.late ? 'text-late-text' : 'text-ink-2')}>{deadline.text}</span>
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
    <ul className="divide-y divide-line rounded-xl border border-line">
      {assignees.map((a) => (
        <li key={a.id} className="flex items-center justify-between gap-3 px-4 py-2">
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
