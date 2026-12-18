'use client';

import { MemberDialog } from '@/components/shifts/profiles-board';
import { Dialog } from '@/components/ui/dialog';
import { ErrorState, Skeleton } from '@/components/ui/feedback';
import { TEXT, useLiveProfiles } from '@/lib/shifts';

/** Give to, from the Leader's dashboard. The people on shift are loaded only when it opens; only a Leader may ask. */
export function GiveProfile({ profile, onClose }: { profile: { id: string; name: string }; onClose: () => void }) {
  const live = useLiveProfiles();
  if (live.data) {
    const row = live.data.profiles.find((p) => p.profileId === profile.id);
    return <MemberDialog mode="give" target={row ?? { profileId: profile.id, name: profile.name, teamId: null }} teams={live.data.teams} onClose={onClose} />;
  }
  return (
    <Dialog title={`Give ${profile.name} to`} onClose={onClose}>
      {live.loading ? <Skeleton className="h-24 w-full" /> : <ErrorState text={live.refused ? TEXT.notAllowed : 'Could not load the members.'} onRetry={() => void live.refetch()} />}
    </Dialog>
  );
}
