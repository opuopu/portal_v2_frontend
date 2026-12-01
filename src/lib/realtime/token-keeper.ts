// Keeps the realtime connection token fresh. The backend token lives 15 minutes. The next one is
// fetched a minute before the current one expires, so when the connection asks for a token it is
// already in hand. Tokens stay in memory only: never localStorage, never a cookie.

const REFRESH_AHEAD_MS = 60_000;
// Never retry in a tight loop, even if the backend hands out a token that is already about to expire.
const MIN_WAIT_MS = 5_000;

/** The expiry (ms since epoch) of a JWT, or null if it cannot be read. The signature is not checked here. */
export function tokenExpiry(token: string): number | null {
  try {
    const part = token.split('.')[1];
    const json = atob(part.replace(/-/g, '+').replace(/_/g, '/'));
    const exp = (JSON.parse(json) as { exp?: unknown }).exp;
    return typeof exp === 'number' ? exp * 1000 : null;
  } catch {
    return null;
  }
}

export function createTokenKeeper(fetchToken: () => Promise<string>, now: () => number = Date.now) {
  let latest: string | null = null;
  let handed: string | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let stopped = false;

  const schedule = (token: string) => {
    if (timer) clearTimeout(timer);
    const exp = tokenExpiry(token);
    if (stopped || exp === null) return;
    const wait = Math.max(exp - REFRESH_AHEAD_MS - now(), MIN_WAIT_MS);
    timer = setTimeout(() => void renew().catch(() => undefined), wait);
  };

  const renew = async (): Promise<string> => {
    const token = await fetchToken();
    latest = token;
    schedule(token);
    return token;
  };

  return {
    /** What the connection calls whenever it needs a token. Never hands out the same token twice. */
    async get(): Promise<string> {
      const token = latest && latest !== handed ? latest : await renew();
      handed = token;
      return token;
    },
    stop() {
      stopped = true;
      if (timer) clearTimeout(timer);
      latest = null;
      handed = null;
    },
  };
}
