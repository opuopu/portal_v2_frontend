import { Suspense } from 'react';
import { MessagesPage } from '@/components/flow/messages-page';

export const metadata = { title: 'Messages' };

export default function Page() {
  // The page reads ?project= (the open chat), which needs a Suspense boundary.
  return (
    <Suspense>
      <MessagesPage />
    </Suspense>
  );
}
