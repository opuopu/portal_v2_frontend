'use client';

import { useEffect, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import { useFlowRole } from '@/lib/flow/role';

/** ADR 0123: BDT no longer uses Orders or Messages; an old link takes them to Send update. */
export function BdtAway({ children }: { children: ReactNode }) {
  const { role } = useFlowRole();
  const router = useRouter();
  useEffect(() => {
    if (role === 'BDT') router.replace('/send-update');
  }, [role, router]);
  return role === 'BDT' ? null : <>{children}</>;
}
