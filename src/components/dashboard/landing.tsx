'use client';

import { useRouter } from 'next/navigation';
import { useEffect } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { ScreenLoading } from '@/components/ui/screen-loading';
import type { Access } from '@/lib/auth/access';
import { useSession } from '@/lib/auth/session';
import { flowRole, homePath } from '@/lib/flow/role';

/** Where "/" goes after login (ADR 0102): everyone's dashboard, or Orders for BDT. A logged-out person goes on to login. */
export function Landing() {
  const { status } = useSession();
  const router = useRouter();
  const authed = status === 'authenticated';
  // Same key as useAccess, so the shell reuses the answer.
  const access = useQuery({ queryKey: ['access'], queryFn: () => api.request<Access>('/auth/me/access'), enabled: authed });
  const settled = status === 'anonymous' || (authed && !access.isPending);
  const target = status === 'anonymous' ? '/dashboard' : homePath(flowRole(access.data));

  useEffect(() => {
    if (settled) router.replace(target);
  }, [settled, target, router]);

  return <ScreenLoading />;
}
