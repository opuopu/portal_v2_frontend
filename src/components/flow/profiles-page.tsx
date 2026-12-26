'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { ProfilesPage } from '@/components/profiles/profiles-page';
import { LiveProfilesScreen } from '@/components/shifts/live-profiles';
import { Skeleton } from '@/components/ui/feedback';
import { useAccess } from '@/lib/auth/access';
import { homePath, useFlowRole } from '@/lib/flow/role';
import { Tabs } from './parts';

/**
 * /profiles: the Super Admin and (ADR 0122) a BDT member with profile access manage every profile; a Sales Leader has
 * the live board and the manage page. Nobody else has this page.
 */
export function FlowProfilesPage() {
  const { role, loading } = useFlowRole();
  const access = useAccess();
  const router = useRouter();
  const [tab, setTab] = useState<'board' | 'manage'>('board');
  const manages = role === 'SUPER_ADMIN' || (role === 'BDT' && !!access.data?.capabilities?.canManageProfiles);
  const leader = role === 'SALES_LEADER';
  useEffect(() => {
    if (!loading && !manages && !leader) router.replace(homePath(role));
  }, [loading, manages, leader, role, router]);

  if (!loading && manages) return <ProfilesPage />;
  if (!loading && leader) {
    const tabs = (
      <div className="[&>.f-tabs]:mb-0">
        <Tabs
          label="Profiles"
          options={[
            { value: 'board', label: 'Board' },
            { value: 'manage', label: 'Manage' },
          ]}
          value={tab}
          onChange={setTab}
        />
      </div>
    );
    return tab === 'board' ? <LiveProfilesScreen tabs={tabs} /> : <ProfilesPage tabs={tabs} />;
  }
  return (
    <div aria-busy="true" className="space-y-4">
      <Skeleton className="h-8 w-40" />
      <Skeleton className="h-64 w-full" />
    </div>
  );
}
