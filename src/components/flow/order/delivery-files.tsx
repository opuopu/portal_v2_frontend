'use client';

import { ChatFilesProvider } from '@/components/chat/chat-files';
import { FileAttachment } from '@/components/work/work-history';
import type { Item } from '@/lib/work/v2';

/** The files sent with a Delivery, on its card on the order page: a click opens the file viewer (open, copy, download). */
export function DeliveryFiles({ item }: { item: Item }) {
  if (item.attachments.length === 0) return null;
  return (
    <ChatFilesProvider key={item.id}>
      <div data-delivery-files className="mb-2 flex flex-wrap gap-2">
        {item.attachments.map((a) => (
          <FileAttachment key={a.id} a={a} from={{ by: item.createdBy.fullName, at: item.createdAt }} />
        ))}
      </div>
    </ChatFilesProvider>
  );
}
