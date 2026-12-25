'use client';

import { QueryClient, QueryClientProvider, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { SessionProvider, useSession } from '@/lib/auth/session';
import { ApiError } from '@/lib/api/client';

/** One retry, but never on 429 (ADR 0119): asking again at once only spends more of the limit. */
export const retryOnce = (failures: number, err: unknown): boolean => failures < 1 && !(err instanceof ApiError && err.status === 429);

/** Nothing one person loaded may be shown to the next person who logs in on this browser: the cache goes with them. */
export function ForgetOnLogout() {
  const { status } = useSession();
  const queries = useQueryClient();
  const wasIn = useRef(false);
  useEffect(() => {
    if (status === 'authenticated') wasIn.current = true;
    if (status === 'anonymous' && wasIn.current) {
      wasIn.current = false;
      queries.clear();
    }
  }, [status, queries]);
  return null;
}

export function Providers({ children }: { children: React.ReactNode }) {
  const [client] = useState(() => new QueryClient({ defaultOptions: { queries: { staleTime: 30_000, retry: retryOnce } } }));
  return (
    <QueryClientProvider client={client}>
      <SessionProvider>
        <ForgetOnLogout />
        {children}
      </SessionProvider>
    </QueryClientProvider>
  );
}
