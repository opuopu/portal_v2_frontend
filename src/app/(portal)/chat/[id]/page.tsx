'use client';

import { Suspense } from 'react';
import { useParams } from 'next/navigation';
import { ConversationPane } from '@/components/chat/conversation-pane';

export default function ConversationPage() {
  const { id } = useParams<{ id: string }>();
  // The pane reads ?m= (a message to jump to), which needs a Suspense boundary.
  return (
    <Suspense fallback={<p className="p-6 text-sm text-muted-foreground">Opening chat…</p>}>
      <ConversationPane id={id} />
    </Suspense>
  );
}
