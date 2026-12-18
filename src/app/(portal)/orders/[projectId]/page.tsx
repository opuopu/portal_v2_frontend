import { OrderPage } from '@/components/flow/order-page';

export const metadata = { title: 'Order' };

export default async function Page({ params }: { params: Promise<{ projectId: string }> }) {
  const { projectId } = await params;
  return <OrderPage key={projectId} projectId={projectId} />;
}
