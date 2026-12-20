'use client';

import { ErrorState, Skeleton } from '@/components/ui/feedback';
import { PageHeader } from '@/components/ui/page';
import { TEXT } from '@/lib/shifts';
import { SideTeamFilter } from '@/components/work/side-filters';
import { useSideFilters } from '@/lib/work/side-filters';
import { LeadProfiles } from './lead-profiles';
import { BOARD_TEXT, useProfilesBoard, type BoardData } from './profiles-board';

// T-330 / ADR 0069, T-331: the Profiles page. Everyone in Sales gets the one team board (lead-profiles.tsx); the
// shared parts live in profiles-board.tsx and are named here too for older callers.

export {
  AllowListDialog,
  BOARD_TEXT,
  boardPeople,
  MemberDialog,
  maySeeProfilesBoard,
  NobodyHoldingLines,
  onShiftMembers,
  ReleaseDialog,
  useProfilesBoard,
  type BoardCan,
  type BoardData,
  type BoardMember,
  type BoardRow,
  type BoardTeam,
} from './profiles-board';

/** ADR 0098: the board of the picked Sales teams only; the cards, the lists and People all follow. */
export const boardOfTeams = (data: BoardData, teamIds: string[]): BoardData =>
  teamIds.length === 0 ? data : { ...data, teams: data.teams.filter((t) => teamIds.includes(t.teamId)), profiles: data.profiles.filter((p) => !!p.teamId && teamIds.includes(p.teamId)) };

/** The Profiles page. Anyone outside the Sales teams sees the no-access line, and the server is not asked. */
export function LiveProfilesScreen({ tabs }: { /** Under the title. */ tabs?: React.ReactNode } = {}) {
  const board = useProfilesBoard();
  const sf = useSideFilters();
  if (board.loading) {
    return (
      <div className="space-y-5" aria-busy="true">
        <Skeleton className="h-8 w-40" />
        <Skeleton className="h-48 w-full" />
      </div>
    );
  }
  // Client change 2026-12-10 (T-331): Leads and members share one team board; the server's `can` flags decide the
  // actions each person gets. my-profiles.tsx is no longer used here.
  // ADR 0098: the Super Admin sees every Sales team, so they get a team filter and the quiet part folded.
  if (board.data && sf.on) return <LeadProfiles data={boardOfTeams(board.data, sf.sales)} filter={<SideTeamFilter side="SALES" picked={sf.sales} onChange={sf.setSales} />} foldFree tabs={tabs} />;
  if (board.data) return <LeadProfiles data={board.data} tabs={tabs} />;
  if (board.refused) {
    return (
      <div className="flex flex-col gap-5">
        <PageHeader title={BOARD_TEXT.title} />{tabs}
        <p className="rounded-xl bg-paper shadow-card px-4 py-6 text-center text-sm text-ink-2">{TEXT.notAllowed}</p>
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-5">
      <PageHeader title={BOARD_TEXT.title} />{tabs}
      <ErrorState text={TEXT.loadFailed} onRetry={() => void board.refetch()} />
    </div>
  );
}
