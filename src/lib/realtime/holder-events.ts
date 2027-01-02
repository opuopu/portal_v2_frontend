import type { QueryClient } from '@tanstack/react-query';
import { SHIFT_KEY } from '@/lib/shifts';
import { ordersKey } from '@/lib/work/orders';
import { COUNTS_KEY, TAB_COUNTS_KEY } from '@/lib/work/v2';
import { TICKETS_KEY } from '@/lib/work/tickets';
import { MY_TASKS_KEY } from '@/lib/work/my-tasks';
import { invalidateSalesDesk } from '@/lib/work/sales-desk';
import { OPS_DESK_KEY } from '@/lib/ops/desk';
import { invalidateFlow } from '@/lib/flow/keys';

// T-282 (ADR 0060 §5): live events for profile holding and new orders. They carry ids only; the screen refetches
// what it shows. `sla.alert` (Nobody holding) is a loud notification and goes through the notification path.

export const HOLDER_CHANGED = 'holder.changed';
export const ORDER_CREATED = 'order.created';
export const SLA_ALERT = 'sla.alert';
// T-301: ticket events carry ids only ({ type, ticketId, projectId }).
export const TICKET_OPENED = 'ticket.opened';
export const TICKET_CLOSED = 'ticket.closed';
export const ASSIGNMENT_CHANGED = 'assignment.changed';
// T-306: an order moved to another stage ({ type, projectId, orderId }).
export const STAGE_CHANGED = 'stage.changed';

/** The open project's "Held by" line: ['work', 'project', <id>, 'holding']. */
const isHoldingKey = (key: readonly unknown[]): boolean => key[0] === 'work' && key[1] === 'project' && key[3] === 'holding';

/**
 * A holder changed: the shift card and Start shift page, Live profiles and Nobody holding (all under ['shift']), the
 * project lists and tab counts (a member who lost the profile sees its projects drop), the menu counts, the search
 * results and the open project's holding line.
 */
export function invalidateHolderChange(qc: QueryClient): void {
  void qc.invalidateQueries({ queryKey: SHIFT_KEY });
  for (const k of ['list', 'open-tab', 'search', 'search-groups']) void qc.invalidateQueries({ queryKey: ['work', k] });
  void qc.invalidateQueries({ queryKey: TAB_COUNTS_KEY });
  void qc.invalidateQueries({ queryKey: COUNTS_KEY });
  void qc.invalidateQueries({ predicate: (q) => isHoldingKey(q.queryKey) });
  // T-301: a ticket's owner follows the holder.
  void qc.invalidateQueries({ queryKey: TICKETS_KEY });
  invalidateFlow(qc);
  // T-306: the Sales desk cards count the profiles a person holds.
  invalidateSalesDesk(qc);
}

/**
 * A new order on a project: its orders, its open thread (the order line and the Portal Bot line are thread events,
 * and a job-added order has no mutation of its own to reload them), the counts and the search results. The lists
 * wait for Show (ADR 0050).
 */
export function invalidateOrderCreated(qc: QueryClient, projectId: string | null): void {
  if (projectId) {
    void qc.invalidateQueries({ queryKey: ordersKey(projectId) });
    void qc.invalidateQueries({ queryKey: ['work', 'project', projectId] });
  }
  void qc.invalidateQueries({ queryKey: TAB_COUNTS_KEY });
  void qc.invalidateQueries({ queryKey: COUNTS_KEY });
  void qc.invalidateQueries({ queryKey: ['work', 'search-groups'] });
  invalidateFlow(qc);
  // T-303: the Ops desk's New orders card and list.
  void qc.invalidateQueries({ queryKey: OPS_DESK_KEY });
}

/** T-281: the row is silent for this person (a Lead's default): it counts, but makes no toast, sound or browser notice. */
export function isSilentFor(payload: unknown, meId: string | null): boolean {
  if (!meId || !payload || typeof payload !== 'object') return false;
  const s = (payload as { silentFor?: unknown }).silentFor;
  return Array.isArray(s) && s.includes(meId);
}

/**
 * ADR 0155: `assignment.changed` carries `assigneeIds` (every member after the change) and `fromUserIds` (who was
 * taken off). A person in `assigneeIds` is assigned; an older event's single `assigneeId` counts the same way.
 */
export function isAssignedIn(payload: unknown, meId: string | null): boolean {
  if (!meId || !payload || typeof payload !== 'object') return false;
  const p = payload as { assigneeIds?: unknown; assigneeId?: unknown };
  if (Array.isArray(p.assigneeIds)) return p.assigneeIds.includes(meId);
  return p.assigneeId === meId;
}

/** T-301: the events after which a ticket card may read differently (state, owner or time left). */
export const isTicketLive = (type: unknown): boolean => type === TICKET_OPENED || type === TICKET_CLOSED || type === SLA_ALERT || type === ASSIGNMENT_CHANGED;

/**
 * T-301: a ticket opened or closed, a reminder or escalation fired (`sla.alert`), or an order was reassigned. The
 * open project's cards and the Home / My Work ticket counts (all under ['tickets']) refetch; the menu counts follow.
 */
export function invalidateTicketChange(qc: QueryClient): void {
  void qc.invalidateQueries({ queryKey: TICKETS_KEY });
  void qc.invalidateQueries({ queryKey: COUNTS_KEY });
  // T-302: My tasks follows assignment.changed and ticket.*; a reassigned order leaves the list.
  void qc.invalidateQueries({ queryKey: MY_TASKS_KEY });
  // T-303, T-304: the Ops desk cards, lists and tabs follow assignment.changed, ticket.* and sla.alert.
  void qc.invalidateQueries({ queryKey: OPS_DESK_KEY });
  invalidateFlow(qc);
  // T-306: the Sales desk cards and the Work stage line read tickets and the assignee.
  invalidateSalesDesk(qc);
}

/** T-306: a stage moved: the Sales desk cards and the Project panel's Work stage line refetch. */
export function invalidateStageChange(qc: QueryClient): void {
  invalidateFlow(qc);
  // T-304: the Ops desk board, Needs attention and QC.
  void qc.invalidateQueries({ queryKey: OPS_DESK_KEY });
  // T-302: the stage chip on My tasks.
  void qc.invalidateQueries({ queryKey: MY_TASKS_KEY });
  invalidateSalesDesk(qc);
}
