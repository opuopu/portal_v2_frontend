import { SharedOrderLink } from '@/components/flow/order/shared-link';

export const metadata = { title: 'Order' };

/** ADR 0153: a shared order link. Login comes first when needed (the portal layout), then the order opens. */
export default async function Page({ params }: { params: Promise<{ orderId: string }> }) {
  const { orderId } = await params;
  return <SharedOrderLink orderId={orderId} />;
}
