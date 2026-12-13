import { MarkSeen } from '@/components/notifications/mark-seen';
import { IssuesView } from '@/components/work/issues-page';

// The issue cards (T-162). Links from a project or chat arrive with ?projectId= and show that project's issues.
// T-322: the dashboard links here with ?teamId= (an Operation team) or ?salesTeamId= (a Sales team), which preselects the team filter.
export default async function IssuesPage({ searchParams }: { searchParams: Promise<{ projectId?: string; teamId?: string; salesTeamId?: string }> }) {
  const { projectId, teamId, salesTeamId } = await searchParams;
  return (
    <>
      <MarkSeen area="issues" />
      <IssuesView projectId={projectId} teamId={teamId} salesTeamId={salesTeamId} />
    </>
  );
}
