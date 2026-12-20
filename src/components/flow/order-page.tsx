'use client';

import { useSearchParams } from 'next/navigation';
import { Skeleton } from '@/components/ui/feedback';
import { ThreadScreen } from '@/components/work/thread-screen';
import { useOrderPage } from '@/lib/flow/api';

/** One order, or inside InboxContext its conversation. `?order=` picks an older order of the project and `?item=` scrolls to a message. */
export function OrderPage({ projectId }: { projectId: string }) {
  const query = useSearchParams();
  const q = useOrderPage(projectId, query?.get('order') ?? null);
  if (q.isPending)
    return (
      <div aria-busy="true" aria-label="Loading" className="flex flex-col gap-3 p-5">
        <Skeleton className="h-8 w-64" />
        <Skeleton className="h-6 w-full" />
        <Skeleton className="h-72 w-full" />
      </div>
    );
  // Without the header (a project with no order yet, or one this person may not open) the conversation says what is wrong, or opens.
  return <ThreadScreen projectId={projectId} item={query?.get('item') ?? null} from="/orders" order={q.data} />;
}
