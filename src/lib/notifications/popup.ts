import type { AppNotification } from '@/lib/realtime/notifications';
import { describeNotification } from '@/lib/realtime/notifications';
import { chatPath } from '@/lib/flow/old-links';
import { plainMentions } from '@/lib/work/mentions';

// The on-screen notification card (bottom right). Only its look and small behaviours live here: which events
// notify, who gets them and where a click leads stay with the provider, noticeHref and the server.

export type PopKind = 'mention' | 'message' | 'whatsapp' | 'ticket' | 'issue' | 'qc' | 'team' | 'other';

/** Where Reply posts: the project thread, a Direct Clients chat, or an old chat conversation. */
export type ReplyTarget = { to: 'project'; projectId: string; orderId: string | null } | { to: 'dc'; clientId: string } | { to: 'chat'; conversationId: string };

export type PopCard = {
  key: number;
  kind: PopKind;
  /** Line 1, bold: the sender, or the event's name for system events. */
  name: string;
  role: string | null;
  /** A system event: a coloured circle with a letter instead of initials. */
  system: boolean;
  at: number;
  /** Line 2: client · order number · team, or the ticket or issue title. */
  context: string | null;
  text: string;
  /** Grouped messages from one chat. */
  count: number;
  href: string;
  openLabel: string;
  group?: string;
  /** The notification row, for Mark read. */
  notificationId?: string;
  reply?: ReplyTarget;
};

export const POP_MS = 7000;
export const MAX_CARDS = 3;
export const SOUND_GAP_MS = 2000;
export const HIDDEN_TEXT = 'New message';

type Payload = Record<string, unknown>;
const payloadOf = (n: Pick<AppNotification, 'payload'>): Payload => (n.payload && typeof n.payload === 'object' ? (n.payload as Payload) : {});
const str = (p: Payload, k: string): string | null => (typeof p[k] === 'string' && (p[k] as string).trim() ? (p[k] as string).trim() : null);

const TICKET_TYPES = new Set(['TICKET_REMINDER', 'TICKET_ESCALATED', 'TICKET_CLOSED', 'NOBODY_HOLDING', 'WORK_WAITING', 'REQUEST_DELIVERY', 'ASK_SALES_TO_ADD']);
const ISSUE_TYPES = new Set(['ISSUE_RAISED', 'ISSUE_STATUS_CHANGED', 'ISSUE_LINKED', 'ISSUES_OPEN']);
const QC_TYPES = new Set(['QC_WAITING', 'QC_SENT_BACK']);
/** Someone @mentioned me in an order thread. */
export const ORDER_MENTION = 'ORDER_MENTION';
const MESSAGE_TYPES = new Set(['WORK_ITEM_NEW', 'WORK_QUICK_UPDATE', 'CHAT_MENTION']);

export function kindOf(n: Pick<AppNotification, 'type' | 'payload'>): PopKind {
  const p = payloadOf(n);
  if (n.type === ORDER_MENTION) return 'mention';
  if (n.type.startsWith('dc.')) return 'whatsapp';
  if (p.needsTeam === true) return 'team';
  if (MESSAGE_TYPES.has(n.type)) return 'message';
  if (TICKET_TYPES.has(n.type) || str(p, 'ticketId')) return QC_TYPES.has(n.type) ? 'qc' : 'ticket';
  if (ISSUE_TYPES.has(n.type)) return 'issue';
  if (QC_TYPES.has(n.type)) return 'qc';
  return 'other';
}

const OPEN_LABEL: Record<PopKind, string> = {
  mention: 'Open',
  message: 'Open chat',
  whatsapp: 'Open chat',
  ticket: 'Open ticket',
  issue: 'Open issue',
  qc: 'Open QC',
  team: 'Open order',
  other: 'Open',
};

const SYSTEM_NAME: Record<PopKind, string> = {
  mention: 'Portal',
  message: 'Portal',
  whatsapp: 'WhatsApp',
  ticket: 'Ticket',
  issue: 'Issue',
  qc: 'Quality check',
  team: 'KAM sync',
  other: 'Portal',
};

const SIDE_ROLE: Record<string, string> = { SALES: 'Sales', OPERATION: 'Operation' };

/** One line of the parts that are known, joined with " · ". */
export const joinParts = (...parts: (string | null | undefined)[]): string | null => {
  const kept = parts.filter((x): x is string => !!x && !!x.trim());
  return kept.length ? kept.join(' · ') : null;
};

