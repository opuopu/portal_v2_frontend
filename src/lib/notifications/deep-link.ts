// ADR 0043: the only pages a notification may open, and the safe "next" path after login.
// public/sw.js keeps a copy of DEEP_LINKS (a service worker cannot import app code); keep the two the same.

const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';

export const DEEP_LINKS: RegExp[] = [
  new RegExp(`^/chat/${UUID}$`, 'i'),
  new RegExp(`^/my-work\\?project=${UUID}(&item=${UUID})?$`, 'i'),
  /^\/my-work(\?tab=meetings)?$/,
  // A meeting's summary popup on the project's order page.
  new RegExp(`^/my-work\\?project=${UUID}&meetingSummary=${UUID}$`, 'i'),
  new RegExp(`^/meetings(\\?meeting=${UUID})?$`, 'i'),
  new RegExp(`^/issues(\\?projectId=${UUID}(&issue=${UUID})?|\\?issue=${UUID})?$`, 'i'),
  /^\/activity$/,
  new RegExp(`^/projects(/${UUID})?$`, 'i'),
  // ADR 0140: a Direct Clients chat, or the client page of an unassigned client.
  new RegExp(`^/direct-clients/chats\\?client=${UUID}$`, 'i'),
  new RegExp(`^/direct-clients/clients/${UUID}$`, 'i'),
];

export const FALLBACK_LINK = '/activity';

/** The link itself when it is one of the notification pages, else null. */
export function safeDeepLink(url: unknown): string | null {
  return typeof url === 'string' && DEEP_LINKS.some((r) => r.test(url)) ? url : null;
}

/**
 * The page to return to after login: a same-origin path only (one leading slash, no scheme, no backslash),
 * never the login page itself. Anything else is null.
 */
export function safeNextPath(raw: string | null | undefined): string | null {
  if (!raw || raw.length > 500) return null;
  if (!raw.startsWith('/') || raw.startsWith('//') || raw.includes('\\')) return null;
  try {
    const u = new URL(raw, 'https://portal.invalid');
    if (u.origin !== 'https://portal.invalid') return null;
    if (u.pathname === '/login' || u.pathname.startsWith('/login/')) return null;
    return `${u.pathname}${u.search}`;
  } catch {
    return null;
  }
}

/**
 * Where login goes: the waiting deep link, else Activity when the person asked for it, else "/", which opens the
 * person's own dashboard by role (landingPath), the same page as the first menu item.
 */
export function loginTarget(next: string | null | undefined, openActivityOnLogin: boolean): string {
  return safeNextPath(next) ?? (openActivityOnLogin ? '/activity' : '/');
}
