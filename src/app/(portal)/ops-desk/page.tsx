import { OpsDesk } from '@/components/ops/ops-desk';

export const metadata = { title: 'My dashboard' };

// T-322: ?team= and ?tab=new open the desk on one team's new orders. T-380: ?tab= is a list on its own page, ?only=, ?person=
// and ?list= its filter; without ?tab= the page is the summary.
export default async function OpsDeskPage({ searchParams }: { searchParams: Promise<{ team?: string; tab?: string; only?: string; person?: string; list?: string }> }) {
  const { team, tab, only, person, list } = await searchParams;
  return <OpsDesk team={team} tab={tab} only={only} person={person} list={list} />;
}
