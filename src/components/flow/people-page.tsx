'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useAccess } from '@/lib/auth/access';
import { homePath, useFlowRole } from '@/lib/flow/role';
import { useOrgTree } from '@/lib/org/org';
import { PageLoading } from './admin/states';
import { PageHead, Tabs } from './parts';
import { PeopleTab } from './settings/people-tab';
import { UnitsTab } from './settings/units-tab';

/**
 * ADR 0112: a Leader's or Manager's own people. A team's Leader adds, blocks and deletes the members of their team; an
 * Operations Manager does the same for every team under them and also adds and runs those teams. The Super Admin has
 * all of this in Settings. Every action is checked again by the server.
 */
export function PeoplePage() {
  const access = useAccess();
  const { role } = useFlowRole();
  const router = useRouter();
  const tree = useOrgTree();
  const allowed = access.data?.capabilities?.canManagePeople === true;
  useEffect(() => {
    if (access.data && !allowed) router.replace(homePath(role));
  }, [access.data, allowed, role, router]);
  // An Operations Manager may add teams under their own service line.
  const runsTeams = (tree.data?.units ?? []).some((u) => u.type === 'SERVICE_LINE' && u.canAddTeam);
  const [tab, setTab] = useState<'people' | 'teams'>('people');
  if (access.isPending || !allowed) return <PageLoading />;
  return (
    <>
      <PageHead title="People" />
      {runsTeams && (
        <Tabs
          label="People"
          options={[
            { value: 'people', label: 'People' },
            { value: 'teams', label: 'Teams' },
          ]}
          value={tab}
          onChange={setTab}
        />
      )}
      {tab === 'teams' && runsTeams ? <UnitsTab kind="teams" side="OPERATION" /> : <PeopleTab />}
    </>
  );
}
