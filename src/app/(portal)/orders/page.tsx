import { BdtAway } from '@/components/bdt-updates/bdt-away';
import { OrdersPage } from '@/components/flow/orders-page';

export const metadata = { title: 'Orders' };

export default function Page() {
  return (
    <BdtAway>
      <OrdersPage />
    </BdtAway>
  );
}
