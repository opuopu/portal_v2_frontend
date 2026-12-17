'use client';

import { Suspense } from 'react';
import { useSearchParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { useAccess } from '@/lib/auth/access';
import { NotificationList } from '@/components/notifications/notification-list';
import { MyWorkScreen } from '@/components/work/my-work-screen';
import { NobodyHoldingLines } from '@/components/shifts/live-profiles';
import { maySeeLiveProfiles } from '@/lib/shifts';
import type { WorkMe } from '@/lib/work/v2';

function MyWork() {
  const access = useAccess();
  const params = useSearchParams();
  const project = params?.get('project') ?? null;
  const item = params?.get('item') ?? null;
  // T-334: the Live profiles board links a held card here, filtered to that profile.
  const profile = params?.get('profile') ?? null;
  // The person's side, read-only flag and teams. A 403 or error means this role has no My Work.
  const me = useQuery({ queryKey: ['work', 'me'], queryFn: () => api.request<WorkMe>('/work/me'), retry: false });
  if (access.isLoading || me.isLoading) return <p className="p-6 text-muted-foreground">Loading…</p>;
  const viewer = access.data?.systemRole === 'VIEWER' || access.data?.systemRole === 'SUPER_ADMIN';
  const side = me.data?.sides?.[0] ?? null;
  // T-284: a Lead's "Nobody holding" lines sit above the work screen, which takes the rest of the window height.
  const home = (s: typeof side) => (
    <div className="flex h-[calc(100dvh-var(--shell-top)-var(--shell-banner,0px))] min-h-[420px] flex-col [&>div:last-child]:h-auto [&>div:last-child]:min-h-0 [&>div:last-child]:flex-1">
      {maySeeLiveProfiles(access.data) && <NobodyHoldingLines />}
      {/* T-324: the Sales desk cards moved to the Sales My dashboard (/dashboard). */}
      <MyWorkScreen side={s} initialProject={project} initialItem={item} initialProfile={profile} />
    </div>
  );
  if (me.data && (side || me.data.readOnly || viewer)) return home(side);
  if (viewer) return home(null);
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
