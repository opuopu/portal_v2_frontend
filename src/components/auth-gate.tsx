'use client';

import { useRouter } from 'next/navigation';
import { useEffect } from 'react';
import { SetPasswordScreen } from '@/components/auth/set-password-screen';
import { ScreenLoading } from '@/components/ui/screen-loading';
import { useSession } from '@/lib/auth/session';

/** Wraps every (portal) page. Without a session the person goes to login and the page is never shown. */
export function AuthGate({ children }: { children: React.ReactNode }) {
  const { status, mustChangePassword, loggedOut } = useSession();
  const router = useRouter();

  useEffect(() => {
    // ADR 0043: an expired session comes back to the same page (a notification's deep link) after login.
    if (status !== 'anonymous') return;
    // After Log out the next person may have another role, so their login starts on their own home page.
    if (loggedOut) return router.replace('/login');
    const here = `${window.location.pathname}${window.location.search}`;
    router.replace(here && here !== '/' ? `/login?next=${encodeURIComponent(here)}` : '/login');
  }, [status, loggedOut, router]);

  if (status !== 'authenticated') {
    return <ScreenLoading text={status === 'loading' ? 'Loading…' : 'Going to login…'} />;
  }
  if (mustChangePassword) return <SetPasswordScreen />;
  return <>{children}</>;
}
