import { DashboardHome } from '@/components/dashboard/sales-dashboard';

export const metadata = { title: 'Dashboard' };

// T-324: the company Dashboard for the Super Admin, My dashboard for Sales. ?team= and ?box= open one team's list.
export default async function DashboardPage({ searchParams }: { searchParams: Promise<{ team?: string; box?: string; member?: string }> }) {
  const { team, box, member } = await searchParams;
  return <DashboardHome team={team ?? null} box={box ?? null} member={member ?? null} />;
}
