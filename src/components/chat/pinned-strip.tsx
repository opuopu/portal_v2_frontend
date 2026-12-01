'use client';

import { useCallback, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Pin } from 'lucide-react';
import { api } from '@/lib/api';
import type { Message } from '@/lib/chat/messages';
import { useChatEvents, type ChatEvent } from '@/lib/realtime/chat-events';
import { useLink } from './attachment-view';

export const pinsKey = (id: string) => ['chat', 'pins', id] as const;

/** The small picture at the right end of the bar when the pinned message has an image. */
function Thumb({ m }: { m: Message }) {
  const image = m.attachments.find((a) => a.mimeType.startsWith('image/'));
  const link = useLink(image?.key ?? '', Boolean(image));
  // A short-lived private link, so the Next.js image optimiser is not used.
  // eslint-disable-next-line @next/next/no-img-element
  return image && link.data ? <img src={link.data} alt="" className="h-9 w-9 shrink-0 rounded-sm object-cover" /> : null;
}

/** The pinned messages of a conversation: the newest one in a one-line bar under the header, the rest on request. */
export function PinnedStrip({ conversationId, onJump }: { conversationId: string; onJump: (messageId: string) => void }) {
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const pins = useQuery({ queryKey: pinsKey(conversationId), queryFn: () => api.request<Message[]>(`/conversations/${conversationId}/pins`) });

  const onEvent = useCallback(
    (e: ChatEvent) => {
      const same = e.conversationId === conversationId;
      if ((e.type === 'pin' && same) || (e.type === 'message' && e.action === 'deleted' && same) || e.type === 'reconnected') {
        void qc.invalidateQueries({ queryKey: pinsKey(conversationId) });
      }
    },
    [qc, conversationId],
  );
  useChatEvents(onEvent);

  const list = Array.isArray(pins.data) ? pins.data : [];
  if (list.length === 0) return null;
  const shown = open ? list : list.slice(0, 1);
  return (
    <div className="shrink-0 border-t border-line bg-surface text-[14px]" aria-label="Pinned messages" role="region">
      {list.length > 1 && (
        <div className="flex items-center justify-between gap-2 px-4 pt-1 text-[13px] text-muted-foreground">
          <span>{`Pinned (${list.length})`}</span>
          <button type="button" aria-expanded={open} className="underline underline-offset-2 focus-visible:outline-2 focus-visible:outline-ring" onClick={() => setOpen((v) => !v)}>
            {open ? 'Show less' : 'Show all'}
          </button>
        </div>
      )}
      <ul>
        {shown.map((m) => (
          <li key={m.id} className="flex h-11 items-center gap-3 pr-2 pl-4">
            <Pin aria-hidden className="h-[18px] w-[18px] shrink-0 text-muted-foreground" />
            <button type="button" className="block min-w-0 flex-1 truncate text-left focus-visible:outline-2 focus-visible:outline-ring" onClick={() => onJump(m.id)}>
              <span className="font-medium text-ink-2">{m.sender.fullName}: </span>
              {m.body}
            </button>
            <Thumb m={m} />
          </li>
        ))}
      </ul>
    </div>
  );
}
