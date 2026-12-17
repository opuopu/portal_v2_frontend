import { ProjectList } from '@/components/projects/project-list';

// T-322: the dashboard links here with ?team= (and ?scope=noteam, ?status=open); the list starts on that filter.
export default async function ProjectsPage({ searchParams }: { searchParams: Promise<{ team?: string; scope?: string; status?: string; due?: string; waiting?: string }> }) {
  const { team, scope, status, due, waiting } = await searchParams;
  return <ProjectList team={team} scope={scope} status={status} due={due} waiting={waiting} />;
}
