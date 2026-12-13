'use client';

import { useRouter } from 'next/navigation';
import { useEffect } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import type { Access } from '@/lib/auth/access';
import { useSession } from '@/lib/auth/session';
import { landingPath } from '@/lib/work/dashboard';

/**
 * T-322, T-323: where "/" goes. The Super Admin opens the company dashboard, everyone on the Operation side
 * (member, Lead, backup, Manager) My dashboard, Sales leads and managers the Sales desk, everyone else My Work
 * (which also sends a logged-out person to login). The access answer alone decides (canSeeDashboard,
 * canUseOpsDesk, isOpsMember, systemRole); the dashboard itself is not asked here.
 */
export function Landing() {
  const { status } = useSession();
  const router = useRouter();
  const authed = status === 'authenticated';
  // Same key as useAccess, so the shell reuses the answer.
  const access = useQuery({ queryKey: ['access'], queryFn: () => api.request<Access>('/auth/me/access'), enabled: authed });
  const settled = status === 'anonymous' || (authed && !access.isPending);
  const target = status === 'anonymous' ? '/my-work' : landingPath(access.data);

  useEffect(() => {
    if (settled) router.replace(target);
  }, [settled, target, router]);

  return <p className="p-8 text-sm text-ink-2">Loading…</p>;
}
