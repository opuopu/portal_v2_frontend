'use client';

import { Suspense } from 'react';
import { useSearchParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { useAccess } from '@/lib/auth/access';
import { NotificationList } from '@/components/notifications/notification-list';
import { MyWorkScreen } from '@/components/work/my-work-screen';
import type { WorkMe } from '@/lib/work/v2';

function MyWork() {
  const access = useAccess();
  const params = useSearchParams();
  const project = params?.get('project') ?? null;
  const item = params?.get('item') ?? null;
  // The person's side, read-only flag and teams. A 403 or error means this role has no My Work.
  const me = useQuery({ queryKey: ['work', 'me'], queryFn: () => api.request<WorkMe>('/work/me'), retry: false });
  if (access.isLoading || me.isLoading) return <p className="p-6 text-muted-foreground">Loading…</p>;
  const viewer = access.data?.systemRole === 'VIEWER' || access.data?.systemRole === 'SUPER_ADMIN';
  const side = me.data?.sides?.[0] ?? null;
  if (me.data && (side || me.data.readOnly || viewer)) return <MyWorkScreen side={side} initialProject={project} initialItem={item} />;
  if (viewer) return <MyWorkScreen side={null} initialProject={project} initialItem={item} />;
  return (
    <section className="px-5 py-8 md:px-8">
      <NotificationList heading={<h1>My Work</h1>} />
    </section>
  );
}

/** My Work v2 for Sales and Operation (and read-only for a Viewer); other roles see their notifications. */
export default function MyWorkPage() {
  return (
    <Suspense fallback={<p className="p-6 text-muted-foreground">Loading…</p>}>
      <MyWork />
    </Suspense>
  );
}
