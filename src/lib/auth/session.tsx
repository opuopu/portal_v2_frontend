'use client';

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { api as defaultApi, type ApiClient } from '@/lib/api';
import { disablePush } from '@/lib/push';
import { setSentryUser } from '@/lib/sentry';

// Only the safe user shape is kept in client state: no email, no tokens, no permissions.
export type SafeUser = {
  id: string;
  name: string;
  employeeId: string;
  designation?: string | null;
  teamName?: string | null;
  departmentName?: string | null;
};

type Status = 'loading' | 'authenticated' | 'anonymous';

type Session = {
  status: Status;
  user: SafeUser | null;
  /** True while the person is on a temporary password: the app shows only the set-password screen. */
  mustChangePassword: boolean;
  /** True after the person pressed Log out, until the next login: that login starts on the home page. */
  loggedOut: boolean;
  login: (identifier: string, password: string) => Promise<void>;
  setFirstPassword: (newPassword: string) => Promise<void>;
  logout: () => Promise<void>;
  /** ADR 0139: the Super Admin changed their own name; the header and Account page follow at once. */
  renamed?: (name: string) => void;
};

const SessionContext = createContext<Session | null>(null);

export function SessionProvider({ children, client = defaultApi }: { children: React.ReactNode; client?: ApiClient }) {
  const [status, setStatus] = useState<Status>('loading');
  const [user, setUser] = useState<SafeUser | null>(null);
  const [mustChangePassword, setMust] = useState(false);
  const [loggedOut, setLoggedOut] = useState(false);

  const clear = useCallback(() => {
    client.setAccessToken(null);
    setUser(null);
    setMust(false);
    setStatus('anonymous');
  }, [client]);

  useEffect(() => {
    client.setSessionLostHandler(clear);
    client.setMustChangeHandler(() => setMust(true));
    let cancelled = false;
    // After a page load the token is gone from memory, so the refresh cookie brings the session back.
    (async () => {
      try {
        if (!(await client.refresh())) throw new Error('no session');
        const me = await client.request<SafeUser & { mustChangePassword?: boolean }>('/auth/me');
        if (cancelled) return;
        setUser(me);
        setMust(me.mustChangePassword === true);
        setStatus('authenticated');
      } catch {
        if (!cancelled) clear();
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [client, clear]);

  const login = useCallback(
    async (identifier: string, password: string) => {
      const data = await client.request<{ accessToken: string; user: SafeUser; mustChangePassword?: boolean }>('/auth/login', {
        method: 'POST',
        body: { identifier, password },
        auth: false,
      });
      client.setAccessToken(data.accessToken);
      setUser(data.user);
      setLoggedOut(false);
      setMust(data.mustChangePassword === true);
      setStatus('authenticated');
    },
    [client],
  );

  const setFirstPassword = useCallback(
    async (newPassword: string) => {
      const data = await client.request<{ accessToken: string }>('/auth/password/first', { method: 'POST', body: { newPassword } });
      client.setAccessToken(data.accessToken);
      setMust(false);
    },
    [client],
  );

  const logout = useCallback(async () => {
    try {
      // This browser stops getting chat pushes for the person who is leaving (ADR 0029). Needs the token, so first.
      await disablePush(client).catch(() => undefined);
      await client.request('/auth/logout', { method: 'POST', auth: false });
    } finally {
      // The next login lands on Start shift again (ShiftLanding asks once per login).
      try {
        for (const k of Object.keys(window.sessionStorage)) if (k.startsWith('portal-shift-asked:')) window.sessionStorage.removeItem(k);
      } catch {
        // No storage: nothing to forget.
      }
      setLoggedOut(true);
      clear();
    }
  }, [client, clear]);

  // ADR 0114: browser errors carry the person's id only.
  useEffect(() => setSentryUser(user?.id ?? null), [user?.id]);

  const renamed = useCallback((name: string) => setUser((u) => (u ? { ...u, name } : u)), []);
  const value = useMemo<Session>(
    () => ({ status, user, mustChangePassword, loggedOut, login, setFirstPassword, logout, renamed }),
    [status, user, mustChangePassword, loggedOut, login, setFirstPassword, logout, renamed],
  );
  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

/** The signed-in person, or null outside the session provider (a card or box shown on its own). */
export function useSessionUser(): Session['user'] | null {
  return useContext(SessionContext)?.user ?? null;
}

export function useSession(): Session {
  const ctx = useContext(SessionContext);
  if (!ctx) throw new Error('useSession must be used inside SessionProvider');
  return ctx;
}
