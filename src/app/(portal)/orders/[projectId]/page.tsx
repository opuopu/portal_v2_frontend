import { redirect } from 'next/navigation';
import { OrderPage } from '@/components/flow/order-page';
import { orderPath, type Query } from '@/lib/flow/old-links';

export const metadata = { title: 'Order' };

export default async function Page({ params, searchParams }: { params: Promise<{ projectId: string }>; searchParams: Promise<Query> }) {
  const [{ projectId }, query] = await Promise.all([params, searchParams]);
  // The messages are on the Messages page, so a link to one opens there.
  if (query.item) redirect(orderPath(projectId, query));
  return <OrderPage key={projectId} projectId={projectId} />;
}
