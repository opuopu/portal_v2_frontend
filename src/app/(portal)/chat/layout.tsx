import { redirect } from 'next/navigation';
import { ChatShell } from '@/components/chat/chat-shell';
import { CHAT_ENABLED } from '@/lib/env';

export default function ChatLayout({ children }: { children: React.ReactNode }) {
  // ADR 0052: chat is hidden; any chat page opens My Work instead.
  if (!CHAT_ENABLED) redirect('/my-work');
  return <ChatShell>{children}</ChatShell>;
}
