'use client';

import { QueryClient, QueryClientProvider, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { SessionProvider, useSession } from '@/lib/auth/session';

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
  const [client] = useState(() => new QueryClient({ defaultOptions: { queries: { staleTime: 30_000, retry: 1 } } }));
  return (
    <QueryClientProvider client={client}>
      <SessionProvider>
        <ForgetOnLogout />
        {children}
      </SessionProvider>
    </QueryClientProvider>
  );
}
