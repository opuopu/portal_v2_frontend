'use client';

import { useQuery } from '@tanstack/react-query';
import { ApiError } from '@/lib/api';
import { cn } from '@/lib/utils';
import { fetchWorkStage, workStageKey, workStageLine } from '@/lib/work/sales-desk';
import { dayMonth } from '@/lib/work/v2';
import { assigneesOf } from '@/lib/assignees';

// T-306 (v4 wording 3.14): the Project panel's Work stage line. The Sales desk Home cards that lived here are the
// boxes of the Sales My dashboard now (T-324, components/dashboard/sales-dashboard.tsx).

/**
 * Project panel: the heading "Work stage" with "<In progress> · <60>% · <name>" or "<To do> · not assigned yet", the
 * internal deadline and the count of open tickets. Nothing when the project has no current order.
 */
export function WorkStageSection({ projectId }: { projectId: string }) {
  const q = useQuery({
    queryKey: workStageKey(projectId),
    queryFn: () => fetchWorkStage(projectId),
    staleTime: 60_000,
    retry: (count, e) => !(e instanceof ApiError) && count < 1,
  });
  if (q.isLoading) return null;
  if (q.isError) {
    // A project this person may not open is told by the project itself; the line stays quiet.
    if (q.error instanceof ApiError && (q.error.status === 403 || q.error.status === 404)) return null;
    return (
      <p role="alert" className="mt-2 rounded-lg bg-paper shadow-card px-3 py-2 text-sm text-ink-2">
        The work stage could not be loaded.{' '}
        <button type="button" onClick={() => void q.refetch()} className="underline">
          Retry
        </button>
      </p>
    );
  }
  const s = q.data?.workStage;
  if (!s) return null;
  const deadline = s.internalDeadlineAt ?? s.deadlineAt;
  return (
    <div data-work-stage className="mt-2 rounded-lg bg-paper shadow-card px-3 py-2">
      <h3 className="font-serif text-base font-semibold text-ink">Work stage</h3>
      <p className="text-sm break-words text-ink">{workStageLine(s)}</p>
      <p className="text-xs text-ink-2">{deadline ? `Internal deadline ${dayMonth(deadline)}` : 'No internal deadline'}</p>
    </div>
  );
}

/**
 * T-320: the Work stage as one chip in the project's status row, so the header stays one line high:
 * "<To do> · not assigned yet · due 20 Dec" (ADR 0091: no ticket count). Quiet while loading, on an error or with no current order.
 */
export function WorkStageChip({ projectId }: { projectId: string }) {
  const q = useQuery({
    queryKey: workStageKey(projectId),
    queryFn: () => fetchWorkStage(projectId),
    staleTime: 60_000,
    retry: (count, e) => !(e instanceof ApiError) && count < 1,
  });
  const s = q.data?.workStage;
  if (!s) return null;
  const deadline = s.internalDeadlineAt ?? s.deadlineAt;
  // Plain words: "Work: To do · no developer assigned yet · internal deadline 29 Nov".
  const assigned = assigneesOf(s).length > 0;
  const stage = assigned ? workStageLine(s) : `${s.stageLabel} · no developer assigned yet`;
  const text = [`Work: ${stage}`, deadline ? `internal deadline ${dayMonth(deadline)}` : null]
    .filter(Boolean)
    .join(' · ');
  return (
    <span
      data-work-stage
      title="Work stage of the current order: its stage, who is building it and the internal deadline"
      className={cn(
        'inline-flex h-6 max-w-full items-center rounded-full px-2 text-xs font-medium whitespace-nowrap',
        assigned ? 'bg-chip-ack-bg text-chip-ack-ink' : 'bg-chip-warn-bg text-chip-warn-ink',
      )}
    >
      <span className="truncate">{text}</span>
    </span>
  );
}
