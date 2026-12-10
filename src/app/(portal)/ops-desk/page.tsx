import { OpsDesk } from '@/components/ops/ops-desk';

export const metadata = { title: 'My dashboard' };

// T-322: ?team= and ?tab=new open the desk on one team's new orders.
export default async function OpsDeskPage({ searchParams }: { searchParams: Promise<{ team?: string; tab?: string }> }) {
  const { team, tab } = await searchParams;
  return <OpsDesk team={team} tab={tab} />;
}
