import { redirect } from 'next/navigation';
import { orderPath, type Query } from '@/lib/flow/old-links';

// ADR 0102: a project's thread is now the order page.
export default async function Page({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Query> }) {
  const [{ id }, query] = await Promise.all([params, searchParams]);
  redirect(orderPath(id, query));
}
