import { redirect } from 'next/navigation';
import { myWorkPath, type Query } from '@/lib/flow/old-links';

// ADR 0102: My Work is now Orders. Notices still link here with ?project=ID (and &item=), which opens that order.
export default async function Page({ searchParams }: { searchParams: Promise<Query> }) {
  redirect(myWorkPath(await searchParams));
}
