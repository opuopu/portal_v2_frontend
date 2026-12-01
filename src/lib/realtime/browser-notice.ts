// ADR 0037: browser notifications for My Work while the tab is in the background, the "(3) Portal" tab
// title, and grouping of several notifications for one project inside ten seconds.

export const GROUP_MS = 10_000;
export const ASKED_KEY = 'portal.notify.asked';

export type ShowBrowser = (title: string, options: { body: string; tag: string }, onClick: () => void) => void;

export const browserSupported = (): boolean => typeof window !== 'undefined' && typeof Notification !== 'undefined';
export const browserAllowed = (): boolean => browserSupported() && Notification.permission === 'granted';
export const tabHidden = (): boolean => typeof document !== 'undefined' && (document.visibilityState !== 'visible' || !document.hasFocus());

export const showBrowser: ShowBrowser = (title, options, onClick) => {
  try {
    const n = new Notification(title, { ...options, renotify: true } as NotificationOptions);
    n.onclick = () => {
      window.focus();
      onClick();
      n.close();
    };
  } catch {
    // Some browsers only allow notifications from a service worker; the in-app toast still shows.
  }
};

/**
 * "(3) Portal": the unread count in front of the page title, replacing any earlier count.
 * The result must be what the browser stores (it trims document.title), or the provider's head observer
 * keeps rewriting it forever and freezes the tab: an empty title gives "(3)", never "(3) ".
 */
export function titleWithCount(title: string, count: number): string {
  const bare = title.replace(/^\s*\(\d+\+?\)/, '').trim();
  const prefix = count > 0 ? `(${count > 99 ? '99+' : count})` : '';
  return [prefix, bare].filter(Boolean).join(' ');
}

type Group = { start: number; count: number };

/**
 * Counts notifications per project inside a ten-second window that starts at the first one.
 * Returns how many the current group now holds (1 for a fresh group).
 */
export function createGrouper(windowMs = GROUP_MS) {
  const groups = new Map<string, Group>();
  return (projectId: string, now: number): number => {
    const g = groups.get(projectId);
    if (g && now - g.start <= windowMs) {
      g.count += 1;
      return g.count;
    }
    groups.set(projectId, { start: now, count: 1 });
    return 1;
  };
}

/** The grouped line: "3 new updates · Harbor Bites". */
export const groupedText = (count: number, projectName: string): string => `${count} new updates · ${projectName}`;

/** Asked once per browser, on the first visit to My Work. Storage may be blocked; then we just ask again later. */
export function alreadyAsked(): boolean {
  try {
    return window.localStorage.getItem(ASKED_KEY) === '1';
  } catch {
    return false;
  }
}

export function rememberAsked(): void {
  try {
    window.localStorage.setItem(ASKED_KEY, '1');
  } catch {
    // Nothing to do.
  }
}
