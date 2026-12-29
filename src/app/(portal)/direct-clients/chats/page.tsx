import { Suspense } from 'react';
import { DirectChatsPage } from '@/components/direct-clients/chat/chats-page';

export const metadata = { title: 'Direct Clients' };

export default function Page() {
  // The page reads ?client= (the open chat), which needs a Suspense boundary.
  return (
    <Suspense>
      <DirectChatsPage />
    </Suspense>
  );
}
