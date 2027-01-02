// ADR 0155: an order can have several members. The API sends `assignees` (earliest first) next to the older
// `assignee` (the first one, or null). Read them through here so an older answer with only `assignee` still works.

export type AssigneeRef = { id: string; name: string | null };
export type WithAssignees<P extends AssigneeRef = AssigneeRef> = { assignee?: P | null; assignees?: P[] | null };

/** Every member of the order, earliest first; `assignee` alone when `assignees` is missing. */
export function assigneesOf<P extends AssigneeRef>(o: WithAssignees<P> | null | undefined): P[] {
  if (!o) return [];
  if (Array.isArray(o.assignees)) return o.assignees;
  return o.assignee ? [o.assignee] : [];
}

/** The members' names: "A, B", or "A +1" where space is tight. Null when nobody is assigned. */
export function assigneeNames(o: WithAssignees | null | undefined, short = false): string | null {
  const names = assigneesOf(o)
    .map((p) => p.name)
    .filter((n): n is string => !!n);
  if (names.length === 0) return null;
  if (short && names.length > 1) return `${names[0]} +${names.length - 1}`;
  return names.join(', ');
}

/** The user is one of the order's members. */
export const isAssignee = (o: WithAssignees | null | undefined, userId: string | null | undefined): boolean => !!userId && assigneesOf(o).some((p) => p.id === userId);
