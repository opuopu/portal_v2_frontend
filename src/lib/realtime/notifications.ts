/** `muted` (ADR 0043): the person muted the notification's project; it still counts and shows in Activity. */
/** ADR 0051: eventId is shared by every recipient's row of one event; a live row's id is `event:<eventId>`. */
export type AppNotification = { id: string; eventId?: string | null; type: string; payload: unknown; readAt: string | null; createdAt: string; muted?: boolean; stale?: boolean };

export const LIVE_ID_PREFIX = 'event:';

/** The route that marks one row read: by eventId for a live row, by row id otherwise. */
export function readPath(n: Pick<AppNotification, 'id' | 'eventId'>): string {
  if (n.id.startsWith(LIVE_ID_PREFIX)) return `/notifications/read-event/${n.id.slice(LIVE_ID_PREFIX.length)}`;
  return `/notifications/${n.id}/read`;
}

type Payload = Record<string, unknown>;
const text = (p: Payload, k: string) => (typeof p[k] === 'string' ? (p[k] as string) : '');

/** One plain line for a notification. Unknown types fall back to their name. */
export function describeNotification(n: Pick<AppNotification, 'type' | 'payload'>): string {
  const p = (n.payload && typeof n.payload === 'object' ? n.payload : {}) as Payload;
  // ADR 0037: My Work, issue and meeting notifications carry their own one-line text.
  if (text(p, 'text')) return text(p, 'text');
  switch (n.type) {
    case 'UPDATE_SHEET_CREATED':
      return `${text(p, 'createdBy') || 'Someone'} added an update for ${text(p, 'clientName')} on ${text(p, 'profileName')}`;
    case 'UPDATE_WAITING':
      return `${text(p, 'clientName')} is waiting on you`;
    case 'CHAT_MENTION':
      return `${text(p, 'senderName') || 'Someone'} mentioned you: ${text(p, 'preview')}`;
    case 'COMPLAINT_CREATED':
      return `New complaint ${text(p, 'uniqueId')}${text(p, 'priority') ? ` (${text(p, 'priority').toLowerCase()} priority)` : ''}`;
    case 'COMPLAINT_STATUS_CHANGED':
      return `Your complaint ${text(p, 'uniqueId')} is now ${text(p, 'status').replace(/_/g, ' ').toLowerCase()}`;
    default:
      return text(p, 'message') || n.type.replace(/_/g, ' ').toLowerCase();
  }
}

/** The notification inside a published event, or null for any other kind of event. */
export function notificationFromEvent(data: unknown, muted?: ReadonlySet<string>): AppNotification | null {
  const e = data as { type?: unknown; notification?: Partial<AppNotification>; eventId?: unknown; notificationType?: unknown } | null;
  if (!e || e.type !== 'notification') return null;
  // ADR 0051: one shared payload for every recipient; mute is decided here from the person's own list.
  if (typeof e.eventId === 'string' && typeof e.notificationType === 'string') {
    const ev = e as Record<string, unknown>;
    const projectId = typeof ev.projectId === 'string' ? ev.projectId : null;
    return {
      id: `${LIVE_ID_PREFIX}${e.eventId}`,
      eventId: e.eventId,
      type: e.notificationType,
      payload: ev,
      readAt: null,
      createdAt: typeof ev.createdAt === 'string' ? ev.createdAt : typeof ev.time === 'string' ? ev.time : new Date().toISOString(),
      muted: !!projectId && !!muted?.has(projectId),
      stale: ev.stale === true,
    };
  }
  // The shape before ADR 0051 (one event per person with its row).
  if (!e.notification || typeof e.notification.id !== 'string') return null;
  const n = e.notification;
  return {
    id: n.id as string,
    type: String(n.type ?? ''),
    payload: n.payload ?? null,
    readAt: null,
    createdAt: typeof n.createdAt === 'string' ? n.createdAt : new Date().toISOString(),
    muted: n.muted === true,
  };
}

/** A short two-note beep. Browsers may block sound until the person has touched the page; that is fine. */
export function playBeep(): void {
  try {
    const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return;
    const ctx = new Ctx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.connect(gain);
    gain.connect(ctx.destination);
    gain.gain.value = 0.08;
    osc.frequency.setValueAtTime(660, ctx.currentTime);
    osc.frequency.setValueAtTime(880, ctx.currentTime + 0.12);
    osc.start();
    osc.stop(ctx.currentTime + 0.25);
    osc.onended = () => void ctx.close();
  } catch {
    // No sound is not an error.
  }
}
