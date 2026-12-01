// The one API client. Every call to the backend goes through it (ADR 0011).
// The access token lives in this module's memory only: never localStorage, never a cookie.
// The refresh token is an httpOnly cookie the browser sends to /auth on its own.

export type ErrorSource = { path: string; message: string };

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    message: string,
    public readonly errorSources: ErrorSource[] = [],
    /** The body's data. A 409 on a row carries the newer row here. */
    public readonly data: unknown = null,
    /** A machine-readable reason such as MUST_CHANGE_PASSWORD. */
    public readonly code: string | null = null,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

type Envelope<T> = { success: boolean; message?: string; data: T; meta?: unknown; errorSources?: ErrorSource[]; code?: string };

export type RequestOptions = {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  body?: unknown;
  /** false for login and other calls that must not trigger a refresh. */
  auth?: boolean;
  /** Lets the request finish after the page is closed (the last "seen" call). */
  keepalive?: boolean;
  /** Cancels the request (a newer search term started). */
  signal?: AbortSignal;
};

export type ApiClientOptions = {
  baseUrl: string;
  fetchImpl?: typeof fetch;
};

export const createApiClient = (options: ApiClientOptions) => {
  const base = options.baseUrl.replace(/\/+$/, '');
  const doFetch: typeof fetch = (...args) => (options.fetchImpl ?? fetch)(...args);

  let accessToken: string | null = null;
  let refreshing: Promise<boolean> | null = null;
  let onSessionLost: () => void = () => {};
  let onMustChange: () => void = () => {};

  const parse = async (res: Response): Promise<Envelope<unknown> | null> => {
    try {
      return (await res.json()) as Envelope<unknown>;
    } catch {
      return null;
    }
  };

  const send = (path: string, opts: RequestOptions): Promise<Response> =>
    doFetch(`${base}${path}`, {
      method: opts.method ?? 'GET',
      credentials: 'include',
      headers: {
        ...(opts.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
      },
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
      ...(opts.keepalive ? { keepalive: true } : {}),
      ...(opts.signal ? { signal: opts.signal } : {}),
    });

  /** Asks the backend for a new access token with the refresh cookie. Many callers share one request. */
  const refresh = (): Promise<boolean> => {
    refreshing ??= (async () => {
      try {
        const res = await doFetch(`${base}/auth/refresh`, { method: 'POST', credentials: 'include' });
        if (!res.ok) return false;
        const body = (await parse(res)) as Envelope<{ accessToken?: string }> | null;
        const token = body?.data?.accessToken;
        if (!token) return false;
        accessToken = token;
        return true;
      } catch {
        return false;
      } finally {
        refreshing = null;
      }
    })();
    return refreshing;
  };

  const requestFull = async <T, M = unknown>(path: string, opts: RequestOptions = {}): Promise<{ data: T; meta: M | null }> => {
    let res = await send(path, opts);
    if (res.status === 401 && opts.auth !== false) {
      // Refresh once. If that works the call is sent again once; if not the person goes to login.
      if (await refresh()) {
        res = await send(path, opts);
      }
      if (res.status === 401) {
        accessToken = null;
        onSessionLost();
      }
    }
    const body = await parse(res);
    if (!res.ok) {
      if (res.status === 403 && body?.code === 'MUST_CHANGE_PASSWORD') onMustChange();
      throw new ApiError(res.status, body?.message ?? 'Something went wrong', body?.errorSources ?? [], body?.data ?? null, body?.code ?? null);
    }
    return { data: (body?.data ?? null) as T, meta: (body?.meta ?? null) as M | null };
  };

  const request = async <T>(path: string, opts: RequestOptions = {}): Promise<T> => (await requestFull<T>(path, opts)).data;

  return {
    request,
    /** Like request, but also returns the paging meta of a list. */
    requestFull,
    refresh,
    setAccessToken: (token: string | null) => {
      accessToken = token;
    },
    hasAccessToken: () => accessToken !== null,
    /** Called when any call is refused because the person must set a new password first. */
    setMustChangeHandler: (fn: () => void) => {
      onMustChange = fn;
    },
    /** Called when the session cannot be saved: the app sends the person to login. */
    setSessionLostHandler: (fn: () => void) => {
      onSessionLost = fn;
    },
  };
};

export type ApiClient = ReturnType<typeof createApiClient>;
