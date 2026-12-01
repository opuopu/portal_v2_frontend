import { MarkSeen } from '@/components/notifications/mark-seen';
import { IssuesView } from '@/components/work/issues-page';

// The issue cards (T-162). Links from a project or chat arrive with ?projectId= and show that project's issues.
export default async function IssuesPage({ searchParams }: { searchParams: Promise<{ projectId?: string }> }) {
  const { projectId } = await searchParams;
  return (
    <>
      <MarkSeen area="issues" />
      <IssuesView projectId={projectId} />
    </>
  );
}