/** The card for a live notification. `href`, `count` and `group` come from the provider's existing rules. */
export function cardFromNotice(n: AppNotification, opts: { key: number; href: string; count: number; group?: string; showText: boolean; now?: number }): PopCard {
  const p = payloadOf(n);
  if (n.type === ORDER_MENTION) return mentionCard(n, opts);
  const kind = kindOf(n);
  const actor = str(p, 'actorName') ?? str(p, 'senderName') ?? (kind === 'whatsapp' ? str(p, 'clientName') : null);
  const system = !actor;
  const name = actor ?? SYSTEM_NAME[kind];
  const role = kind === 'whatsapp' ? (actor ? 'WhatsApp' : null) : actor ? (SIDE_ROLE[str(p, 'fromSide') ?? ''] ?? null) : null;
  const order = str(p, 'orderNumber');
  const context =
    kind === 'whatsapp'
      ? joinParts('Direct Clients', str(p, 'projectName'))
      : kind === 'issue' || kind === 'ticket'
        ? joinParts(str(p, 'title'), str(p, 'clientName'), order, str(p, 'teamName'))
        : joinParts(str(p, 'clientName') ?? str(p, 'conversationTitle'), order, str(p, 'teamName'));
  const chatty = kind === 'message' || kind === 'whatsapp';
  const line = str(p, 'preview') ?? describeNotification(n);
  const text = chatty && !opts.showText ? HIDDEN_TEXT : opts.count > 1 ? `${opts.count} new messages · ${line}` : line;
  const projectId = str(p, 'projectId');
  const clientId = str(p, 'clientId');
  const conversationId = str(p, 'conversationId');
  const reply: ReplyTarget | undefined =
    kind === 'whatsapp'
      ? clientId && n.type !== 'dc.unassigned_client'
        ? { to: 'dc', clientId }
        : undefined
      : kind === 'message'
        ? n.type === 'CHAT_MENTION'
          ? conversationId
            ? { to: 'chat', conversationId }
            : undefined
          : projectId
            ? { to: 'project', projectId, orderId: str(p, 'orderId') }
            : undefined
        : undefined;
  const created = Date.parse(n.createdAt);
  return {
    key: opts.key,
    kind,
    name,
    role,
    system,
    at: Number.isFinite(created) ? Math.min(created, opts.now ?? Date.now()) : (opts.now ?? Date.now()),
    context,
    text,
    count: opts.count,
    href: opts.href,
    openLabel: OPEN_LABEL[kind],
    group: opts.group,
    notificationId: n.id,
    reply,
  };
}

/** The order line and the message always show on a mention card; it is never grouped and has no Reply. */
function mentionCard(n: AppNotification, opts: { key: number; now?: number }): PopCard {
  const p = payloadOf(n);
  const created = Date.parse(n.createdAt);
  return {
    key: opts.key,
    kind: 'mention',
    name: str(p, 'senderName') ?? 'Someone',
    role: null,
    system: false,
    at: Number.isFinite(created) ? Math.min(created, opts.now ?? Date.now()) : (opts.now ?? Date.now()),
    context: str(p, 'orderLine'),
    text: plainMentions(str(p, 'body') ?? ''),
    count: 1,
    href: mentionHref(n),
    openLabel: OPEN_LABEL.mention,
    notificationId: n.id,
  };
}

/** Opens the order's thread at the message. */
export function mentionHref(n: Pick<AppNotification, 'payload'>): string {
  const p = payloadOf(n);
  const projectId = str(p, 'projectId');
  if (!projectId) return '/messages';
  return chatPath(projectId, { order: str(p, 'orderId') ?? undefined, item: str(p, 'itemId') ?? undefined });
}

/** "now", "2 min", "1 h". */
export function timeAgo(at: number, now: number): string {
  const min = Math.floor((now - at) / 60_000);
  if (min < 1) return 'now';
  if (min < 60) return `${min} min`;
  return `${Math.floor(min / 60)} h`;
}

/**
 * Adds a card: a card with the same group replaces the earlier one (grouped messages), and the newest goes last
 * (shown at the bottom). Every card is kept; the stack shows the last MAX_CARDS and counts the rest.
 */
export function addCard(cards: PopCard[], card: PopCard): PopCard[] {
  return [...cards.filter((c) => !card.group || c.group !== card.group), card];
}

/** The cards on screen (newest last) and how many wait behind them. */
export function visibleCards(cards: PopCard[]): { shown: PopCard[]; more: number } {
  const shown = cards.slice(-MAX_CARDS);
  return { shown, more: cards.length - shown.length };
}

/** At most one sound every SOUND_GAP_MS. */
export function createSoundGate(gap = SOUND_GAP_MS): (now: number) => boolean {
  let last = -Infinity;
  return (now) => {
    if (now - last < gap) return false;
    last = now;
    return true;
  };
}
