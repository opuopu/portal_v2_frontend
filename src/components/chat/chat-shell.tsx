'use client';

import { createContext, useContext, useEffect, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { cn } from '@/lib/utils';
import { ConversationList } from './conversation-list';
import { QuickSwitcher } from './quick-switcher';
import { ShortcutsDialog } from './shortcuts-dialog';

/** Lets the open conversation switch the list column on and off (desktop). Absent in tests and on a phone. */
export const ChatLayoutCtx = createContext<{ listHidden: boolean; toggleList: () => void } | null>(null);
export const useChatLayout = () => useContext(ChatLayoutCtx);

/**
 * Groups on the left, the open conversation on the right (like WhatsApp Web). On a phone only one
 * shows at a time: the list, then the conversation with a back link.
 */
export function ChatShell({ children }: { children: React.ReactNode }) {
  const params = useParams<{ id?: string }>();
  const open = Boolean(params?.id);
  const [switching, setSwitching] = useState(false);
  const [listHidden, setListHidden] = useState(false);
  const [shortcuts, setShortcuts] = useState(false);
  const router = useRouter();

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSwitching(true);
        return;
      }
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      const typing = target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement || target?.isContentEditable === true;
      // "?" lists the shortcuts, but never while someone is typing a question.
      if (e.key === '?' && !typing) {
        e.preventDefault();
        setShortcuts(true);
        return;
      }
      // Escape closes the open chat, unless it is closing a menu or dialog, or clearing text in a box.
      if (e.key === 'Escape' && open) {
        if (document.querySelector('[role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"], [role="group"][aria-label="Emoji"]')) return;
        if (typing && (target as HTMLInputElement).value !== '') return;
        router.push('/chat');
        requestAnimationFrame(() => document.querySelector<HTMLElement>('aside[aria-label="Conversations"] input[type="search"]')?.focus());
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open, router]);
  return (
    <ChatLayoutCtx.Provider value={{ listHidden, toggleList: () => setListHidden((v) => !v) }}>
    <div className="chat-ui flex h-[calc(100dvh-var(--shell-top))] min-h-[480px] overflow-hidden bg-background">
      <aside aria-label="Conversations" className={cn('w-full border-line md:w-[30%] md:min-w-80 md:max-w-[28rem] md:shrink-0 md:border-r', open ? 'hidden' : 'block', listHidden && open ? 'md:hidden' : 'md:block')}>
        <ConversationList onQuickSwitch={() => setSwitching(true)} />
      </aside>
      <section aria-label="Conversation" className={cn('wa-wallpaper min-w-0 flex-1', open ? 'flex flex-col' : 'hidden md:flex md:flex-col')}>
        {children}
      </section>
      {switching && <QuickSwitcher onClose={() => setSwitching(false)} />}
      {shortcuts && <ShortcutsDialog onClose={() => setShortcuts(false)} />}
    </div>
    </ChatLayoutCtx.Provider>
  );
}
