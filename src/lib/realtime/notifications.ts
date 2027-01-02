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
    case 'ORDER_MENTION':
      return `${text(p, 'senderName') || 'Someone'} mentioned you: ${text(p, 'body').replace(/<@all>/g, '@all').replace(/<@[A-Za-z0-9_-]+>/g, '@someone')}`;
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
  // T-282: `sla.alert` (Nobody holding) is a notification sent under its own event name.
  if (!e || (e.type !== 'notification' && e.type !== 'sla.alert')) return null;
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

// One audio context for the page. Browsers start it suspended until the person clicks or types on the page, so
// the first click or key press unlocks it; after that every beep plays, also when the tab is in the background.
let audio: AudioContext | null = null;

const audioContext = (): AudioContext | null => {
  if (audio) return audio;
  const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctx) return null;
  audio = new Ctx();
  return audio;
};

/** Unlocks the sound on the first click or key press. Called once when the notifications start. */
export function unlockSoundOnGesture(): () => void {
  if (typeof window === 'undefined') return () => undefined;
  const unlock = () => {
    try {
      void audioContext()?.resume();
    } catch {
      // No sound is not an error.
    }
    stop();
  };
  const stop = () => {
    window.removeEventListener('pointerdown', unlock, true);
    window.removeEventListener('keydown', unlock, true);
  };
  window.addEventListener('pointerdown', unlock, true);
  window.addEventListener('keydown', unlock, true);
  return stop;
}

/** A short, soft two-note "pop" (our own sound, about 0.3 s). Silent only until the person has clicked or typed on the page once. */
export function playBeep(): void {
  try {
    const ctx = audioContext();
    if (!ctx) return;
    const play = () => {
      const t0 = ctx.currentTime;
      for (const [freq, at] of [
        [880, 0],
        [1318.5, 0.09],
      ] as const) {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.value = freq;
        gain.gain.setValueAtTime(0, t0 + at);
        gain.gain.linearRampToValueAtTime(0.18, t0 + at + 0.015);
        gain.gain.exponentialRampToValueAtTime(0.001, t0 + at + 0.22);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(t0 + at);
        osc.stop(t0 + at + 0.24);
      }
    };
    if (ctx.state === 'suspended') void ctx.resume().then(play, () => undefined);
    else play();
  } catch {
    // No sound is not an error.
  }
}
