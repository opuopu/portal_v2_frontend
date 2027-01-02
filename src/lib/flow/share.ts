import type { OrderRow, StatusKey } from '@/lib/flow/types';
import { niceDay } from '@/lib/when';
import { assigneeNames } from '@/lib/assignees';

// ADR 0153: the text of Share on the order page and the message thread. Line 1 follows the order's status, line 2 is
// client · service · due date, line 3 the order number, line 4 the link. A team or member that is not set is left out.

type Shared = Pick<OrderRow, 'projectId' | 'orderId' | 'orderNumber' | 'client' | 'service' | 'dueAt' | 'status' | 'team' | 'assignee' | 'assignees'>;

const join = (parts: (string | null | undefined)[]) => parts.filter((x): x is string => !!x && !!x.trim()).join(' · ');

const FIRST: Record<StatusKey, (team: string | null, member: string | null) => string> = {
  needsTeam: () => 'New order · needs a team',
  needsMember: (t) => join(['Order · needs a member', t]),
  readyToStart: (t, m) => join(['Order · ready to start', t, m]),
  inProgress: (t, m) => join(['Order · in progress', t, m]),
  inQc: (t) => join(['Order · in QC', t]),
  readyToSend: (t) => join(['Order · ready to send', t]),
  delivered: (t) => join(['Order · delivered', t]),
  cancelled: () => 'Order · cancelled',
};

/** A plain https link (/o/<orderId>), so it works in any browser and opens in the installed app where the platform allows. */
export const shareLink = (o: Pick<Shared, 'orderId'>, origin: string): string => `${origin}/o/${encodeURIComponent(o.orderId)}`;

export function shareText(o: Shared, origin: string, now: Date = new Date()): string {
  const first = FIRST[o.status](o.team?.name ?? null, assigneeNames(o));
  const second = join([o.client, o.service, o.dueAt ? `due ${niceDay(o.dueAt, now)}` : null]);
  return [first, second, o.orderNumber, shareLink(o, origin)].filter(Boolean).join('\n');
}

/** The three share targets of the popover. */
export const shareTargets = (text: string, subject: string) => ({
  whatsapp: `https://wa.me/?text=${encodeURIComponent(text)}`,
  telegram: `https://t.me/share/url?url=${encodeURIComponent(text.split('\n').at(-1) ?? '')}&text=${encodeURIComponent(text.split('\n').slice(0, -1).join('\n'))}`,
  email: `mailto:?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(text)}`,
});
